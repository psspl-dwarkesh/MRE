# AGENTS.md — Asset Performance demo (local Codex/agent notes)

Local agent guide (Codex CLI / other agents). Not shipped: `.vercelignore` excludes this file, `.codex/`, `.claude/` and the private research. Source of truth for scope is the docs in `docs/` (`BUILD.md`, `SOW-IOT.md`, `DESIGN.md`, `DATA.md`, `RELEASE.md`) and `CLAUDE.md`.

## What this is

> Positioning (2 Dec 2026): presents as an existing industrial product; **no wind turbines/windmills**. Turbines are generator sets (type `genset`, `GEN-xx`); featured case GEN-07 / INV-2007. Welcome page = the five questions. No guided tour.

A working browser preview of an **industrial IoT asset-monitoring platform** (seven SOW screens) plus the **investigation workflow** and **integration concept**. One design system, sample data only. Next.js 16 App Router + React 19 + TypeScript, no database. Writes are local-only (browser `localStorage`); telemetry is in memory.

## Run

```sh
npm install
npm run dev          # http://localhost:3000
npm run check        # typecheck + lint + vitest + db:check (the gate)
npm run build && npm run start
npm run e2e          # Playwright: smoke + the seven platform screens (needs a running build on :3000)
```

## Routes

| Route | Screen |
|---|---|
| `/` | Welcome page with custom animated SVG art (`src/components/art/`). |
| `/dashboard` | 01 Overall dashboard + 3D fleet map (MapLibre globe, OpenFreeMap tiles, AWS terrain). `?entity=` filters. |
| `/devices` | 02 Registry · Hierarchy · Device types (`?tab=hierarchy|types`). |
| `/devices/[id]` | 03 Device dashboard: live readings, history 1h–7d, min/max/avg, simulation. |
| `/rules` | 04 Rule engine: >, <, =, range, sudden change, sustained; execution history. |
| `/alerts` | 05 Alert management: filters, ack/resolve, `?focus=` / `?severity=`. |
| `/processing` | 06 Processing: ingestion rate, latency, failed records, fleet simulation, stress test, SOW targets. |
| `/ai` | 07 Deterministic analytics assistant + CSV reports. `?q=` asks on load. |
| `/assets`, `/investigations/[id]`, `/concept/integration`, `/sources` | Investigation workflow (GEN-07 €30 case). |

## Architecture

- `src/lib/iot/` — platform core, framework-free except `IotProvider.tsx`:
  - `types.ts`, `prng.ts` (deterministic hashing), `seed.ts` (IN/MY/NL hierarchy, 5 device types (motor/pump/gearbox/genset/meter), 25 devices, 10 rules, 10 alerts),
  - `history.ts` (`sampleDevice` = value f(device, attribute, time); seeded conditions: GBX-002 overheating, MTR-113 bearing wear, PMP-102 vibration, EM-104 energy excess, GEN-07 underperformance),
  - `sim.ts` (7 scenarios, 1/3/5 s, 5–30 min), `rules.ts` (pure `checkCondition`), `ingest.ts` (validation + failure reasons), `stress.ts` (bulk run, measured in browser),
  - `state.ts` (initial state), `select.ts` (health, rollups, formatting), `engine.ts` (external store: 250 ms tick, 5 s heartbeat, alert dedupe per rule+device, persistence key `ap-iot-v1`), `ai.ts` (intent → analysis), `export.ts` (CSV with formula escaping).
- `src/components/iot/` — screens and the shared kit (`kit.tsx`, `charts.tsx`, `DeviceIcon.tsx`, `FleetMap.tsx`). Styles: `src/app/platform.css` + per-screen CSS modules.
- `src/lib/domain/` + `src/lib/store/` — investigation workflow (unchanged; see invariants).
- `src/components/Shell.tsx` — grouped nav (Monitor / Configure / Intelligence / Investigations), live pulse, alert toasts, Reset demo (clears both stores).
- `scripts/db-check.ts` — 27 invariants. `tests/domain.test.ts`, `tests/iot.test.ts` (vitest), `tests/e2e/*.spec.ts` (Playwright; uses `page.clock` to fast-forward simulations).

## Invariants to preserve

- GEN-07: 6 eligible 10-min intervals ⇒ **0.4 MWh**; €30 at €75/MWh, €40 at €100/MWh. Chart, Explain finding and CSV agree.
- Healthy devices must stay quiet under the heartbeat (test: "healthy devices stay quiet over an hour"). Tune seeds/thresholds together.
- Performance figures shown are **measured in this browser**; SOW targets are shown only as targets awaiting a server benchmark.
- The assistant is a deterministic analytics engine and is labelled as such — no model calls.
- Keep the **Sample data · Preview** label visible. Neutral wordmark until the real brand is supplied.

## Guardrails

Do not commit secrets, change Vercel billing, touch the unrelated `erp` project, or deploy the commercial demo to a Hobby scope. See `docs/DELIVERY.md` for the exact remaining Vercel step.
