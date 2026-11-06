import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, open, rm, rename } from "node:fs/promises";
import { join } from "node:path";
import { GCD_ORIGIN, USER_AGENT } from "./fetch.ts";
import { proxyFetch } from "./http.ts";
export interface ApiSnapshot<T> {
  url: string;
  retrievedAt: string;
  sha256: string;
  data: T;
}
export interface ApiPage<T> {
  count: number;
  next: string | null;
  results: T[];
}
export class GcdApi {
  private used = 0;
  private stopped = false;
  readonly budget: number;
  private options: {
    cacheDir: string;
    budget?: number;
    username?: string;
    password?: string;
    fetcher?: typeof fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  };
  constructor(options: {
    cacheDir: string;
    budget?: number;
    username?: string;
    password?: string;
    fetcher?: typeof fetch;
    now?: () => number;
    sleep?: (ms: number) => Promise<void>;
  }) {
    this.options = options;
    this.budget = options.budget ?? 1500;
    if (!Number.isInteger(this.budget) || this.budget < 0 || this.budget > 1500)
      throw new Error("API run budget must be 0–1500");
  }
  get requestsUsed() {
    return this.used;
  }
  async get<T>(path: string): Promise<ApiSnapshot<T>> {
    if (this.stopped)
      throw new Error("GCD API run aborted; no further requests");
    const url = new URL(path, GCD_ORIGIN);
    if (
      url.origin !== GCD_ORIGIN ||
      !url.pathname.startsWith("/api/") ||
      url.username ||
      url.password ||
      url.hash
    )
      throw new Error("Refusing non-GCD API URL");
    const now = this.options.now ?? Date.now,
      day = new Date(now()).toISOString().slice(0, 10);
    const dir = join(this.options.cacheDir, day);
    await mkdir(dir, { recursive: true });
    const key = createHash("sha256").update(url.href).digest("hex"),
      cache = join(dir, key + ".json");
    try {
      const saved = JSON.parse(
        await readFile(cache, "utf8"),
      ) as ApiSnapshot<T> & { body: string };
      if (
        saved.url !== url.href ||
        saved.sha256 !== createHash("sha256").update(saved.body).digest("hex")
      )
        throw new Error("GCD API cache checksum mismatch");
      return {
        url: saved.url,
        retrievedAt: saved.retrievedAt,
        sha256: saved.sha256,
        data: JSON.parse(saved.body) as T,
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    if (this.used >= this.budget)
      throw new Error("GCD API run request budget exhausted");
    const username = this.options.username ?? process.env.GCD_USERNAME,
      password = this.options.password ?? process.env.GCD_PASSWORD;
    if (Boolean(username) !== Boolean(password))
      throw new Error(
        "Provide both GCD Basic auth values or neither for managed proxy auth",
      );
    const headers = new Headers({
      "User-Agent": USER_AGENT.replace("bulk import", "budgeted API research"),
      Accept: "application/json",
    });
    if (username && password)
      headers.set(
        "Authorization",
        "Basic " + Buffer.from(username + ":" + password).toString("base64"),
      );
    // Serialize daily accounting across processes sharing this cache. Fail closed
    // on a stale lock; never spend an uncounted request or retry automatically.
    const lock = join(dir, "budget.lock"),
      ledger = join(dir, "budget.json");
    const handle = await open(lock, "wx", 0o600);
    try {
      let state = { requests: 0, last: 0 };
      try {
        state = JSON.parse(await readFile(ledger, "utf8"));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      }
      if (
        !Number.isInteger(state.requests) ||
        state.requests < 0 ||
        !Number.isFinite(state.last)
      )
        throw new Error("Invalid API daily ledger");
      if (state.requests >= 1900)
        throw new Error("GCD API daily safety budget exhausted (1900)");
      const delay = Math.max(0, 3050 - (now() - state.last));
      if (delay)
        await (
          this.options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
        )(delay);
      await writeFile(
        ledger,
        JSON.stringify({ requests: state.requests + 1, last: now() }),
      );
      this.used++;
    } finally {
      await handle.close();
      await rm(lock);
    }
    let response: Response;
    try {
      response = await (this.options.fetcher ?? proxyFetch)(url, {
        headers,
        redirect: "manual",
      });
    } catch {
      this.stopped = true;
      throw new Error("GCD API transport failed; stopped without retry");
    }
    if (response.status === 429) {
      this.stopped = true;
      const retry = response.headers.get("Retry-After");
      throw new Error(
        `GCD API 429: aborted; Retry-After ${retry && /^(?:\d+|[\w,: -]+GMT)$/.test(retry) ? retry : "not supplied"}`,
      );
    }
    if (!response.ok || response.headers.has("cf-mitigated")) {
      this.stopped = true;
      throw new Error(
        `GCD API access refused (${response.status}); no retry or bypass`,
      );
    }
    const body = await response.text();
    let data: T;
    try {
      data = JSON.parse(body) as T;
    } catch {
      this.stopped = true;
      throw new Error("GCD API did not return JSON; stopped without bypass");
    }
    const snapshot = {
      url: url.href,
      retrievedAt: new Date(now()).toISOString(),
      sha256: createHash("sha256").update(body).digest("hex"),
      data,
    };
    const temp = cache + ".part";
    await writeFile(temp, JSON.stringify({ ...snapshot, body }), {
      mode: 0o600,
    });
    await rename(temp, cache);
    return snapshot;
  }
  async queueReview(
    snapshot: ApiSnapshot<unknown>,
    reason: string,
  ): Promise<void> {
    const dir = join(this.options.cacheDir, "review");
    await mkdir(dir, { recursive: true });
    const key = createHash("sha256")
      .update(snapshot.url + snapshot.retrievedAt)
      .digest("hex");
    await writeFile(
      join(dir, key + ".json"),
      JSON.stringify({ reason, snapshot }, null, 2) + "\n",
      { mode: 0o600 },
    );
  }
  async *pages<T>(
    path: string,
  ): AsyncGenerator<
    ApiSnapshot<{ count: number; next: string | null; results: T[] }>
  > {
    let next: string | null = path;
    const seen = new Set<string>();
    while (next) {
      const key = new URL(next, GCD_ORIGIN).href;
      if (seen.has(key)) throw new Error("GCD pagination cycle");
      seen.add(key);
      const snapshot: ApiSnapshot<ApiPage<T>> =
        await this.get<ApiPage<T>>(next);
      const data: ApiPage<T> = snapshot.data;
      if (
        !data ||
        !Number.isInteger(data.count) ||
        data.count < 0 ||
        !Array.isArray(data.results) ||
        (data.next !== null && typeof data.next !== "string")
      ) {
        await this.queueReview(snapshot, "Unsupported GCD pagination shape");
        throw new Error("Unsupported GCD pagination shape; queued for review");
      }
      yield snapshot;
      next = data.next;
    }
  }
}
