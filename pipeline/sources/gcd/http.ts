/** curl deliberately inherits the managed HTTPS proxy and CA configuration. */
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { USER_AGENT } from "./fetch.ts";
const quoted = (s: string) =>
  '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
export async function curlFile(
  url: string,
  output: string,
  headers: Headers,
  maxBytes?: number,
): Promise<{ status: number; headers: Headers }> {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    /[\r\n]/.test(url)
  )
    throw new Error("Only credential-free HTTPS URLs supported");
  const dir = await mkdtemp(join(tmpdir(), "vm-gcd-http-"));
  try {
    const config = [
      "silent",
      "show-error",
      'proto = "=https"',
      `max-time = ${maxBytes ? 45 : 1800}`,
      `url = ${quoted(url)}`,
      `output = ${quoted(output)}`,
      `dump-header = ${quoted(join(dir, "headers"))}`,
      ...(maxBytes ? [`max-filesize = ${maxBytes}`] : []),
      ...[...headers].map(([k, v]) => {
        if (/[\r\n]/.test(k + v)) throw new Error("Invalid HTTP header");
        return `header = ${quoted(k + ": " + v)}`;
      }),
    ].join("\n");
    // Secrets travel over stdin, never argv, logs, persisted config or error text.
    const result = spawnSync("curl", ["--config", "-"], {
      input: config,
      stdio: ["pipe", "ignore", "pipe"],
      timeout: maxBytes ? 55000 : 1810000,
    });
    if (result.error || result.status !== 0)
      throw new Error("HTTPS request failed; no automatic retry");
    const blocks = (await readFile(join(dir, "headers"), "utf8"))
      .split(/\r?\n\r?\n/)
      .filter((s) => /^HTTP\//.test(s));
    const final = blocks.at(-1);
    if (!final) throw new Error("Missing HTTP status");
    const rows = final.split(/\r?\n/),
      status = Number(rows.shift()?.split(" ")[1]);
    const responseHeaders = new Headers();
    for (const row of rows) {
      const i = row.indexOf(":");
      if (i > 0)
        responseHeaders.append(row.slice(0, i), row.slice(i + 1).trim());
    }
    return { status, headers: responseHeaders };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
export const proxyFetch: typeof fetch = async (input, init = {}) => {
  if (init.method && init.method !== "GET")
    throw new Error("GCD research transport supports GET only");
  const dir = await mkdtemp(join(tmpdir(), "vm-gcd-response-"));
  try {
    const path = join(dir, "body"),
      headers = new Headers(init.headers);
    if (!headers.has("User-Agent")) headers.set("User-Agent", USER_AGENT);
    const result = await curlFile(
      String(input),
      path,
      headers,
      20 * 1024 * 1024,
    );
    return new Response(await readFile(path), result);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
