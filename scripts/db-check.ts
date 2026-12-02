// Fixture & domain invariant check. Runs with no database: it loads fixtures
// through the same domain logic the app uses and asserts the numbers the demo
// depends on. In Postgres mode (DATABASE_URL set) seed/replay SQL is verified
// separately per the release runbook; this gate covers the deterministic core.

import {
  initState,
  importSource,
  removeMapping,
  approveMapping,
  setTariff,
  caseEnergy,
  caseEvidence,
  feedsNeedingAttention,
  queueRows,
  sourceHealth,
} from "../src/lib/domain/store.ts";
import { computeEnergy } from "../src/lib/domain/calc.ts";
import { buildCaseCsv } from "../src/lib/domain/csv.ts";
import { buildExplanation } from "../src/lib/domain/explain.ts";
import { FEATURED_CASE } from "../src/lib/domain/fixtures.ts";
import { initIotState } from "../src/lib/iot/state.ts";
import { healthMap } from "../src/lib/iot/select.ts";
import { checkCondition } from "../src/lib/iot/rules.ts";
import { sampleDevice } from "../src/lib/iot/history.ts";

let failures = 0;
function ok(name: string, cond: boolean, extra = "") {
  const mark = cond ? "PASS" : "FAIL";
  if (!cond) failures += 1;
  console.log(`  [${mark}] ${name}${extra ? ` — ${extra}` : ""}`);
}

console.log("Asset Performance — fixture & domain check");
if (process.env.DATABASE_URL) {
  console.log("  note: DATABASE_URL is set — Postgres seed/replay is verified separately (runbook step).");
} else {
  console.log("  mode: fixture (no DATABASE_URL) — validating deterministic domain.\n");
}

const CASE = FEATURED_CASE;
let s = initState();

// 1. GEN-07 energy math
const e75 = caseEnergy(s, CASE)!;
ok("GEN-07 energy gap is 0.4 MWh", e75.gapMwh === 0.4, `got ${e75.gapMwh}`);
ok("GEN-07 eligible intervals = 6", e75.eligibleCount === 6, `got ${e75.eligibleCount}`);
ok("GEN-07 exposure €30 at €75/MWh", e75.exposureEur === 30, `got ${e75.exposureEur}`);

// 2. Tariff change -> €40, energy unchanged
s = setTariff(s, 100);
const e100 = caseEnergy(s, CASE)!;
ok("GEN-07 exposure €40 at €100/MWh", e100.exposureEur === 40, `got ${e100.exposureEur}`);
ok("GEN-07 energy still 0.4 MWh after tariff change", e100.gapMwh === 0.4, `got ${e100.gapMwh}`);
s = setTariff(s, 75);

// 3. Missing baseline suppresses the estimate
const noBaseline = computeEnergy(
  [
    { t: "2026-11-27T10:00:00+01:00", actual: 2000, expected: null, sourceRecordId: "x" },
    { t: "2026-11-27T10:10:00+01:00", actual: 2000, expected: null, sourceRecordId: "y" },
  ],
  10,
  75,
);
ok("No baseline -> no gap", noBaseline.gapMwh === null);
ok("No baseline -> no exposure", noBaseline.exposureEur === null);

// 4. Import idempotency (replay)
const before = s.imports.records.length;
const scadaRecords = s.imports.records.filter((r) => r.sourceId === "SRC-SCADA").length;
s = importSource(s, "SRC-SCADA", "2026-11-30T12:00:00+01:00");
const run = s.imports.runs.find((r) => r.sourceId === "SRC-SCADA")!;
ok("Replay accepts nothing new", run.accepted === 0, `accepted ${run.accepted}`);
ok("Replay detects duplicates", run.duplicates === scadaRecords, `dups ${run.duplicates} vs ${scadaRecords}`);
ok("Replay keeps the missing row rejected", run.rejected === 1, `rejected ${run.rejected}`);
ok("Record total is preserved on replay", s.imports.records.length === before, `${s.imports.records.length} vs ${before}`);

// 5. Mapping removal detaches the inspection, re-approval re-attaches
let detached = caseEvidence(s, CASE).detached.length;
ok("Inspection attached before removal", detached === 0, `detached ${detached}`);
s = removeMapping(s, "SRC-INSP", "T07");
detached = caseEvidence(s, CASE).detached.length;
ok("Inspection detaches when T07 mapping removed", detached === 1, `detached ${detached}`);
s = approveMapping(s, "SRC-INSP", "T07", "GEN-07", "check", "2026-11-30T12:00:00+01:00");
ok("Inspection re-attaches when T07 re-approved", caseEvidence(s, CASE).detached.length === 0);

// 6. CSV agrees with the calculation
const csv = buildCaseCsv(s, CASE);
ok("CSV reports 0.4 MWh gap", csv.includes("estimated_gap_mwh,0.4"));
ok("CSV reports €30 exposure", csv.includes("gross_exposure_eur,30"));
const intervalGap = csv
  .split(/\r?\n/)
  .filter((l) => l.includes(",eligible,"))
  .reduce((sum, l) => sum + Number(l.split(",")[13]), 0);
ok("CSV interval gaps sum to 0.4 MWh", Math.abs(intervalGap - 0.4) < 5e-4, `sum ${intervalGap.toFixed(6)}`);
const pumpRows = buildCaseCsv(s, "INV-1001").split(/\r?\n/).filter((l) => l.startsWith("INV-1001,"));
ok(
  "Unpriced CSV (INV-1001) keeps its unit and no energy gap",
  pumpRows.length === 12 && pumpRows.every((l) => l.split(",")[7] === "m³/h" && l.split(",")[13] === ""),
  `${pumpRows.length} rows`,
);

// 7. Explanation reuses the computed numbers
const ex = buildExplanation(s, CASE)!;
const flat = ex.sections.flatMap((x) => x.lines.map((l) => l.text)).join(" ");
ok("Explanation states 0.4 MWh", flat.includes("0.4 MWh"));
ok("Explanation states €30", flat.includes("€30"));

// 8. Queue ranks urgent safety first
const rows = queueRows(s);
ok("Queue puts the urgent safety case first", rows[0]?.inv.priority === "urgent", rows[0]?.inv.id);

// 8b. Source health follows the live mappings
const feedsBefore = feedsNeedingAttention(s);
const approvedT99 = approveMapping(s, "SRC-INSP", "T99", "GEN-12", "check", "2026-11-30T12:00:00+01:00");
ok("One feed needs attention before T99 is mapped", feedsBefore === 1, `got ${feedsBefore}`);
ok(
  "Approving T99 clears the inspection feed",
  sourceHealth(approvedT99, "SRC-INSP").health === "healthy" && feedsNeedingAttention(approvedT99) === 0,
);

// 9. IoT platform seed and rule engine
const NOW = Date.UTC(2026, 11, 2, 9, 0, 0);
const iot = initIotState(NOW);
ok("IoT hierarchy has India, Malaysia and Netherlands roots", iot.entities.filter((e) => !e.parentId).map((e) => e.id).join(",") === "IN,MY,NL");
ok("IoT seed registers 25 devices across 5 types", iot.devices.length === 25 && iot.types.length === 5);
ok("Every device references a known type and entity", iot.devices.every((d) => iot.types.some((t) => t.id === d.typeId) && iot.entities.some((e) => e.id === d.entityId)));
ok("Every seeded alert references a known rule and device", iot.alerts.every((a) => iot.rules.some((r) => r.id === a.ruleId) && iot.devices.some((d) => d.id === a.deviceId)));
const hm = healthMap(iot);
ok("GBX-002 is offline, MTR-113 warning, MTR-001 healthy", hm["GBX-002"] === "offline" && hm["MTR-113"] === "warning" && hm["MTR-001"] === "healthy");
ok("Gearbox rule fires above 90 °C only", checkCondition({ op: "gt", value: 90 }, { v: 90.1, prev: null, t: 0, since: null }).hit && !checkCondition({ op: "gt", value: 90 }, { v: 90, prev: null, t: 0, since: null }).hit);
const gen07 = iot.devices.find((d) => d.id === "GEN-07")!;
const genset = iot.types.find((t) => t.id === "genset")!;
ok("History is deterministic", JSON.stringify(sampleDevice(gen07, genset, NOW - 3_600_000)) === JSON.stringify(sampleDevice(gen07, genset, NOW - 3_600_000)));

console.log(`\n${failures === 0 ? "All checks passed." : `${failures} check(s) failed.`}`);
if (failures > 0) process.exitCode = 1;
