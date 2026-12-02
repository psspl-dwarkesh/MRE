import type { CaseStatus, Priority } from "@/lib/domain/types";

/* ---------------- Line icons (16px, currentColor) ---------------- */

const PATHS: Record<string, React.ReactNode> = {
  queue: <path d="M3 4h10M3 8h10M3 12h6" />,
  source: <path d="M3 5c0-1.1 2.2-2 5-2s5 .9 5 2-2.2 2-5 2-5-.9-5-2Zm0 0v6c0 1.1 2.2 2 5 2s5-.9 5-2V5" />,
  asset: <path d="M2 13h12M4 13V6l4-3 4 3v7M7 13v-3h2v3" />,
  finding: (
    <>
      <circle cx="7" cy="7" r="4" />
      <path d="m10 10 3 3" />
    </>
  ),
  report: <path d="M4 2h5l3 3v9H4zM9 2v3h3" />,
  download: <path d="M8 2v8m0 0 3-3m-3 3L5 7M3 13h10" />,
  external: <path d="M6 3H3v10h10v-3M9 3h4v4M13 3 7 9" />,
  chevron: <path d="m6 4 4 4-4 4" />,
  back: <path d="m10 4-4 4 4 4" />,
  check: <path d="m3 8 3.5 3.5L13 4" />,
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7v4M8 5h.01" />
    </>
  ),
  warn: <path d="M8 2 1.5 13.5h13zM8 6.5v3M8 11.5h.01" />,
  play: <path d="M5 3.5v9l7-4.5z" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  menu: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5V8l2.5 1.5" />
    </>
  ),
  dashboard: <path d="M2.5 2.5h4.5v5.5H2.5zM9 2.5h4.5v3H9zM9 7.5h4.5v6H9zM2.5 10h4.5v3.5H2.5z" />,
  devices: (
    <>
      <rect x="2.5" y="3" width="11" height="7.5" rx="1.2" />
      <path d="M5.5 13h5M8 10.5V13M5 6.5h2M9.5 6.5h1.5" />
    </>
  ),
  rules: <path d="M2.5 4h3M8.5 4h5M2.5 8h7M12.5 8h1M2.5 12h1.5M7 12h6.5M5.5 2.5v3M9.5 6.5v3M4 10.5v3" />,
  alerts: <path d="M4 11V7a4 4 0 1 1 8 0v4l1.2 1.5H2.8zM6.5 13.5a1.6 1.6 0 0 0 3 0" />,
  processing: <path d="M2 12.5 5 8l3 2.5 3-6 3 3.5M2 14h12" />,
  ai: <path d="M8 1.8 9.3 6.2 13.7 7.5 9.3 8.8 8 13.2 6.7 8.8 2.3 7.5 6.7 6.2zM12.8 11.2l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" />,
  globe: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14M8 2C6.2 3.7 5.4 5.7 5.4 8s.8 4.3 2.6 6" />
    </>
  ),
  plus: <path d="M8 3v10M3 8h10" />,
  edit: <path d="m10.5 2.8 2.7 2.7L6 12.7l-3.3.6.6-3.3zM9 4.3l2.7 2.7" />,
  trash: <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9M7 7v4.5M9 7v4.5" />,
  search: (
    <>
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.3 3.3" />
    </>
  ),
  filter: <path d="M2.5 3.5h11L9.2 8.6v4.2l-2.4 1V8.6z" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1.2" />,
  tree: <path d="M3 2.5v10.5h3.5M3 7.5h3.5M8.5 4h5M8.5 7.5h5M8.5 13h5M6.5 4H3" />,
  bolt: <path d="M9 1.8 3.5 9h4l-.8 5.2L12.5 7h-4z" />,
  layers: <path d="m8 2 6 3.2-6 3.2-6-3.2zM2 8l6 3.2L14 8M2 10.8 8 14l6-3.2" />,
  pulse: <path d="M1.5 8.5h3l1.6-4 2.6 8 1.8-5.5 1 1.5h3" />,
  cpu: (
    <>
      <rect x="4" y="4" width="8" height="8" rx="1.2" />
      <path d="M6.5 6.5h3v3h-3zM6 1.8V4M10 1.8V4M6 12v2.2M10 12v2.2M1.8 6H4M1.8 10H4M12 6h2.2M12 10h2.2" />
    </>
  ),
  pin: <path d="M8 14s4.5-4.2 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 9.8 8 14 8 14ZM8 8.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z" />,
  send: <path d="M14 2 7 9M14 2l-4.5 12L7 9 2 6.5z" />,
  refresh: <path d="M13 3.5v3.2H9.8M3 12.5V9.3h3.2M12.6 6.6A5 5 0 0 0 3.6 5.5M3.4 9.4a5 5 0 0 0 9 1.1" />,
};

export function Icon({ name, size = 16, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {PATHS[name] ?? PATHS.info}
    </svg>
  );
}

/* ---------------- Badges ---------------- */

const PRIORITY: Record<Priority, { label: string; cls: string }> = {
  urgent: { label: "Urgent", cls: "badge-urgent" },
  attention: { label: "Attention", cls: "badge-attention" },
  routine: { label: "Routine", cls: "badge-routine" },
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  const p = PRIORITY[priority];
  return (
    <span className={`badge ${p.cls}`}>
      <span className="dot" />
      {p.label}
    </span>
  );
}

const STATUS: Record<CaseStatus, { label: string; cls: string }> = {
  open: { label: "Open", cls: "badge-neutral" },
  in_review: { label: "In review", cls: "badge-action" },
  awaiting_inspection: { label: "Awaiting inspection", cls: "badge-attention" },
  resolved: { label: "Resolved", cls: "badge-routine" },
};

export function StatusBadge({ status }: { status: CaseStatus }) {
  const s = STATUS[status];
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

export function SampleTag({ context }: { context?: string }) {
  return (
    <span className="badge badge-neutral" title="All data in this demo is fictional.">
      <span className="dot" style={{ background: "var(--attention)" }} />
      Sample data{context ? ` · ${context}` : ""}
    </span>
  );
}

export function statusLabel(status: CaseStatus): string {
  return STATUS[status].label;
}
