// Custom device-type glyphs drawn on a 32px grid.

import type { DeviceType } from "@/lib/iot/types";

type Kind = DeviceType["icon"];

const GLYPH: Record<Kind, React.ReactNode> = {
  motor: (
    <>
      <rect x="5" y="10" width="17" height="12" rx="2.5" />
      <path d="M8 10v12M11 10v12M14 10v12M17 10v12" opacity=".45" />
      <path d="M22 14h3.5v4H22M25.5 16H28" />
      <path d="M8 22v3h11v-3" />
    </>
  ),
  pump: (
    <>
      <circle cx="14" cy="17" r="6.5" />
      <path d="M14 17l3.2-3.2M14 17l-1.2 4.4M14 17l-4.2-1.4" opacity=".6" />
      <path d="M20.5 15H27v4h-6M14 10.5V6h-4M7.5 23.5 5 26h18l-2.5-2.5" />
    </>
  ),
  gearbox: (
    <>
      <circle cx="12" cy="14" r="5" />
      <circle cx="12" cy="14" r="1.6" />
      <circle cx="21" cy="20" r="3.8" />
      <circle cx="21" cy="20" r="1.2" />
      <path d="M12 7.5v1.6M12 18.9v1.6M5.5 14h1.6M16.9 14h1.6M7.4 9.4l1.1 1.1M15.5 17.5l1.1 1.1M7.4 18.6l1.1-1.1M15.5 10.5l1.1-1.1" />
    </>
  ),
  // Generator set: containerised engine block, alternator end, exhaust stack.
  genset: (
    <>
      <rect x="4" y="13" width="20" height="12" rx="2" />
      <path d="M7.5 16.5v5M10.5 16.5v5M13.5 16.5v5" opacity=".45" />
      <rect x="17" y="16.5" width="4" height="4" rx="1" />
      <path d="M24 16h3.5v6H24" />
      <path d="M7 13V6.5h3V13" />
      <path d="M6 25v2.5M22 25v2.5M4 27.5h20" />
      <path className="dt-puff" d="M8.5 4.6c-1.3-.9 1.3-1.7 0-2.8" opacity=".7" />
      <circle className="dt-led" cx="19" cy="18.5" r=".6" fill="currentColor" />
    </>
  ),
  meter: (
    <>
      <rect x="7" y="4.5" width="18" height="23" rx="3" />
      <rect x="10" y="8" width="12" height="6" rx="1" />
      <path d="M12 11h1.5M15 11h1.5M18 11h1.5" />
      <path d="M17.5 17 14 22h3.5L15 26" />
    </>
  ),
  generic: (
    <>
      <rect x="6" y="6" width="20" height="20" rx="4" />
      <path d="M11 16h3l2-4 2 8 2-4h1" />
    </>
  ),
};

/** `spin` animates the glyph's live cue (genset exhaust and status light). */
export function DeviceIcon({ kind, size = 36, spin = false, title }: { kind: Kind; size?: number; spin?: boolean; title?: string }) {
  return (
    <span className="dt-ic" style={{ width: size, height: size }} title={title}>
      <svg
        width={size * 0.78}
        height={size * 0.78}
        viewBox="0 0 32 32"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        className={spin ? "dt-spin" : undefined}
      >
        {GLYPH[kind] ?? GLYPH.generic}
      </svg>
    </span>
  );
}

export const ICON_KINDS: Kind[] = ["motor", "pump", "gearbox", "genset", "meter", "generic"];
