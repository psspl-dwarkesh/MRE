"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useStore } from "@/lib/store/StoreProvider";
import { caseEnergy, caseNextAction, feedAttention, queueRows } from "@/lib/domain/store";
import { fmtEur, fmtMwh, fmtRate } from "@/lib/domain/calc";
import { fmtDate } from "@/lib/domain/time";
import { DATA_REFERENCE } from "@/lib/domain/fixtures";
import { Icon, PriorityBadge, SampleTag, StatusBadge } from "./ui";
import { PageHeader } from "./PageHeader";

export function AssetPerformance() {
  const { state } = useStore();
  const router = useRouter();
  const params = useSearchParams();
  const siteId = params.get("site") ?? "";
  const priority = params.get("priority") ?? "";

  const setParam = (k: string, v: string) => {
    const next = new URLSearchParams(params.toString());
    if (v) next.set(k, v);
    else next.delete(k);
    router.replace(`/assets?${next.toString()}`, { scroll: false });
  };

  const rows = queueRows(state, { siteId: siteId || undefined, priority: priority || undefined });
  const openRows = rows.filter((r) => r.state.status !== "resolved");

  // Priced generation gap across the open cases in scope. A resolved case no
  // longer carries an open exposure.
  let gapMwh = 0;
  let exposure = 0;
  let priced = false;
  for (const r of openRows) {
    const e = caseEnergy(state, r.inv.id);
    if (e?.hasBaseline && e.gapMwh != null) {
      gapMwh += e.gapMwh;
      exposure += e.exposureEur ?? 0;
      priced = true;
    }
  }

  const feeds = feedAttention(state, siteId || undefined);
  const feedNote =
    feeds.feeds === 0
      ? "All feeds on schedule and mapped"
      : [
          feeds.stale > 0 ? `${feeds.stale} stale feed${feeds.stale > 1 ? "s" : ""}` : null,
          feeds.unmatchedRecords > 0 ? `${feeds.unmatchedRecords} unmapped record${feeds.unmatchedRecords > 1 ? "s" : ""}` : null,
        ]
          .filter(Boolean)
          .join(" · ") || "Mapping awaiting review";

  const hasFilters = !!siteId || !!priority;
  const qs = params.toString();

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="Workspace"
        icon="queue"
        title="Asset Performance"
        subtitle="Ranked investigation queue across sample industrial and energy assets."
        right={<SampleTag context="Reference to 30 Nov 2026" />}
      />

      {/* Scope bar */}
      <div className="panel panel-pad scopebar">
        <div className="field">
          <label htmlFor="f-site">Site</label>
          <select id="f-site" value={siteId} onChange={(e) => setParam("site", e.target.value)}>
            <option value="">All sites</option>
            {state.data.sites.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-range">Range</label>
          <select id="f-range" defaultValue="7d" aria-label="Date range">
            <option value="7d">Last 7 days (to 30 Nov 2026)</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-priority">Priority</label>
          <select id="f-priority" value={priority} onChange={(e) => setParam("priority", e.target.value)}>
            <option value="">All priorities</option>
            <option value="urgent">Urgent</option>
            <option value="attention">Attention</option>
            <option value="routine">Routine</option>
          </select>
        </div>
        <div className="field">
          <label>Time zone</label>
          <span className="pill" style={{ height: 34 }}>CET (UTC+01:00)</span>
        </div>
        {hasFilters && (
          <button className="btn btn-ghost" onClick={() => router.replace("/assets", { scroll: false })}>
            Clear filters
          </button>
        )}
      </div>

      {/* KPIs */}
      <div className="kpis">
        <div className="panel kpi panel-hover">
          <div className="kpi-label">Open investigations</div>
          <div className="metric num">{openRows.length}</div>
          <div className="t-meta">of {rows.length} in scope</div>
        </div>
        <div className="panel kpi panel-hover">
          <div className="kpi-label">Estimated generation gap</div>
          <div className="metric num">{priced ? fmtMwh(Math.round(gapMwh * 1000) / 1000) : "—"}</div>
          <div className="t-meta">
            {priced ? `${fmtEur(exposure)} at ${fmtRate(state.tariff.ratePerMwh)} · open cases` : "No priced open cases in scope"}
          </div>
        </div>
        <div className="panel kpi panel-hover">
          <div className="kpi-label">Feeds needing attention</div>
          <div className="metric num">{feeds.feeds}</div>
          <div className="t-meta">
            {feeds.feeds === 0 ? (
              feedNote
            ) : (
              // Padding with a matching negative margin gives a 32px tap target without moving the text.
              <Link href="/sources" style={{ display: "inline-block", padding: "9px 0", margin: "-9px 0" }}>
                {feedNote}
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Queue */}
      <div className="panel">
        <div className="panel-head">
          <h2 className="t-panel">Investigations</h2>
          <span className="t-meta">{rows.length} shown · {fmtDate(DATA_REFERENCE)} reference</span>
        </div>
        {rows.length === 0 ? (
          <div className="panel-pad col" style={{ alignItems: "flex-start", gap: 12 }}>
            <p className="muted">No investigations match the current filters.</p>
            <button className="btn" onClick={() => router.replace("/assets", { scroll: false })}>Clear filters</button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Finding</th>
                  <th>Priority</th>
                  <th>Status</th>
                  <th className="num-cell">Est. impact</th>
                  <th>Owner</th>
                  <th>Next action</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const href = `/investigations/${r.inv.id}${qs ? `?${qs}` : ""}`;
                  const next = caseNextAction(state, r.inv.id);
                  return (
                    <tr key={r.inv.id} onClick={() => router.push(href)}>
                      <td style={{ minWidth: 170 }}>
                        <div className="col" style={{ gap: 2 }}>
                          <strong style={{ whiteSpace: "nowrap" }}>{r.assetName}</strong>
                          <span className="t-meta">{r.inv.assetId} · {r.siteName}</span>
                        </div>
                      </td>
                      <td style={{ minWidth: 200, maxWidth: 280 }}>
                        <div className="col" style={{ gap: 2 }}>
                          <span>{r.inv.title}</span>
                          <span className="t-meta">{r.inv.category}</span>
                        </div>
                      </td>
                      <td><PriorityBadge priority={r.inv.priority} /></td>
                      <td><StatusBadge status={r.state.status} /></td>
                      <td className="num-cell">{r.impactEur == null ? <span className="muted">Not priced</span> : fmtEur(r.impactEur)}</td>
                      <td>{r.state.owner ?? <span className="muted">Unassigned</span>}</td>
                      <td className="t-meta">{next.done ? <span className="muted">No further action</span> : next.label}</td>
                      <td className="num-cell">
                        <Link
                          href={href}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={`Open ${r.inv.id}`}
                          style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 32, height: 32, borderRadius: 8 }}
                        >
                          <Icon name="chevron" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
