"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useStore } from "@/lib/store/StoreProvider";
import { getAsset, mappingExceptions, sourceHealth } from "@/lib/domain/store";
import { fmtDateTime } from "@/lib/domain/time";
import type { FeedHealth } from "@/lib/domain/types";
import { Icon, SampleTag } from "./ui";
import { PageHeader } from "./PageHeader";

const HEALTH: Record<FeedHealth, { label: string; cls: string }> = {
  healthy: { label: "Healthy", cls: "badge-action" },
  stale: { label: "Stale", cls: "badge-attention" },
  attention: { label: "Attention", cls: "badge-attention" },
};

export function SourcesWorkspace() {
  const { state, importSource, approveMapping, removeMapping } = useStore();
  const router = useRouter();
  const params = useSearchParams();
  // A missing or empty ?source= shows the first source. An unknown or stale id
  // falls back to it too, with a notice naming the id that was not found.
  const requested = params.get("source")?.trim() || null;
  const requestedSource = requested ? state.data.sources.find((s) => s.id === requested) : undefined;
  const unknownRequested = requested != null && !requestedSource;
  const source = requestedSource ?? state.data.sources[0];
  const selectedId = source?.id ?? "";
  const [lastRun, setLastRun] = useState<string | null>(null);

  const select = (id: string) => router.replace(`/sources?source=${encodeURIComponent(id)}`, { scroll: false });
  const records = state.imports.records.filter((r) => r.sourceId === selectedId);
  const rejections = state.imports.rejections[selectedId] ?? [];
  const run = state.imports.runs.find((r) => r.sourceId === selectedId);
  const exceptions = mappingExceptions(state);
  const waitingRecords = exceptions.reduce((n, m) => n + m.recordCount, 0);
  const firstExceptionSource = exceptions[0]?.mapping.sourceId;
  const sourceMappings = state.mappings.filter((m) => m.sourceId === selectedId);
  const health = source ? sourceHealth(state, source.id) : null;

  const doImport = () => {
    importSource(selectedId);
    setLastRun(selectedId);
  };

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="Workspace"
        icon="source"
        title="Data Sources"
        subtitle="SCADA, historian and inspection fixtures. Imports are idempotent — replay preserves the totals."
        right={<SampleTag />}
      />

      {unknownRequested && (
        <div className="panel panel-pad row" role="status" style={{ gap: 8 }}>
          <Icon name="warn" />
          <span className="t-body">
            Source <span className="kbd">{requested}</span> was not found. Showing {source?.name ?? "the first source"}.
          </span>
        </div>
      )}

      {exceptions.length > 0 && (
        <div className="panel panel-pad spread wrap" style={{ borderColor: "#ebdcc2", background: "var(--attention-soft)", gap: 12 }}>
          <div className="col" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}>
              <Icon name="warn" />
              <strong>
                {waitingRecords > 0
                  ? `${waitingRecords} record${waitingRecords > 1 ? "s" : ""} waiting for an asset match`
                  : `${exceptions.length} asset key${exceptions.length > 1 ? "s" : ""} waiting for a mapping`}
              </strong>
            </div>
            <p className="t-meta">
              A candidate match stays pending until a reviewer approves it. Unapproved records do not attach to a case.
            </p>
          </div>
          {firstExceptionSource && firstExceptionSource !== selectedId && (
            <button className="btn" onClick={() => select(firstExceptionSource)}>
              Review mapping
            </button>
          )}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.7fr)", gap: 24, alignItems: "start" }} className="src-grid">
        {/* Source list */}
        <div className="panel">
          <div className="panel-head"><h2 className="t-panel">Sources</h2></div>
          <div className="divide">
            {state.data.sources.map((s) => {
              const count = state.imports.records.filter((r) => r.sourceId === s.id).length;
              const h = HEALTH[sourceHealth(state, s.id).health];
              return (
                <button
                  key={s.id}
                  onClick={() => select(s.id)}
                  aria-current={s.id === selectedId ? "true" : undefined}
                  className="list-row"
                  style={{
                    width: "100%", textAlign: "left", background: s.id === selectedId ? "var(--selected)" : "transparent",
                    border: "none", cursor: "pointer", padding: "12px 16px", boxShadow: s.id === selectedId ? "inset 2px 0 0 var(--action)" : undefined,
                  }}
                >
                  <div className="spread" style={{ alignItems: "flex-start" }}>
                    <strong style={{ minWidth: 0 }}>{s.name}</strong>
                    <span className={`badge ${h.cls}`} style={{ flexShrink: 0 }}>{h.label}</span>
                  </div>
                  <div className="row wrap" style={{ gap: 10, marginTop: 4 }}>
                    <span className="t-meta">{s.format}</span>
                    <span className="t-meta">· {count} records</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Source detail */}
        {source && (
          <div className="stack-4">
            <div className="panel panel-pad stack-3">
              <div className="spread wrap">
                <div className="col" style={{ gap: 4 }}>
                  <h2 className="t-panel">{source.name}</h2>
                  <span className="t-meta">{source.method} · cadence {source.cadenceMinutes ? `${source.cadenceMinutes} min` : "event-driven"}</span>
                </div>
                <button className="btn btn-primary" onClick={doImport} disabled={!source.importable}>
                  <Icon name="source" /> Run sample import
                </button>
              </div>
              <div className="row wrap" style={{ gap: 24 }}>
                <Stat label="Last received" value={source.lastReceivedAt ? fmtDateTime(source.lastReceivedAt) : "—"} />
                <Stat label="Persisted records" value={String(records.length)} />
                <Stat label="Health" value={health?.note ?? source.healthNote} />
              </div>
              {lastRun === selectedId && run && (
                <div className="panel panel-pad" style={{ background: "var(--canvas)" }}>
                  <strong className="t-body">Last import run</strong>
                  <div className="row wrap" style={{ gap: 20, marginTop: 6 }}>
                    <Stat label="Rows" value={String(run.rows)} />
                    <Stat label="Accepted" value={String(run.accepted)} />
                    <Stat label="Duplicates" value={String(run.duplicates)} />
                    <Stat label="Rejected" value={String(run.rejected)} />
                  </div>
                  <p className="t-meta" style={{ marginTop: 6 }}>
                    {run.accepted === 0 ? "Replay detected — all rows already persisted, totals preserved." : "Batch imported."}
                  </p>
                </div>
              )}
            </div>

            {/* Mappings */}
            <div className="panel">
              <div className="panel-head"><h3 className="t-panel">Asset mapping</h3></div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Source key</th><th>Status</th><th>Asset</th><th>Action</th></tr>
                  </thead>
                  <tbody>
                    {sourceMappings.map((m) => (
                      <tr key={m.originalAssetKey} style={{ cursor: "default" }}>
                        <td><span className="kbd" style={{ whiteSpace: "nowrap" }}>{m.originalAssetKey}</span></td>
                        <td>
                          {m.status === "approved" ? (
                            <span className="badge badge-action"><Icon name="check" size={12} /> Approved</span>
                          ) : (
                            <span className="badge badge-attention"><Icon name="warn" size={12} /> Needs mapping</span>
                          )}
                        </td>
                        <td>
                          {m.assetId ? (
                            getAsset(state, m.assetId)?.name ?? m.assetId
                          ) : (
                            <MappingPicker
                              assetKey={m.originalAssetKey}
                              siteId={source.siteId}
                              onPick={(assetId) => approveMapping(source.id, m.originalAssetKey, assetId)}
                            />
                          )}
                        </td>
                        <td>
                          {m.status === "approved" ? (
                            <button
                              className="btn btn-ghost"
                              onClick={() => removeMapping(source.id, m.originalAssetKey)}
                              aria-label={`Remove mapping for ${m.originalAssetKey}`}
                            >
                              Remove mapping
                            </button>
                          ) : (
                            <span className="t-meta" style={{ whiteSpace: "nowrap" }}>Awaiting approval</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Records */}
            <div className="panel">
              <div className="panel-head">
                <h3 className="t-panel">Source records</h3>
                <span className="t-meta">{records.length} persisted · {rejections.length} rejected</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Record</th><th>Key → asset</th><th>Observed</th><th>Metric</th><th className="num-cell">Value</th></tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.sourceRecordId} style={{ cursor: "default" }}>
                        <td><span className="kbd" style={{ whiteSpace: "nowrap" }}>{r.sourceRecordId}</span></td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {r.originalAssetKey} → {r.assetId ? (getAsset(state, r.assetId)?.name ?? r.assetId) : <span className="badge badge-attention">unmatched</span>}
                        </td>
                        <td className="t-meta" style={{ whiteSpace: "nowrap" }}>{fmtDateTime(r.observedAt)}</td>
                        <td className="t-meta">{r.metric}</td>
                        <td className="num-cell" style={{ whiteSpace: "nowrap" }}>{r.value ?? "—"} {r.unit}</td>
                      </tr>
                    ))}
                    {rejections.map((r) => (
                      <tr key={`rej-${r.sourceRecordId}`} style={{ cursor: "default", color: "var(--muted)" }}>
                        <td><span className="kbd" style={{ whiteSpace: "nowrap" }}>{r.sourceRecordId}</span></td>
                        <td>{r.originalAssetKey}</td>
                        <td colSpan={3} className="t-meta" style={{ color: "var(--urgent)" }}>Rejected — {r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
      {/* minmax(0, 1fr): a plain 1fr track would grow to the tables' min-content width. */}
      <style>{`@media (max-width: 920px){.src-grid{grid-template-columns:minmax(0,1fr) !important;}}`}</style>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="col" style={{ gap: 2 }}>
      <span className="t-meta">{label}</span>
      <span style={{ fontWeight: 500 }}>{value}</span>
    </div>
  );
}

function MappingPicker({ assetKey, siteId, onPick }: { assetKey: string; siteId: string; onPick: (assetId: string) => void }) {
  const { state } = useStore();
  const [val, setVal] = useState("");
  const options = state.data.assets.filter((a) => a.siteId === siteId);
  return (
    <div className="row" style={{ gap: 8 }}>
      <select value={val} onChange={(e) => setVal(e.target.value)} aria-label={`Choose asset to map for key ${assetKey}`}>
        <option value="">Choose asset…</option>
        {options.map((a) => (
          <option key={a.id} value={a.id}>{a.name} ({a.id})</option>
        ))}
      </select>
      <button className="btn btn-primary" disabled={!val} onClick={() => val && onPick(val)}>Approve</button>
    </div>
  );
}
