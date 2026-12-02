import { Icon } from "./ui";

const STAGES = [
  { step: "01", icon: "source", title: "Two sources", body: "SCADA 10-min telemetry and a separately formatted borescope inspection file arrive in different shapes." },
  { step: "02", icon: "finding", title: "Map to one asset", body: "Approve the mapping key T07 → GEN-07. A candidate stays pending until a reviewer accepts it." },
  { step: "03", icon: "queue", title: "Build the case", body: "Actual vs a versioned baseline, with grid-export-limit and missing samples excluded — not counted as loss." },
  { step: "04", icon: "report", title: "Explain & price", body: "Six eligible intervals: a 0.4 MWh gap, €30 at €75/MWh. Every number traces to a source row." },
  { step: "05", icon: "download", title: "Return the case", body: "Export inputs, exclusions and reviewer state — a handoff the operator accepts without rekeying." },
];

function Arrow() {
  return (
    <div className="flow-arrow" aria-hidden>
      <svg width="40" height="16" viewBox="0 0 40 16" fill="none" stroke="currentColor" strokeWidth="1.6">
        <line x1="2" y1="8" x2="30" y2="8" strokeLinecap="round" />
        <path d="M30 3 L37 8 L30 13" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
    </div>
  );
}

export function FlowDiagram() {
  return (
    <div className="flowgrid">
      {STAGES.map((s, i) => (
        <div key={s.step} style={{ display: "contents" }}>
          <div className="flow-card">
            <div className="spread" style={{ marginBottom: 2 }}>
              <div className="ic"><Icon name={s.icon} size={17} /></div>
              <span className="flow-step">{s.step}</span>
            </div>
            <h3 style={{ fontSize: 15, fontWeight: 650, margin: "2px 0 6px" }}>{s.title}</h3>
            <p className="t-meta" style={{ lineHeight: "17px" }}>{s.body}</p>
          </div>
          {i < STAGES.length - 1 && <Arrow />}
        </div>
      ))}
    </div>
  );
}
