/** Public-only, cached fetches. curl preserves the environment's proxy/CA setup. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const USER_AGENT =
  "VacantMantleResearch/1.0 (+https://github.com/fenndev/vacantmantle)";
const HOSTS = new Set([
  "onlinebooks.library.upenn.edu",
  "www.gutenberg.org",
  "www.copyright.gov",
  "publicrecords.copyright.gov",
]);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export interface FetchResponse {
  status: number;
  text: string;
  contentType: string;
}
export type Transport = (
  url: string,
  userAgent: string,
) => Promise<FetchResponse>;
async function transport(
  url: string,
  userAgent: string,
): Promise<FetchResponse> {
  const dir = await mkdtemp(join(tmpdir(), "vacantmantle-renewals-"));
  try {
    const status = execFileSync(
      "curl",
      [
        "--silent",
        "--show-error",
        "--max-time",
        "45",
        "--proto",
        "=https",
        "--max-redirs",
        "0",
        "--user-agent",
        userAgent,
        "--dump-header",
        join(dir, "headers"),
        "--output",
        join(dir, "body"),
        "--write-out",
        "%{http_code}",
        url,
      ],
      { encoding: "utf8", maxBuffer: 1024 * 1024 },
    );
    const headers = await readFile(join(dir, "headers"), "utf8");
    return {
      status: Number(status),
      text: await readFile(join(dir, "body"), "utf8"),
      contentType:
        [...headers.matchAll(/^content-type:\s*(.+)$/gim)]
          .at(-1)?.[1]
          ?.trim() ?? "",
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
interface RobotsRule {
  allow: boolean;
  path: string;
}
export function robotsPolicy(
  text: string,
  path: string,
): { allowed: boolean; delayMs: number } {
  if (/<(?:!doctype|html)/i.test(text))
    throw new Error("robots.txt returned HTML; no access policy established");
  const groups: { agents: string[]; rules: RobotsRule[]; delay: number }[] = [];
  let group = { agents: [] as string[], rules: [] as RobotsRule[], delay: 0 };
  let rulesStarted = false;
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase(),
      value = m[2]!.trim();
    if (key === "user-agent") {
      if (rulesStarted) {
        groups.push(group);
        group = { agents: [], rules: [], delay: 0 };
        rulesStarted = false;
      }
      group.agents.push(value.toLowerCase());
    } else if (group.agents.length) {
      rulesStarted = true;
      if ((key === "allow" || key === "disallow") && value)
        group.rules.push({ allow: key === "allow", path: value });
      if (key === "crawl-delay" && /^\d+(?:\.\d+)?$/.test(value))
        group.delay = Number(value) * 1000;
    }
  }
  groups.push(group);
  const specific = groups.filter((g) =>
    g.agents.some((a) => a !== "*" && "vacantmantleresearch".startsWith(a)),
  );
  const chosen = specific.length
    ? specific
    : groups.filter((g) => g.agents.includes("*"));
  const matches = chosen
    .flatMap((g) => g.rules)
    .filter((r) =>
      new RegExp(
        "^" +
          r.path
            .split("*")
            .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
            .join(".*")
            .replace(/\\\$$/, "$"),
      ).test(path),
    );
  matches.sort(
    (a, b) =>
      b.path.length - a.path.length || Number(b.allow) - Number(a.allow),
  );
  return {
    allowed: matches[0]?.allow ?? true,
    delayMs: Math.max(5000, ...chosen.map((g) => g.delay)),
  };
}
export interface CachedText {
  url: string;
  text: string;
  sha256: string;
  retrievedAt: string;
}
export function publicFetcher(options: {
  cacheDir: string;
  transport?: Transport;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}) {
  const request = options.transport ?? transport;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const last = new Map<string, number>();
  const delays = new Map<string, number>();
  async function network(url: URL): Promise<FetchResponse> {
    const delay = delays.get(url.origin) ?? 5000;
    if (last.has(url.origin))
      await sleep(Math.max(0, delay - (now() - last.get(url.origin)!)));
    last.set(url.origin, now());
    const response = await request(url.href, USER_AGENT);
    if (response.status !== 200)
      throw new Error(
        `Source refused/unavailable (HTTP ${response.status}): ${url.href}. No retries or access-control workarounds.`,
      );
    if (
      /<title>[^<]*(?:access denied|just a moment|captcha|forbidden)/i.test(
        response.text,
      )
    )
      throw new Error("Source challenge detected; stop without bypass");
    return response;
  }
  return async (input: string): Promise<CachedText> => {
    const url = new URL(input);
    if (
      url.protocol !== "https:" ||
      !HOSTS.has(url.hostname) ||
      url.username ||
      url.password ||
      url.port
    )
      throw new Error(
        "Only approved public HTTPS source hosts without credentials are supported",
      );
    await mkdir(options.cacheDir, { recursive: true });
    const key = digest(url.href);
    try {
      const metadata = JSON.parse(
        await readFile(join(options.cacheDir, key + ".json"), "utf8"),
      ) as Omit<CachedText, "text">;
      const text = await readFile(join(options.cacheDir, key + ".txt"), "utf8");
      if (metadata.url !== url.href || digest(text) !== metadata.sha256)
        throw new Error("Cached source checksum mismatch");
      return { ...metadata, text };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const robots = await network(new URL("/robots.txt", url));
    const policy = robotsPolicy(robots.text, url.pathname + url.search);
    if (!policy.allowed)
      throw new Error(`robots.txt disallows ${url.href}; no request made`);
    delays.set(url.origin, policy.delayMs);
    const response = await network(url);
    const result = {
      url: url.href,
      text: response.text,
      sha256: digest(response.text),
      retrievedAt: new Date(now()).toISOString(),
    };
    await writeFile(join(options.cacheDir, key + ".txt"), result.text);
    await writeFile(
      join(options.cacheDir, key + ".json"),
      JSON.stringify(
        {
          url: result.url,
          sha256: result.sha256,
          retrievedAt: result.retrievedAt,
        },
        null,
        2,
      ) + "\n",
    );
    return result;
  };
}
