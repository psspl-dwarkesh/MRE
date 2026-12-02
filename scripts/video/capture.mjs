// Record one webm clip per scene with Playwright.
// Usage: node scripts/video/capture.mjs [--kind=app|slide|all] [--scenes=id1,id2] [--concurrency=2] [--base=http://localhost:3000]
// Record against a build WITHOUT the overview widget visible, or it will cover the footage
// (capture sets localStorage ap_overview_open=0 as a guard, so a widget build is also safe).
import { chromium } from "@playwright/test";
import { readFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { SCENES } from "./script.mjs";
import { CLIP_DIR, VB, SLIDE_HTML } from "./lib.mjs";

const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=").slice(1).join("=") : d; };
const KIND = arg("kind", "all");
const BASE = arg("base", "http://localhost:3000").replace(/\/$/, "");
const CONC = Math.max(1, parseInt(arg("concurrency", "2"), 10));
const scenesArg = arg("scenes", null);
const W = 1280, H = 720;

const durPath = join(VB, "durations.json");
const durations = existsSync(durPath) ? JSON.parse(readFileSync(durPath, "utf8")) : {};

let scenes = SCENES.filter((s) => KIND === "all" || s.type === KIND);
if (scenesArg) { const ids = scenesArg.split(","); scenes = scenes.filter((s) => ids.includes(s.id)); }

function slideUrl(s) {
  const q = new URLSearchParams();
  if (s.kicker) q.set("kicker", s.kicker);
  if (s.title) q.set("title", s.title);
  if (s.subtitle) q.set("subtitle", s.subtitle);
  if (s.note) q.set("note", s.note);
  return `${pathToFileURL(SLIDE_HTML).href}?${q.toString()}`;
}

/**
 * Smoothly scroll the page's main scroller from its CURRENT position to a target:
 * to "bottom" (default), "top", or a fraction `frac` (0..1) of the scrollable height.
 */
async function smoothScroll(page, { ms = 15000, to = "bottom", frac = null } = {}) {
  await page.evaluate(({ ms, to, frac }) => {
    return new Promise((resolve) => {
      const cands = [document.scrollingElement, document.documentElement, document.body, ...document.querySelectorAll("main,div,section")];
      let el = document.scrollingElement, best = 0;
      for (const c of cands) { if (!c) continue; const o = c.scrollHeight - c.clientHeight; if (o > best) { best = o; el = c; } }
      if (best < 40) { resolve(); return; }
      const from = el.scrollTop;
      const target = frac != null ? Math.round(best * frac) : to === "top" ? 0 : best;
      if (Math.abs(target - from) < 4) { resolve(); return; }
      const start = performance.now();
      const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      const step = (now) => {
        const t = Math.min(1, (now - start) / ms);
        el.scrollTop = from + (target - from) * ease(t);
        if (t < 1) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  }, { ms, to, frac });
}

async function runOps(page, ops) {
  for (const [op, a] of ops || []) {
    try {
      if (op === "settle" || op === "wait") await page.waitForTimeout(a);
      else if (op === "scroll") await smoothScroll(page, a || {});
      else if (op === "clickTab") {
        await page.getByRole("tab", { name: new RegExp(`^\\s*${a}`) }).first().click({ timeout: 3000 });
      }
      else if (op === "clickName") {
        let done = false;
        for (const role of ["button", "radio", "tab"]) {
          const loc = page.getByRole(role, { name: a, exact: true });
          if (await loc.count()) { await loc.first().click({ timeout: 3000 }); done = true; break; }
        }
        if (!done) throw new Error(`no control named ${a}`);
      }
      else if (op === "selectOption") {
        const sel = page.locator(a.select).first();
        const labels = await sel.locator("option").allTextContents();
        const re = new RegExp(a.match, "i");
        const label = labels.find((l) => re.test(l)) ?? labels[1];
        await sel.selectOption({ label });
      }
      else if (op === "clickHref") {
        const link = page.locator(`a[href*="${a.href}"]`).first();
        if (await link.count()) { await link.scrollIntoViewIfNeeded({ timeout: 3000 }); await page.waitForTimeout(500); await link.click({ timeout: 3000 }); }
        else await page.goto(`${BASE}${a.fallback}`, { waitUntil: "domcontentloaded" });
        await page.waitForLoadState("domcontentloaded");
      }
      else if (op === "selectTariff") {
        const input = page.locator("#tariff");
        await input.scrollIntoViewIfNeeded({ timeout: 3000 });
        await page.waitForTimeout(600);
        await input.click({ timeout: 3000 });
        await input.press("Control+A");
        await input.pressSequentially(String(a), { delay: 120 }); // visibly type 1-0-0
        await input.press("Tab");
      }
    } catch (e) { console.warn(`    [${op}] skipped: ${e.message.split("\n")[0]}`); }
  }
}

async function capture(browser, scene) {
  const dur = durations[scene.id] || 6;
  const recordMs = Math.ceil((dur + 1.4) * 1000); // margin trimmed in assembly
  const context = await browser.newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: 1,
    recordVideo: { dir: CLIP_DIR, size: { width: W, height: H } },
  });
  // Keep the in-app overview widget collapsed so it never covers the footage.
  await context.addInitScript(() => { try { localStorage.setItem("ap_overview_open", "0"); } catch {} });
  const page = await context.newPage();
  const url = scene.type === "slide" ? slideUrl(scene) : `${BASE}${scene.url}`;
  const t0 = Date.now();
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (scene.type === "slide") { await page.waitForTimeout(recordMs); }
    else { await runOps(page, scene.ops); }
  } catch (e) { console.warn(`  ! ${scene.id}: ${e.message.split("\n")[0]}`); }
  const remain = recordMs - (Date.now() - t0);
  if (remain > 0) await page.waitForTimeout(remain);
  await context.close();
  const dest = join(CLIP_DIR, `${scene.id}.webm`);
  await page.video().saveAs(dest);
  await page.video().delete().catch(() => {});
  const over = Date.now() - t0 - recordMs;
  console.log(`  ✓ ${scene.id}  (${scene.type}, ${(recordMs / 1000).toFixed(1)}s${over > 1500 ? `, ops overran by ${(over / 1000).toFixed(1)}s` : ""})`);
}

const browser = await chromium.launch();
const queue = [...scenes];
console.log(`Capturing ${scenes.length} scene(s), kind=${KIND}, concurrency=${CONC} -> ${CLIP_DIR}`);
await Promise.all(Array.from({ length: Math.min(CONC, scenes.length) }, async () => {
  while (queue.length) await capture(browser, queue.shift());
}));
await browser.close();
console.log("Capture complete.");
