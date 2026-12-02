"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { useStore } from "@/lib/store/StoreProvider";
import { caseEnergy, caseEvidence, caseNextAction, getAsset, getInvestigation, getSite, getSource } from "@/lib/domain/store";
import { fmtEur, fmtMwh, fmtRate } from "@/lib/domain/calc";
import { fmtDateTime, fmtRange } from "@/lib/domain/time";
import { buildCaseCsv, csvFilename } from "@/lib/domain/csv";
import type { CaseStatus } from "@/lib/domain/types";
import type { Citation } from "@/lib/domain/explain";
import { Icon, PriorityBadge, SampleTag, StatusBadge, statusLabel } from "./ui";
import { TrendChart } from "./TrendChart";
import { ExplainDrawer } from "./ExplainDrawer";

const STATUS_OPTIONS: CaseStatus[] = ["open", "in_review", "awaiting_inspection", "resolved"];

// Narrow screens: one column. minmax(0, 1fr) keeps the track at the viewport
// width (a plain 1fr grows to the min-content of wide children). Small buttons
// grow to a comfortable touch size on phones.
const CASE_CSS = `@media (max-width: 920px){.case-grid{grid-template-columns:minmax(0,1fr) !important;}}
@media (max-width: 720px), (pointer: coarse){.case-view .btn-sm{height:34px;}}`;

export function CaseView({ invId, variant = "full" }: { invId: string; variant?: "full" | "concept" }) {
  const { state, setOwner, setStatus } = useStore();
  const params = useSearchParams();
  const qs = params.toString();

  const [selected, setSelected] = useState<number | null>(null);
  const [explainOpen, setExplainOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState<CaseStatus | "">("");
  const [reason, setReason] = useState("");
  const [reviewer, setReviewer] = useState("");
  const [statusError, setStatusError] = useState<string | undefined>();
  const [highlightEv, setHighlightEv] = useState<string | null>(null);
  const explainBtn = useRef<HTMLButtonElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const evidenceRef = useRef<HTMLDivElement>(null);

  const inv = getInvestigation(state, invId);
  if (!inv) {
    return (
      <div className="panel panel-pad stack-3" role="status">
        <h1 className="t-panel">Investigation not found</h1>
        <p className="muted t-body">
          There is no investigation <span className="kbd">{invId}</span> in this sample workspace.
        </p>
        <Link href="/assets" className="btn" style={{ width: "fit-content" }}>
          <Icon name="back" /> Back to investigations
        </Link>
      </div>
    );
  }
  const asset = getAsset(state, inv.assetId);
  const site = asset ? getSite(state, asset.siteId) : undefined;
  const cs = state.caseStates[invId];
  const series = state.data.series[invId] ?? [];
  const baseline = state.data.baselines[invId];
  const energy = caseEnergy(state, invId);
  const nextAction = caseNextAction(state, invId);
  const { attached, detached } = caseEvidence(state, invId);
  const hasChart = series.length > 0;

  const closeExplain = () => {
    setExplainOpen(false);
    explainBtn.current?.focus();
  };

  // Move focus and scroll once the drawer has closed and released the page.
  const reveal = (focusEl: HTMLElement | SVGElement | null | undefined, scrollEl: Element | null | undefined) => {
    requestAnimationFrame(() => {
      focusEl?.focus({ preventScroll: true });
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scrollEl?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    });
  };

  // A citation moves to its target. Only the latest target stays marked: an
  // interval citation clears any highlighted record and vice versa.
  const onCitation = (c: Citation) => {
    setExplainOpen(false);
    if (c.observedAt) {
      const idx = series.findIndex((p) => p.t === c.observedAt);
      if (idx >= 0) {
        setHighlightEv(null);
        setSelected(idx);
        reveal(chartRef.current?.querySelector<SVGElement>(`[data-interval="${idx}"]`), chartRef.current);
        return;
      }
    }
    if (c.sourceRecordId) {
      setSelected(null);
      setHighlightEv(c.sourceRecordId);
      const row = evidenceRef.current?.querySelector<HTMLElement>(`[data-record="${c.sourceRecordId}"]`);
      reveal(row, row ?? evidenceRef.current);
      return;
    }
    reveal(explainBtn.current, null);
  };

  const applyStatus = () => {
    if (!statusDraft) return;
    const err = setStatus(invId, statusDraft, statusDraft === "resolved" ? { reason, reviewer } : undefined);
    if (err) {
      setStatusError(err);
      return;
    }
    setStatusError(undefined);
    setStatusDraft("");
    setReason("");
    setReviewer("");
  };

  const exportCsv = () => {
    const csv = buildCaseCsv(state, invId);
    // A byte-order mark lets spreadsheet apps read the UTF-8 (€, m³/h, —) correctly.
    const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = csvFilename(invId);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const sel = selected != null ? series[selected] : null;

  return (
    <div className="stack-6 case-view">
      {/* Breadcrumb / header */}
      <div className="col" style={{ gap: 12 }}>
        {variant === "full" ? (
          <Link href={`/assets${qs ? `?${qs}` : ""}`} className="row" style={{ gap: 6, color: "var(--muted)", width: "fit-content", minHeight: 32 }}>
            <Icon name="back" /> Back to investigations
          </Link>
        ) : (
          <span className="badge badge-action" style={{ width: "fit-content" }}>Integration concept · cross-source case</span>
        )}
        <div className="spread wrap">
          <div className="col" style={{ gap: 6, minWidth: 0 }}>
            <div className="row wrap" style={{ gap: 10 }}>
              <h1 className="page-title">{inv.title}</h1>
              <StatusBadge status={cs.status} />
              <PriorityBadge priority={inv.priority} />
            </div>
            <p className="muted t-body">
              {asset?.name} · {inv.assetId} · {site?.name} · {inv.signal.intervalLabel}
            </p>
          </div>
          <SampleTag context={site?.timezoneLabel} />
        </div>

        {/* Key fields */}
        <div className="panel panel-pad row wrap" style={{ gap: 32, rowGap: 12, alignItems: "flex-start" }}>
          <Field label="Operating state" value="Running · no active alarm" />
          <Field label="Analysis window" value={fmtRange(inv.windowStart, inv.windowEnd)} />
          <Field label="Owner" value={cs.owner ?? "Unassigned"} />
          <Field label="Next action" value={nextAction.label} muted={nextAction.done} />
          {energy?.hasBaseline && <Field label="Est. generation gap" value={fmtMwh(energy.gapMwh)} strong />}
          {energy?.hasBaseline && <Field label="Gross exposure" value={`${fmtEur(energy.exposureEur)} @ ${fmtRate(energy.ratePerMwh)}`} strong />}
          {!energy?.hasBaseline && (
            <Field
              label="Est. impact"
              value={inv.estimatedImpactEur != null ? `${fmtEur(inv.estimatedImpactEur)} · ${inv.impactBasis}` : inv.impactBasis}
            />
          )}
        </div>
      </div>

      {/* 60 / 40 layout */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.5fr) minmax(0, 1fr)", gap: 24, alignItems: "start" }} className="case-grid">
        {/* Left: chart + calculation */}
        <div className="stack-4" ref={chartRef}>
          <div className="panel">
            <div className="panel-head" style={{ flexWrap: "wrap" }}>
              <h2 className="t-panel">{inv.signal.label}</h2>
              <div className="row wrap" style={{ gap: 8 }}>
                <button ref={explainBtn} className="btn btn-sm" onClick={() => setExplainOpen(true)}>
                  <Icon name="finding" /> Explain finding
                </button>
                <button className="btn btn-sm" onClick={exportCsv}>
                  <Icon name="download" /> Export case
                </button>
              </div>
            </div>
            <div className="panel-pad">
              {hasChart ? (
                <>
                  <TrendChart
                    series={series}
                    unit={inv.signal.unit || "value"}
                    label={inv.signal.label}
                    actualLabel="Actual"
                    expectedLabel="Expected"
                    selectedIndex={selected}
                    onSelect={setSelected}
                  />
                  {sel && (
                    <div className="panel panel-pad" style={{ marginTop: 12, background: "var(--canvas)" }} aria-live="polite">
                      <div className="spread">
                        <strong>Inspected interval</strong>
                        <button
                          className="btn btn-ghost"
                          onClick={() => setSelected(null)}
                          aria-label="Close inspected interval"
                          style={{ width: 32, height: 32, padding: 0, justifyContent: "center", flex: "none" }}
                        >
                          <Icon name="close" size={14} />
                        </button>
                      </div>
                      <div className="row wrap" style={{ gap: 24, rowGap: 12, marginTop: 8, alignItems: "flex-start" }}>
                        <Field label="Time" value={fmtDateTime(sel.t)} />
                        <Field label="Actual" value={sel.actual == null ? "—" : `${sel.actual} ${inv.signal.unit}`} />
                        <Field label="Expected" value={sel.expected == null ? "—" : `${sel.expected} ${inv.signal.unit}`} />
                        <Field label="Source" value={sel.sourceRecordId ?? "—"} />
                        <Field label="Status" value={sel.missing ? "Missing sample" : sel.excludedReason ?? "Eligible"} />
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <p className="muted">No measured series for this case. The evidence is an event record — see the panel on the right.</p>
              )}
            </div>
          </div>

          {/* Calculation / tariff */}
          {energy?.hasBaseline && (
            <div className="panel panel-pad stack-3">
              <h3 className="t-panel">How this was calculated</h3>
              <p className="t-body muted">
                {energy.eligibleCount} eligible {baseline?.intervalMinutes}-minute intervals. Export-limited and missing samples are
                excluded. Energy gap is independent of the tariff.
              </p>
              <div className="row wrap" style={{ gap: 24, rowGap: 12, alignItems: "flex-start" }}>
                <Field label="Eligible intervals" value={String(energy.eligibleCount)} />
                <Field label="Excluded" value={`${energy.excludedCount} export-limited · ${energy.missingCount} missing`} />
                <Field label="Baseline" value={baseline?.revision ?? "—"} />
              </div>
              <div className="row wrap" style={{ gap: 16, alignItems: "flex-start" }}>
                <TariffField />
                <div className="col" style={{ gap: 2 }}>
                  <span className="t-meta">Energy gap</span>
                  <strong className="num" style={{ fontSize: 18 }}>{fmtMwh(energy.gapMwh)}</strong>
                </div>
                <div className="col" style={{ gap: 2 }}>
                  <span className="t-meta">Gross exposure</span>
                  <strong className="num" style={{ fontSize: 18, color: "var(--action)" }}>{fmtEur(energy.exposureEur)}</strong>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: evidence + actions */}
        <div className="stack-4">
          {/* Case actions */}
          <div className="panel panel-pad stack-3">
            <h3 className="t-panel">Case</h3>
            <div className="field" style={{ width: "100%" }}>
              <label htmlFor="owner">Owner / reviewer</label>
              <select id="owner" value={cs.owner ?? ""} onChange={(e) => setOwner(invId, e.target.value || null)}>
                <option value="">Unassigned</option>
                {state.data.reviewers.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ width: "100%" }}>
              <label htmlFor="status">Set status</label>
              <select id="status" value={statusDraft || cs.status} onChange={(e) => { setStatusDraft(e.target.value as CaseStatus); setStatusError(undefined); }}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s}>{statusLabel(s)}</option>
                ))}
              </select>
            </div>
            {statusDraft === "resolved" && statusDraft !== cs.status && (
              <div className="stack-2">
                <div className="field" style={{ width: "100%" }}>
                  <label htmlFor="reason">Resolution reason (required)</label>
                  <input id="reason" type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Export limit confirmed; no equipment fault" />
                </div>
                <div className="field" style={{ width: "100%" }}>
                  <label htmlFor="rev">Reviewer (required)</label>
                  <select id="rev" value={reviewer} onChange={(e) => setReviewer(e.target.value)}>
                    <option value="">Select reviewer</option>
                    {state.data.reviewers.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {statusError && <p className="t-meta" role="alert" style={{ color: "var(--urgent)" }}>{statusError}</p>}
            {statusDraft && statusDraft !== cs.status && (
              <button className="btn btn-primary" onClick={applyStatus}>Apply status change</button>
            )}
          </div>

          {/* Evidence */}
          <div className="panel" ref={evidenceRef}>
            <div className="panel-head">
              <h3 className="t-panel">Review evidence</h3>
              <span className="t-meta">{attached.length} attached</span>
            </div>
            <div className="panel-pad divide">
              {attached.map((ev) => {
                const src = getSource(state, ev.sourceId);
                const hot = ev.sourceRecordId != null && highlightEv === ev.sourceRecordId;
                return (
                  <div
                    key={ev.id}
                    className="list-row"
                    data-record={ev.sourceRecordId ?? undefined}
                    tabIndex={-1}
                    aria-current={hot ? "true" : undefined}
                    style={{
                      background: hot ? "var(--selected)" : undefined,
                      boxShadow: hot ? "inset 2px 0 0 var(--action)" : undefined,
                      borderRadius: 6,
                      paddingLeft: hot ? 10 : undefined,
                      paddingRight: hot ? 10 : undefined,
                      outline: "none",
                    }}
                  >
                    <div className="spread" style={{ alignItems: "flex-start" }}>
                      <strong>{ev.label}</strong>
                      <span className="badge badge-neutral" style={{ flexShrink: 0 }}>{ev.kind}</span>
                    </div>
                    <p className="t-meta" style={{ marginTop: 4 }}>{ev.detail}</p>
                    <div className="row wrap" style={{ gap: 12, rowGap: 0, marginTop: 6 }}>
                      <span className="t-meta">{src?.name}</span>
                      <span className="t-meta">{fmtDateTime(ev.observedAt)}</span>
                      {ev.sourceRecordId && <span className="t-meta kbd">{ev.sourceRecordId}</span>}
                      <Link href={`/sources?source=${ev.sourceId}`} className="t-meta row" style={{ gap: 4, minHeight: 32 }}>
                        Open source <Icon name="external" size={12} />
                      </Link>
                    </div>
                  </div>
                );
              })}
              {attached.length === 0 && <p className="muted list-row">No evidence attached.</p>}
              {detached.length > 0 && (
                <div className="list-row">
                  <span className="badge badge-attention"><Icon name="warn" size={12} /> Needs mapping</span>
                  {detached.map((ev) => (
                    <p key={ev.id} className="t-meta" style={{ marginTop: 6 }}>
                      {ev.label} left this case — its source record is no longer mapped to {asset?.name}.{" "}
                      <Link href={`/sources?source=${ev.sourceId}`}>Review mapping</Link>
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Case activity */}
          <div className="panel">
            <div className="panel-head">
              <h3 className="t-panel">Case activity</h3>
              <span className="t-meta">rev {cs.revision}</span>
            </div>
            <div className="panel-pad divide">
              {[...cs.history].reverse().map((h, i) => (
                <div key={`${h.revision}-${i}`} className="list-row">
                  <div className="spread" style={{ alignItems: "flex-start" }}>
                    <strong className="t-body">{h.action}</strong>
                    <span className="t-meta" style={{ flexShrink: 0 }}>rev {h.revision}</span>
                  </div>
                  <span className="t-meta">{h.actor} · {fmtDateTime(h.at)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {explainOpen && <ExplainDrawer state={state} invId={invId} onClose={closeExplain} onCitation={onCitation} />}

      <style>{CASE_CSS}</style>
    </div>
  );
}

function Field({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className="col" style={{ gap: 2, minWidth: 0 }}>
      <span className="t-meta">{label}</span>
      <span
        className={[strong ? "num" : "", muted ? "muted" : ""].filter(Boolean).join(" ") || undefined}
        style={{ fontWeight: strong ? 600 : 500 }}
      >
        {value}
      </span>
    </div>
  );
}

/**
 * Scenario tariff. The draft text follows the store's rate whenever that rate
 * changes elsewhere (the saved overlay applied after hydration, Reset demo,
 * another view), and an empty, partial or negative entry never changes the
 * rate: it snaps back to the applied rate when the field loses focus.
 */
function TariffField() {
  const { state, setTariff } = useStore();
  const rate = state.tariff.ratePerMwh;
  const [draft, setDraft] = useState(String(rate));
  const [syncedRate, setSyncedRate] = useState(rate);

  // Adjust the draft during render when the rate changed outside this input.
  if (syncedRate !== rate) {
    setSyncedRate(rate);
    if (draft.trim() === "" || Number(draft) !== rate) setDraft(String(rate));
  }

  const parse = (text: string): number | null => {
    if (text.trim() === "") return null;
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const invalid = parse(draft) == null;

  return (
    <div className="field">
      <label htmlFor="tariff">Tariff (scenario input)</label>
      <div className="row" style={{ gap: 6 }}>
        <input
          id="tariff"
          type="number"
          inputMode="decimal"
          min={0}
          step={5}
          value={draft}
          style={{ width: 120 }}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parse(e.target.value);
            if (n != null) setTariff(n);
          }}
          onBlur={() => {
            if (invalid || Number(draft) !== rate) setDraft(String(rate));
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? "tariff-hint" : undefined}
          aria-label="Tariff in euro per MWh"
        />
        <span className="t-meta" aria-hidden="true">€/MWh</span>
      </div>
      {invalid && (
        <span id="tariff-hint" className="t-meta" style={{ color: "var(--urgent)", fontWeight: 500, marginTop: 4 }}>
          Enter a rate of 0 or more. {fmtRate(rate)} still applies.
        </span>
      )}
    </div>
  );
}
