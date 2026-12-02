// Assemble per-scene clips + audio into public/overview.mp4, plus poster, captions (VTT) and metadata.
// Usage: node scripts/video/assemble.mjs
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { SCENES } from "./script.mjs";
import { CLIP_DIR, AUDIO_DIR, SEG_DIR, VB, PUBLIC_DIR, FFMPEG, probeDuration } from "./lib.mjs";

const durPath = join(VB, "durations.json");
const durations = existsSync(durPath) ? JSON.parse(readFileSync(durPath, "utf8")) : {};
const fwd = (p) => p.replace(/\\/g, "/");
const run = (args) => execFileSync(FFMPEG, args, { stdio: ["ignore", "ignore", "pipe"] });

const LEAD = 0.25, TAIL = 0.6, FADE = 0.35;
const segs = [];

for (const s of SCENES) {
  const clip = join(CLIP_DIR, `${s.id}.webm`);
  const audio = join(AUDIO_DIR, `${s.id}.mp3`);
  if (!existsSync(clip)) { console.warn(`  skip ${s.id}: no clip`); continue; }
  if (!existsSync(audio)) { console.warn(`  skip ${s.id}: no audio`); continue; }
  const dur = durations[s.id] || probeDuration(audio);
  const seg = +(LEAD + dur + TAIL).toFixed(3);
  const out = join(SEG_DIR, `${s.id}.mp4`);
  const vf = `[0:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x0b1220,fps=30,tpad=stop_mode=clone:stop_duration=5,trim=0:${seg},setpts=PTS-STARTPTS,fade=t=in:st=0:d=${FADE},fade=t=out:st=${(seg - FADE).toFixed(3)}:d=${FADE},format=yuv420p[v]`;
  const af = `[1:a]adelay=${Math.round(LEAD * 1000)}:all=1,apad,atrim=0:${seg},asetpts=PTS-STARTPTS,afade=t=in:d=0.08,afade=t=out:st=${(seg - 0.3).toFixed(3)}:d=0.3[a]`;
  run(["-y", "-i", clip, "-i", audio, "-filter_complex", `${vf};${af}`,
    "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
    "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-ar", "44100",
    "-movflags", "+faststart", out]);
  segs.push({ scene: s, out, dur, actual: probeDuration(out) });
  console.log(`  ✓ segment ${s.id}  ${seg.toFixed(2)}s`);
}

if (!segs.length) { console.error("No segments assembled."); process.exit(1); }

const listPath = join(VB, "concat.txt");
writeFileSync(listPath, segs.map((s) => `file '${fwd(s.out)}'`).join("\n"));
const joined = join(VB, "joined.mp4");
run(["-y", "-f", "concat", "-safe", "0", "-i", listPath, "-c", "copy", joined]);

const finalOut = join(PUBLIC_DIR, "overview.mp4");
// Lean web encode: UI footage is mostly flat colour, so CRF 25 + tune=animation keeps text crisp
// at roughly half the size of the CRF 20 intermediates; speech needs no more than 96k AAC.
run(["-y", "-i", joined, "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-tune", "animation",
  "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", finalOut]);
run(["-y", "-ss", "1.2", "-i", finalOut, "-frames:v", "1", "-q:v", "3", join(PUBLIC_DIR, "overview-poster.jpg")]);

// ---- Captions (WebVTT), timed from each segment's real start + its speech window ----
function chunks(text, max = 84) {
  const safe = text.replace(/(\d)\.(\d)/g, "$1․$2"); // keep decimals like 0.4 intact
  const sentences = safe.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [safe];
  const out = [];
  const push = (t) => {
    if (t.length <= max) { out.push(t); return; }
    let cur = "";
    for (const w of t.split(/\s+/)) {
      if ((cur + " " + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim();
    }
    if (cur) out.push(cur);
  };
  for (const s of sentences) {
    if (s.length <= max) { out.push(s); continue; }
    let cur = "";
    for (const p of s.split(/(?<=[,;:—])\s+/)) {
      if ((cur + " " + p).trim().length > max && cur) { push(cur); cur = p; } else cur = (cur + " " + p).trim();
    }
    if (cur) push(cur);
  }
  return out.map((x) => x.replace(/․/g, "."));
}
const ts = (t) => {
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = (t % 60).toFixed(3).padStart(6, "0");
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${sec}`;
};
const capText = (sc) => (sc.cc ?? sc.vo).replace(/C-S-V/g, "CSV").replace(/three-D/g, "3D");

let cursor = 0, n = 1;
const cues = ["WEBVTT", ""];
for (const sg of segs) {
  const parts = chunks(capText(sg.scene));
  const total = parts.reduce((a, p) => a + p.length, 0);
  let t = cursor + LEAD;
  for (const p of parts) {
    const len = (p.length / total) * sg.dur;
    cues.push(String(n++), `${ts(t)} --> ${ts(t + len - 0.04)}`, p, "");
    t += len;
  }
  cursor += sg.actual;
}
writeFileSync(join(PUBLIC_DIR, "overview.vtt"), cues.join("\n"));

const total = probeDuration(finalOut);
writeFileSync(join(PUBLIC_DIR, "overview.json"), JSON.stringify({ duration: +total.toFixed(1), minutes: Math.round(total / 60), scenes: segs.length }, null, 2) + "\n");
console.log(`\nDONE -> public/overview.mp4  (${segs.length} scenes, ${total.toFixed(1)}s ≈ ${(total / 60).toFixed(2)} min)`);
console.log(`Captions -> public/overview.vtt (${n - 1} cues) · Poster -> public/overview-poster.jpg`);
