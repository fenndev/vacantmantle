import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { archiveFetcher, sha } from "../../pipeline/sources/cce/fetch";
import { splitColumns, tsvLines } from "../../pipeline/sources/cce/ocr";
import {
  parseColumn,
  emptyContext,
  normalizeNumber,
} from "../../pipeline/sources/cce/parse";
const transcript = readFileSync(
  new URL("./fixtures/cce/exciting-comics.txt", import.meta.url),
  "utf8",
);
// Explicitly synthetic word confidences exercise the parser, not historical OCR quality.
const lines = (text: string, confidence = 95) =>
  text
    .trim()
    .split("\n")
    .map((text, top) => ({
      text,
      words: text.split(" ").map((text) => ({
        text,
        confidence,
        left: 0,
        top: top * 20,
        width: 10,
        height: 10,
      })),
    }));
describe("column layout", () => {
  it("finds three columns by whitespace rather than OCR reading order", () => {
    const p = Array.from({ length: 900 }, (_, x) =>
      (x >= 290 && x < 310) || (x >= 590 && x < 610) ? 0 : 100,
    );
    expect(splitColumns(p, 1000)).toEqual([0, 300, 600, 900]);
  });
  it("finds two columns and refuses a page without gutters", () => {
    expect(
      splitColumns(
        Array.from({ length: 900 }, (_, x) => (x >= 440 && x < 460 ? 0 : 100)),
        1000,
      ),
    ).toEqual([0, 450, 900]);
    expect(
      splitColumns(
        Array.from({ length: 900 }, () => 100),
        1000,
      ),
    ).toBeNull();
  });
});
describe("periodical entries", () => {
  it("captures the visually transcribed Exciting Comics page391 entry", () => {
    const result = parseColumn(
      lines(transcript),
      "catalogofcopy19683222libr:n409:col2",
      emptyContext(),
      80,
      1968,
    );
    const e = result.entries.find((e) => e.renewalRegistration === "R449263");
    expect(e).toMatchObject({
      title: "EXCITING COMICS",
      claimant: "Popular Library, Inc.",
      issueDesignation: "v.3, no. 3, May41",
      originalRegistration: "B489015",
      originalDate: "1941-02-18",
      renewalDate: "1968-11-25",
      reasons: [],
    });
  });
  it("carries heading/claimant/volume to the next column and retains the heading locator", () => {
    const first = parseColumn(
      lines(transcript),
      "leaf1:col3",
      emptyContext(),
      80,
      1968,
    );
    const next = parseColumn(
      lines("4, Jul41. © 1May41; B500001.\n25Nov68; R449264."),
      "leaf2:col1",
      first.context,
      80,
      1968,
    );
    expect(next.entries[0]).toMatchObject({
      title: "EXCITING COMICS",
      headingRef: "leaf1:col3",
      claimant: "Popular Library, Inc.",
      issueDesignation: "v.3, no. 4, Jul41",
    });
  });
  it("normalizes only numeric identifier contexts and records every change", () => {
    expect(normalizeNumber("R449U63", "R")).toEqual({
      value: "R449463",
      changes: ["R449U63 -> R449463"],
    });
    expect(normalizeNumber("B489O15", "B").value).toBe("B489015");
    expect(normalizeNumber("R44UQ59", "R").value).toBeNull();
    expect(normalizeNumber("B4935371", "B").value).toBeNull();
  });
  it("queues unreadable numbers, dates and low confidence without inventing replacements", () => {
    const result = parseColumn(
      lines(
        transcript.replace("B489015", "B49?015").replace("R449263", "R44UQ59"),
        50,
      ),
      "leaf",
      emptyContext(),
      80,
      1968,
    );
    const e = result.entries.at(-1)!;
    expect(e.originalRegistration).toBeNull();
    expect(e.renewalRegistration).toBeNull();
    expect(e.reasons).toContain("Low OCR confidence");
    const badDate = parseColumn(
      lines(transcript.replace("18Feb41", "??Feb41")),
      "leaf",
      emptyContext(),
      80,
      1968,
    ).entries.at(-1)!;
    expect(badDate.originalDate).toBeNull();
    expect(badDate.renewalDate).toBe("1968-11-25");
  });
  it("retains text that cannot be segmented as a review block", () => {
    const p = parseColumn(
      lines("illegible entry fragment with no registration"),
      "leaf",
      emptyContext(),
    );
    expect(p.entries).toEqual([]);
    expect(p.unparsed[0]?.rawText).toContain("illegible");
  });
});
let hasTesseract = true;
try {
  execFileSync("tesseract", ["--version"], { stdio: "ignore" });
} catch {
  hasTesseract = false;
  console.warn("CCE OCR test skipped: Tesseract is unavailable");
}
it.skipIf(!hasTesseract)(
  "reads the real fixture crop with Tesseract TSV word confidences",
  () => {
    const path = new URL("./fixtures/cce/exciting-comics.jpg", import.meta.url)
      .pathname;
    const raw = execFileSync(
      "tesseract",
      [path, "stdout", "--psm", "6", "tsv"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, OMP_THREAD_LIMIT: "1" },
      },
    );
    const lines = tsvLines(raw);
    expect(lines.some((l) => l.text.includes("R449263"))).toBe(true);
    expect(lines.some((l) => l.text.includes("B489015"))).toBe(true);
    expect(
      lines.flatMap((l) => l.words).every((w) => Number.isFinite(w.confidence)),
    ).toBe(true);
  },
);

it("replays a checksum-verified snapshot offline and rejects cache misses", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cce-cache-test-"));
  try {
    const url = "https://archive.org/metadata/fixture";
    const body = '{"fixture":true}';
    const path = join(dir, sha(url) + ".bin");
    await writeFile(path, body);
    await writeFile(
      join(dir, sha(url) + ".json"),
      JSON.stringify({
        url,
        sha256: sha(body),
        bytes: Buffer.byteLength(body),
        retrievedAt: "2026-11-06T00:00:00Z",
      }),
    );
    const get = archiveFetcher(dir, { offline: true });
    expect((await get(url)).sha256).toBe(sha(body));
    await expect(get(url + "-missing")).rejects.toThrow("Offline cache miss");
    await writeFile(path, "corrupted");
    await expect(get(url)).rejects.toThrow("checksum mismatch");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
it("a wrapped claimant with a misread role cannot consume the next entry", () => {
  const p = parseColumn(
    lines(
      "EXCITING COMICS. © Popular\nLibrary, Inc. (PCR)\nv.3, no.\n3, May41. © 18Feb41; B489015.\n25Nov68; R449263.",
    ),
    "leaf",
    emptyContext(),
    80,
    1968,
  );
  expect(p.entries[0]).toMatchObject({
    claimant: "Popular Library, Inc.",
    renewalRegistration: "R449263",
    issueDesignation: "v.3, no. 3, May41",
  });
});
it("maps both half-years for 1958–1977 and deduplicates the 1968 annual section", () => {
  const { volumes } = JSON.parse(
    readFileSync(
      new URL("../../data/cce-volumes.json", import.meta.url),
      "utf8",
    ),
  );
  expect(volumes).toHaveLength(40);
  for (let year = 1958; year <= 1977; year++) {
    const scopes = volumes.filter((v: { year: number }) => v.year === year);
    expect(scopes.map((v: { half: number }) => v.half)).toEqual([1, 2]);
    for (const v of scopes) {
      expect(v.verification).toBe("checked");
      expect(v.firstLeaf).toBeLessThanOrEqual(v.lastLeaf);
      expect(v.boundaryEvidence.length).toBeGreaterThan(0);
    }
  }
  expect(
    volumes.find(
      (v: { year: number; half: number }) => v.year === 1959 && v.half === 1,
    ).firstLeaf,
  ).toBe(425);
});
