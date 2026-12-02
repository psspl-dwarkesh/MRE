// Temporary concept mark: an inspection frame — a square with three open
// corner brackets and a central dot. Ink + teal. Replace with the real
// product lockup when supplied.

export function Mark({
  size = 24,
  mono = false,
  decorative = false,
}: {
  size?: number;
  mono?: boolean;
  /** Hide from assistive technology when the mark sits next to text that already names it. */
  decorative?: boolean;
}) {
  const frame = mono ? "currentColor" : "var(--ink)";
  const dot = mono ? "currentColor" : "var(--action)";
  const s = size;
  const p = s * 0.18; // inset
  const len = s * 0.26; // bracket arm length
  const sw = Math.max(1.5, s * 0.085);
  const a = p;
  const b = s - p;
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": "Asset Performance mark" };
  return (
    <svg width={s} height={s} viewBox={`0 0 ${s} ${s}`} fill="none" style={{ flex: "none" }} {...a11y}>
      {/* three open corner brackets: TL, TR, BL */}
      <path
        d={`M ${a} ${a + len} L ${a} ${a} L ${a + len} ${a}`}
        stroke={frame}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={`M ${b - len} ${a} L ${b} ${a} L ${b} ${a + len}`}
        stroke={frame}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={`M ${a} ${b - len} L ${a} ${b} L ${a + len} ${b}`}
        stroke={frame}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={s / 2} cy={s / 2} r={Math.max(1.6, s * 0.1)} fill={dot} />
    </svg>
  );
}

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="row" style={{ gap: 10 }}>
      <Mark size={24} />
      {/* wordmark-text lets compact placements (the phone header) show the mark alone. */}
      <span className="col wordmark-text" style={{ gap: 0, lineHeight: 1 }}>
        <span style={{ fontWeight: 700, fontSize: 15, letterSpacing: "-0.01em", color: "var(--ink)" }}>
          Asset Performance
        </span>
        {!compact && (
          <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 500 }}>Neutral demo wordmark</span>
        )}
      </span>
    </span>
  );
}
