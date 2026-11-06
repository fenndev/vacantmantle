#!/usr/bin/env node
/**
 * Reproduce WP-19 display derivatives from checksum-verified WP-18 originals.
 * Requires ImageMagick 7 (`magick`). No downloads, cleanup, recoloring or upscale.
 * node scripts/make-derivatives.mjs --scans-dir /path/to/ignored/.scans
 * Commit only public/art outputs/provenance and src/content/assets records.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const recipes = [
  {
    id: "black-terror-cover",
    characterId: "black-terror",
    item: "58_20230311",
    sourceId: "ia-58-20230311",
    publication: "exciting-comics-9",
    publicationTitle: "Exciting Comics #9",
    file: "01.jpg",
    locator: "01.jpg, front cover",
    alt: "Exciting Comics #9 cover: the Black Terror and his costumed partner confront a gunman beside a bound woman.",
    creator: "Not established",
  },
  {
    id: "black-terror-panel",
    characterId: "black-terror",
    item: "58_20230311",
    sourceId: "ia-58-20230311",
    publication: "exciting-comics-9",
    publicationTitle: "Exciting Comics #9",
    file: "08.jpg",
    locator: "08.jpg, panel 1 (upper left)",
    crop: { x: 28, y: 30, width: 370, height: 532 },
    alt: "The Black Terror stands in a doorway in his black skull-and-crossbones costume and red-lined cape.",
    creator: "Not established",
  },
  {
    id: "stardust-cover",
    characterId: "stardust",
    item: "fantastic-01-63",
    sourceId: "ia-fantastic-01-63",
    publication: "fantastic-comics-1",
    publicationTitle: "Fantastic Comics #1",
    file: "Fantastic_01_00-fc   -paper.jpg",
    locator: "Fantastic_01_00-fc   -paper.jpg, front cover",
    alt: "Fantastic Comics #1 cover: Samson, named on the cover, bursts through a wall toward armed soldiers. This is not a portrait of Stardust.",
    creator: "Not established",
  },
  {
    id: "stardust-panel",
    characterId: "stardust",
    item: "fantastic-01-63",
    sourceId: "ia-fantastic-01-63",
    publication: "fantastic-comics-1",
    publicationTitle: "Fantastic Comics #1",
    file: "Fantastic_01_18.jpg",
    locator: "Fantastic_01_18.jpg, printed page 18, panel 4 (middle left)",
    crop: { x: 30, y: 427, width: 513, height: 360 },
    alt: "Stardust in a blue-gray suit and broad yellow belt stands over two frightened men after the light disappears.",
    creator: "Fletcher Hanks (printed byline on Fantastic_01_16.jpg)",
  },
];

/** Validate crop bounds and compute a downscale-only output, preserving ratio. */
export function planDerivative(width, height, crop) {
  if (![width, height].every((n) => Number.isInteger(n) && n > 0))
    throw new Error("Invalid source dimensions");
  const box = crop ?? { x: 0, y: 0, width, height };
  if (
    ![box.x, box.y, box.width, box.height].every(Number.isInteger) ||
    box.x < 0 ||
    box.y < 0 ||
    box.width <= 0 ||
    box.height <= 0 ||
    box.x + box.width > width ||
    box.y + box.height > height
  )
    throw new Error("Crop exceeds source bounds");
  const scale = Math.min(1, 1200 / Math.max(box.width, box.height));
  return {
    crop: box,
    width: Math.max(1, Math.floor(box.width * scale)),
    height: Math.max(1, Math.floor(box.height * scale)),
  };
}

const hash = (bytes, algorithm) =>
  createHash(algorithm).update(bytes).digest("hex");
const dimensions = (path) =>
  execFileSync("magick", ["identify", "-format", "%w %h", path], {
    encoding: "utf8",
  })
    .trim()
    .split(" ")
    .map(Number);

async function generate(scansDir) {
  const artDir = join(root, "public/art");
  const assetDir = join(root, "src/content/assets");
  await mkdir(artDir, { recursive: true });
  await mkdir(assetDir, { recursive: true });
  const derivatives = [];
  for (const recipe of recipes) {
    const itemDir = join(scansDir, recipe.item);
    const manifest = JSON.parse(await readFile(join(itemDir, "MANIFEST.json")));
    if (manifest.identifier !== recipe.item)
      throw new Error(`Wrong manifest: ${recipe.item}`);
    const original = manifest.files.find((f) => f.name === recipe.file);
    if (!original) throw new Error(`Missing manifest entry: ${recipe.file}`);
    const input = join(itemDir, recipe.file);
    const bytes = await readFile(input);
    if (
      bytes.length !== original.bytes ||
      hash(bytes, "md5") !== original.md5 ||
      hash(bytes, "sha256") !== original.sha256
    )
      throw new Error(`Original checksum mismatch: ${recipe.file}`);
    const [width, height] = dimensions(input);
    if (width !== original.width || height !== original.height)
      throw new Error(`Original dimensions mismatch: ${recipe.file}`);
    const plan = planDerivative(width, height, recipe.crop);
    for (const format of ["webp", "jpg"]) {
      const id = `${recipe.id}-${format}`;
      const output = join(artDir, `${id}.${format}`);
      const { x, y, width: cw, height: ch } = plan.crop;
      const transforms = [
        `Crop: x=${x}, y=${y}, width=${cw}, height=${ch} pixels from ${width} x ${height} original${recipe.crop ? "" : " (full image; no crop)"}.`,
        `Resize: ${cw} x ${ch} to ${plan.width} x ${plan.height} pixels; preserve aspect ratio; downscale only, long edge at most 1200 (unchanged when already smaller).`,
        `Format: ${format === "jpg" ? "JPEG" : "WebP"}, quality 80; strip embedded metadata; no cleanup, recoloring or upscaling.`,
      ];
      execFileSync("magick", [
        input,
        "-crop",
        `${cw}x${ch}+${x}+${y}`,
        "+repage",
        "-resize",
        `${plan.width}x${plan.height}!`,
        "-strip",
        "-quality",
        "80",
        output,
      ]);
      const [ow, oh] = dimensions(output);
      if (ow !== plan.width || oh !== plan.height)
        throw new Error(`Unexpected output dimensions: ${id}`);
      const asset = {
        id,
        characterId: recipe.characterId,
        assetType: "cutout",
        title: recipe.alt,
        localPath: `/art/${id}.${format}`,
        fileType: format === "jpg" ? "image/jpeg" : "image/webp",
        creator: recipe.creator,
        originalEditorial: false,
        sourcePublicationId: recipe.publication,
        pageLocator: recipe.locator,
        pixelDimensions: { width: ow, height: oh },
        transformations: transforms,
        rightsBasis: `Display derivative of WP-18 original from ${recipe.sourceId}. Internet Archive's Public Domain Mark is an uploader assertion, not an independent rights finding. No asset-level rights assessment or renewal/trademark search; character status does not clear this asset. Downloads disabled.`,
        downloadEnabled: false,
      };
      await writeFile(
        join(assetDir, `${id}.json`),
        JSON.stringify(asset, null, 2) + "\n",
      );
      const result = await readFile(output);
      derivatives.push({
        assetId: id,
        sourceId: recipe.sourceId,
        sourceUrl: manifest.itemUrl,
        sourceFile: recipe.file,
        sourceBytes: original.bytes,
        sourceMd5: original.md5,
        sourceSha256: original.sha256,
        sourceDimensions: { width, height },
        publicationTitle: recipe.publicationTitle,
        pageLocator: recipe.locator,
        alt: recipe.alt,
        outputPath: asset.localPath,
        pixelDimensions: asset.pixelDimensions,
        outputBytes: result.length,
        outputSha256: hash(result, "sha256"),
        transformations: transforms,
      });
      console.log(`${id}: ${ow} x ${oh}, ${result.length} bytes`);
    }
  }
  await writeFile(
    join(artDir, "provenance.json"),
    JSON.stringify(
      {
        generator: "scripts/make-derivatives.mjs",
        imageMagickVersion: execFileSync("magick", ["-version"], {
          encoding: "utf8",
        }).split("\n")[0],
        derivatives,
      },
      null,
      2,
    ) + "\n",
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log(
      "Usage: node scripts/make-derivatives.mjs [--scans-dir PATH]\nRequires ImageMagick 7. Defaults to ignored .scans/. Verifies WP-18 manifests; never downloads or upscales.",
    );
  } else {
    if (args.length && (args.length !== 2 || args[0] !== "--scans-dir"))
      throw new Error("Expected --scans-dir PATH (or --help)");
    await generate(resolve(args[1] ?? join(root, ".scans")));
  }
}
