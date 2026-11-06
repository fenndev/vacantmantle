import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const UA =
  "VacantMantleResearch/1.0 (+https://github.com/fenndev/vacantmantle; CCE public-record research)";
export const sha = (b: Uint8Array | string) =>
  createHash("sha256").update(b).digest("hex");
export interface Snapshot {
  url: string;
  sha256: string;
  bytes: number;
  retrievedAt: string;
  path: string;
}
export function archiveFetcher(
  cacheDir: string,
  options: { offline?: boolean; delayMs?: number } = {},
) {
  let last = 0;
  return async (url: string): Promise<Snapshot> => {
    const u = new URL(url);
    if (
      u.protocol !== "https:" ||
      !/(^|\.)archive\.org$/.test(u.hostname) ||
      u.username ||
      u.password ||
      u.port
    )
      throw new Error("Only public IA HTTPS endpoints supported");
    await mkdir(cacheDir, { recursive: true });
    const key = sha(url),
      path = join(cacheDir, key + ".bin"),
      meta = join(cacheDir, key + ".json");
    try {
      const m = JSON.parse(await readFile(meta, "utf8")) as Snapshot;
      const b = await readFile(path);
      if (m.url !== url || m.bytes !== b.length || m.sha256 !== sha(b))
        throw new Error("IA cache checksum mismatch");
      return { ...m, path };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (options.offline) throw new Error(`Offline cache miss: ${url}`);
    await new Promise((r) =>
      setTimeout(
        r,
        Math.max(
          0,
          Math.max(1000, options.delayMs ?? 1000) - (Date.now() - last),
        ),
      ),
    );
    last = Date.now();
    const temp = await mkdtemp(join(tmpdir(), "vm-cce-"));
    try {
      const status = execFileSync(
        "curl",
        [
          "--silent",
          "--show-error",
          "--location",
          "--max-redirs",
          "5",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "--max-time",
          "120",
          "--user-agent",
          UA,
          "--dump-header",
          join(temp, "headers"),
          "--output",
          join(temp, "body"),
          "--write-out",
          "%{http_code}",
          url,
        ],
        { encoding: "utf8" },
      );
      const headers = await readFile(join(temp, "headers"), "utf8");
      if (Number(status) !== 200 || /cf-mitigated:\s*challenge/i.test(headers))
        throw new Error(`IA request refused (${status}); no retry or bypass`);
      const body = await readFile(join(temp, "body"));
      if (
        /<title>[^<]*(?:just a moment|access denied|captcha)/i.test(
          body.subarray(0, 2000).toString(),
        )
      )
        throw new Error("IA challenge; stopped");
      const result = {
        url,
        sha256: sha(body),
        bytes: body.length,
        retrievedAt: new Date().toISOString(),
        path,
      };
      await writeFile(path, body);
      await writeFile(meta, JSON.stringify(result, null, 2) + "\n");
      return result;
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  };
}
