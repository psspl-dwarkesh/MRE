"use client";

import Link from "next/link";
import { FEATURED_CASE } from "@/lib/domain/fixtures";
import { Icon } from "./ui";
import { CaseView } from "./CaseView";

export function IntegrationConcept() {
  return (
    <div className="stack-6">
      {/* Portfolio → Site → Asset → Investigation */}
      <nav aria-label="Breadcrumb" className="row wrap t-meta" style={{ gap: 6 }}>
        <span>Portfolio</span><Icon name="chevron" size={12} />
        <span>Eemshaven Energy Centre (sample)</span><Icon name="chevron" size={12} />
        <span>GEN-07</span><Icon name="chevron" size={12} />
        <strong style={{ color: "var(--ink)" }}>Cross-source investigation · concept</strong>
      </nav>

      <div className="panel panel-pad" style={{ borderLeft: "3px solid var(--action)" }}>
        <h2 className="t-panel" style={{ marginBottom: 6 }}>An investigation component you can extend to your assets</h2>
        <p className="t-body muted" style={{ maxWidth: 760 }}>
          This is how the platform turns two differently formatted sources into one priced decision. A SCADA performance
          finding and a separately sourced inspection record are mapped to the same asset; the case shows what the evidence
          supports, what it is worth, and returns a decision a reviewer can accept. The same component can sit on top of any
          asset class that reports telemetry — the host-system handoff stays a preview or export until a destination is agreed.
        </p>
        <div className="row wrap" style={{ gap: 12, marginTop: 12 }}>
          <span className="pill"><Icon name="pulse" size={13} /> SCADA performance finding</span>
          <span className="pill"><Icon name="finding" size={13} /> Inspection record (mapped from T07)</span>
          <span className="pill"><Icon name="report" size={13} /> Reviewer decision</span>
        </div>
      </div>

      <CaseView invId={FEATURED_CASE} variant="concept" />

      <div className="panel panel-pad spread wrap" style={{ gap: 12 }}>
        <div className="col" style={{ gap: 4 }}>
          <strong>Host-system handoff</strong>
          <span className="t-meta">Delivered as a side panel, API response or report — the least intrusive form your team can use.</span>
        </div>
        <Link href="/sources?source=SRC-INSP" className="btn">
          <Icon name="external" /> Inspect the mapped sources
        </Link>
      </div>
    </div>
  );
}
