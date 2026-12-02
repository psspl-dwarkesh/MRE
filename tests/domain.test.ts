import { describe, it, expect } from "vitest";
import {
  initState,
  importSource,
  removeMapping,
  approveMapping,
  setTariff,
  setStatus,
  setOwner,
  caseEnergy,
  caseEvidence,
  caseNextAction,
  feedAttention,
  feedsNeedingAttention,
  queueRows,
  openInvestigations,
  sourceHealth,
  statusChangeError,
} from "@/lib/domain/store";
import { computeEnergy } from "@/lib/domain/calc";
import { fmtDateTimeRange, fmtRange } from "@/lib/domain/time";
import { buildCaseCsv } from "@/lib/domain/csv";
import { buildExplanation } from "@/lib/domain/explain";
import { FEATURED_CASE } from "@/lib/domain/fixtures";

const CASE = FEATURED_CASE;

describe("GEN-07 energy", () => {
  it("is a 0.4 MWh gap over 6 eligible intervals, €30 at €75/MWh", () => {
    const s = initState();
    const e = caseEnergy(s, CASE)!;
    expect(e.gapMwh).toBe(0.4);
    expect(e.eligibleCount).toBe(6);
    expect(e.exposureEur).toBe(30);
  });

  it("recalculates to €40 at €100/MWh with the energy unchanged", () => {
    const e = caseEnergy(setTariff(initState(), 100), CASE)!;
    expect(e.exposureEur).toBe(40);
    expect(e.gapMwh).toBe(0.4);
  });

  it("suppresses the estimate when no baseline is present", () => {
    const e = computeEnergy(
      [
        { t: "a", actual: 2000, expected: null, sourceRecordId: null },
        { t: "b", actual: 2000, expected: null, sourceRecordId: null },
      ],
      10,
      75,
    );
    expect(e.gapMwh).toBeNull();
    expect(e.exposureEur).toBeNull();
  });
});

describe("imports", () => {
  it("is idempotent on replay", () => {
    let s = initState();
    const before = s.imports.records.length;
    const scada = s.imports.records.filter((r) => r.sourceId === "SRC-SCADA").length;
    s = importSource(s, "SRC-SCADA", "2026-11-30T12:00:00+01:00");
    const run = s.imports.runs[0];
    expect(run.accepted).toBe(0);
    expect(run.duplicates).toBe(scada);
    expect(run.rejected).toBe(1);
    expect(s.imports.records.length).toBe(before);
  });
});

describe("mapping", () => {
  it("detaches and re-attaches the inspection evidence", () => {
    let s = initState();
    expect(caseEvidence(s, CASE).detached.length).toBe(0);
    s = removeMapping(s, "SRC-INSP", "T07");
    expect(caseEvidence(s, CASE).detached.length).toBe(1);
    s = approveMapping(s, "SRC-INSP", "T07", "GEN-07", "t", "2026-11-30T12:00:00+01:00");
    expect(caseEvidence(s, CASE).detached.length).toBe(0);
  });
});

describe("case state", () => {
  it("requires a reason and reviewer to resolve", () => {
    const s = initState();
    expect(setStatus(s, CASE, "resolved", "t", "2026-11-30T12:00:00+01:00").error).toBeTruthy();
    const okRes = setStatus(s, CASE, "resolved", "t", "2026-11-30T12:00:00+01:00", { reason: "export limit confirmed", reviewer: "A. Okafor" });
    expect(okRes.error).toBeUndefined();
    expect(okRes.state.caseStates[CASE].status).toBe("resolved");
  });

  it("bumps the revision and records history on owner change", () => {
    const s = setOwner(initState(), CASE, "R. Meijer", "t", "2026-11-30T12:00:00+01:00");
    expect(s.caseStates[CASE].revision).toBe(2);
    expect(s.caseStates[CASE].history.at(-1)!.action).toContain("R. Meijer");
  });
});

describe("csv + explanation agree", () => {
  it("export reports the same gap and exposure", () => {
    const csv = buildCaseCsv(initState(), CASE);
    expect(csv).toContain("estimated_gap_mwh,0.4");
    expect(csv).toContain("gross_exposure_eur,30");
  });

  it("explanation reuses the computed numbers", () => {
    const ex = buildExplanation(initState(), CASE)!;
    const text = ex.sections.flatMap((s) => s.lines.map((l) => l.text)).join(" ");
    expect(text).toContain("0.4 MWh");
    expect(text).toContain("€30");
  });
});

describe("queue", () => {
  it("ranks the urgent safety case first and counts open work", () => {
    const s = initState();
    expect(queueRows(s)[0].inv.priority).toBe("urgent");
    expect(openInvestigations(s)).toBeGreaterThan(0);
  });

  it("shows no further action once a case is resolved", () => {
    const s = initState();
    expect(caseNextAction(s, CASE)).toEqual({ label: "Review evidence", done: false });
    const resolved = setStatus(s, CASE, "resolved", "t", "2026-11-30T12:00:00+01:00", { reason: "ok", reviewer: "A. Okafor" }).state;
    expect(caseNextAction(resolved, CASE).done).toBe(true);
    expect(buildExplanation(resolved, CASE)!.handoff).not.toContain("Next action: Review evidence");
  });
});

describe("status validation", () => {
  it("is independent of the current state", () => {
    expect(statusChangeError("resolved")).toBeTruthy();
    expect(statusChangeError("resolved", { reason: " ", reviewer: "A. Okafor" })).toBeTruthy();
    expect(statusChangeError("resolved", { reason: "ok", reviewer: "A. Okafor" })).toBeUndefined();
    expect(statusChangeError("in_review")).toBeUndefined();
  });
});

describe("source health", () => {
  it("derives attention from the live mapping exceptions", () => {
    let s = initState();
    expect(sourceHealth(s, "SRC-INSP").health).toBe("attention");
    expect(sourceHealth(s, "SRC-INSP").note).toBe("One record is waiting for an asset match.");
    expect(feedsNeedingAttention(s)).toBe(1);
    expect(feedAttention(s).unmatchedRecords).toBe(1);

    s = approveMapping(s, "SRC-INSP", "T99", "GEN-12", "t", "2026-11-30T12:00:00+01:00");
    expect(sourceHealth(s, "SRC-INSP").health).toBe("healthy");
    expect(feedsNeedingAttention(s)).toBe(0);

    s = removeMapping(s, "SRC-SCADA", "GS07");
    expect(sourceHealth(s, "SRC-SCADA").health).toBe("attention");
    expect(feedsNeedingAttention(s, "site-energy")).toBe(1);
    expect(feedsNeedingAttention(s, "site-ind")).toBe(0);
  });
});

describe("csv for an unpriced case", () => {
  it("uses the signal's unit and leaves the gap and rate blank", () => {
    const csv = buildCaseCsv(initState(), "INV-1001");
    const lines = csv.split("\r\n");
    expect(lines[1].split(",").slice(5, 8)).toEqual(["expected", "actual", "unit"]);
    const rows = lines.filter((l) => l.startsWith("INV-1001,"));
    expect(rows.length).toBe(12);
    for (const r of rows) {
      const cells = r.split(",");
      expect(cells[7]).toBe("m³/h");
      expect(cells[11]).toBe("");
      expect(cells[13]).toBe("");
    }
    expect(csv).toContain("estimated_gap_mwh,\r\n");
    expect(csv).toContain("pricing,not priced");
  });

  it("keeps the priced case's interval gaps in column 13", () => {
    const rows = buildCaseCsv(initState(), CASE).split("\r\n").filter((l) => l.includes(",eligible,"));
    const sum = rows.reduce((n, l) => n + Number(l.split(",")[13]), 0);
    expect(rows.every((l) => l.split(",")[7] === "kW")).toBe(true);
    expect(Math.abs(sum - 0.4)).toBeLessThan(5e-4);
  });
});

describe("time ranges", () => {
  it("shows a same-day window once, with times", () => {
    expect(fmtRange("2026-11-27T10:00:00+01:00", "2026-11-27T11:20:00+01:00")).toBe("27 Nov 2026, 10:00–11:20");
  });
  it("keeps multi-day ranges compact", () => {
    expect(fmtRange("2026-11-28T00:00:00+01:00", "2026-11-29T08:00:00+01:00")).toBe("28–29 Nov 2026");
    expect(fmtRange("2026-11-28T00:00:00+01:00", "2026-12-02T08:00:00+01:00")).toBe("28 Nov – 2 Dec 2026");
    expect(fmtRange("2026-12-30T00:00:00+01:00", "2027-01-02T08:00:00+01:00")).toBe("30 Dec 2026 – 2 Jan 2027");
  });
  it("keeps the times when a note needs the exact window", () => {
    expect(fmtDateTimeRange("2026-11-27T10:00:00+01:00", "2026-11-27T11:20:00+01:00")).toBe("27 Nov 2026, 10:00–11:20");
    expect(fmtDateTimeRange("2026-11-28T08:00:00+01:00", "2026-11-29T19:00:00+01:00")).toBe("28 Nov, 08:00 – 29 Nov 2026, 19:00");
    expect(fmtDateTimeRange("2026-12-30T22:00:00+01:00", "2027-01-02T08:00:00+01:00")).toBe("30 Dec 2026, 22:00 – 2 Jan 2027, 08:00");
  });
  it("writes the featured case's handoff window once, with times", () => {
    expect(buildExplanation(initState(), CASE)!.handoff).toContain("Window: 27 Nov 2026, 10:00–11:20 (");
  });
});
