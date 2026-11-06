import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { join } from "node:path";

export const GCD_ORIGIN = "https://www.comics.org";
export const USER_AGENT =
  "VacantMantleResearch/1.0 (+https://github.com/fenndev/vacantmantle; GCD bulk import)";
export interface Snapshot {
  path: string;
  retrievedAt: string;
  sha256: string;
  bytes: number;
}
export async function fileHash(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}
function csrf(html: string): string {
  const input = html.match(
    /<input\b[^>]*\bname=["']csrfmiddlewaretoken["'][^>]*>/i,
  )?.[0];
  const value = input?.match(/\bvalue=["']([^"']+)["']/i)?.[1];
  if (!value || !/^[A-Za-z0-9]+$/.test(value))
    throw new Error(
      "GCD form changed or access was blocked: missing CSRF token",
    );
  return value;
}
function blocked(response: Response): void {
  if (
    [401, 403, 429].includes(response.status) ||
    response.headers.has("cf-mitigated")
  )
    throw new Error(
      `GCD access refused (${response.status}); stopped without retries or challenge bypass`,
    );
  if (!response.ok && ![301, 302, 303, 307, 308].includes(response.status))
    throw new Error(
      `GCD request failed (${response.status}); no automatic retry`,
    );
}
/** Ordinary Django login only. Cookies stay in memory, same origin, csrf/session only. */
export async function fetchGcd(opts: {
  cacheDir: string;
  username?: string | undefined;
  password?: string | undefined;
  fetcher?: typeof fetch;
  now?: () => string;
  delay?: () => Promise<void>;
}): Promise<Snapshot> {
  await mkdir(opts.cacheDir, { recursive: true });
  const path = join(opts.cacheDir, "current.zip");
  const metadataPath = join(opts.cacheDir, "current.json");
  try {
    const cached = JSON.parse(await readFile(metadataPath, "utf8")) as Omit<
      Snapshot,
      "path"
    >;
    if (
      (await stat(path)).size !== cached.bytes ||
      (await fileHash(path)) !== cached.sha256
    )
      throw new Error(
        "Cached GCD checksum mismatch; remove the corrupt cache explicitly before downloading again",
      );
    return { ...cached, path };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (!opts.username || !opts.password)
    throw new Error(
      "GCD_USERNAME and GCD_PASSWORD are required for an uncached download; credentials are never logged",
    );
  const fetcher = opts.fetcher ?? fetch;
  const jar = new Map<string, string>();
  let requests = 0;
  const delay =
    opts.delay ??
    (() => new Promise<void>((resolve) => setTimeout(resolve, 1000)));
  async function request(
    url: string,
    init: RequestInit = {},
    timeoutMs = 120000,
  ): Promise<Response> {
    const target = new URL(url, GCD_ORIGIN);
    if (target.origin !== GCD_ORIGIN)
      throw new Error(
        "Refusing to send GCD credentials or cookies to a different origin",
      );
    if (requests++) await delay();
    const headers = new Headers(init.headers);
    headers.set("User-Agent", USER_AGENT);
    headers.set("Referer", `${GCD_ORIGIN}/downloads/`);
    if (jar.size)
      headers.set("Cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
    const response = await fetcher(target, {
      ...init,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    blocked(response);
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0]!.split("=");
      const name = pair.shift()!;
      if (["csrftoken", "sessionid"].includes(name))
        jar.set(name, pair.join("="));
    }
    return response;
  }
  const loginUrl = `${GCD_ORIGIN}/accounts/login/?next=/downloads/`;
  const login = await request(loginUrl);
  const loginHtml = await login.text();
  const form = new URLSearchParams({
    username: opts.username,
    password: opts.password,
    csrfmiddlewaretoken: csrf(loginHtml),
    next: "/downloads/",
  });
  const signed = await request(loginUrl, { method: "POST", body: form });
  if (![302, 303].includes(signed.status) || !jar.has("sessionid"))
    throw new Error(
      "GCD login did not establish a session; credentials, MFA or login form need review (no retries)",
    );
  const destination = new URL(
    signed.headers.get("Location") ?? "/downloads/",
    GCD_ORIGIN,
  );
  if (
    destination.origin !== GCD_ORIGIN ||
    !destination.pathname.startsWith("/downloads")
  )
    throw new Error("Unexpected GCD login destination; stopped");
  const page = await request(destination.href);
  const html = await page.text();
  if (!/name=["']sqlite["']/i.test(html))
    throw new Error(
      "GCD SQLite download is not offered by the current form; stopped without requesting another format",
    );
  // The owner requested this CC BY-SA data import; licence acceptance is explicit.
  const data = new URLSearchParams({
    csrfmiddlewaretoken: csrf(html),
    accept_license: "on",
    usage:
      "Vacant Mantle character research database; GCD credited under CC BY-SA 4.0",
    sqlite: "Download SQLite Dump",
  });
  const dump = await request(
    `${GCD_ORIGIN}/downloads/`,
    {
      method: "POST",
      body: data,
    },
    1800000,
  );
  if (
    !dump.ok ||
    !/application\/(?:zip|octet-stream)/i.test(
      dump.headers.get("Content-Type") ?? "",
    ) ||
    !dump.body
  )
    throw new Error(
      "GCD did not return a ZIP dump; stopped after one download attempt",
    );
  const partial = `${path}.part`;
  try {
    await pipeline(
      Readable.fromWeb(dump.body as never),
      createWriteStream(partial, { flags: "wx", mode: 0o600 }),
    );
    const bytes = (await stat(partial)).size;
    const sha256 = await fileHash(partial);
    const retrievedAt = (opts.now ?? (() => new Date().toISOString()))();
    await rename(partial, path);
    await writeFile(
      metadataPath,
      JSON.stringify({ retrievedAt, sha256, bytes }, null, 2) + "\n",
      { mode: 0o600 },
    );
    return { path, retrievedAt, sha256, bytes };
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  } finally {
    jar.clear();
  }
}
