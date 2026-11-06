import { it, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  releaseDump,
  selectDump,
  dumpDate,
} from "../../pipeline/sources/gcd/releases.ts";
import { openDb } from "../../pipeline/db.ts";
import { importGcd } from "../../pipeline/sources/gcd/import.ts";
import { gcdFixture } from "./gcd-fixture.ts";
async function temporary(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "gcd-release-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const asset = (date: string, id: number) => ({
  name: `gcd-dump-${date}.sqlite`,
  size: 7,
  url: `https://api.github.com/repos/fenndev/vacantmantle/releases/assets/${id}`,
});
it("selects the newest dated asset including prereleases, downloads with token and verifies cache", async () =>
  temporary(async (dir) => {
    const rows = [
      {
        tag_name: "gcd-dump-2026-10-01",
        draft: false,
        prerelease: true,
        assets: [asset("2026-10-01", 1)],
      },
      {
        tag_name: "gcd-dump-2026-11-01",
        draft: false,
        prerelease: true,
        assets: [asset("2026-11-01", 2)],
      },
    ];
    const fetcher = vi.fn(async () => new Response(JSON.stringify(rows))),
      download = vi.fn(async (url: string, path: string, headers: Headers) => {
        expect(url).toContain("/2");
        expect(headers.get("Authorization")).toBe("Bearer synthetic-token");
        expect(headers.get("Accept")).toBe("application/octet-stream");
        await writeFile(path, "fixture");
      });
    const result = await releaseDump({
      cacheDir: dir,
      token: "synthetic-token",
      fetcher,
      download,
      sleep: async () => {},
    });
    expect(result).toMatchObject({
      releaseTag: "gcd-dump-2026-11-01",
      dumpDate: "2026-11-01",
      bytes: 7,
    });
    expect(await releaseDump({ cacheDir: dir, fetcher, download })).toEqual(
      result,
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(1);
    expect(await readFile(result!.path + ".json", "utf8")).not.toContain(
      "synthetic-token",
    );
    await writeFile(result!.path, "corrupt");
    await expect(
      releaseDump({ cacheDir: dir, fetcher, download }),
    ).rejects.toThrow("cache mismatch");
  }));
it("returns null only when no matching asset exists; absent token/refusal/digest errors do not bypass release priority", async () =>
  temporary(async (dir) => {
    expect(
      await releaseDump({
        cacheDir: dir,
        fetcher: vi.fn(async () => new Response("[]")),
      }),
    ).toBeNull();
    const other = join(dir, "other");
    await expect(
      releaseDump({
        cacheDir: other,
        fetcher: vi.fn(
          async () =>
            new Response(
              JSON.stringify([
                {
                  tag_name: "gcd-dump-2026-11-01",
                  draft: false,
                  assets: [asset("2026-11-01", 2)],
                },
              ]),
            ),
        ),
      }),
    ).rejects.toThrow("GITHUB_TOKEN");
    await expect(
      releaseDump({
        cacheDir: join(dir, "denied"),
        fetcher: vi.fn(async () => new Response("denied", { status: 403 })),
      }),
    ).rejects.toThrow("refused");
    await expect(
      releaseDump({
        cacheDir: join(dir, "bad"),
        token: "fixture",
        fetcher: vi.fn(
          async () =>
            new Response(
              JSON.stringify([
                {
                  tag_name: "gcd-dump-2026-11-01",
                  draft: false,
                  assets: [
                    { ...asset("2026-11-01", 2), digest: "sha256:invalid" },
                  ],
                },
              ]),
            ),
        ),
        download: async (_url, path) => {
          await writeFile(path, "fixture");
        },
      }),
    ).rejects.toThrow("digest mismatch");
  }));
it("uses explicit local, then release, then the direct fallback without falling through on errors", async () =>
  temporary(async (dir) => {
    const localPath = join(dir, "unknown-date.sqlite");
    await writeFile(localPath, "fixture");
    const direct = vi.fn(async () => ({
      path: "direct.zip",
      sha256: "a".repeat(64),
      bytes: 7,
      retrievedAt: "2026-11-06T00:00:00Z",
    }));
    const release = vi.fn(async () => null);
    expect(
      await selectDump({
        cacheDir: dir,
        localPath,
        retrievedAt: "2026-11-06T00:00:00Z",
        release,
        direct,
      }),
    ).toMatchObject({ method: "local", dumpDate: null });
    expect(release).not.toHaveBeenCalled();
    const released = {
      path: "release.sqlite",
      sha256: "b".repeat(64),
      bytes: 7,
      retrievedAt: "2026-11-06T00:00:00Z",
      releaseTag: "gcd-dump-2026-11-01",
      dumpDate: "2026-11-01",
      url: "https://api.github.com/fixture",
    };
    expect(
      (
        await selectDump({
          cacheDir: dir,
          release: async () => released,
          direct,
        })
      ).method,
    ).toBe("github-release");
    expect(direct).not.toHaveBeenCalled();
    expect((await selectDump({ cacheDir: dir, release, direct })).method).toBe(
      "direct",
    );
    const denied = vi.fn(async () => {
      throw new Error("refused");
    });
    await expect(
      selectDump({ cacheDir: dir, release: denied, direct }),
    ).rejects.toThrow("refused");
    expect(direct).toHaveBeenCalledTimes(1);
    expect(dumpDate("gcd-dump-2026-02-30.zip")).toBeNull();
    expect(dumpDate("gcd-dump-2026-99-99.zip")).toBeNull();
  }));
it("records dump acquisition metadata with source provenance inside the existing import transaction", () => {
  const source = gcdFixture(),
    db = openDb(":memory:");
  try {
    const snapshot = {
      method: "github-release",
      sha256: "a".repeat(64),
      bytes: 123,
      releaseTag: "gcd-dump-2026-11-01",
      dumpDate: "2026-11-01",
      url: "https://api.github.com/fixture",
    };
    importGcd(source, db, { retrievedAt: "2026-11-06T00:00:00Z", snapshot });
    const row = db
      .prepare(
        "SELECT source_record_id FROM provenance WHERE entity='sources' AND entity_id='gcd' AND field='snapshot_dumpDate'",
      )
      .get() as { source_record_id: string };
    expect(JSON.parse(row.source_record_id)).toEqual(snapshot);
    expect(
      db.prepare("SELECT licence FROM sources WHERE id='gcd'").get(),
    ).toEqual({ licence: "CC-BY-SA-4.0" });
  } finally {
    source.close();
    db.close();
  }
});
