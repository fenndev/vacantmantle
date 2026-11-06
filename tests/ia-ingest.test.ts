import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  selectOriginalFiles,
  jpegDimensions,
  manifestFile,
  buildManifest,
  createRequester,
  downloadVerified,
  validateIdentifier,
  ingest,
} from "../scripts/fetch-ia-item.mjs";

const jpeg = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, 0, 2, 0, 3, 1, 1,
  0x11, 0, 0xff, 0xd9,
]);
const md5 = createHash("md5").update(jpeg).digest("hex");
const original = {
  name: "cover with spaces.jpg",
  source: "original",
  size: String(jpeg.length),
  md5,
};
const file = selectOriginalFiles({ files: [original] })[0]!;
const metadata = {
  metadata: {
    identifier: "pilot-01",
    title: "Pilot",
    date: "1939",
    creator: ["Publisher", "Contributor"],
    licenseurl: "https://creativecommons.org/publicdomain/mark/1.0/",
  },
  files: [original],
};

describe("Internet Archive metadata filtering", () => {
  it("takes only original image/CBZ/PDF files, preserving paths and natural order", () => {
    const files = [
      { ...original, name: "10.JPG" },
      { ...original, name: "2.jpg" },
      { ...original, name: "book.cbz" },
      { ...original, name: "book.pdf" },
      { ...original, name: "folder/page.png" },
      { ...original, name: "derived.jpg", source: "derivative" },
      { ...original, name: "metadata.xml" },
      { ...original, name: "text.txt" },
    ];
    expect(selectOriginalFiles({ files }).map((f) => f.name)).toEqual([
      "2.jpg",
      "10.JPG",
      "book.cbz",
      "book.pdf",
      "folder/page.png",
    ]);
  });
  it("rejects eligible files without verifiable sizes/checksums and duplicate names", () => {
    for (const patch of [
      { md5: undefined },
      { md5: "bad" },
      { size: "NaN" },
      { size: "-1" },
      { size: "1.5" },
    ]) {
      expect(() =>
        selectOriginalFiles({ files: [{ ...original, ...patch }] }),
      ).toThrow(/size\/MD5/);
    }
    expect(() => selectOriginalFiles({ files: [original, original] })).toThrow(
      /Duplicate/,
    );
    expect(() => selectOriginalFiles({})).toThrow(/files array/);
  });
  it("rejects path traversal, absolute paths and invalid item identifiers", () => {
    for (const name of [
      "../cover.jpg",
      "/cover.jpg",
      "a/../../cover.jpg",
      "a\\cover.jpg",
      "a/./cover.jpg",
      "C:/cover.jpg",
      "a//cover.jpg",
      "a\0.jpg",
    ]) {
      expect(() =>
        selectOriginalFiles({ files: [{ ...original, name }] }),
      ).toThrow(/Unsafe/);
    }
    for (const id of ["../other", "a/b", "", "x?y", ".hidden"])
      expect(() => validateIdentifier(id)).toThrow();
    expect(validateIdentifier("58_20230311")).toBe("58_20230311");
  });
});

it("refuses non-ignored output before downloading or creating files", async () => {
  await expect(
    ingest("pilot-01", "public/should-not-create-scans"),
  ).rejects.toThrow(/not git-ignored/);
});

describe("JPEG headers and manifest receipts", () => {
  it("reads frame dimensions past application segments for baseline and progressive JPEGs", () => {
    expect(jpegDimensions(jpeg)).toEqual({ width: 3, height: 2 });
    const baseline = Buffer.from(jpeg);
    baseline[9] = 0xc0;
    expect(jpegDimensions(baseline)).toEqual({ width: 3, height: 2 });
  });
  it("handles non-JPEG, truncated/invalid segments and scan data without guessing", () => {
    for (const input of [
      Buffer.alloc(0),
      Buffer.from("not an image"),
      jpeg.subarray(0, 16),
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1]),
      Buffer.from([0xff, 0xd8, 0xff, 0xda]),
    ]) {
      expect(jpegDimensions(input)).toBeNull();
    }
  });
  it("hashes actual bytes and records dimensions without upscaling or changing files", () => {
    const receipt = manifestFile(file, jpeg);
    expect(receipt).toMatchObject({
      name: file.name,
      bytes: jpeg.length,
      md5,
      width: 3,
      height: 2,
      dimensionsSource: "jpeg-header",
    });
    expect(receipt.sha256).toBe(
      createHash("sha256").update(jpeg).digest("hex"),
    );
    expect(() => manifestFile(file, Buffer.from("corrupt"))).toThrow(
      /Integrity/,
    );
    expect(manifestFile({ ...file, name: "book.cbz" }, jpeg)).toMatchObject({
      width: null,
      height: null,
      dimensionsSource: null,
    });
  });
  it("preserves item metadata, retrieval time and receipts; unknown fields remain null", () => {
    const receipt = manifestFile(file, jpeg);
    const result = buildManifest(
      "pilot-01",
      metadata,
      [receipt],
      "2026-11-06T12:00:00Z",
    );
    expect(result).toMatchObject({
      identifier: "pilot-01",
      itemUrl: "https://archive.org/details/pilot-01",
      title: "Pilot",
      date: "1939",
      creator: ["Publisher", "Contributor"],
      licenseurl: metadata.metadata.licenseurl,
      retrievedAt: "2026-11-06T12:00:00Z",
      files: [receipt],
    });
    expect(
      buildManifest(
        "pilot-01",
        { metadata: { identifier: "pilot-01" } },
        [],
        "2026-11-06",
      ).creator,
    ).toBeNull();
    expect(() => buildManifest("wrong-id", metadata, [], "2026-11-06")).toThrow(
      /identifier/,
    );
    expect(() => buildManifest("pilot-01", metadata, [], "nonsense")).toThrow(
      /date/,
    );
  });
});

describe("request pacing and integrity retries (offline)", () => {
  it("spaces file, redirect and metadata requests by at least half a second", async () => {
    let now = 0;
    const starts: number[] = [];
    const request = createRequester({
      clock: () => now,
      wait: async (ms: number) => {
        now += ms;
      },
      fetchImpl: async () => {
        starts.push(now);
        return starts.length === 1
          ? new Response(null, {
              status: 302,
              headers: { location: "https://ia801.archive.org/cover.jpg" },
            })
          : new Response("ok");
      },
    });
    await request("https://archive.org/metadata/pilot-01");
    await request("https://archive.org/download/pilot-01/page.jpg");
    expect(starts).toEqual([0, 500, 1000]);
  });
  it("refuses redirects outside Archive HTTPS and HTTP failures", async () => {
    const request = createRequester({
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://example.com/file" },
        }),
    });
    await expect(
      request("https://archive.org/metadata/pilot-01"),
    ).rejects.toThrow(/Refusing/);
    await expect(
      createRequester({
        fetchImpl: async () => new Response(null, { status: 403 }),
      })("https://archive.org/metadata/pilot-01"),
    ).rejects.toThrow(/HTTP 403/);
  });
  it("bounds transient server retries without retrying access denials", async () => {
    let calls = 0;
    const request = createRequester({
      wait: async () => {},
      fetchImpl: async () => {
        calls++;
        return new Response(null, { status: calls < 3 ? 503 : 200 });
      },
    });
    await request("https://archive.org/metadata/pilot-01");
    expect(calls).toBe(3);
    calls = 0;
    const failing = createRequester({
      wait: async () => {},
      fetchImpl: async () => {
        calls++;
        return new Response(null, { status: 500 });
      },
    });
    await expect(
      failing("https://archive.org/metadata/pilot-01"),
    ).rejects.toThrow(/HTTP 500/);
    expect(calls).toBe(3);
  });
  it("retries an MD5 mismatch once and fails loudly on the second mismatch", async () => {
    let calls = 0;
    const request = async () => {
      calls++;
      return new Response(
        new Uint8Array(calls === 1 ? Buffer.alloc(jpeg.length) : jpeg),
      );
    };
    expect(
      await downloadVerified(file, "https://archive.org/test", request),
    ).toEqual(jpeg);
    expect(calls).toBe(2);
    calls = 0;
    await expect(
      downloadVerified(file, "https://archive.org/test", async () => {
        calls++;
        return new Response("bad");
      }),
    ).rejects.toThrow(/after 2 attempts/);
    expect(calls).toBe(2);
  });
});
