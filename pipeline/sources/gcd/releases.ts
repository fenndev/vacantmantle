import { createHash } from "node:crypto";
import { mkdir, readFile, stat, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileHash, USER_AGENT, type Snapshot } from "./fetch.ts";
import { proxyFetch, curlFile } from "./http.ts";
export interface ReleaseDump extends Snapshot {
  releaseTag: string;
  dumpDate: string;
  url: string;
}
interface Release {
  tag_name: string;
  draft: boolean;
  assets: { name: string; url: string; size: number; digest?: string | null }[];
}
export function dumpDate(name: string): string | null {
  const m = /gcd-dump-(\d{4}-\d{2}-\d{2})\.(?:zip|sqlite)$/.exec(name);
  if (!m) return null;
  const time = Date.parse(m[1]! + "T00:00:00Z");
  if (
    !Number.isFinite(time) ||
    new Date(time).toISOString().slice(0, 10) !== m[1]
  )
    return null;
  return m[1]!;
}
/** Includes prereleases, not just /releases/latest (which omits them). */
export async function releaseDump(opts: {
  cacheDir: string;
  token?: string;
  fetcher?: typeof fetch;
  download?: (url: string, path: string, headers: Headers) => Promise<void>;
  sleep?: () => Promise<void>;
}): Promise<ReleaseDump | null> {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "User-Agent": USER_AGENT,
  });
  if (opts.token) headers.set("Authorization", "Bearer " + opts.token);
  const fetcher = opts.fetcher ?? proxyFetch,
    releases: Release[] = [];
  for (let page = 1; ; page++) {
    if (page > 1)
      await (opts.sleep ?? (() => new Promise((r) => setTimeout(r, 1000))))();
    await mkdir(opts.cacheDir, { recursive: true });
    const listCache = join(
      opts.cacheDir,
      `release-list-${new Date().toISOString().slice(0, 10)}-${page}.json`,
    );
    let rows: unknown;
    try {
      const saved = JSON.parse(await readFile(listCache, "utf8"));
      if (
        saved.sha256 !== createHash("sha256").update(saved.body).digest("hex")
      )
        throw new Error("Release listing cache checksum mismatch");
      rows = JSON.parse(saved.body);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      const r = await fetcher(
        `https://api.github.com/repos/fenndev/vacantmantle/releases?per_page=100&page=${page}`,
        { headers, redirect: "manual" },
      );
      if (!r.ok || r.headers.has("cf-mitigated"))
        throw new Error(
          `GitHub release listing refused (${r.status}); stopped`,
        );
      const body = await r.text();
      rows = JSON.parse(body);
      await writeFile(
        listCache,
        JSON.stringify({
          body,
          sha256: createHash("sha256").update(body).digest("hex"),
          retrievedAt: new Date().toISOString(),
        }),
      );
    }
    if (!Array.isArray(rows)) throw new Error("Invalid GitHub release listing");
    releases.push(...(rows as Release[]));
    if (rows.length < 100) break;
  }
  const choices = releases
    .filter((r) => !r.draft)
    .flatMap((r) =>
      r.assets.map((a) => ({ a, tag: r.tag_name, date: dumpDate(a.name) })),
    )
    .filter((x) => x.date && x.tag === `gcd-dump-${x.date}`)
    .sort(
      (a, b) =>
        b.date!.localeCompare(a.date!) || a.a.name.localeCompare(b.a.name),
    );
  const chosen = choices[0];
  if (!chosen) return null;
  const { a, tag, date } = chosen;
  if (
    !Number.isSafeInteger(a.size) ||
    a.size <= 0 ||
    !/^https:\/\/api\.github\.com\/repos\/fenndev\/vacantmantle\/releases\/assets\/\d+$/.test(
      a.url,
    )
  )
    throw new Error("Invalid GCD release asset metadata");
  await mkdir(opts.cacheDir, { recursive: true });
  const path = join(opts.cacheDir, a.name),
    meta = path + ".json";
  try {
    const saved = JSON.parse(await readFile(meta, "utf8")) as ReleaseDump;
    if (
      saved.releaseTag !== tag ||
      saved.dumpDate !== date ||
      saved.url !== a.url ||
      saved.bytes !== a.size ||
      (await stat(path)).size !== saved.bytes ||
      (await fileHash(path)) !== saved.sha256 ||
      (a.digest && a.digest !== "sha256:" + saved.sha256)
    )
      throw new Error("GCD release cache mismatch; inspect manually");
    return { ...saved, path };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (!opts.token)
    throw new Error(
      "A matching GCD release exists; GITHUB_TOKEN is required to download it (no direct fallback)",
    );
  const download =
    opts.download ??
    (async (url: string, file: string, h: Headers) => {
      // Follow GitHub's ordinary signed asset redirect with credentials removed.
      for (let i = 0; i < 5; i++) {
        await (opts.sleep ?? (() => new Promise((r) => setTimeout(r, 1000))))();
        const response = await curlFile(url, file, h);
        if (response.status === 200) return;
        const location = response.headers.get("Location");
        if (
          ![301, 302, 303, 307, 308].includes(response.status) ||
          !location ||
          response.headers.has("cf-mitigated")
        )
          throw new Error(
            `GitHub asset request refused (${response.status}); no retry`,
          );
        const next = new URL(location, url);
        if (
          next.protocol !== "https:" ||
          next.username ||
          next.password ||
          next.port ||
          ![
            "api.github.com",
            "release-assets.githubusercontent.com",
            "objects.githubusercontent.com",
          ].includes(next.hostname)
        )
          throw new Error("Unexpected GitHub asset redirect");
        if (next.origin !== new URL(url).origin) h.delete("Authorization");
        url = next.href;
      }
      throw new Error("Too many GitHub asset redirects");
    });
  const part = path + ".part";
  try {
    const h = new Headers(headers);
    h.set("Accept", "application/octet-stream");
    await download(a.url, part, h);
    const bytes = (await stat(part)).size,
      sha256 = await fileHash(part);
    if (bytes !== a.size || (a.digest && a.digest !== "sha256:" + sha256))
      throw new Error("GCD release asset size/digest mismatch");
    await rename(part, path);
    const snapshot = {
      path,
      bytes,
      sha256,
      retrievedAt: new Date().toISOString(),
      url: a.url,
      releaseTag: tag,
      dumpDate: date!,
    };
    await writeFile(meta, JSON.stringify(snapshot, null, 2) + "\n");
    return snapshot;
  } catch (e) {
    await rm(part, { force: true });
    throw e;
  }
}
export interface SelectedDump extends Snapshot {
  method: "local" | "github-release" | "direct";
  releaseTag: string | null;
  dumpDate: string | null;
  url: string | null;
}
export async function selectDump(options: {
  cacheDir: string;
  localPath?: string;
  retrievedAt?: string;
  dumpDate?: string;
  token?: string;
  release?: () => Promise<ReleaseDump | null>;
  direct?: () => Promise<Snapshot>;
}): Promise<SelectedDump> {
  if (options.localPath) {
    if (
      !options.retrievedAt ||
      !Number.isFinite(Date.parse(options.retrievedAt))
    )
      throw new Error(
        "Local dumps require a valid original --retrieved-at timestamp",
      );
    const date = options.dumpDate
      ? dumpDate(`gcd-dump-${options.dumpDate}.sqlite`)
      : dumpDate(options.localPath);
    if (options.dumpDate && !date)
      throw new Error("Invalid --dump-date (YYYY-MM-DD)");
    return {
      path: options.localPath,
      bytes: (await stat(options.localPath)).size,
      sha256: await fileHash(options.localPath),
      retrievedAt: options.retrievedAt,
      method: "local",
      releaseTag: null,
      dumpDate: date,
      url: null,
    };
  }
  const release = await (
    options.release ??
    (() =>
      releaseDump({
        cacheDir: options.cacheDir,
        ...(options.token ? { token: options.token } : {}),
      }))
  )();
  if (release) return { ...release, method: "github-release" };
  if (!options.direct)
    throw new Error("No GCD release asset and no direct fetch configured");
  return {
    ...(await options.direct()),
    method: "direct",
    releaseTag: null,
    dumpDate: null,
    url: "https://www.comics.org/downloads/",
  };
}
