// Shared helpers for the video build pipeline.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

// The ffmpeg binaries are deliberately NOT project dependencies (they would add a large
// download to every CI run and Vercel deploy). Install them locally when regenerating:
//   npm i --no-save ffmpeg-static ffprobe-static
function need(mod, pick) {
  try { return pick(require(mod)); }
  catch {
    console.error(`Missing ${mod}. Install the video tools locally first:\n  npm i --no-save ffmpeg-static ffprobe-static`);
    process.exit(1);
  }
}
export const FFMPEG = need("ffmpeg-static", (m) => m);
export const FFPROBE = need("ffprobe-static", (m) => m.path);

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(__dirname, "..", "..");
export const VB = join(ROOT, ".videobuild");
export const AUDIO_DIR = join(VB, "audio");
export const CLIP_DIR = join(VB, "clips");
export const SEG_DIR = join(VB, "segments");
export const PUBLIC_DIR = join(ROOT, "public");
export const SLIDE_HTML = join(__dirname, "slide.html");

for (const d of [VB, AUDIO_DIR, CLIP_DIR, SEG_DIR, PUBLIC_DIR]) {
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
}

/** Load KEY=VALUE pairs from .env.local (quotes stripped) into an object. */
export function loadEnvLocal() {
  const p = join(ROOT, ".env.local");
  const out = {};
  if (!existsSync(p)) return out;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

/** Media duration in seconds via ffprobe. */
export function probeDuration(file) {
  const out = execFileSync(FFPROBE, [
    "-v", "error", "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", file,
  ]).toString().trim();
  const d = parseFloat(out);
  return Number.isFinite(d) ? d : 0;
}

export function ff(args) {
  return execFileSync(FFMPEG, args, { stdio: ["ignore", "pipe", "pipe"] });
}
