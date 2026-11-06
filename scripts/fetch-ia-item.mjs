#!/usr/bin/env node
/** Internet Archive originals ingest. Importing this module never runs the CLI. */
import { createHash } from "node:crypto";
import {
  readFile,
  writeFile,
  mkdir,
  rename,
  rm,
  lstat,
} from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, isAbsolute, relative, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";

const MEDIA = /\.(?:jpe?g|png|gif|webp|tiff?|bmp|jp2|jpx|avif|cbz|pdf)$/i;

export function validateIdentifier(identifier) {
  if (
    typeof identifier !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(identifier)
  )
    throw new Error("Invalid Internet Archive identifier");
  return identifier;
}

export function validateFileName(name) {
  if (
    typeof name !== "string" ||
    !name ||
    /[\\\x00-\x1f]/.test(name) ||
    isAbsolute(name) ||
    /^[A-Za-z]:/.test(name) ||
    name.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error(`Unsafe archive file name: ${JSON.stringify(name)}`);
  return name;
}

/**
 * Eligible originals only. Missing checksums/sizes are fatal, not silently skipped.
 * @returns {Array<{name: string, bytes: number, md5: string, width?: unknown, height?: unknown}>}
 */
export function selectOriginalFiles(payload) {
  if (!payload || !Array.isArray(payload.files))
    throw new Error("Metadata has no files array");
  const names = new Set();
  return payload.files
    .filter(
      (file) =>
        file.source === "original" &&
        typeof file.name === "string" &&
        MEDIA.test(file.name),
    )
    .map((file) => {
      const name = validateFileName(file.name);
      if (names.has(name)) throw new Error(`Duplicate archive file: ${name}`);
      names.add(name);
      const bytes = Number(file.size);
      if (
        !Number.isSafeInteger(bytes) ||
        bytes <= 0 ||
        !/^[a-f0-9]{32}$/i.test(file.md5 ?? "")
      )
        throw new Error(`Missing or invalid size/MD5: ${name}`);
      return {
        name,
        bytes,
        md5: file.md5.toLowerCase(),
        width: file.width,
        height: file.height,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
}

/** Read SOF dimensions from baseline/progressive and other JPEG frame headers. */
export function jpegDimensions(input) {
  const data = Buffer.from(input);
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset < data.length) {
    if (data[offset++] !== 0xff) return null;
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === undefined || marker === 0xda || marker === 0xd9) return null;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > data.length) return null;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) return null;
    if (
      [
        0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
        0xcf,
      ].includes(marker)
    ) {
      if (length < 8) return null;
      const height = data.readUInt16BE(offset + 3);
      const width = data.readUInt16BE(offset + 5);
      return width && height ? { width, height } : null;
    }
    offset += length;
  }
  return null;
}

const hash = (algorithm, bytes) =>
  createHash(algorithm).update(bytes).digest("hex");
const matches = (file, bytes) =>
  bytes.length === file.bytes && hash("md5", bytes) === file.md5;

export function manifestFile(file, bytes) {
  if (!matches(file, bytes))
    throw new Error(`Integrity mismatch: ${file.name}`);
  const measured = /\.jpe?g$/i.test(file.name) ? jpegDimensions(bytes) : null;
  const metadataDimensions =
    Number.isSafeInteger(Number(file.width)) &&
    Number(file.width) > 0 &&
    Number.isSafeInteger(Number(file.height)) &&
    Number(file.height) > 0
      ? { width: Number(file.width), height: Number(file.height) }
      : null;
  const dimensions = measured ?? metadataDimensions;
  return {
    name: file.name,
    bytes: bytes.length,
    md5: hash("md5", bytes),
    sha256: hash("sha256", bytes),
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
    dimensionsSource: measured ? "jpeg-header" : dimensions ? "metadata" : null,
  };
}

function metadataValue(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((v) => typeof v === "string"))
    return [...value];
  return null;
}

export function buildManifest(identifier, payload, files, retrievedAt) {
  validateIdentifier(identifier);
  if (payload.metadata?.identifier !== identifier)
    throw new Error("Metadata identifier does not match requested item");
  if (Number.isNaN(Date.parse(retrievedAt)))
    throw new Error("Invalid retrieval date");
  return {
    identifier,
    itemUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    title: metadataValue(payload.metadata.title),
    date: metadataValue(payload.metadata.date),
    creator: metadataValue(payload.metadata.creator),
    licenseurl: metadataValue(payload.metadata.licenseurl),
    retrievedAt,
    files: files.map((file) => ({ ...file })),
  };
}

/** Serial requests, including redirect hops, start at least 500ms apart. */
export function createRequester({
  fetchImpl = fetch,
  wait = (ms) => sleep(ms),
  clock = Date.now,
} = {}) {
  let lastStart = -Infinity;
  return async function request(initialUrl) {
    let url = new URL(initialUrl);
    let transientFailures = 0;
    for (let hop = 0; hop < 10; hop++) {
      if (
        url.protocol !== "https:" ||
        !(
          url.hostname === "archive.org" ||
          url.hostname.endsWith(".archive.org")
        )
      )
        throw new Error(`Refusing non-Archive HTTPS URL: ${url.origin}`);
      const remaining = 500 - (clock() - lastStart);
      if (remaining > 0) await wait(remaining);
      lastStart = clock();
      const response = await fetchImpl(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(60_000),
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!location) throw new Error(`Redirect without Location: ${url}`);
        url = new URL(location, url);
        continue;
      }
      if (
        [429, 500, 502, 503, 504].includes(response.status) &&
        transientFailures < 2
      ) {
        transientFailures++;
        await response.body?.cancel();
        await wait(1000 * transientFailures);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
      return response;
    }
    throw new Error("Too many Internet Archive redirects");
  };
}

/** Retry a checksum/size mismatch exactly once. Unverified bytes never reach disk. */
export async function downloadVerified(file, url, request) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await request(url);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (matches(file, bytes)) return bytes;
  }
  throw new Error(
    `Integrity mismatch after 2 attempts: ${file.name} (expected ${file.bytes} bytes, MD5 ${file.md5})`,
  );
}

// Reject symlinked output parents so ignored paths cannot redirect into public/.
async function ensureDirectory(root, directory) {
  let current = root;
  for (const part of relative(root, directory).split("/").filter(Boolean)) {
    current = join(current, part);
    try {
      await mkdir(current);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error(`Unsafe output directory: ${current}`);
  }
}

export async function ingest(identifier, outDir) {
  validateIdentifier(identifier);
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: dirname(fileURLToPath(import.meta.url)),
    encoding: "utf8",
  }).trim();
  const output = resolve(outDir);
  const rel = relative(root, output);
  if (!rel || rel.startsWith("..") || isAbsolute(rel))
    throw new Error(
      "Output must be inside the repository's ignored scan folder",
    );
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--", output], {
      cwd: root,
    });
  } catch {
    throw new Error(
      "Output is not git-ignored. Use .scans/<identifier>; never write scans into public/ or tracked folders.",
    );
  }
  await ensureDirectory(root, output);
  await rm(join(output, "MANIFEST.json"), { force: true });
  const request = createRequester();
  const payload = await (
    await request(
      `https://archive.org/metadata/${encodeURIComponent(identifier)}`,
    )
  ).json();
  const files = selectOriginalFiles(payload);
  if (!files.length)
    throw new Error(
      "No eligible original image/CBZ/PDF files in item metadata",
    );
  // Validate the item identity before downloading any files.
  buildManifest(identifier, payload, [], new Date().toISOString());
  const receipts = [];
  for (const file of files) {
    const target = join(output, file.name);
    await ensureDirectory(root, dirname(target));
    let bytes;
    try {
      if ((await lstat(target)).isSymbolicLink())
        throw new Error(`Refusing output symlink: ${target}`);
      const cached = await readFile(target);
      if (matches(file, cached)) bytes = cached;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (!bytes) {
      const encodedName = file.name
        .split("/")
        .map(encodeURIComponent)
        .join("/");
      bytes = await downloadVerified(
        file,
        `https://archive.org/download/${encodeURIComponent(identifier)}/${encodedName}`,
        request,
      );
      await rm(`${target}.part`, { force: true });
      await writeFile(`${target}.part`, bytes, { flag: "wx" });
      await rename(`${target}.part`, target);
    }
    receipts.push(manifestFile(file, bytes));
    console.log(`${receipts.length}/${files.length} verified: ${file.name}`);
  }
  const manifest = buildManifest(
    identifier,
    payload,
    receipts,
    new Date().toISOString(),
  );
  const temp = join(output, "MANIFEST.json.tmp");
  await rm(temp, { force: true });
  await writeFile(temp, JSON.stringify(manifest, null, 2) + "\n", {
    flag: "wx",
  });
  await rename(temp, join(output, "MANIFEST.json"));
  console.log(
    `Verified ${receipts.length} originals. Manifest: ${join(output, "MANIFEST.json")}`,
  );
  return manifest;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  // Node's supported proxy flag preserves session HTTP(S)_PROXY and CA trust.
  const proxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy;
  if (
    proxy &&
    process.env.NODE_USE_ENV_PROXY !== "1" &&
    !process.execArgv.includes("--use-env-proxy")
  ) {
    const child = spawnSync(
      process.execPath,
      ["--use-env-proxy", fileURLToPath(import.meta.url), ...args],
      { stdio: "inherit" },
    );
    if (child.error) console.error(child.error.message);
    process.exit(child.status ?? 1);
  }
  if (args.length !== 2) {
    console.error(
      "Usage: node scripts/fetch-ia-item.mjs <identifier> <outDir>\nExample: node scripts/fetch-ia-item.mjs 58_20230311 .scans/58_20230311",
    );
    process.exitCode = 1;
  } else {
    ingest(args[0], args[1]).catch((error) => {
      console.error(`Ingest failed: ${error.message}`);
      process.exitCode = 1;
    });
  }
}
