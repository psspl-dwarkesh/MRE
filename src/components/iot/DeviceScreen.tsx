"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useIotReady } from "@/lib/iot/IotProvider";
import type { AttributeDef, Rule } from "@/lib/iot/types";
import { entityPath, fmtClock, fmtVal, healthMap, isOpen, relTime, typeOf } from "@/lib/iot/select";
import { RANGES, seriesStats, type Point, type RangeKey, type SeriesStats } from "@/lib/iot/history";
import { ruleApplies, thresholdLabel } from "@/lib/iot/rules";
import { downloadCsv, stamp, telemetryCsv } from "@/lib/iot/export";
import { Icon } from "@/components/ui";
import { AlertStatusBadge, Conn, EmptyState, Field, HealthBadge, IdChip, LiveTag, Modal, Segmented, SeverityBadge, Toggle } from "./kit";
import { TimeSeriesChart, type Limit } from "./charts";
import { DeviceIcon } from "./DeviceIcon";

type View = "live" | RangeKey;

function limitsFor(rules: Rule[], attr: AttributeDef): Limit[] {
  const out: Limit[] = [];
  for (const r of rules) {
    if (r.attr !== attr.key) continue;
    const tone = r.severity === "critical" ? "critical" : r.severity === "warning" ? "warning" : "info";
    if (r.op === "gt" || r.op === "lt" || r.op === "sustained") out.push({ value: r.value, label: `${r.id} ${r.op === "lt" ? "<" : ">"} ${r.value}`, tone });
    if (r.op === "range") {
      out.push({ value: r.value2 ?? r.value, label: `${r.id} max ${r.value2}`, tone });
    }
  }
  return out.slice(0, 3);
}

type Tone = "critical" | "warning" | undefined;

/** Is the value on the wrong side of the rule right now? Sustained rules count before their window completes. */
function breaches(r: Rule, v: number): boolean {
  switch (r.op) {
    case "gt":
    case "sustained":
      return v > r.value;
    case "lt":
      return v < r.value;
    case "range":
      return v < Math.min(r.value, r.value2 ?? r.value) || v > Math.max(r.value, r.value2 ?? r.value);
    default:
      // Equality and sudden-change rules describe events, not a level to colour.
      return false;
  }
}

/**
 * Colour of a live reading tile. A breached warning or critical rule decides
 * first, then the attribute's operating range. The near-limit band is the top
 * 8 % of the range but never reaches down to the attribute's nominal operating
 * point, so a generator set at its synchronous 1,500 RPM stays neutral.
 */
function readingTone(v: number | null | undefined, a: AttributeDef, rules: Rule[]): Tone {
  if (v == null || !Number.isFinite(v)) return undefined;
  if (v > a.max) return "critical";
  let ruleTone: Tone = undefined;
  for (const r of rules) {
    if (r.attr !== a.key || r.severity === "info" || !breaches(r, v)) continue;
    if (r.severity === "critical") return "critical";
    ruleTone = "warning";
  }
  if (ruleTone) return ruleTone;
  if (v < a.min) return "warning";
  const warnAt = Math.max(a.max - (a.max - a.min) * 0.08, a.simBase + (a.max - a.simBase) / 2);
  return v >= warnAt ? "warning" : undefined;
}

/** Longest time one live reading stands for: the platform heartbeat. */
const LIVE_STEP = 5000;

/**
 * Stats over the live buffer. Min, max and counts cover every reading; the
 * average is time-weighted (each reading counts until the next one, capped at
 * the heartbeat), so a burst of fast readings does not outweigh the
 * five-second heartbeat before it.
 */
function liveStats(points: readonly Point[]): SeriesStats {
  const base = seriesStats([...points]);
  let sum = 0;
  let weight = 0;
  let gap = LIVE_STEP;
  for (let i = 0; i < points.length; i++) {
    const next = points[i + 1];
    if (next) gap = Math.min(LIVE_STEP, Math.max(0, next.t - points[i].t)) || gap;
    const v = points[i].v;
    if (v == null || !Number.isFinite(v)) continue;
    sum += v * gap;
    weight += gap;
  }
  return weight > 0 ? { ...base, avg: sum / weight } : base;
}

/** "1-min", "10-min", "1-hour": the averaging step of a range view. */
function stepLabel(step: number): string {
  return step >= 3_600_000 ? `${step / 3_600_000}-hour` : `${step / 60_000}-min`;
}

export function DeviceScreen({ id }: { id: string }) {
  const { s, engine } = useIotReady();
  const device = s.devices.find((d) => d.id === id);
  const type = device && typeOf(s, device.typeId);
  const [attrKey, setAttrKey] = useState<string | null>(null);
  const [view, setView] = useState<View>("live");
  const [editing, setEditing] = useState(false);
  const router = useRouter();

  if (!device || !type) {
    return (
      <div className="panel">
        <EmptyState
          icon="devices"
          title={`Device ${id} is not registered`}
          body="It may have been removed, or the link is mistyped."
          action={
            <Link className="btn btn-sm" href="/devices">
              Back to registry
            </Link>
          }
        />
      </div>
    );
  }

  const attr = type.attributes.find((a) => a.key === attrKey) ?? type.attributes[0];
  const health = healthMap(s)[device.id];
  const latest = s.latest[device.id];
  const path = entityPath(s.entities, device.entityId);
  const rules = s.rules.filter((r) => ruleApplies(r, device, type, r.attr));
  const alerts = s.alerts.filter((a) => a.deviceId === device.id);
  const openAlerts = alerts.filter(isOpen);

  return (
    <div className="stack-6">
      <div className="reveal">
        <Link href="/devices" className="t-meta row" style={{ gap: 4, marginBottom: 10 }}>
          <Icon name="back" size={12} /> Devices
        </Link>
        <div className="spread wrap" style={{ alignItems: "flex-end" }}>
          <div className="row" style={{ gap: 14 }}>
            <DeviceIcon kind={type.icon} size={56} spin={type.icon === "genset" && device.connectivity === "online"} />
            <div className="col" style={{ gap: 4 }}>
              <span className="eyebrow">
                <Icon name="devices" size={14} /> 03 · Device dashboard
              </span>
              <h1 className="page-title">{device.name}</h1>
              <div className="row wrap" style={{ gap: 8 }}>
                <IdChip>{device.id}</IdChip>
                <span className="t-meta">{type.name}</span>
                <span className="t-meta">·</span>
                <span className="t-meta">{path.map((p) => p.name).join(" › ")}</span>
              </div>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 10 }}>
            <HealthBadge health={health} />
            <Conn online={device.connectivity === "online"} label={device.connectivity === "online" ? `Online · ${relTime(device.lastSeen, s.now)}` : `Offline · last seen ${relTime(device.lastSeen, s.now)}`} />
            {device.id === "GEN-07" && (
              <Link href="/investigations/INV-2007" className="btn btn-sm">
                <Icon name="finding" size={14} /> Open investigation
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="grid-main-side">
        <div className="stack-4">
          <section className="panel" aria-labelledby="live-h">
            <div className="panel-head">
              <div className="col" style={{ gap: 2 }}>
                <h2 id="live-h" className="t-panel">
                  Live readings
                </h2>
                <span className="t-meta">{latest ? `Updated ${new Date(latest.t).toLocaleTimeString("en-GB")}` : "No readings yet"} · select a channel to chart it</span>
              </div>
              {device.connectivity === "online" ? <LiveTag label="5 s heartbeat" /> : <span className="badge badge-offline">Last known values</span>}
            </div>
            <div className="readings" style={{ padding: 14 }}>
              {type.attributes.map((a) => {
                const v = latest?.values[a.key];
                const tone = readingTone(v, a, rules);
                const pct = v == null ? 0 : Math.max(0, Math.min(100, ((v - a.min) / (a.max - a.min || 1)) * 100));
                return (
                  <button key={a.key} type="button" className="reading" aria-pressed={attr.key === a.key} data-tone={tone} onClick={() => setAttrKey(a.key)}>
                    {latest && <span className="rflash" key={latest.t} aria-hidden />}
                    <span className="rn">{a.name}</span>
                    <span className="rv">
                      {fmtVal(v, a.decimals)}
                      <small>{a.unit}</small>
                    </span>
                    <span className="rbar">
                      <i style={{ width: `${pct}%` }} />
                    </span>
                    <span className="t-meta" style={{ fontSize: 11 }}>
                      Range {a.min}–{a.max} {a.unit}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <ChartPanel deviceId={device.id} attr={attr} view={view} setView={setView} rules={rules} />

          <section className="panel" aria-labelledby="ah-h">
            <div className="panel-head">
              <h2 id="ah-h" className="t-panel">
                Alert history
              </h2>
              <span className="t-meta">
                {openAlerts.length} open · {alerts.length} total
              </span>
            </div>
            {alerts.length === 0 ? (
              <p className="t-meta" style={{ padding: 16 }}>
                No alerts for this device. Rules are evaluated on every reading.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table table-compact">
                  <thead>
                    <tr>
                      <th>Alert</th>
                      <th>Rule</th>
                      <th>Severity</th>
                      <th className="num-cell">Value</th>
                      <th>Hits</th>
                      <th>Last</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {alerts.slice(0, 12).map((a) => (
                      <tr key={a.id} onClick={() => router.push(`/alerts?focus=${a.id}`)}>
                        <td>
                          <Link href={`/alerts?focus=${a.id}`} className="mono" onClick={(e) => e.stopPropagation()}>
                            {a.id}
                          </Link>
                        </td>
                        <td>{a.ruleName}</td>
                        <td>
                          <SeverityBadge severity={a.severity} />
                        </td>
                        <td className="num-cell">
                          {fmtVal(a.value, 1)} <span className="t-meta">{a.threshold}</span>
                        </td>
                        <td className="num">{a.occurrences}</td>
                        <td className="t-meta">{relTime(a.lastT, s.now)}</td>
                        <td>
                          <AlertStatusBadge status={a.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <div className="stack-4">
          <section className="panel" aria-labelledby="meta-h">
            <div className="panel-head">
              <h2 id="meta-h" className="t-panel">
                Master & metadata
              </h2>
              <button className="btn btn-sm" onClick={() => setEditing(true)}>
                <Icon name="edit" size={13} /> Edit
              </button>
            </div>
            <dl className="stack-2" style={{ padding: 16, margin: 0 }}>
              {(
                [
                  ["Device type", <Link key="t" href="/devices?tab=types">{type.name}</Link>],
                  ["Location", <Link key="l" href={`/devices?tab=hierarchy&entity=${device.entityId}`}>{path.map((p) => p.name).join(" › ")}</Link>],
                  ["Manufacturer", device.meta.manufacturer],
                  ["Model", device.meta.model],
                  ["Serial", <span key="s" className="mono">{device.meta.serial}</span>],
                  ["Installed", device.meta.installedAt],
                  ["Coordinates", `${device.geo.lat.toFixed(4)}, ${device.geo.lng.toFixed(4)}`],
                  ["Last communication", fmtClock(device.lastSeen)],
                ] as [string, React.ReactNode][]
              ).map(([k, v]) => (
                <div key={k} className="spread" style={{ alignItems: "flex-start", gap: 16 }}>
                  <dt className="t-meta">{k}</dt>
                  <dd style={{ margin: 0, textAlign: "right" }}>{v}</dd>
                </div>
              ))}
            </dl>
            <div style={{ padding: "0 16px 14px" }}>
              <Toggle checked={device.connectivity === "online"} onChange={(v) => engine.setDeviceOnline(device.id, v)} label="Device connected" />
            </div>
          </section>

          <section className="panel" aria-labelledby="rules-h">
            <div className="panel-head">
              <h2 id="rules-h" className="t-panel">
                Rules watching this device
              </h2>
              <Link href="/rules" className="t-meta">
                Rule engine →
              </Link>
            </div>
            <ul style={{ listStyle: "none", margin: 0, padding: "6px 0" }}>
              {rules.length === 0 && <li className="t-meta" style={{ padding: "8px 16px" }}>No enabled rule covers this device.</li>}
              {rules.map((r) => {
                const a = type.attributes.find((x) => x.key === r.attr);
                return (
                  <li key={r.id} className="spread" style={{ padding: "8px 16px", gap: 10 }}>
                    <span className="col">
                      <span style={{ fontWeight: 500 }}>{r.name}</span>
                      <span className="t-meta">
                        {a?.name} {thresholdLabel(r, a?.unit ?? "")}
                      </span>
                    </span>
                    <SeverityBadge severity={r.severity} />
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
      {/* Mounted only while editing, so every opening starts from the saved values and Cancel discards the draft. */}
      {editing && <MetaModal key={device.id} onClose={() => setEditing(false)} deviceId={device.id} />}
    </div>
  );
}

/* ---------------- chart ---------------- */

function ChartPanel({ deviceId, attr, view, setView, rules }: { deviceId: string; attr: AttributeDef; view: View; setView: (v: View) => void; rules: Rule[] }) {
  const { s, engine } = useIotReady();
  const device = s.devices.find((d) => d.id === deviceId)!;
  const type = typeOf(s, device.typeId)!;
  // The first request creates the buffers of all the device's channels, and the
  // engine appends to them in place, so read the buffer on every render.
  const live = engine.liveSeries(deviceId, attr.key);
  // s.now advances once a second; readings ingested since then still belong in the window.
  const now = Math.max(s.now, live.at(-1)?.t ?? s.now);
  const range = view === "live" ? null : RANGES[view];
  // Range views: deterministic history joined to every reading actually ingested
  // (heartbeats and faster reports), averaged per step; min and max stay raw.
  const { points, stats } = range ? engine.rangeSeries(deviceId, attr.key, now - range.span, now, range.step) : { points: [...live], stats: liveStats(live) };
  const limits = limitsFor(rules, attr);
  const exportCsv = () => {
    const series: Record<string, Point[]> = {};
    for (const a of type.attributes) {
      series[a.key] = range ? engine.rangeSeries(deviceId, a.key, now - range.span, now, range.step).points : [...engine.liveSeries(deviceId, a.key)];
    }
    downloadCsv(`telemetry-${device.id}-${view}-${stamp(now)}.csv`, telemetryCsv(s, device.id, series));
  };

  return (
    <section className="panel" aria-labelledby="chart-h">
      <div className="panel-head wrap">
        <div className="col" style={{ gap: 2 }}>
          <h2 id="chart-h" className="t-panel">
            {attr.name} <span className="t-meta">({attr.unit})</span>
          </h2>
          <span className="t-meta">{range ? `${range.label} · history joined to the ingested readings, ${stepLabel(range.step)} averages` : "Live buffer · last few minutes of ingested readings"}</span>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Segmented
            small
            label="Time range"
            value={view}
            onChange={setView}
            options={[{ id: "live", label: "Live" }, ...(Object.keys(RANGES) as RangeKey[]).map((k) => ({ id: k, label: k }))]}
          />
          <button className="btn btn-sm" onClick={exportCsv}>
            <Icon name="download" size={13} /> CSV
          </button>
        </div>
      </div>
      <div style={{ padding: "12px 14px 4px" }}>
        {points.length < 2 ? (
          <EmptyState icon="pulse" title="Waiting for readings" body="The live buffer fills as the device reports." />
        ) : (
          <TimeSeriesChart points={points} unit={attr.unit} decimals={attr.decimals} limits={limits} label={`${attr.name} over time`} />
        )}
      </div>
      {/* Two-up on phones, one row of four once there is room. */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", padding: "4px 16px 16px", gap: 10 }}>
        {(
          [
            ["Minimum", stats.min],
            ["Maximum", stats.max],
            ["Average", stats.avg],
          ] as const
        ).map(([k, v]) => (
          <div key={k} className="panel" style={{ padding: "8px 12px", boxShadow: "none" }}>
            <div className="t-meta">{k}</div>
            <div className="num" style={{ fontSize: 18, fontWeight: 620 }}>
              {fmtVal(v, attr.decimals)} <span className="t-meta">{attr.unit}</span>
            </div>
          </div>
        ))}
        <div className="panel" style={{ padding: "8px 12px", boxShadow: "none" }}>
          <div className="t-meta">Readings · missing</div>
          <div className="num" style={{ fontSize: 18, fontWeight: 620 }}>
            {stats.count} <span className="t-meta">· {stats.missing}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------- metadata ---------------- */

/** Rendered only while editing: the draft starts from the device's saved values on every opening. */
function MetaModal({ onClose, deviceId }: { onClose: () => void; deviceId: string }) {
  const { s, engine } = useIotReady();
  const d = s.devices.find((x) => x.id === deviceId)!;
  const [draft, setDraft] = useState(() => ({ name: d.name, ...d.meta }));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${d.name}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              const { name, ...meta } = draft;
              engine.updateDevice(d.id, { name: name.trim() || d.name, meta });
              onClose();
            }}
          >
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        {(
          [
            ["name", "Device name"],
            ["manufacturer", "Manufacturer"],
            ["model", "Model"],
            ["serial", "Serial"],
            ["installedAt", "Installed (YYYY-MM-DD)"],
          ] as const
        ).map(([k, label]) => (
          <Field key={k} label={label}>
            <input type="text" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
    </Modal>
  );
}
