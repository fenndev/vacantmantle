import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  publicFetcher,
  robotsPolicy,
  USER_AGENT,
} from "../../pipeline/sources/renewals/fetch.ts";
const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0))
    await rm(dir, { recursive: true, force: true });
});
async function dir() {
  const p = await mkdtemp(join(tmpdir(), "renewals-test-"));
  dirs.push(p);
  return p;
}
describe("public renewal fetching", () => {
  it("honors robots paths, wildcard specificity, and the site's longer crawl delay", () => {
    const robots =
      "User-agent: *\nDisallow: /private/\nAllow: /private/open\nCrawl-delay: 7";
    expect(robotsPolicy(robots, "/private/record")).toEqual({
      allowed: false,
      delayMs: 7000,
    });
    expect(robotsPolicy(robots, "/private/open").allowed).toBe(true);
    expect(() =>
      robotsPolicy("<!doctype html><title>App</title>", "/records"),
    ).toThrow("no access policy");
  });
  it("caches a checksum snapshot, identifies itself, and spaces same-host requests", async () => {
    const calls: { url: string; agent: string }[] = [];
    const waits: number[] = [];
    let clock = 0;
    const fetch = publicFetcher({
      cacheDir: await dir(),
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
      transport: async (url, agent) => {
        calls.push({ url, agent });
        return {
          status: 200,
          contentType: "text/plain",
          text: url.endsWith("robots.txt")
            ? "User-agent: *\nAllow: /\nCrawl-delay: 7"
            : "fixture source",
        };
      },
    });
    const a = await fetch("https://onlinebooks.library.upenn.edu/cce/test.txt");
    const b = await fetch(a.url);
    expect(a).toEqual(b);
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.agent === USER_AGENT)).toBe(true);
    expect(waits).toEqual([7000]);
  });
  it("stops on robots denial and never calls a blocked source or unapproved host", async () => {
    const calls: string[] = [];
    const fetch = publicFetcher({
      cacheDir: await dir(),
      transport: async (url) => {
        calls.push(url);
        return {
          status: 200,
          text: "User-agent: *\nDisallow: /",
          contentType: "text/plain",
        };
      },
    });
    await expect(fetch("https://www.gutenberg.org/private")).rejects.toThrow(
      "robots.txt disallows",
    );
    expect(calls).toHaveLength(1);
    await expect(fetch("https://example.invalid/records")).rejects.toThrow(
      "approved public HTTPS",
    );
    expect(calls).toHaveLength(1);
  });
  it("does not retry HTTP challenges/denials", async () => {
    let calls = 0;
    const fetch = publicFetcher({
      cacheDir: await dir(),
      transport: async () => {
        calls++;
        return { status: 403, text: "Denied", contentType: "text/html" };
      },
    });
    await expect(fetch("https://www.gutenberg.org/robots.txt")).rejects.toThrow(
      "HTTP 403",
    );
    expect(calls).toBe(1);
  });
});
