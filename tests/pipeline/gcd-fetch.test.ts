import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fetchGcd } from "../../pipeline/sources/gcd/fetch.ts";
const csrf =
  '<input type="hidden" name="csrfmiddlewaretoken" value="testCsrf123">';
describe("GCD bulk fetch access controls and cache", () => {
  it("uses normal same-origin login and one SQLite download, then verified cache without credentials", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gcd-fetch-"));
    const calls: { url: string; init: RequestInit }[] = [];
    const responses = [
      new Response(csrf, {
        headers: { "Set-Cookie": "csrftoken=testCsrf123; Path=/; Secure" },
      }),
      new Response(null, {
        status: 302,
        headers: {
          Location: "/downloads/",
          "Set-Cookie": "sessionid=testSession; Path=/; Secure",
        },
      }),
      new Response(`${csrf}<input name="sqlite">`),
      new Response("synthetic-zip-test-bytes", {
        headers: { "Content-Type": "application/zip" },
      }),
    ];
    const fetcher = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), init: init! });
        return responses.shift()!;
      },
    );
    const delay = vi.fn(async () => {});
    try {
      const result = await fetchGcd({
        cacheDir: dir,
        username: "fixture-user",
        password: "fixture-password",
        fetcher,
        delay,
        now: () => "2026-11-06T00:00:00Z",
      });
      expect(result.bytes).toBe(24);
      expect(calls).toHaveLength(4);
      expect(
        calls.filter((c) => String(c.init.body).includes("sqlite=")),
      ).toHaveLength(1);
      expect(new Headers(calls[3]!.init.headers).get("Cookie")).toBe(
        "csrftoken=testCsrf123; sessionid=testSession",
      );
      expect(delay).toHaveBeenCalledTimes(3);
      expect(String(calls[1]!.init.body)).toContain(
        "csrfmiddlewaretoken=testCsrf123",
      );
      expect(await readFile(join(dir, "current.json"), "utf8")).not.toMatch(
        /fixture-user|fixture-password|testSession/,
      );
      const cached = await fetchGcd({ cacheDir: dir, fetcher });
      expect(cached).toEqual(result);
      expect(calls).toHaveLength(4);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("stops at challenge/403/429 without posting credentials or retrying", async () => {
    for (const status of [403, 429]) {
      const dir = await mkdtemp(join(tmpdir(), "gcd-blocked-"));
      const fetcher = vi.fn(
        async () => new Response("access denied", { status }),
      );
      try {
        await expect(
          fetchGcd({
            cacheDir: dir,
            username: "fixture",
            password: "secret",
            fetcher,
          }),
        ).rejects.toThrow("stopped without retries");
        expect(fetcher).toHaveBeenCalledTimes(1);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
  it("requires secrets only for an uncached fetch and never falls back to another dump format", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gcd-no-secrets-"));
    const fetcher = vi.fn();
    try {
      await expect(fetchGcd({ cacheDir: dir, fetcher })).rejects.toThrow(
        "GCD_USERNAME and GCD_PASSWORD",
      );
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
