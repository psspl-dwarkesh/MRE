"use client";

// SOW screen 06 — Data processing & performance. Every figure here is measured
// in the viewer's browser; SOW targets are shown as targets only.

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useIotReady } from "@/lib/iot/IotProvider";
import { percentile } from "@/lib/iot/ingest";
import { SCENARIOS, INTERVALS, DURATIONS, DEFAULT_DURATION } from "@/lib/iot/sim";
import { MIN_TIMED_MS, STRESS_PRESETS } from "@/lib/iot/stress";
import { alertCounts, childrenOf, devicesUnder, fmtClock } from "@/lib/iot/select";
import type { Scenario, Simulation, StressResult } from "@/lib/iot/types";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { EmptyState, Honest, LiveTag, Segmented, Stat } from "./kit";
import { BarList, RateBars, Sparkline } from "./charts";
import css from "./processing.module.css";

const n0 = (v: number) => Math.round(v).toLocaleString("en-GB");
// Browser timers are coarse (~0.1 ms), so sub-resolution values read as "< 0.1".
const ms = (v: number) => (v < 0.1 ? "< 0.1" : v < 10 ? v.toFixed(2) : v.toFixed(1));
/** Stress-run duration in ms: short runs keep their decimals instead of rounding to "0". */
const fmtDuration = (v: number) => (v < 0.1 ? "< 0.1" : v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : n0(v));
/** Approximate rate: one decimal below 10 so small fleets do not round to 0 or 1. */
const fmtRate = (v: number) => (v < 10 ? v.toFixed(1) : n0(v));

/* Stress-test limits. A run shorter than MIN_TIMED_MS (from stress.ts) is below
   what a browser timer can resolve reliably, so it gets no throughput figure.
   Only runs of SUSTAINED_MIN_READINGS or more count towards the SOW "sustained
   ingestion" comparison. The largest preset is the suggested next step when no
   run qualifies: it is big enough to take well over MIN_TIMED_MS anywhere. */
const SUSTAINED_MIN_READINGS = 10_000;
const LARGEST_PRESET = STRESS_PRESETS.reduce((a, b) => (b.opts.devices * b.opts.readingsPerDevice > a.opts.devices * a.opts.readingsPerDevice ? b : a));
const MAX_STRESS_DEVICES = 50_000;
const MAX_READINGS_PER_DEVICE = 200;

/** Throughput of a stress run, or null when the run was too short to time. */
const timedRate = (r: StressResult): number | null => (r.readingsPerSec != null && r.durationMs >= MIN_TIMED_MS ? r.readingsPerSec : null);

const mmss = (msLeft: number) => {
  const s = Math.max(0, Math.round(msLeft / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const scenarioName = (id: Scenario) => SCENARIOS.find((x) => x.id === id)?.name ?? id;

export function ProcessingScreen() {
  const { s } = useIotReady();
  const ing = s.ingest;

  const rate5 = ing.rate.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const peak = Math.max(0, ...ing.rate);
  const sortedLat = useMemo(() => [...ing.latency].sort((a, b) => a - b), [ing.latency]);
  // No samples means nothing has been measured yet; never show percentile([]) = 0 as "< 0.1 ms".
  const hasLat = sortedLat.length > 0;
  const p50 = percentile(sortedLat, 50);
  const p95 = percentile(sortedLat, 95);
  const total = ing.accepted + ing.failed;
  const failPct = total ? (ing.failed / total) * 100 : 0;
  const running = s.sims.filter((x) => x.status === "running");
  const open = alertCounts(s.alerts).open;
  const reasons = Object.entries(ing.failedReasons).sort((a, b) => b[1] - a[1]);

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="06 · Data processing"
        icon="processing"
        title="Processing & performance"
        subtitle="Ingestion, validation and rule evaluation running live in this preview. Start concurrent simulations or a bulk stress test and watch the pipeline respond."
        right={<Honest>Measured in this browser · single thread</Honest>}
      />

      <div className={css.stats}>
        <Stat
          label="Ingestion rate"
          icon="pulse"
          value={n0(rate5)}
          sub="readings/s · 5 s average"
          spark={<Sparkline values={ing.rate.slice(-30)} width={70} height={24} />}
        />
        <Stat label="Peak rate" icon="bolt" value={n0(peak)} sub="readings/s · last 60 s" />
        <Stat
          label="Processing latency"
          icon="clock"
          value={
            hasLat ? (
              <>
                {ms(p50)}
                <span style={{ fontSize: 14, fontWeight: 500, color: "var(--muted)" }}> ms</span>
              </>
            ) : (
              "—"
            )
          }
          sub={hasLat ? `p50 · p95 ${ms(p95)} ms · ${n0(sortedLat.length)} samples` : "No samples yet"}
        />
        <Stat label="Accepted records" icon="check" value={n0(ing.accepted)} sub={`since ${fmtClock(ing.startedAt).slice(-8)}`} tone="ok" />
        <Stat
          label="Failed records"
          icon="warn"
          value={n0(ing.failed)}
          sub={`${failPct.toFixed(2)} % of ${n0(total)}`}
          tone={ing.failed ? "warning" : "neutral"}
        />
        <Stat label="Running simulations" icon="play" value={running.length} sub={`${s.devices.length} devices registered`} href="#simulations" />
      </div>

      <div className={css.ingestGrid}>
        <section className="panel" aria-labelledby="ing-h">
          <div className="panel-head">
            <div className="col" style={{ gap: 2 }}>
              <h2 id="ing-h" className="t-panel">
                Ingestion pipeline
              </h2>
              <span className="t-meta">Validate → normalise → buffer → rule engine, per reading</span>
            </div>
            <LiveTag />
          </div>
          <div className="panel-pad stack-4">
            <Pipeline accepted={ing.accepted} failed={ing.failed} alerts={open} rate={rate5} />
            <div>
              <div className="spread wrap" style={{ marginBottom: 6, rowGap: 2 }}>
                <span className="kicker">Readings per second · last 60 s</span>
                <span className="t-meta num" style={{ whiteSpace: "nowrap" }}>
                  max {n0(peak)}
                </span>
              </div>
              <RateBars values={ing.rate} label="Readings accepted per second over the last 60 seconds" />
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="fail-h">
          <div className="panel-head">
            <div className="col" style={{ gap: 2 }}>
              <h2 id="fail-h" className="t-panel">
                Failed records
              </h2>
              <span className="t-meta">Rejected before storage, with the reason</span>
            </div>
            <span className="badge badge-neutral num">{failPct.toFixed(2)} % failure</span>
          </div>
          <div className="panel-pad">
            {reasons.length ? (
              <BarList
                items={reasons.map(([label, value]) => ({
                  label,
                  value,
                  display: n0(value),
                  tone: label === "Out of physical range" || label === "Malformed value" ? "critical" : "warning",
                }))}
              />
            ) : (
              <EmptyState
                icon="check"
                title="No failed records yet"
                body="Start a “Missing data / disconnects” simulation to see dropped heartbeats, null values and malformed payloads rejected here."
              />
            )}
            <p className="t-meta" style={{ marginTop: 14 }}>
              Rules: a value must be present, numeric, and inside the attribute&apos;s plausible physical range (operating range widened 1× below and 1.5× above). Rejected readings never reach the rule engine.
            </p>
          </div>
        </section>
      </div>

      <SimulationsPanel />

      <div className="grid-2" style={{ alignItems: "start" }}>
        <StressPanel />
        <TargetsPanel p95={hasLat ? p95 : null} />
      </div>
    </div>
  );
}

/* ---------------- animated pipeline ---------------- */

// Wide panels get the horizontal SVG diagram. Below ~480 px of panel width the
// SVG would scale its labels under 9 px, so a vertical list with the same
// figures replaces it (switched by a container query in the CSS module).
function Pipeline({ accepted, failed, alerts, rate }: { accepted: number; failed: number; alerts: number; rate: number }) {
  const nodes = [
    { x: 46, label: "Devices", sub: `${n0(rate)}/s`, icon: "devices" },
    { x: 168, label: "Validate", sub: `${n0(accepted + failed)}`, icon: "check" },
    { x: 290, label: "Normalise", sub: `${n0(accepted)} ok`, icon: "layers" },
    { x: 412, label: "Rule engine", sub: "evaluating", icon: "rules" },
    { x: 534, label: "Alerts", sub: `${alerts} open`, icon: "alerts" },
  ];
  const y = 52;
  const summary = `Pipeline: ${n0(accepted)} accepted, ${n0(failed)} failed, ${alerts} open alerts`;
  const alerting = (i: number) => i === nodes.length - 1 && alerts > 0;
  return (
    <div className={css.pipelineWrap}>
      <svg className={css.pipeline} viewBox="0 0 580 132" role="img" aria-label={summary}>
        <defs>
          <linearGradient id="pp-node" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#eef6f4" />
          </linearGradient>
        </defs>
        {nodes.slice(0, -1).map((n, i) => (
          <g key={n.label}>
            <line x1={n.x + 34} x2={nodes[i + 1].x - 34} y1={y} y2={y} stroke="#d3e1e4" strokeWidth={2} />
            <line className={css.flowLine} x1={n.x + 34} x2={nodes[i + 1].x - 34} y1={y} y2={y} stroke="#0a6b63" strokeWidth={4} />
          </g>
        ))}
        {/* reject branch from Validate */}
        <path d={`M168 ${y + 28} V112 H222`} fill="none" stroke="#ead9bd" strokeWidth={2} />
        <path className={css.flowFail} d={`M168 ${y + 28} V112 H222`} fill="none" stroke="#c27a12" strokeWidth={3.5} />
        <rect x={224} y={101} width={118} height={22} rx={11} fill="#fbefdc" stroke="#f0d9b5" />
        <text x={283} y={116} textAnchor="middle" fontSize={11.5} fontWeight={600} fill="#9a5b00">
          {n0(failed)} rejected
        </text>
        {nodes.map((n, i) => (
          <g key={n.label}>
            {alerting(i) && <circle className={css.nodeHalo} cx={n.x} cy={y} r={34} fill="#fbe7e5" />}
            <rect x={n.x - 32} y={y - 26} width={64} height={52} rx={14} fill="url(#pp-node)" stroke="#c7ded9" />
            <foreignObject x={n.x - 10} y={y - 18} width={20} height={20}>
              <span style={{ color: alerting(i) ? "#b42318" : "#005f59", display: "block", lineHeight: 0 }}>
                <Icon name={n.icon} size={20} />
              </span>
            </foreignObject>
            <text x={n.x} y={y + 15} textAnchor="middle" fontSize={11} fontWeight={600} fill="#172b38" className="num">
              {n.sub}
            </text>
            <text x={n.x} y={y - 34} textAnchor="middle" fontSize={12} fontWeight={600} fill="#4f606b">
              {n.label}
            </text>
          </g>
        ))}
      </svg>
      <ol className={css.pipelineList} aria-label={summary}>
        {nodes.map((n, i) => (
          <li key={n.label} className={css.pipeStep}>
            <span className={`${css.pipeIcon}${alerting(i) ? ` ${css.pipeIconAlert}` : ""}`} aria-hidden>
              <Icon name={n.icon} size={18} />
            </span>
            <span className={css.pipeLabel}>{n.label}</span>
            <span className={css.pipeMeta}>
              <span className="num">{n.sub}</span>
              {i === 1 && <span className={`${css.pipeReject} num`}>{n0(failed)} rejected</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------------- simulations ---------------- */

function SimulationsPanel() {
  const { s, engine } = useIotReady();
  const running = s.sims.filter((x) => x.status === "running");
  const recent = s.sims.filter((x) => x.status !== "running").slice(0, 10);
  const roots = childrenOf(s.entities, null);

  const [set, setSet] = useState("online");
  const [mix, setMix] = useState<Scenario[]>(["normal", "temp_ramp", "vibration"]);
  const [interval, setIvl] = useState<1 | 3 | 5>(3);
  const [duration, setDuration] = useState<number>(DEFAULT_DURATION);
  const [started, setStarted] = useState<number | null>(null);

  const ids = useMemo(() => {
    if (set === "online") return s.devices.filter((d) => d.connectivity === "online").map((d) => d.id);
    if (set.startsWith("type:")) return s.devices.filter((d) => d.typeId === set.slice(5)).map((d) => d.id);
    if (set.startsWith("root:")) return devicesUnder(s, set.slice(5)).map((d) => d.id);
    return [];
  }, [s, set]);

  // Every tick a simulation emits one reading per attribute of its device type,
  // so the expected rate is the selected devices' attribute count per interval.
  const perTick = useMemo(() => {
    const attrsByType = new Map(s.types.map((t) => [t.id, t.attributes.length]));
    const typeByDevice = new Map(s.devices.map((d) => [d.id, d.typeId]));
    return ids.reduce((n, id) => n + (attrsByType.get(typeByDevice.get(id) ?? "") ?? 0), 0);
  }, [ids, s.devices, s.types]);

  const toggle = (id: Scenario) => setMix((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const launch = () => {
    if (!ids.length || !mix.length) return;
    setStarted(engine.startFleetSim(ids, mix, interval, duration));
  };

  const typeName = (deviceId: string) => s.types.find((t) => t.id === s.devices.find((d) => d.id === deviceId)?.typeId)?.name ?? "";

  return (
    <div className="grid-main-side" id="simulations">
      <section className="panel" aria-labelledby="sims-h">
        <div className="panel-head">
          <div className="col" style={{ gap: 2 }}>
            <h2 id="sims-h" className="t-panel">
              Concurrent simulations
            </h2>
            <span className="t-meta">
              {running.length} running · each emits a full reading set per interval
            </span>
          </div>
          <button className={`btn btn-sm ${css.tapBtn}`} onClick={() => engine.stopAllSims()} disabled={!running.length}>
            <Icon name="stop" size={14} />
            Stop all
          </button>
        </div>
        {running.length ? (
          <div className="table-wrap">
            <table className={`table table-compact table-static ${css.runTable}`}>
              <thead>
                <tr>
                  <th>Simulation</th>
                  <th>Device</th>
                  <th>Scenario</th>
                  <th className="num-cell">Interval</th>
                  <th style={{ minWidth: 150 }}>Progress</th>
                  <th className="num-cell">Records</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {running.map((x) => (
                  <SimRow key={x.id} sim={x} now={s.now} typeName={typeName(x.deviceId)} onStop={() => engine.stopSim(x.id)} />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon="play" title="No simulations running" body="Launch a fleet simulation on the right, or start one from any device dashboard." />
        )}
        {recent.length > 0 && (
          <>
            <div className="panel-head" style={{ borderTop: "1px solid var(--border)" }}>
              <span className="kicker">Recent runs</span>
            </div>
            <div className="table-wrap">
              <table className={`table table-compact table-static ${css.runTable}`}>
                <thead>
                  <tr>
                    <th>Simulation</th>
                    <th>Device</th>
                    <th>Scenario</th>
                    <th className="num-cell">Interval</th>
                    <th className="num-cell">Duration</th>
                    <th className="num-cell">Records</th>
                    <th>Status</th>
                    <th>Ended</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((x) => (
                    <tr key={x.id}>
                      <td className="mono">{x.id}</td>
                      <td>
                        <Link href={`/devices/${encodeURIComponent(x.deviceId)}`} className={css.deviceLink}>
                          <span className={css.deviceId}>{x.deviceId}</span>
                        </Link>
                      </td>
                      <td>{scenarioName(x.scenario)}</td>
                      <td className="num-cell">{x.intervalSec} s</td>
                      <td className="num-cell">{x.durationMin} min</td>
                      <td className="num-cell">{n0(x.records)}</td>
                      <td>
                        <span className={`badge ${x.status === "completed" ? "badge-ok" : "badge-neutral"}`}>{x.status === "completed" ? "Completed" : "Stopped"}</span>
                      </td>
                      <td className="t-meta">{x.endedAt ? fmtClock(x.endedAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="panel" aria-labelledby="fleet-h">
        <div className="panel-head">
          <div className="col" style={{ gap: 2 }}>
            <h2 id="fleet-h" className="t-panel">
              Fleet simulation
            </h2>
            <span className="t-meta">One simulation per device, scenarios assigned in rotation</span>
          </div>
        </div>
        <div className="panel-pad stack-4">
          <label className="field" style={{ display: "flex" }}>
            <span className="t-meta" style={{ fontWeight: 500 }}>
              Devices
            </span>
            <select value={set} onChange={(e) => setSet(e.target.value)}>
              <option value="online">All online devices</option>
              <optgroup label="By device type">
                {s.types.map((t) => (
                  <option key={t.id} value={`type:${t.id}`}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="By country">
                {roots.map((r) => (
                  <option key={r.id} value={`root:${r.id}`}>
                    {r.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>

          {/* margin-top is left to .stack-4; min-width 0 lets the fieldset shrink on phones */}
          <fieldset style={{ border: 0, padding: 0, marginInline: 0, marginBottom: 0, minWidth: 0 }}>
            <legend className="t-meta" style={{ fontWeight: 500, marginBottom: 6 }}>
              Scenario mix
            </legend>
            <div className={css.checks}>
              {SCENARIOS.map((sc) => (
                <label key={sc.id} className={css.check}>
                  <input type="checkbox" checked={mix.includes(sc.id)} onChange={() => toggle(sc.id)} />
                  <span>
                    {sc.name}
                    <small>{sc.description}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="row wrap" style={{ gap: 16, alignItems: "flex-end" }}>
            <div className="col" style={{ gap: 4 }}>
              <span className="t-meta" style={{ fontWeight: 500 }}>
                Interval
              </span>
              <div className={css.tapSeg}>
                <Segmented label="Interval" options={INTERVALS.map((i) => ({ id: i, label: `${i} s` }))} value={interval} onChange={(v) => setIvl(v as 1 | 3 | 5)} />
              </div>
            </div>
            <label className="field">
              <span className="t-meta" style={{ fontWeight: 500 }}>
                Duration
              </span>
              <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {d} min{d === DEFAULT_DURATION ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="spread wrap" style={{ paddingTop: 4 }}>
            <span className="t-meta">
              <b className="num" style={{ color: "var(--ink)" }}>
                {ids.length}
              </b>{" "}
              devices · ≈ {fmtRate(perTick / interval)} readings/s
            </span>
            <button className="btn btn-primary" onClick={launch} disabled={!ids.length || !mix.length}>
              <Icon name="play" size={14} />
              Start {ids.length} simulations
            </button>
          </div>
          {!mix.length && <p className="form-error">Choose at least one scenario.</p>}
          {started != null && (
            <p className="t-meta" role="status">
              <Icon name="check" size={12} /> Started {started} simulations. Existing runs on the same devices were replaced.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function SimRow({ sim, now, typeName, onStop }: { sim: Simulation; now: number; typeName: string; onStop: () => void }) {
  const totalMs = sim.endsAt - sim.startedAt;
  const pct = Math.min(100, Math.max(0, ((now - sim.startedAt) / totalMs) * 100));
  const tone = SCENARIOS.find((x) => x.id === sim.scenario)?.tone;
  return (
    <tr>
      <td className="mono">{sim.id}</td>
      <td>
        {/* The id and its type name form one link, so the whole cell is the target. */}
        <Link href={`/devices/${encodeURIComponent(sim.deviceId)}`} className={css.deviceLink}>
          <span className={css.deviceId}>{sim.deviceId}</span>{" "}
          {typeName && <span className="t-meta">{typeName}</span>}
        </Link>
      </td>
      <td>
        <span className={`badge ${tone === "critical" ? "badge-critical" : tone === "warning" ? "badge-warning" : "badge-neutral"}`}>{scenarioName(sim.scenario)}</span>
      </td>
      <td className="num-cell">{sim.intervalSec} s</td>
      <td>
        <div className="col" style={{ gap: 4 }}>
          <div className={css.progress} role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${sim.id} progress`}>
            <i style={{ width: `${pct}%` }} />
          </div>
          <span className="t-meta num">
            {mmss(sim.endsAt - now)} left of {sim.durationMin} min
          </span>
        </div>
      </td>
      <td className="num-cell">{n0(sim.records)}</td>
      <td style={{ textAlign: "right" }}>
        <button className={`btn btn-sm btn-ghost ${css.tapBtn}`} onClick={onStop} aria-label={`Stop ${sim.id}`}>
          <Icon name="stop" size={14} />
          Stop
        </button>
      </td>
    </tr>
  );
}

/* ---------------- stress test ---------------- */

type CountField = { value: number; error: null } | { value: null; error: string };

/** Parses a whole-number count typed by the user; thousands separators are allowed. */
function parseCount(raw: string, max: number, noun: string): CountField {
  const t = raw.replace(/[\s,_]/g, "");
  if (!t) return { value: null, error: `Enter the number of ${noun} (1 to ${n0(max)}).` };
  if (!/^\d+$/.test(t)) return { value: null, error: `${noun[0].toUpperCase()}${noun.slice(1)} must be a whole number from 1 to ${n0(max)}.` };
  const v = Number(t);
  if (v < 1) return { value: null, error: `${noun[0].toUpperCase()}${noun.slice(1)} must be at least 1.` };
  if (v > max) return { value: null, error: `A browser run is capped at ${n0(max)} ${noun}; you entered ${n0(v)}.` };
  return { value: v, error: null };
}

function StressPanel() {
  const { s, engine } = useIotReady();
  const uid = useId();
  // Raw text so the fields can be cleared and retyped; parsed and validated below.
  const [devices, setDevices] = useState("10000");
  const [per, setPer] = useState("10");
  const [blurred, setBlurred] = useState({ devices: false, per: false });
  const running = s.stressProgress != null;
  const dev = parseCount(devices, MAX_STRESS_DEVICES, "devices");
  const rpd = parseCount(per, MAX_READINGS_PER_DEVICE, "readings per device");
  const valid = dev.value != null && rpd.value != null;
  const total = valid ? dev.value * rpd.value : null;
  const batch = total == null ? 0 : total >= 200_000 ? 10_000 : total >= 50_000 ? 5000 : 2000;
  // Show a message once the field has content or has been left; an empty field
  // mid-edit stays quiet until blur. Run is disabled whenever either is invalid.
  const devError = dev.error && (devices.trim() !== "" || blurred.devices) ? dev.error : null;
  const perError = rpd.error && (per.trim() !== "" || blurred.per) ? rpd.error : null;
  const devErrId = `${uid}-dev-err`;
  const perErrId = `${uid}-per-err`;
  const short = total != null && total < SUSTAINED_MIN_READINGS;

  const run = () => {
    if (running || dev.value == null || rpd.value == null) return;
    void engine.runStress({ devices: dev.value, readingsPerDevice: rpd.value, batchSize: batch });
  };

  return (
    <section className="panel" aria-labelledby="stress-h">
      <div className="panel-head">
        <div className="col" style={{ gap: 2 }}>
          <h2 id="stress-h" className="t-panel">
            Bulk stress test
          </h2>
          <span className="t-meta">Synthetic devices through the same validate → rule path · measured in this browser, single thread</span>
        </div>
      </div>
      <div className="panel-pad stack-4">
        <div className={css.presets}>
          {STRESS_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="btn btn-sm"
              aria-pressed={p.opts.devices === dev.value && p.opts.readingsPerDevice === rpd.value}
              onClick={() => {
                setDevices(String(p.opts.devices));
                setPer(String(p.opts.readingsPerDevice));
                setBlurred({ devices: false, per: false });
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <form
          className={css.stressForm}
          noValidate
          aria-label="Custom stress run"
          onSubmit={(e) => {
            e.preventDefault();
            run();
          }}
        >
          <label className="field">
            <span className="t-meta" style={{ fontWeight: 500 }}>
              Devices (max {n0(MAX_STRESS_DEVICES)})
            </span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={devices}
              onChange={(e) => setDevices(e.target.value)}
              onBlur={() => setBlurred((b) => ({ ...b, devices: true }))}
              aria-invalid={devError ? true : undefined}
              aria-describedby={devError ? devErrId : undefined}
              className={css.countInput}
            />
          </label>
          <label className="field">
            <span className="t-meta" style={{ fontWeight: 500 }}>
              Readings / device (max {MAX_READINGS_PER_DEVICE})
            </span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              value={per}
              onChange={(e) => setPer(e.target.value)}
              onBlur={() => setBlurred((b) => ({ ...b, per: true }))}
              aria-invalid={perError ? true : undefined}
              aria-describedby={perError ? perErrId : undefined}
              className={css.countInput}
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={running || !valid}>
            <Icon name="bolt" size={14} />
            {running ? "Running…" : total != null ? `Run ${n0(total)} ${total === 1 ? "reading" : "readings"}` : "Run stress test"}
          </button>
        </form>
        {(devError || perError) && (
          <div className="stack-2">
            {devError && (
              <p id={devErrId} className="form-error">
                <Icon name="warn" size={14} /> {devError}
              </p>
            )}
            {perError && (
              <p id={perErrId} className="form-error">
                <Icon name="warn" size={14} /> {perError}
              </p>
            )}
          </div>
        )}
        {!devError && !perError && short && (
          <p className="t-meta">
            Runs under {n0(SUSTAINED_MIN_READINGS)} readings do not count towards the sustained-ingestion target, and runs that finish in under{" "}
            {MIN_TIMED_MS} ms are too short for this browser to time.
          </p>
        )}
        {running && (
          <div className="col" style={{ gap: 4 }} role="status">
            <div className={css.progress} role="progressbar" aria-valuenow={Math.round((s.stressProgress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Stress test progress">
              <i style={{ width: `${(s.stressProgress ?? 0) * 100}%` }} />
            </div>
            <span className="t-meta num">{Math.round((s.stressProgress ?? 0) * 100)} %</span>
          </div>
        )}
      </div>
      {s.stress.length > 0 ? (
        <>
          <div className="table-wrap" style={{ borderTop: "1px solid var(--border)" }}>
            <table className={`table table-compact table-static ${css.runTable}`}>
              <thead>
                <tr>
                  <th>Run</th>
                  <th className="num-cell">Devices</th>
                  <th className="num-cell">Readings</th>
                  <th className="num-cell">Accepted</th>
                  <th className="num-cell">Failed</th>
                  <th className="num-cell" title="Distinct rule × device pairs that would fire">
                    Alerts
                  </th>
                  <th className="num-cell">Duration</th>
                  <th className="num-cell">Readings/s</th>
                  <th className="num-cell">p50 / p95 batch</th>
                  <th>Ran at</th>
                </tr>
              </thead>
              <tbody>
                {s.stress.map((r) => {
                  const rate = timedRate(r);
                  return (
                    <tr key={r.id}>
                      <td className="mono">{r.id}</td>
                      <td className="num-cell">{n0(r.devices)}</td>
                      <td className="num-cell">{n0(r.readings)}</td>
                      <td className="num-cell">{n0(r.accepted)}</td>
                      <td className="num-cell">{n0(r.failed)}</td>
                      <td className="num-cell">{n0(r.alertsWouldFire)}</td>
                      <td className="num-cell">{fmtDuration(r.durationMs)} ms</td>
                      <td className="num-cell" style={{ fontWeight: rate == null ? undefined : 600 }}>
                        {rate == null ? (
                          <span className={css.untimed} title={`Finished in under ${MIN_TIMED_MS} ms, below what this browser's timer can measure`}>
                            too short to time
                          </span>
                        ) : (
                          n0(rate)
                        )}
                      </td>
                      <td className="num-cell">
                        {ms(r.p50BatchMs)} / {ms(r.p95BatchMs)} ms
                      </td>
                      <td className="t-meta">{fmtClock(r.ranAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {s.stress.some((r) => timedRate(r) == null) && (
            <p className={`t-meta ${css.tableNote}`}>
              “Too short to time” means the run finished in under {MIN_TIMED_MS} ms, below what this browser&apos;s timer can measure reliably, so no rate is shown.
              Increase the run size, for example {LARGEST_PRESET.label}, to get a throughput figure.
            </p>
          )}
        </>
      ) : (
        <EmptyState icon="bolt" title="No stress runs yet" body="Pick a preset and run it. Results stay in this browser." />
      )}
    </section>
  );
}

/* ---------------- SOW targets ---------------- */

/** p95 is null while no latency samples exist. */
function TargetsPanel({ p95 }: { p95: number | null }) {
  const { s } = useIotReady();
  // Only runs long and large enough to time count as "sustained" throughput.
  const best = s.stress.reduce<number | null>((m, r) => {
    const rate = r.readings >= SUSTAINED_MIN_READINGS ? timedRate(r) : null;
    return rate != null && (m == null || rate > m) ? rate : m;
  }, null);
  const biggest = s.stress.reduce<number | null>((m, r) => (m == null || r.devices > m ? r.devices : m), null);
  const rows: { label: string; target: string; measured: React.ReactNode }[] = [
    { label: "Concurrent devices", target: "10,000", measured: biggest ? <>Largest browser run <b>{n0(biggest)}</b> synthetic devices</> : "Run a stress test to compare" },
    {
      label: "Sustained ingestion",
      target: "100,000 readings/s",
      measured:
        best != null ? (
          <>
            Best browser run <b>{n0(best)}</b> readings/s
          </>
        ) : s.stress.length ? (
          `No timed run of ${n0(SUSTAINED_MIN_READINGS)}+ readings yet; try ${LARGEST_PRESET.label}`
        ) : (
          "Run a stress test to compare"
        ),
    },
    { label: "Burst ingestion", target: "1,000,000 readings/s", measured: "Not measurable in a browser" },
    {
      label: "Stored records",
      target: "100 million",
      measured: (
        <>
          <b>{n0(s.ingest.accepted)}</b> readings accepted this session; the preview keeps latest values only
        </>
      ),
    },
    {
      label: "Alert latency",
      target: "< 1 s",
      measured:
        p95 == null ? (
          "No latency samples yet"
        ) : (
          <>
            Reading → alert p95 <b>{ms(p95)} ms</b> in browser
          </>
        ),
    },
    { label: "Historical query", target: "< 2 s", measured: "Needs the time-series store" },
  ];
  return (
    <section className="panel" aria-labelledby="tgt-h">
      <div className="panel-head">
        <div className="col" style={{ gap: 2 }}>
          <h2 id="tgt-h" className="t-panel">
            SOW performance targets
          </h2>
          <span className="t-meta">Targets, not results</span>
        </div>
        <Icon name="cpu" />
      </div>
      <div className={css.targets}>
        {rows.map((r) => (
          <div key={r.label} className={css.target}>
            <div className="col" style={{ gap: 2 }}>
              <span className="t-meta">{r.label}</span>
              <span className={css.targetValue}>{r.target}</span>
            </div>
            <span className={css.awaiting}>Target — awaiting server benchmark</span>
            <span className={css.measured}>{r.measured}</span>
          </div>
        ))}
      </div>
      <p className="t-meta" style={{ padding: "12px 16px", borderTop: "1px solid var(--border)" }}>
        The production path is a server ingestion tier feeding a time-series store; those targets are benchmarked there, separately. Browser figures show the pipeline logic works, not production capacity.
      </p>
    </section>
  );
}
