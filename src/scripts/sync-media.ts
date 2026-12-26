/**
 * Typed TypeScript media sync & WebP optimization pipeline for Jennings Custom Homes.
 * Scans cached live HTML + Elementor post-*.css for all wp-content/uploads/ URLs,
 * downloads original assets to `/tmp/jennings-media-raw`, optimizes raster images into
 * responsive WebP tiers (480w, 800w, 1400w max) under `public/images/opt/`,
 * copies SVGs and favicon directly into `public/images/`, and emits `src/content/media-dims.json`.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dir, "../..");
const LIVE_DIR = "/tmp/jennings-live";
const RAW_DIR = "/tmp/jennings-media-raw";
const OPT_DIR = path.join(ROOT, "public/images/opt");
const IMG_DIR = path.join(ROOT, "public/images");
const LIVE_ORIGIN = "https://www.jenningscustomhomes.com";

interface DimEntry {
  file: string;
  w: number;
  h: number;
}

interface MediaStemRecord {
  full?: DimEntry;
  w800?: DimEntry;
  w480?: DimEntry;
}

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function normalizeUrlToOriginal(raw: string): { url: string; filename: string; stem: string } {
  const clean = raw.replace(/\\\//g, "/").split(/[?#]/)[0] ?? "";
  // Strip WordPress resize suffix -WIDTHxHEIGHT before extension (except cropped favicon)
  let originalUrl = clean;
  if (!/cropped-JCH-Icon-Light/i.test(clean)) {
    originalUrl = clean.replace(/-\d+x\d+(?=\.[a-z0-9]{2,5}$)/i, "");
  }
  const filename = safeDecode(originalUrl.split("/").pop() ?? "");
  const noExt = filename.replace(/\.webp$/i, "").replace(/\.[a-z0-9]{2,5}$/i, "");
  const stem = noExt
    .replace(/-(?:480|800|1400)w$/i, "")
    .replace(/-\d+x\d+$/i, "")
    .replace(/-scaled$/i, "")
    .toLowerCase();
  return { url: originalUrl, filename, stem };
}

function collectMediaUrls(): Map<string, { url: string; filename: string; stem: string }> {
  const byStem = new Map<string, { url: string; filename: string; stem: string }>();
  const sources: string[] = [];

  for (const f of readdirSync(LIVE_DIR)) {
    if (f.endsWith(".html")) sources.push(readFileSync(path.join(LIVE_DIR, f), "utf8"));
  }
  const cssDir = path.join(LIVE_DIR, "css");
  if (existsSync(cssDir)) {
    for (const f of readdirSync(cssDir)) {
      if (f.endsWith(".css")) sources.push(readFileSync(path.join(cssDir, f), "utf8"));
    }
  }

  for (const text of sources) {
    // Decode HTML quotes and JSON-escaped slashes so data-settings URLs are captured cleanly
    const normalizedText = text
      .replace(/&quot;/g, '"')
      .replace(/&#038;|&amp;/g, "&")
      .replace(/\\\//g, "/");
    for (const m of normalizedText.matchAll(
      /https?:\/\/(?:www\.)?jenningscustomhomes\.com\/wp-content\/uploads\/(?!elementor\/css\/)[^"'\s<>)]+/gi,
    )) {
      const raw = m[0].replace(/[\\),;]+$/, "");
      if (!/\.(jpe?g|png|webp|svg|gif|avif|ico)$/i.test(raw)) continue;
      // Ignore small 32/180/192 favicons if we already have 270
      if (/cropped-JCH-Icon-Light-(?:32x32|180x180|192x192)\.png$/i.test(raw)) continue;
      const item = normalizeUrlToOriginal(raw);
      if (item.stem && !byStem.has(item.stem)) {
        byStem.set(item.stem, item);
      }
    }
  }
  return byStem;
}

async function runCmd(args: string[]): Promise<string> {
  const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`Command failed (${args.join(" ")}): ${err}`);
  }
  return out.trim();
}

async function identifyDims(filePath: string): Promise<{ w: number; h: number }> {
  const out = await runCmd(["magick", "identify", "-format", "%w %h", `${filePath}[0]`]);
  const [wStr, hStr] = out.split(/\s+/);
  return {
    w: Number.parseInt(wStr ?? "0", 10) || 1200,
    h: Number.parseInt(hStr ?? "0", 10) || 800,
  };
}

async function mapConcurrent<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      if (current !== undefined) await fn(current);
    }
  });
  await Promise.all(workers);
}

mkdirSync(RAW_DIR, { recursive: true });
mkdirSync(OPT_DIR, { recursive: true });
mkdirSync(IMG_DIR, { recursive: true });

const items = [...collectMediaUrls().values()].sort((a, b) => a.stem.localeCompare(b.stem));
console.log(`Found ${items.length} unique original media assets.`);

// 1. Download originals
let downloaded = 0;
await mapConcurrent(items, 8, async (item) => {
  const rawPath = path.join(RAW_DIR, item.filename);
  if (existsSync(rawPath) && statSync(rawPath).size > 0) return;
  let res = await fetch(item.url);
  if (!res.ok) {
    // Fallback to -scaled if WP only stores scaled version
    const scaledUrl = item.url.replace(/(\.[a-z0-9]{2,5})$/i, "-scaled$1");
    res = await fetch(scaledUrl);
    if (!res.ok) {
      console.warn(`WARN: failed to download ${item.url} (${res.status})`);
      return;
    }
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  writeFileSync(rawPath, buf);
  downloaded++;
});
console.log(`Downloaded ${downloaded} new raw media files.`);

// 2. Optimize & generate media-dims.json
const dimsMap: Record<string, MediaStemRecord> = {};

await mapConcurrent(items, 4, async (item) => {
  const rawPath = path.join(RAW_DIR, item.filename);
  if (!existsSync(rawPath)) return;

  const lowerName = item.filename.toLowerCase();

  // SVGs: copy directly to public/images/
  if (lowerName.endsWith(".svg")) {
    const outFile = path.join(IMG_DIR, item.filename);
    writeFileSync(outFile, readFileSync(rawPath));
    const svgText = readFileSync(rawPath, "utf8");
    const vbMatch = svgText.match(/viewBox=["'][\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)["']/i);
    const wMatch = svgText.match(/\bwidth=["']([\d.]+)/i);
    const hMatch = svgText.match(/\bheight=["']([\d.]+)/i);
    const w = Math.round(Number.parseFloat(vbMatch?.[1] ?? wMatch?.[1] ?? "300")) || 300;
    const h = Math.round(Number.parseFloat(vbMatch?.[2] ?? hMatch?.[1] ?? "150")) || 150;
    dimsMap[item.stem] = {
      full: { file: `/images/${item.filename}`, w, h },
    };
    return;
  }

  // Favicon special copy
  if (/cropped-jch-icon-light/i.test(lowerName)) {
    const favOut = path.join(IMG_DIR, "favicon.png");
    writeFileSync(favOut, readFileSync(rawPath));
    const d = await identifyDims(favOut);
    dimsMap[item.stem] = { full: { file: "/images/favicon.png", w: d.w, h: d.h } };
    dimsMap.favicon = { full: { file: "/images/favicon.png", w: d.w, h: d.h } };
    return;
  }

  // Raster images -> WebP tiers (1400w max full, 800w, 480w)
  const safeBase = item.filename
    .replace(/\.webp$/i, "")
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[^a-zA-Z0-9._-]/g, "-");
  const origDims = await identifyDims(rawPath);
  const rec: MediaStemRecord = {};

  const fullPath = path.join(OPT_DIR, `${safeBase}.webp`);
  if (!existsSync(fullPath)) {
    const resizeArgs = origDims.w > 1400 ? ["-resize", "1400x>"] : [];
    await runCmd([
      "magick",
      rawPath,
      "-auto-orient",
      "-strip",
      ...resizeArgs,
      "-quality",
      "78",
      fullPath,
    ]);
  }
  const fullDims = await identifyDims(fullPath);
  rec.full = { file: `/images/opt/${safeBase}.webp`, w: fullDims.w, h: fullDims.h };

  if (fullDims.w > 900) {
    const w800Path = path.join(OPT_DIR, `${safeBase}-800w.webp`);
    if (!existsSync(w800Path)) {
      await runCmd([
        "magick",
        rawPath,
        "-auto-orient",
        "-strip",
        "-resize",
        "800x>",
        "-quality",
        "76",
        w800Path,
      ]);
    }
    const d800 = await identifyDims(w800Path);
    rec.w800 = { file: `/images/opt/${safeBase}-800w.webp`, w: d800.w, h: d800.h };
  }

  if (fullDims.w > 540) {
    const w480Path = path.join(OPT_DIR, `${safeBase}-480w.webp`);
    if (!existsSync(w480Path)) {
      await runCmd([
        "magick",
        rawPath,
        "-auto-orient",
        "-strip",
        "-resize",
        "480x>",
        "-quality",
        "74",
        w480Path,
      ]);
    }
    const d480 = await identifyDims(w480Path);
    rec.w480 = { file: `/images/opt/${safeBase}-480w.webp`, w: d480.w, h: d480.h };
  }

  dimsMap[item.stem] = rec;
});

// Sort keys deterministically
const sorted: Record<string, MediaStemRecord> = {};
for (const k of Object.keys(dimsMap).sort()) {
  sorted[k] = dimsMap[k]!;
}
mkdirSync(path.join(ROOT, "src/content"), { recursive: true });
writeFileSync(
  path.join(ROOT, "src/content/media-dims.json"),
  `${JSON.stringify(sorted, null, 2)}\n`,
);
console.log(
  `Wrote src/content/media-dims.json with ${Object.keys(sorted).length} stems. Origin=${LIVE_ORIGIN}`,
);
