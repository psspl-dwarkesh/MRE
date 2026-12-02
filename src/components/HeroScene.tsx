// Custom animated hero illustration. One scalable SVG: two differently
// formatted sources flow into a single case whose chart draws itself in, with a
// pulsing eligible interval and a priced result. All motion is CSS (see
// globals.css) and is disabled under prefers-reduced-motion.

export function HeroScene() {
  const draw = { ["--len" as string]: 300 } as React.CSSProperties;
  return (
    <div className="hero-scene" aria-hidden>
      <svg viewBox="0 0 460 392" width="100%" role="img">
        <defs>
          <linearGradient id="caseFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#f6fafa" />
          </linearGradient>
          <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0a6b63" />
            <stop offset="1" stopColor="#0e5160" />
          </linearGradient>
          <filter id="soft" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#172b38" floodOpacity="0.1" />
          </filter>
        </defs>

        {/* window chrome */}
        <circle cx="22" cy="22" r="4" fill="#cdd9de" />
        <circle cx="36" cy="22" r="4" fill="#cdd9de" />
        <circle cx="50" cy="22" r="4" fill="#cdd9de" />
        <text x="70" y="26" fontSize="11" fontWeight="600" fill="#4f606b" fontFamily="inherit">
          Asset Performance · GEN-07
        </text>
        <g>
          <rect x="372" y="13" width="74" height="18" rx="9" fill="#f6ecdd" stroke="#ebdcc2" />
          <circle cx="384" cy="22" r="3" fill="#8a4b00" />
          <text x="392" y="26" fontSize="10" fontWeight="600" fill="#8a4b00">Sample</text>
        </g>
        <line x1="0" y1="44" x2="460" y2="44" stroke="#e4ecef" />

        {/* connectors (behind cards) */}
        <path className="flow-dot" d="M166 96 C 190 96, 190 150, 214 150" fill="none" stroke="#9cc3bd" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
        <path className="flow-dot" d="M166 184 C 192 184, 192 168, 214 168" fill="none" stroke="#9cc3bd" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />

        {/* source A — SCADA */}
        <g className="hero-chip" filter="url(#soft)">
          <rect x="16" y="72" width="150" height="48" rx="10" fill="#fff" stroke="#d7e1e5" />
          <rect x="28" y="84" width="24" height="24" rx="6" fill="#e4efed" />
          <g transform="translate(34 90)" stroke="#005f59" strokeWidth="1.4" fill="none" strokeLinecap="round">
            <circle cx="6" cy="6" r="1.4" />
            <path d="M6 4.6V1M6 7.4l3 1.7M6 7.4 3 9.1" />
          </g>
          <text x="60" y="94" fontSize="12" fontWeight="600" fill="#172b38">SCADA feed</text>
          <text x="60" y="109" fontSize="10" fill="#4f606b">GS07 · 10-min CSV</text>
        </g>

        {/* source B — Inspection */}
        <g className="hero-chip b" filter="url(#soft)">
          <rect x="16" y="160" width="150" height="48" rx="10" fill="#fff" stroke="#d7e1e5" />
          <rect x="28" y="172" width="24" height="24" rx="6" fill="#f6ecdd" />
          <g transform="translate(34 178)" stroke="#8a4b00" strokeWidth="1.4" fill="none" strokeLinecap="round">
            <circle cx="5.5" cy="5.5" r="3.4" />
            <path d="m8.2 8.2 2.6 2.6" />
          </g>
          <text x="60" y="182" fontSize="12" fontWeight="600" fill="#172b38">Inspection</text>
          <text x="60" y="197" fontSize="10" fill="#4f606b">key T07 → GEN-07</text>
        </g>

        {/* mapping tag on the lower connector */}
        <g transform="translate(176 150)">
          <rect x="0" y="-9" width="34" height="18" rx="9" fill="#e4efed" stroke="#c7ded9" />
          <text x="6" y="4" fontSize="9" fontWeight="700" fill="#005f59">map</text>
        </g>

        {/* case card with chart */}
        <g filter="url(#soft)">
          <rect x="214" y="60" width="230" height="208" rx="12" fill="url(#caseFill)" stroke="#d7e1e5" />
          <text x="230" y="84" fontSize="12" fontWeight="700" fill="#172b38">Active power</text>
          <g>
            <rect x="330" y="72" width="100" height="18" rx="9" fill="#e4efed" />
            <text x="342" y="85" fontSize="10" fontWeight="600" fill="#005f59">In review</text>
          </g>

          {/* plot */}
          <g>
            {[112, 140, 168].map((y) => (
              <line key={y} x1="230" y1={y} x2="428" y2={y} stroke="#eef3f4" />
            ))}
            {/* export-limit band */}
            <rect x="300" y="100" width="24" height="96" fill="#f6ecdd" />
            {/* expected (dashed) */}
            <line x1="230" y1="118" x2="428" y2="118" stroke="#0a6b63" strokeWidth="2" strokeDasharray="6 4" />
            {/* actual (draws in) */}
            <path
              className="chart-draw"
              style={draw}
              d="M230 150 L262 146 L294 150 L326 150 L358 176 L390 150 L428 150"
              fill="none"
              stroke="#172b38"
              strokeWidth="2.4"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {/* pulsing eligible point */}
            <circle className="pulse" cx="262" cy="146" r="4.5" fill="#172b38" />
            <circle cx="262" cy="146" r="9" fill="none" stroke="#005f59" strokeWidth="1.5" opacity="0.5" />
            <text x="300" y="214" fontSize="9" fill="#8a4b00" textAnchor="middle">export limit</text>
          </g>

          {/* result chips */}
          <g transform="translate(230 228)">
            <rect x="0" y="0" width="92" height="30" rx="7" fill="#fff" stroke="#d7e1e5" />
            <text x="10" y="13" fontSize="9" fill="#4f606b">gap</text>
            <text x="10" y="25" fontSize="13" fontWeight="700" fill="#172b38">0.4 MWh</text>
          </g>
          <g transform="translate(330 228)">
            <rect x="0" y="0" width="98" height="30" rx="7" fill="url(#teal)" />
            <text x="10" y="13" fontSize="9" fill="#cdeee9">at €75/MWh</text>
            <text x="10" y="25" fontSize="13" fontWeight="700" fill="#fff">€30</text>
          </g>
        </g>

        {/* reviewer node + return arrow */}
        <g className="hero-chip" filter="url(#soft)">
          <rect x="40" y="300" width="150" height="44" rx="10" fill="#fff" stroke="#d7e1e5" />
          <g transform="translate(54 314)" stroke="#005f59" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 8 L4.5 11.5 L11 4" />
          </g>
          <text x="72" y="320" fontSize="12" fontWeight="600" fill="#172b38">Reviewer</text>
          <text x="72" y="335" fontSize="10" fill="#4f606b">accepts the case</text>
        </g>
        <path className="flow-dot" d="M214 250 C 150 280, 150 300, 116 300" fill="none" stroke="#9cc3bd" strokeWidth="2" strokeDasharray="2 6" strokeLinecap="round" />
      </svg>
    </div>
  );
}
