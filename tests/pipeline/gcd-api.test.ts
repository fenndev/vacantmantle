import { it, expect, vi } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { GcdApi } from "../../pipeline/sources/gcd/api.ts";
import {
  crossCheck,
  crossCheckFirstIssues,
} from "../../pipeline/sources/gcd/cross-check.ts";
import { openDb } from "../../pipeline/db.ts";
const day = "2026-11-06",
  now = () => Date.parse(day + "T00:00:00Z");
async function temporary(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "gcd-api-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
it("paginates, identifies/authenticates, spaces requests and replays URL+date cache", async () =>
  temporary(async (dir) => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            count: 2,
            next: "https://www.comics.org/api/issue/?page=2",
            results: [{ number: "1" }],
          }),
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ count: 2, next: null, results: [{ number: "2" }] }),
        ),
      );
    const sleep = vi.fn(async () => {}),
      client = new GcdApi({
        cacheDir: dir,
        username: "fixture",
        password: "synthetic",
        fetcher,
        now,
        sleep,
      });
    const pages = [];
    for await (const p of client.pages("/api/issue/")) pages.push(p);
    expect(pages).toHaveLength(2);
    expect(client.requestsUsed).toBe(2);
    expect(sleep).toHaveBeenCalledWith(3050);
    const headers = new Headers(fetcher.mock.calls[0]![1].headers);
    expect(headers.get("Authorization")).toBe(
      "Basic " + Buffer.from("fixture:synthetic").toString("base64"),
    );
    expect(headers.get("User-Agent")).toContain("VacantMantle");
    const cached = new GcdApi({ cacheDir: dir, budget: 0, fetcher, now });
    expect((await cached.get("/api/issue/")).sha256).toBe(pages[0]!.sha256);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(cached.requestsUsed).toBe(0);
  }));
it("permits managed proxy auth without local variables and refuses cross-origin pagination", async () =>
  temporary(async (dir) => {
    vi.stubEnv("GCD_USERNAME", "");
    vi.stubEnv("GCD_PASSWORD", "");
    try {
      const fetcher = vi.fn(
        async (_url: RequestInfo | URL, init?: RequestInit) => {
          expect(new Headers(init?.headers).has("Authorization")).toBe(false);
          return new Response(
            JSON.stringify({
              count: 1,
              next: "https://elsewhere.invalid/api/issue/",
              results: [],
            }),
          );
        },
      );
      const client = new GcdApi({ cacheDir: dir, fetcher, now });
      await expect(
        (async () => {
          for await (const _p of client.pages("/api/issue/")) {
            /* consume */
          }
        })(),
      ).rejects.toThrow("non-GCD");
      expect(fetcher).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllEnvs();
    }
  }));
it("aborts on run or shared daily budget exhaustion before sending a request", async () =>
  temporary(async (dir) => {
    const fetcher = vi.fn(async () => new Response("{}")),
      client = new GcdApi({ cacheDir: dir, budget: 1, fetcher, now });
    await client.get("/api/issue/1/");
    await expect(client.get("/api/issue/2/")).rejects.toThrow(
      "run request budget",
    );
    await writeFile(
      join(dir, day, "budget.json"),
      JSON.stringify({ requests: 1900, last: now() }),
    );
    const next = new GcdApi({ cacheDir: dir, fetcher, now });
    await expect(next.get("/api/issue/2/")).rejects.toThrow(
      "daily safety budget",
    );
    expect(fetcher).toHaveBeenCalledTimes(1);
  }));
it("aborts a 429, exposes Retry-After and never retries later in the run", async () =>
  temporary(async (dir) => {
    const fetcher = vi.fn(
      async () =>
        new Response("rate limited", {
          status: 429,
          headers: { "Retry-After": "120" },
        }),
    );
    const client = new GcdApi({ cacheDir: dir, fetcher, now });
    await expect(client.get("/api/issue/1/")).rejects.toThrow(
      "Retry-After 120",
    );
    await expect(client.get("/api/issue/2/")).rejects.toThrow("run aborted");
    expect(fetcher).toHaveBeenCalledTimes(1);
  }));
it("fails closed on a challenge, stale budget lock or corrupted cache", async () =>
  temporary(async (dir) => {
    const fetcher = vi.fn(
      async () =>
        new Response("{}", { headers: { "cf-mitigated": "challenge" } }),
    );
    await expect(
      new GcdApi({ cacheDir: dir, fetcher, now }).get("/api/issue/1/"),
    ).rejects.toThrow("no retry or bypass");
    await writeFile(join(dir, day, "budget.lock"), "");
    await expect(
      new GcdApi({ cacheDir: dir, fetcher, now }).get("/api/issue/2/"),
    ).rejects.toThrow();
    await rm(join(dir, day, "budget.lock"));
    const url = "https://www.comics.org/api/issue/3/",
      key = createHash("sha256").update(url).digest("hex");
    await writeFile(
      join(dir, day, key + ".json"),
      JSON.stringify({ url, body: "{}", sha256: "invalid" }),
    );
    await expect(
      new GcdApi({ cacheDir: dir, fetcher, now }).get(url),
    ).rejects.toThrow("cache checksum");
    expect(fetcher).toHaveBeenCalledTimes(1);
  }));
it("records date conflicts and provenance without overwriting dates or creating text identities", () => {
  const db = openDb(":memory:");
  try {
    db.exec(
      "INSERT INTO issues(id,gcd_id,cover_date,key_date,on_sale_date) VALUES(1,55,'May 1941','1941-05-00',NULL);INSERT INTO characters(id,slug,name,first_issue_id) VALUES(1,'fixture','Synthetic Fixture',1)",
    );
    const snapshot = {
      url: "https://www.comics.org/api/issue/55/",
      retrievedAt: day + "T00:00:00Z",
      sha256: "a".repeat(64),
      data: {
        publication_date: "June 1942",
        key_date: "1942-06-00",
        on_sale_date: "1941-03-01",
        story_set: [{ characters: "Imaginary Text Only" }],
      },
    };
    expect(crossCheck(db, 55, snapshot).conflicts).toBe(1);
    expect(crossCheck(db, 55, snapshot).conflicts).toBe(0);
    expect(
      db.prepare("SELECT cover_date,on_sale_date FROM issues").get(),
    ).toEqual({ cover_date: "May 1941", on_sale_date: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM characters").get()).toEqual({
      n: 1,
    });
    const signal = db
      .prepare("SELECT detail,source_id FROM character_signals")
      .get() as { detail: string; source_id: string };
    expect(signal.source_id).toBe("gcd-api");
    expect(JSON.parse(signal.detail)).toMatchObject({
      dumpPublicationYear: 1941,
      apiPublicationYear: 1942,
    });
    expect(JSON.parse(signal.detail).differences).toEqual([
      { field: "key_date", dump: "1941-05-00", api: "1942-06-00" },
      { field: "cover_date", dump: "May 1941", api: "June 1942" },
    ]);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM provenance WHERE entity='character_signals'",
        )
        .get(),
    ).toEqual({ n: 4 });
  } finally {
    db.close();
  }
});
it("retains unsupported page records in the review queue", async () =>
  temporary(async (dir) => {
    const client = new GcdApi({
      cacheDir: dir,
      now,
      fetcher: vi.fn(
        async () =>
          new Response(JSON.stringify({ unexpected: "synthetic raw record" })),
      ),
    });
    await expect(
      (async () => {
        for await (const _page of client.pages("/api/issue/")) {
          /* consume */
        }
      })(),
    ).rejects.toThrow("queued for review");
    const { readdir, readFile } = await import("node:fs/promises");
    const files = await readdir(join(dir, "review"));
    expect(files).toHaveLength(1);
    const review = JSON.parse(
      await readFile(join(dir, "review", files[0]!), "utf8"),
    );
    expect(review.snapshot.data.unexpected).toBe("synthetic raw record");
  }));

it("routes same-year month and on-sale year edits to refresh review without a signal", async () =>
  temporary(async (dir) => {
    const db = openDb(":memory:");
    try {
      db.exec(
        "INSERT INTO issues(id,gcd_id,cover_date,key_date,on_sale_date) VALUES(1,55,'May 1941','1941-05-00','1940-12');INSERT INTO characters(id,slug,name,first_issue_id) VALUES(1,'fixture','Synthetic Fixture',1)",
      );
      const client = new GcdApi({
        cacheDir: dir,
        now,
        fetcher: vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                publication_date: "June 1941",
                key_date: "1941-06-00",
                on_sale_date: "1941-01",
              }),
            ),
        ),
      });
      expect(await crossCheckFirstIssues(db, client)).toEqual({
        checked: 1,
        conflicts: 0,
      });
      expect(
        db.prepare("SELECT COUNT(*) n FROM character_signals").get(),
      ).toEqual({ n: 0 });
      const { readdir, readFile } = await import("node:fs/promises");
      const files = await readdir(join(dir, "review"));
      expect(files).toHaveLength(1);
      const r = JSON.parse(
        await readFile(join(dir, "review", files[0]!), "utf8"),
      );
      expect(r.reason).toContain("refresh candidate");
      expect(r.reason).toContain("on_sale_date");
    } finally {
      db.close();
    }
  }));
