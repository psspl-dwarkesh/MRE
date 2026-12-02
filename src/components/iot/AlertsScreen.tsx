"use client";

// SOW screen 05 — Alert management: triage, acknowledge, resolve, export.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Alert, AlertStatus, Severity } from "@/lib/iot/types";
import type { IotState } from "@/lib/iot/state";
import { useIotReady } from "@/lib/iot/IotProvider";
import { thresholdLabel } from "@/lib/iot/rules";
import { alertCounts, childrenOf, descendantIds, entityPath, fmtClock, fmtVal, isOpen, relTime, siteOf, typeOf } from "@/lib/iot/select";
import { alertsCsv, downloadCsv, stamp } from "@/lib/iot/export";
import { historySeries, HOUR, MIN } from "@/lib/iot/history";
import { REVIEWERS } from "@/lib/iot/seed";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { AlertStatusBadge, EmptyState, Field, Honest, IdChip, Modal, Segmented, SeverityBadge, Tabs } from "./kit";
import { TimeSeriesChart, type Limit } from "./charts";
import css from "./alerts.module.css";

type StatusFilter = "open" | AlertStatus | "all";
type SevFilter = "all" | Severity;
type RangeFilter = "24h" | "7d" | "all";

const STATUS_VALUES: StatusFilter[] = ["open", "active", "acknowledged", "resolved", "all"];
const SEV_VALUES: SevFilter[] = ["all", "critical", "warning", "info"];

/** Attribute definition for a device's attribute (its own type first, then any type). */
function attrDefFor(s: IotState, deviceId: string, key: string) {
  const d = s.devices.find((x) => x.id === deviceId);
  const t = d ? typeOf(s, d.typeId) : undefined;
  return t?.attributes.find((x) => x.key === key) ?? s.types.flatMap((x) => x.attributes).find((x) => x.key === key);
}

function attrDef(s: IotState, a: Alert) {
  return attrDefFor(s, a.deviceId, a.attr);
}

interface Filters {
  status: StatusFilter;
  severity: SevFilter;
  location: string;
  typeId: string;
  range: RangeFilter;
  q: string;
}

const DEFAULT_FILTERS: Filters = { status: "open", severity: "all", location: "", typeId: "", range: "all", q: "" };

type Params = Pick<URLSearchParams, "get">;

/** Requested location: ?entity= (the dashboard's filter) or ?location=. Validated in filtersFromUrl. */
function locationParam(params: Params): string | null {
  return params.get("entity") ?? params.get("location");
}

/** The query parameters that set filters. A change to any of them is a new view to apply. */
function filterQuery(params: Params): string {
  return ["entity", "location", "status", "severity"].map((k) => params.get(k) ?? "").join("|");
}

/** Whether two filter sets agree on everything the URL carries. */
function sameUrlFilters(a: Filters, b: Filters): boolean {
  return a.location === b.location && a.status === b.status && a.severity === b.severity;
}

/**
 * Mirror the link-settable filters (location, status, severity) in a query, so
 * a reload shows the list on screen. The location keeps the key the URL uses.
 */
function writeFilters(q: URLSearchParams, f: Filters) {
  const key = q.has("entity") ? "entity" : "location";
  if (f.location) {
    if (q.get(key) !== f.location) q.set(key, f.location);
    q.delete(key === "entity" ? "location" : "entity");
  } else {
    q.delete("entity");
    q.delete("location");
  }
  if (f.status !== DEFAULT_FILTERS.status) q.set("status", f.status);
  else q.delete("status");
  if (f.severity !== DEFAULT_FILTERS.severity) q.set("severity", f.severity);
  else q.delete("severity");
}

/**
 * Rewrite the current query in place: no navigation, history entry or server
 * round trip. The App Router syncs replaceState into useSearchParams; null
 * state lets it attach its own (its internal entries are left alone).
 */
function replaceQuery(edit: (q: URLSearchParams) => void) {
  const q = new URLSearchParams(window.location.search);
  const before = q.toString();
  edit(q);
  const qs = q.toString();
  if (qs === before) return;
  window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
}

/** Filters implied by the URL. A ?focus= alert always lands in the visible list. */
function filtersFromUrl(params: Params, s: IotState): Filters {
  const loc = locationParam(params);
  const location = loc && s.entities.some((e) => e.id === loc) ? loc : "";
  const focusId = params.get("focus");
  const focused = focusId ? s.alerts.find((a) => a.id === focusId) : undefined;
  if (focused) {
    const keepLocation = location !== "" && descendantIds(s.entities, location).has(focused.entityId);
    return { ...DEFAULT_FILTERS, location: keepLocation ? location : "", status: focused.status === "resolved" ? "resolved" : "open" };
  }
  const st = params.get("status") as StatusFilter | null;
  const sev = params.get("severity") as SevFilter | null;
  return {
    ...DEFAULT_FILTERS,
    location,
    status: st && STATUS_VALUES.includes(st) ? st : "open",
    severity: sev && SEV_VALUES.includes(sev) ? sev : "all",
  };
}

export function AlertsScreen() {
  const { s, engine } = useIotReady();
  const params = useSearchParams();
  const focusParam = params.get("focus");
  const urlFilters = filterQuery(params);

  const [f, setF] = useState<Filters>(() => filtersFromUrl(params, s));
  const [detail, setDetail] = useState<string | null>(focusParam);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [reviewer, setReviewer] = useState(REVIEWERS[0]);
  const [resolving, setResolving] = useState<string[] | null>(null);

  // A same-page navigation (an alert toast, the Alerts nav link, back/forward)
  // changes the URL without remounting this screen.
  const [seen, setSeen] = useState({ focus: focusParam, filters: urlFilters });
  if (seen.focus !== focusParam || seen.filters !== urlFilters) {
    setSeen({ focus: focusParam, filters: urlFilters });
    const newFocus = focusParam !== seen.focus ? focusParam : null;
    const next = filtersFromUrl(params, s);
    if (newFocus) {
      // A link to an alert opens it, with filters that put its row in the list.
      if (s.alerts.some((a) => a.id === newFocus)) {
        setF(next);
        setSelected(new Set());
      }
      setDetail(newFocus);
    } else {
      // Going back from an alert link closes the detail that link opened.
      if (seen.focus && !focusParam && detail === seen.focus) setDetail(null);
      // The URL this screen writes already matches its filters; any other is applied.
      if (!sameUrlFilters(next, f)) {
        setF(next);
        setSelected(new Set());
      }
    }
  }

  /** Apply filters and mirror the link-settable ones in the URL, so a reload shows the same list. */
  const applyFilters = (next: Filters) => {
    setF(next);
    replaceQuery((q) => writeFilters(q, next));
  };

  // Closing the detail drops ?focus= so a reload does not reopen it and a later
  // link to the same alert opens it again. A focus link may have widened the
  // filters to show its row; the URL is brought in line with what is on screen.
  const closeDetail = () => {
    setDetail(null);
    replaceQuery((q) => {
      q.delete("focus");
      writeFilters(q, f);
    });
  };

  const counts = alertCounts(s.alerts);

  // Location options: each country followed by its sites, plus the current
  // location when a link filtered by another level (e.g. a state).
  const locations = useMemo(() => {
    const out: { id: string; label: string }[] = [];
    for (const root of childrenOf(s.entities, null)) {
      out.push({ id: root.id, label: root.name });
      const under = descendantIds(s.entities, root.id);
      for (const e of s.entities) {
        if (e.id !== root.id && under.has(e.id) && (e.level === "Site" || e.id === f.location)) out.push({ id: e.id, label: `- ${e.name}` });
      }
    }
    return out;
  }, [s.entities, f.location]);

  const filtered = useMemo(() => {
    const loc = f.location ? descendantIds(s.entities, f.location) : null;
    const since = f.range === "24h" ? s.now - 24 * HOUR : f.range === "7d" ? s.now - 7 * 24 * HOUR : -Infinity;
    const q = f.q.trim().toLowerCase();
    return s.alerts.filter((a) => {
      if (f.status === "open" ? !isOpen(a) : f.status !== "all" && a.status !== f.status) return false;
      if (f.severity !== "all" && a.severity !== f.severity) return false;
      if (loc && !loc.has(a.entityId)) return false;
      if (f.typeId && s.devices.find((d) => d.id === a.deviceId)?.typeId !== f.typeId) return false;
      if (a.lastT < since) return false;
      if (q && !`${a.id} ${a.deviceId} ${a.message} ${a.ruleName}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [s.alerts, s.entities, s.devices, s.now, f]);

  const visibleSelected = filtered.filter((a) => selected.has(a.id));
  const allChecked = filtered.length > 0 && visibleSelected.length === filtered.length;
  const filtersActive = JSON.stringify({ ...f, status: "open" }) !== JSON.stringify(DEFAULT_FILTERS) || f.status !== "open";

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allChecked ? new Set() : new Set(filtered.map((a) => a.id)));
  const setFilter = <K extends keyof Filters>(k: K, v: Filters[K]) => applyFilters({ ...f, [k]: v });

  const ack = (ids: string[]) => {
    engine.ackAlerts(ids, reviewer);
    setSelected(new Set());
  };

  const countCards: { key: string; label: string; icon: string; value: number; tone: string; pressed: boolean; apply: () => void }[] = [
    { key: "active", label: "Active", icon: "alerts", value: counts.active, tone: counts.active ? "critical" : "ok", pressed: f.status === "active" && f.severity === "all", apply: () => applyFilters({ ...f, status: "active", severity: "all" }) },
    { key: "ack", label: "Acknowledged", icon: "check", value: counts.acknowledged, tone: "neutral", pressed: f.status === "acknowledged", apply: () => applyFilters({ ...f, status: "acknowledged", severity: "all" }) },
    { key: "resolved", label: "Resolved", icon: "check", value: counts.resolved, tone: "ok", pressed: f.status === "resolved", apply: () => applyFilters({ ...f, status: "resolved", severity: "all" }) },
    { key: "crit", label: "Critical open", icon: "warn", value: counts.critical, tone: counts.critical ? "critical" : "ok", pressed: f.status === "open" && f.severity === "critical", apply: () => applyFilters({ ...f, status: "open", severity: "critical" }) },
  ];

  return (
    <div className={`stack-6 ${css.page}`}>
      <PageHeader
        eyebrow="05 · Alert management"
        icon="alerts"
        title="Alerts"
        subtitle="Every rule hit lands here. Repeats fold into the open alert; acknowledge to show someone owns it, resolve with a note to close it."
        right={
          <button className="btn" onClick={() => downloadCsv(`alerts-${stamp(s.now)}.csv`, alertsCsv(s, filtered))} disabled={filtered.length === 0}>
            <Icon name="download" />
            Export {filtered.length} as CSV
          </button>
        }
      />

      <div className={`${css.counts} reveal`} data-d="1">
        {countCards.map((c) => (
          <button key={c.key} type="button" className={`panel stat ${css.countBtn}`} data-tone={c.tone} aria-pressed={c.pressed} onClick={c.apply}>
            <span className="stat-label">
              <Icon name={c.icon} size={14} />
              {c.label}
            </span>
            <span className="stat-value">{c.value}</span>
            <span className="stat-sub">{c.pressed ? "Filter applied" : "Click to filter"}</span>
          </button>
        ))}
      </div>

      <section className="panel reveal" data-d="2" aria-label="Alert inbox">
        <div className={css.statusTabs}>
          <Tabs
            label="Alert status"
            value={f.status}
            onChange={(v) => setFilter("status", v)}
            tabs={[
              { id: "open", label: "Open", count: counts.open },
              { id: "active", label: "Active", count: counts.active },
              { id: "acknowledged", label: "Acknowledged", count: counts.acknowledged },
              { id: "resolved", label: "Resolved", count: counts.resolved },
              { id: "all", label: "All", count: s.alerts.length },
            ]}
          />
        </div>
        <div className={`toolbar ${css.toolbar}`}>
          <span className="search">
            <Icon name="search" size={14} />
            <input type="text" value={f.q} onChange={(e) => setFilter("q", e.target.value)} placeholder="Search id, device, message" aria-label="Search alerts" />
          </span>
          <Segmented
            label="Severity"
            small
            value={f.severity}
            onChange={(v) => setFilter("severity", v)}
            options={[
              { id: "all", label: "All severities" },
              { id: "critical", label: "Critical" },
              { id: "warning", label: "Warning" },
              { id: "info", label: "Info" },
            ]}
          />
          <select value={f.location} onChange={(e) => setFilter("location", e.target.value)} aria-label="Location">
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          <select value={f.typeId} onChange={(e) => setFilter("typeId", e.target.value)} aria-label="Device type">
            <option value="">All device types</option>
            {s.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <Segmented
            label="Time range"
            small
            value={f.range}
            onChange={(v) => setFilter("range", v)}
            options={[
              { id: "24h", label: "24 h" },
              { id: "7d", label: "7 days" },
              { id: "all", label: "All time" },
            ]}
          />
          {filtersActive && (
            <button className="btn btn-ghost btn-sm" onClick={() => applyFilters(DEFAULT_FILTERS)}>
              Clear filters
            </button>
          )}
        </div>

        {visibleSelected.length > 0 && (
          <div className={css.bulk} role="region" aria-label="Bulk actions">
            <strong>{visibleSelected.length} selected</strong>
            <span style={{ opacity: 0.7 }}>as</span>
            <select value={reviewer} onChange={(e) => setReviewer(e.target.value)} aria-label="Reviewer">
              {REVIEWERS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <button className="btn btn-sm" onClick={() => ack(visibleSelected.filter((a) => a.status === "active").map((a) => a.id))} disabled={!visibleSelected.some((a) => a.status === "active")}>
              <Icon name="check" />
              Acknowledge
            </button>
            <button className="btn btn-sm btn-primary" onClick={() => setResolving(visibleSelected.filter(isOpen).map((a) => a.id))} disabled={!visibleSelected.some(isOpen)}>
              Resolve…
            </button>
            <button className="btn btn-sm btn-ghost" style={{ color: "#c9d8dc" }} onClick={() => setSelected(new Set())}>
              Clear selection
            </button>
          </div>
        )}

        {filtered.length === 0 ? (
          <EmptyState
            icon="alerts"
            title="No alerts match these filters"
            body={f.status === "open" && !filtersActive ? "Nothing is open right now. Run a scenario on a device to see the rule engine raise one." : "Try a wider time range or another status."}
            action={
              filtersActive ? (
                <button className="btn" onClick={() => applyFilters(DEFAULT_FILTERS)}>
                  Clear filters
                </button>
              ) : (
                <Link className="btn" href="/devices">
                  Go to devices
                </Link>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <label className={css.checkHit}>
                      <input type="checkbox" className={css.check} checked={allChecked} onChange={toggleAll} aria-label="Select all visible alerts" />
                    </label>
                  </th>
                  <th>Severity</th>
                  <th>Alert</th>
                  <th>Device</th>
                  <th>Location</th>
                  <th className="num-cell">Value</th>
                  <th>Threshold</th>
                  <th className="num-cell">Hits</th>
                  <th>Last seen</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => {
                  const def = attrDef(s, a);
                  const rowCls = [a.status !== "resolved" && a.severity === "critical" ? "row-critical" : a.status !== "resolved" && a.severity === "warning" ? "row-warning" : "", s.now - a.t < 10_000 ? "row-new" : ""].filter(Boolean).join(" ");
                  return (
                    <tr key={a.id} className={rowCls || undefined} onClick={() => setDetail(a.id)} aria-selected={selected.has(a.id)}>
                      <td onClick={(e) => e.stopPropagation()}>
                        <label className={css.checkHit}>
                          <input type="checkbox" className={css.check} checked={selected.has(a.id)} onChange={() => toggle(a.id)} aria-label={`Select ${a.id}`} />
                        </label>
                      </td>
                      <td>
                        <SeverityBadge severity={a.severity} />
                      </td>
                      <td>
                        <div className="col" style={{ gap: 2 }}>
                          <button
                            type="button"
                            className={css.msg}
                            title={a.message}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetail(a.id);
                            }}
                          >
                            {a.message}
                          </button>
                          <span className="t-meta">
                            <IdChip>{a.id}</IdChip> · {a.ruleName}
                          </span>
                        </div>
                      </td>
                      <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: "nowrap" }}>
                        <Link href={`/devices/${encodeURIComponent(a.deviceId)}`}>{a.deviceId}</Link>
                      </td>
                      <td className="t-meta">{siteOf(s.entities, a.entityId)?.name ?? "—"}</td>
                      <td className="num-cell" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                        {fmtVal(a.value, def?.decimals ?? 1)} <span className="t-meta">{def?.unit}</span>
                      </td>
                      <td className="mono t-meta" style={{ whiteSpace: "nowrap" }}>
                        {a.threshold}
                      </td>
                      <td className="num-cell">{a.occurrences}</td>
                      <td className={css.seen}>
                        <span>{relTime(a.lastT, s.now)}</span>
                        {relTime(a.t, s.now) !== relTime(a.lastT, s.now) && <span>first {relTime(a.t, s.now)}</span>}
                      </td>
                      <td>
                        <AlertStatusBadge status={a.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className={`spread wrap ${css.foot}`}>
          <span className="t-meta">
            Showing {filtered.length} of {s.alerts.length} alerts
          </span>
          <Honest>Alert state saved automatically</Honest>
        </div>
      </section>

      {/* One dialog at a time: the detail steps aside while its resolve form is open and returns after. */}
      {detail && !resolving && <AlertDetail id={detail} reviewer={reviewer} onReviewer={setReviewer} onClose={closeDetail} onResolve={(id) => setResolving([id])} />}

      {resolving && (
        <ResolveModal
          ids={resolving}
          reviewer={reviewer}
          onClose={() => setResolving(null)}
          onDone={(by, note) => {
            engine.resolveAlerts(resolving, by, note);
            setReviewer(by);
            setResolving(null);
            setSelected(new Set());
          }}
        />
      )}
    </div>
  );
}

/* ---------------- resolve ---------------- */

function ResolveModal({ ids, reviewer, onClose, onDone }: { ids: string[]; reviewer: string; onClose: () => void; onDone: (by: string, note: string) => void }) {
  const [by, setBy] = useState(reviewer);
  const [note, setNote] = useState("");
  // Re-validated live after the first attempt, so the message clears once the note is long enough.
  const [tried, setTried] = useState(false);
  const noteOk = note.trim().length >= 4;
  const error = tried && !noteOk ? "Add a short resolution note so the history explains what was done." : null;
  const submit = () => {
    if (!noteOk) {
      setTried(true);
      return;
    }
    onDone(by, note.trim());
  };
  return (
    <Modal
      open
      title={ids.length === 1 ? `Resolve ${ids[0]}` : `Resolve ${ids.length} alerts`}
      subtitle="A reviewer and a note are required."
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={submit}>
            <Icon name="check" />
            Resolve
          </button>
        </>
      }
    >
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Reviewer" full>
          <select value={by} onChange={(e) => setBy(e.target.value)}>
            {REVIEWERS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Resolution note" full hint="If the condition is still present, the rule will open a new alert on the next reading.">
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Coupling realigned; vibration back to 2.3 mm/s." />
        </Field>
        {error && (
          <div className="full form-error" role="alert">
            <Icon name="warn" size={14} />
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
}

/* ---------------- detail ---------------- */

function AlertDetail({ id, reviewer, onReviewer, onClose, onResolve }: { id: string; reviewer: string; onReviewer: (r: string) => void; onClose: () => void; onResolve: (id: string) => void }) {
  const { s, engine } = useIotReady();
  const a = s.alerts.find((x) => x.id === id);

  const chart = useMemo(() => {
    if (!a) return null;
    const device = s.devices.find((d) => d.id === a.deviceId);
    const type = device ? typeOf(s, device.typeId) : undefined;
    if (!device || !type) return null;
    const to = s.now;
    const hist = historySeries(device, type, a.attr, to - HOUR, to, MIN);
    // Splice in the live buffer (includes simulated readings) for the recent tail.
    const live = [...engine.liveSeries(device.id, a.attr)];
    const cut = live[0]?.t ?? to;
    return [...hist.filter((p) => p.t < cut), ...live.filter((p) => p.t >= to - HOUR)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a?.deviceId, a?.attr, s.now, engine]);

  if (!a) {
    return (
      <Modal open title="Alert not found" onClose={onClose}>
        <p className="t-body">
          {id} is not in the current alert history. It may have been cleared or resolved.
        </p>
      </Modal>
    );
  }

  const def = attrDef(s, a);
  const rule = s.rules.find((r) => r.id === a.ruleId);
  const device = s.devices.find((d) => d.id === a.deviceId);
  const path = entityPath(s.entities, a.entityId).map((e) => e.name).join(" › ");
  const logs = s.ruleLog.filter((l) => l.alertId === a.id).sort((x, y) => x.t - y.t);
  const repeats = logs.filter((l) => l.kind === "repeat");

  const unit = def?.unit ?? "";
  // The rule may have been edited since this alert opened. Its limits are drawn
  // only while they still describe this alert's attribute and condition.
  const ruleMatches = !!rule && rule.attr === a.attr && thresholdLabel(rule, unit) === a.threshold;
  const ruleDef = rule && !ruleMatches ? attrDefFor(s, a.deviceId, rule.attr) : undefined;
  const limits: Limit[] = [];
  if (rule && ruleMatches) {
    const tone = a.severity;
    const u = unit ? ` ${unit}` : "";
    if (rule.op === "range") {
      const lo = Math.min(rule.value, rule.value2 ?? rule.value);
      const hi = Math.max(rule.value, rule.value2 ?? rule.value);
      limits.push({ value: lo, label: `Low ${lo}${u}`, tone });
      limits.push({ value: hi, label: `High ${hi}${u}`, tone });
    } else if (rule.op !== "change") {
      limits.push({ value: rule.value, label: `Threshold ${rule.value}${u}`, tone });
    }
  }

  return (
    <Modal
      open
      width={760}
      title={a.message}
      subtitle={`${a.id} · ${a.ruleName}`}
      onClose={onClose}
      footer={
        <>
          {a.status !== "resolved" && (
            <label className="row" style={{ gap: 6, marginRight: "auto" }}>
              <span className="t-meta">Acting as</span>
              <select value={reviewer} onChange={(e) => onReviewer(e.target.value)} aria-label="Reviewer">
                {REVIEWERS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
          )}
          {a.status === "active" && (
            <button className="btn" onClick={() => engine.ackAlerts([a.id], reviewer)}>
              <Icon name="check" />
              Acknowledge
            </button>
          )}
          {a.status !== "resolved" && (
            <button className="btn btn-primary" onClick={() => onResolve(a.id)}>
              Resolve…
            </button>
          )}
          {a.status === "resolved" && (
            <button className="btn" onClick={onClose}>
              Close
            </button>
          )}
        </>
      }
    >
      <div className="stack-4">
        <div className="row wrap" style={{ gap: 8 }}>
          <SeverityBadge severity={a.severity} />
          <AlertStatusBadge status={a.status} />
          <span className="t-meta">{a.occurrences} rule hit{a.occurrences === 1 ? "" : "s"}</span>
        </div>

        <dl className={css.facts}>
          <dt>Device</dt>
          <dd>
            <Link href={`/devices/${encodeURIComponent(a.deviceId)}`}>
              {device?.name ?? a.deviceId} ({a.deviceId})
            </Link>
            {device && <span className="t-meta"> · {typeOf(s, device.typeId)?.name} · {device.connectivity}</span>}
          </dd>
          <dt>Location</dt>
          <dd>{path || "—"}</dd>
          <dt>Rule</dt>
          <dd>
            {rule ? (
              <Link href="/rules">
                {rule.id} · {rule.name}
              </Link>
            ) : (
              <>
                {a.ruleId} <span className="t-meta">(rule deleted)</span>
              </>
            )}
            {" · "}
            <span className="mono t-meta" style={{ whiteSpace: "nowrap" }}>
              {a.threshold}
            </span>
            {rule && !ruleMatches && (
              <span className={css.factNote}>
                Rule since changed to <span className="mono">{thresholdLabel(rule, ruleDef?.unit ?? "")}</span> on {ruleDef?.name.toLowerCase() ?? rule.attr} after this alert opened.
              </span>
            )}
          </dd>
          <dt>Latest value</dt>
          <dd>
            <strong>
              {fmtVal(a.value, def?.decimals ?? 1)} {def?.unit}
            </strong>{" "}
            <span className="t-meta">({def?.name ?? a.attr})</span>
          </dd>
          {a.note && (
            <>
              <dt>Note</dt>
              <dd>{a.note}</dd>
            </>
          )}
        </dl>

        {chart && chart.length > 1 && (
          <div className="panel" style={{ padding: "10px 12px 4px" }}>
            <div className="spread" style={{ marginBottom: 4 }}>
              <span className="t-meta" style={{ fontWeight: 600 }}>
                {def?.name ?? a.attr} · last hour
              </span>
              <span className="t-meta">Deterministic history + live buffer</span>
            </div>
            <TimeSeriesChart points={chart} unit={def?.unit ?? ""} decimals={def?.decimals ?? 1} limits={limits} height={180} label={`${def?.name ?? a.attr} for ${a.deviceId}, last hour`} from={s.now - HOUR} to={s.now} color={a.severity === "critical" ? "#b42318" : "#0a6b63"} />
          </div>
        )}

        <div>
          <h3 className="kicker" style={{ marginBottom: 10 }}>
            Timeline
          </h3>
          <ol className={css.timeline}>
            <li data-kind="opened">
              <strong>Alert opened</strong>: {fmtVal(logs.find((l) => l.kind === "opened")?.value ?? a.value, def?.decimals ?? 1)} {def?.unit} breached {a.threshold}
              <span className="when">{fmtClock(a.t)}</span>
            </li>
            {a.occurrences > 1 && (
              <li data-kind="repeat">
                <strong>Repeated {a.occurrences - 1} time{a.occurrences === 2 ? "" : "s"}</strong>
                {repeats.length > 0 ? ` (${repeats.length} logged)` : ""}, folded into this alert
                <span className="when">Last hit {fmtClock(a.lastT)} · {relTime(a.lastT, s.now)}</span>
              </li>
            )}
            {a.ackAt && (
              <li data-kind="acknowledged">
                <strong>Acknowledged</strong> by {a.ackBy}
                <span className="when">{fmtClock(a.ackAt)}</span>
              </li>
            )}
            {a.resolvedAt ? (
              <li data-kind="resolved">
                <strong>Resolved</strong> by {a.resolvedBy}
                {a.note ? `: “${a.note}”` : ""}
                <span className="when">{fmtClock(a.resolvedAt)}</span>
              </li>
            ) : (
              <li data-kind="pending">
                <span className="muted">{a.status === "active" ? "Awaiting acknowledgement" : "Awaiting resolution"}</span>
              </li>
            )}
          </ol>
        </div>

        <div className="row wrap" style={{ gap: 8 }}>
          <Link className="btn btn-sm" href={`/devices/${encodeURIComponent(a.deviceId)}`}>
            <Icon name="devices" />
            Device dashboard
          </Link>
          {a.deviceId === "GEN-07" && (
            <Link className="btn btn-sm" href="/investigations/INV-2007">
              <Icon name="finding" />
              Open investigation
            </Link>
          )}
        </div>
      </div>
    </Modal>
  );
}
