// Generate one audio file per scene via Cartesia TTS (edge-tts fallback), write durations.json.
// Usage: node scripts/video/tts.mjs [--only=id1,id2]
import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { SCENES, VOICE_ID, MODEL_ID } from "./script.mjs";
import { AUDIO_DIR, VB, loadEnvLocal, probeDuration, FFMPEG } from "./lib.mjs";

const env = { ...loadEnvLocal(), ...process.env };
const KEY = env.CARTESIA_API_KEY;
const onlyArg = process.argv.find((a) => a.startsWith("--only="));
const only = onlyArg ? onlyArg.split("=")[1].split(",") : null;
const scenes = only ? SCENES.filter((s) => only.includes(s.id)) : SCENES;

async function cartesia(text, outMp3) {
  const res = await fetch("https://api.cartesia.ai/tts/bytes", {
    method: "POST",
    headers: { "X-API-Key": KEY, "Cartesia-Version": "2024-11-13", "Content-Type": "application/json" },
    body: JSON.stringify({
      model_id: MODEL_ID,
      transcript: text,
      voice: { mode: "id", id: VOICE_ID },
      language: "en",
      output_format: { container: "mp3", sample_rate: 44100, bit_rate: 128000 },
    }),
  });
  if (!res.ok) throw new Error(`Cartesia ${res.status}: ${(await res.text()).slice(0, 200)}`);
  writeFileSync(outMp3, Buffer.from(await res.arrayBuffer()));
}

function edgeFallback(text, outMp3) {
  // Free, natural Microsoft Edge neural voice.
  const tmp = outMp3.replace(/\.mp3$/, ".edge.mp3");
  execFileSync("python", ["-m", "edge_tts", "--voice", "en-US-GuyNeural", "--rate", "+6%", "--text", text, "--write-media", tmp], { stdio: "inherit" });
  execFileSync(FFMPEG, ["-y", "-i", tmp, "-ar", "44100", "-ac", "1", "-b:a", "128k", outMp3], { stdio: "ignore" });
}

const durPath = join(VB, "durations.json");
const durations = existsSync(durPath) ? JSON.parse(readFileSync(durPath, "utf8")) : {};

let ok = 0, failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(scene) {
  const out = join(AUDIO_DIR, `${scene.id}.mp3`);
  try {
    if (KEY) {
      let done = false;
      for (let attempt = 1; attempt <= 6 && !done; attempt++) {
        try { await cartesia(scene.vo, out); done = true; }
        catch (e) {
          if (/\b429\b/.test(e.message) && attempt < 6) { await sleep(1200 * attempt); continue; }
          console.warn(`  Cartesia failed for ${scene.id} (${e.message}); using edge-tts.`); edgeFallback(scene.vo, out); done = true;
        }
      }
    } else {
      edgeFallback(scene.vo, out);
    }
    const d = probeDuration(out);
    durations[scene.id] = d;
    ok++;
    console.log(`  ✓ ${scene.id}  ${d.toFixed(2)}s`);
  } catch (e) {
    failed++;
    console.error(`  ✗ ${scene.id}: ${e.message}`);
  }
}

// Limited concurrency to stay friendly to the API.
const LIMIT = 2; // Cartesia free concurrency limit is 2.
const queue = [...scenes];
await Promise.all(Array.from({ length: LIMIT }, async () => { while (queue.length) await run(queue.shift()); }));

writeFileSync(join(VB, "durations.json"), JSON.stringify(durations, null, 2));
const total = Object.values(durations).reduce((a, b) => a + b, 0);
console.log(`\nTTS done: ${ok} ok, ${failed} failed. Total narration ≈ ${(total / 60).toFixed(2)} min (plus padding).`);
if (failed) process.exit(1);
