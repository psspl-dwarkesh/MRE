"use client";

// Screen 06: data processing and performance. Every figure here is measured live.

import Link from "next/link";
import { useMemo } from "react";
import { useIotReady } from "@/lib/iot/IotProvider";
import { percentile } from "@/lib/iot/ingest";
import { SCENARIOS } from "@/lib/iot/sim";
import { alertCounts, fmtClock } from "@/lib/iot/select";
import type { Scenario, Simulation } from "@/lib/iot/types";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { EmptyState, Honest, LiveTag, Stat } from "./kit";
import { BarList, RateBars, Sparkline } from "./charts";
import css from "./processing.module.css";

const n0 = (v: number) => Math.round(v).toLocaleString("en-GB");
// Browser timers are coarse (~0.1 ms), so sub-resolution values read as "< 0.1".
const ms = (v: number) => (v < 0.1 ? "< 0.1" : v < 10 ? v.toFixed(2) : v.toFixed(1));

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
        subtitle="Ingestion, validation and rule evaluation running live. Start a simulation from any device and watch the pipeline respond."
        right={<Honest>Measured live · single thread</Honest>}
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

  const typeName = (deviceId: string) => s.types.find((t) => t.id === s.devices.find((d) => d.id === deviceId)?.typeId)?.name ?? "";

  return (
    <div id="simulations">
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
          <EmptyState icon="play" title="No simulations running" body="Start a simulation from any device page and its readings flow through this pipeline." />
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
