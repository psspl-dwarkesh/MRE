"use client";

// SOW screen 07 — AI analytics & reporting. Questions are answered by the
// deterministic analytics engine over live platform data; no model is called.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type Ref } from "react";
import { useIotReady } from "@/lib/iot/IotProvider";
import { answer, SUGGESTIONS, type AiAnswer } from "@/lib/iot/ai";
import { RANGES, historySeries, type Point, type RangeKey } from "@/lib/iot/history";
import { alertsCsv, devicesCsv, downloadCsv, rulesCsv, stamp, telemetryCsv, toCsv } from "@/lib/iot/export";
import { typeOf } from "@/lib/iot/select";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { Honest, Segmented } from "./kit";
import css from "./ai.module.css";

interface Turn {
  id: string;
  q: string;
  a: AiAnswer;
  ready: boolean;
  /** Platform time the answer was computed; stamps its CSV export. */
  at: number;
}

const OPENING_QUESTION = "Summarise fleet health";

let turnSeq = 0;
const mkTurn = (q: string, a: AiAnswer, ready: boolean, at: number): Turn => ({ id: `t${++turnSeq}`, q, a, ready, at });

/** The question carried by an in-app link to this screen ("/ai?q=…"), if it is one. */
function questionOf(href: string): string | null {
  if (!href.startsWith("/ai?")) return null;
  return new URLSearchParams(href.slice(4)).get("q")?.trim() || null;
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Put the latest question in the address bar, so a reload or a copied link
 * shows it. The entry is replaced, not pushed: asking adds no Back step. The
 * router picks the new ?q= up through its history integration.
 */
function showInAddress(q: string) {
  const params = new URLSearchParams(window.location.search);
  if (params.get("q") === q) return;
  params.set("q", q);
  window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
}

export function AiScreen() {
  const { s } = useIotReady();
  const params = useSearchParams();
  const qParam = params.get("q")?.trim() ?? "";
  const [turns, setTurns] = useState<Turn[]>(() => {
    const first = [mkTurn(OPENING_QUESTION, answer(OPENING_QUESTION, s, s.now), true, s.now)];
    if (qParam && qParam !== OPENING_QUESTION) first.push(mkTurn(qParam, answer(qParam, s, s.now), true, s.now));
    return first;
  });
  // A new ?q= while this screen stays mounted (back/forward, a link elsewhere in
  // the shell) asks that question. The initial value is already in the thread,
  // and so is a question this screen just wrote to the address itself.
  const [seenQ, setSeenQ] = useState(qParam);
  if (qParam !== seenQ) {
    setSeenQ(qParam);
    if (qParam && qParam !== turns[turns.length - 1].q) setTurns((prev) => [...prev, mkTurn(qParam, answer(qParam, s, s.now), true, s.now)]);
  }
  const [draft, setDraft] = useState("");
  const initialCount = useRef(turns.length);
  const lastTurnRef = useRef<HTMLElement>(null);
  const readyCount = turns.filter((t) => t.ready).length;
  const last = turns[turns.length - 1];

  // Bring the newest question and the top of its answer into view, below the
  // sticky header. The opening summary alone stays at the top of the page.
  useEffect(() => {
    if (turns.length < 2) return;
    const smooth = turns.length > initialCount.current && !prefersReducedMotion();
    lastTurnRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }, [turns.length, readyCount]);

  const ask = (question: string, fromComposer = false) => {
    const q = question.trim();
    if (!q) return;
    const t = mkTurn(q, answer(q, s, s.now), false, s.now);
    setTurns((prev) => [...prev, t]);
    if (fromComposer) setDraft("");
    showInAddress(q);
    setTimeout(() => setTurns((prev) => prev.map((x) => (x.id === t.id ? { ...x, ready: true } : x))), 380);
  };

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="07 · AI analytics"
        icon="ai"
        title="AI analytics & reports"
        subtitle="Ask about temperatures, energy, alerts, regions or degradation. Every answer shows the rows it used and can be exported."
        right={<Honest>Deterministic analytics engine · no language model</Honest>}
      />

      <div className={css.layout}>
        <div className={css.thread}>
          {turns.map((t, i) => (
            <TurnView key={t.id} turn={t} onAsk={ask} anchorRef={i === turns.length - 1 ? lastTurnRef : undefined} />
          ))}
          <p className="visually-hidden" aria-live="polite">
            {turns.length > 1 && last.ready ? `Answer ready: ${last.a.title}` : ""}
          </p>

          <form
            className={css.composer}
            onSubmit={(e) => {
              e.preventDefault();
              ask(draft, true);
            }}
          >
            <div className={css.inputRow}>
              <label htmlFor="ai-q" className="visually-hidden">
                Ask a question about the fleet
              </label>
              <input
                id="ai-q"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask about devices, alerts, energy or trends — e.g. “Which devices show signs of degradation?”"
                autoComplete="off"
              />
              <button className="btn btn-primary" type="submit" disabled={!draft.trim()} aria-label="Ask">
                <Icon name="send" size={15} />
                Ask
              </button>
            </div>
            <SuggestionRow onAsk={ask} />
          </form>
        </div>

        <ReportsPanel />
      </div>
    </div>
  );
}

/* ---------------- suggested questions ---------------- */

/**
 * The suggested questions on one sideways-scrolling row, so the sticky
 * composer stays two lines tall at every width. Touch scrolls the row
 * directly and Tab brings each chip into view; with a mouse, previous and next
 * buttons appear while there is more to see on that side.
 */
function SuggestionRow({ onAsk }: { onAsk: (q: string) => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const before = row.scrollLeft > 1;
      const after = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setMore((m) => (m.before === before && m.after === after ? m : { before, after }));
    };
    // The row and its chips: a font swap changes the chips' width, not the row's.
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    for (const chip of row.children) ro.observe(chip);
    row.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      row.removeEventListener("scroll", measure);
    };
  }, []);

  const page = (dir: 1 | -1) => {
    const row = rowRef.current;
    if (!row) return;
    row.scrollBy({ left: dir * Math.max(120, row.clientWidth - 96), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  // The buttons only scroll; every chip is reachable without them, so they stay
  // out of the tab order and the accessibility tree. Pressing one keeps focus
  // where it was (a half-typed question, for instance).
  const nav = (dir: 1 | -1) => (
    <button
      type="button"
      className={css.chipNav}
      data-dir={dir < 0 ? "before" : "after"}
      aria-hidden
      tabIndex={-1}
      title={dir < 0 ? "Earlier suggestions" : "More suggestions"}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => page(dir)}
    >
      <Icon name={dir < 0 ? "back" : "chevron"} size={14} />
    </button>
  );

  return (
    <div className={css.chipBar} data-before={more.before || undefined} data-after={more.after || undefined}>
      {nav(-1)}
      <div ref={rowRef} className={css.chipRow} role="group" aria-label="Suggested questions">
        {SUGGESTIONS.map((q) => (
          <button key={q} type="button" className={css.chip} onClick={() => onAsk(q)}>
            {q}
          </button>
        ))}
      </div>
      {nav(1)}
    </div>
  );
}

/* ---------------- one Q&A turn ---------------- */

function TurnView({ turn, onAsk, anchorRef }: { turn: Turn; onAsk: (q: string) => void; anchorRef?: Ref<HTMLElement> }) {
  const a = turn.a;
  const qId = useId();
  // Links back into this screen ask their question in place, so a repeat of the
  // current ?q= still answers. Modified clicks keep the browser's behaviour.
  const askInPlace = (q: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onAsk(q);
  };
  return (
    <article ref={anchorRef} className={css.turn} aria-labelledby={qId} aria-busy={!turn.ready}>
      <div id={qId} className={css.question}>
        {turn.q}
      </div>
      {!turn.ready ? (
        <div className={`panel ${css.thinking}`}>
          <div className="row" style={{ gap: 10 }}>
            <span className={css.avatar}>
              <Icon name="ai" size={16} />
            </span>
            <span className="t-meta">Analysing live platform data</span>
            <span className={css.dots} aria-hidden>
              <i />
              <i />
              <i />
            </span>
          </div>
          <div className="skel" style={{ height: 14, width: "70%" }} />
          <div className="skel" style={{ height: 14, width: "52%" }} />
        </div>
      ) : (
        <div className={`panel reveal ${css.answer}`}>
          <div className={css.answerHead}>
            <span className={css.avatar}>
              <Icon name="ai" size={16} />
            </span>
            <div className="col" style={{ gap: 6, minWidth: 0 }}>
              <h2 className={css.title}>{a.title}</h2>
              <div className={css.summary}>
                {a.summary.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
            </div>
          </div>

          {a.highlights.length > 0 && (
            <div className={css.highlights}>
              {a.highlights.map((h) => (
                <div key={h.label} className={css.hl} data-tone={h.tone}>
                  <span>{h.label}</span>
                  <b>{h.value}</b>
                </div>
              ))}
            </div>
          )}

          {a.table && a.table.rows.length > 0 && (
            <div className={css.tableBox} tabIndex={0} role="group" aria-label={`Rows used: ${a.title}`}>
              <table className="table table-compact table-static">
                <thead>
                  <tr>
                    {a.table.columns.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {a.table.rows.map((r, i) => {
                    const href = a.table!.links?.[i];
                    return (
                      <tr key={i}>
                        {r.map((c, j) => (
                          <td key={j} className={typeof c === "number" ? "num-cell" : j === 0 && href ? "mono" : undefined}>
                            {j === 0 && href ? <Link href={href}>{c}</Link> : typeof c === "number" ? c.toLocaleString("en-GB") : c}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {a.intent === "help" && (
            <div className={css.chips} role="group" aria-label="Try one of these">
              {SUGGESTIONS.slice(0, 4).map((q) => (
                <button key={q} type="button" className={css.chip} onClick={() => onAsk(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}

          {a.links.length > 0 && (
            <div className={css.links}>
              {a.links.map((l) => {
                const q = questionOf(l.href);
                return (
                  <Link key={l.href} href={l.href} onClick={q ? askInPlace(q) : undefined}>
                    {l.label}
                    <Icon name="chevron" size={12} />
                  </Link>
                );
              })}
            </div>
          )}

          <div className={css.foot}>
            <span>
              <b style={{ color: "var(--ink)", fontWeight: 600 }}>Basis:</b> {a.basis}
            </span>
            <span className="row" style={{ gap: 10 }}>
              <span className="kicker" style={{ fontSize: 10 }}>
                Deterministic analytics engine · no language model
              </span>
              {a.table && a.table.rows.length > 0 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => downloadCsv(`${a.intent}-${stamp(turn.at)}.csv`, toCsv(a.table!.columns, a.table!.rows, a.title))}
                >
                  <Icon name="download" size={14} />
                  Export CSV
                </button>
              )}
            </span>
          </div>
        </div>
      )}
    </article>
  );
}

/* ---------------- reports ---------------- */

function ReportsPanel() {
  const { s } = useIotReady();
  const [deviceId, setDeviceId] = useState(s.devices[0]?.id ?? "");
  const [range, setRange] = useState<RangeKey>("24h");
  const health = useMemo(() => answer("Summarise fleet health", s, s.now), [s]);
  const device = s.devices.find((d) => d.id === deviceId);
  const type = device && typeOf(s, device.typeId);
  const r = RANGES[range];
  const rows = Math.floor(r.span / r.step) + 1;

  const exportTelemetry = () => {
    if (!device || !type) return;
    const now = s.now;
    const series: Record<string, Point[]> = {};
    for (const a of type.attributes) series[a.key] = historySeries(device, type, a.key, now - r.span, now, r.step);
    downloadCsv(`telemetry-${device.id}-${range}-${stamp(now)}.csv`, telemetryCsv(s, device.id, series));
  };

  const reports = [
    { id: "devices", icon: "devices", title: "Device registry", sub: `${s.devices.length} devices with metadata and health`, run: () => downloadCsv(`device-registry-${stamp(s.now)}.csv`, devicesCsv(s)) },
    { id: "alerts", icon: "alerts", title: "Alerts", sub: `${s.alerts.length} alerts with acknowledgement trail`, run: () => downloadCsv(`alerts-${stamp(s.now)}.csv`, alertsCsv(s)) },
    { id: "rules", icon: "rules", title: "Rules & execution stats", sub: `${s.rules.length} rules, evaluations and triggers`, run: () => downloadCsv(`rules-${stamp(s.now)}.csv`, rulesCsv(s)) },
  ];

  return (
    <aside className={css.side} aria-label="Reports">
      <section className="panel panel-night">
        <div className="panel-pad stack-3">
          <div className="spread">
            <span className="kicker" style={{ color: "#93aab2" }}>
              Fleet health summary
            </span>
            <span className="live-tag" style={{ color: "var(--glow)" }}>
              <i aria-hidden />
              Live
            </span>
          </div>
          <div className="grid-2" style={{ gap: 8 }}>
            {health.highlights.map((h) => (
              <div key={h.label} className="col" style={{ gap: 0 }}>
                <span className="t-meta">{h.label}</span>
                <span
                  className="num"
                  style={{
                    fontSize: 22,
                    fontWeight: 640,
                    color: h.tone === "critical" ? "#ffb4a9" : h.tone === "warning" ? "#f6cf8a" : "#ffffff",
                  }}
                >
                  {h.value}
                </span>
              </div>
            ))}
          </div>
          <p className="t-meta" style={{ lineHeight: "18px" }}>
            {health.summary[2]}
          </p>
        </div>
      </section>

      <section className="panel" aria-labelledby="rep-h">
        <div className="panel-head">
          <h2 id="rep-h" className="t-panel">
            Reports
          </h2>
          <span className="t-meta">CSV · UTF-8</span>
        </div>
        <div className="panel-pad stack-2">
          {reports.map((rep) => (
            <button key={rep.id} className={css.reportBtn} onClick={rep.run}>
              <span className={css.reportIc}>
                <Icon name={rep.icon} size={16} />
              </span>
              <span>
                {rep.title}
                <small>{rep.sub}</small>
              </span>
              <Icon name="download" size={15} />
            </button>
          ))}
        </div>
      </section>

      <section className="panel" aria-labelledby="tel-h">
        <div className="panel-head">
          <h2 id="tel-h" className="t-panel">
            Telemetry export
          </h2>
        </div>
        <div className="panel-pad stack-3">
          <label className="field" style={{ display: "flex" }}>
            <span className="t-meta" style={{ fontWeight: 500 }}>
              Device
            </span>
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              {s.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.id} — {d.name}
                </option>
              ))}
            </select>
          </label>
          <div className="col" style={{ gap: 4 }}>
            <span className="t-meta" style={{ fontWeight: 500 }}>
              Range
            </span>
            <Segmented
              small
              label="Telemetry range"
              options={(Object.keys(RANGES) as RangeKey[]).map((k) => ({ id: k, label: k }))}
              value={range}
              onChange={setRange}
            />
          </div>
          <p className="t-meta num">
            ≈ {rows.toLocaleString("en-GB")} rows × {type?.attributes.length ?? 0} channels · {r.step >= 3_600_000 ? `${r.step / 3_600_000} h` : `${r.step / 60_000} min`} resolution
          </p>
          <button className="btn btn-primary" onClick={exportTelemetry} disabled={!device || !type}>
            <Icon name="download" size={14} />
            Export telemetry
          </button>
        </div>
      </section>
    </aside>
  );
}
