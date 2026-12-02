// Deterministic time helpers. Sample sites use Europe/Amsterdam, which is
// UTC+01:00 for the whole November sample period, so fixtures carry an
// explicit +01:00 offset rather than depending on the host timezone.

export const SITE_OFFSET_MINUTES = 60;
export const SITE_TZ_LABEL = "CET (UTC+01:00)";

/** Data reference time for the sample workspace. */
export const DATA_END = "2026-11-30T23:59:00+01:00";

const pad = (n: number) => String(n).padStart(2, "0");

/** Format an epoch-ms instant as ISO-8601 with the site offset. */
export function toSiteIso(ms: number): string {
  const d = new Date(ms + SITE_OFFSET_MINUTES * 60_000);
  return (
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00+01:00`
  );
}

export function ms(iso: string): number {
  return new Date(iso).getTime();
}

function siteParts(iso: string) {
  const d = new Date(ms(iso) + SITE_OFFSET_MINUTES * 60_000);
  return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes() };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "27 Nov 2026" in site time. */
export function fmtDate(iso: string): string {
  const p = siteParts(iso);
  return `${p.d} ${MONTHS[p.mo]} ${p.y}`;
}

/** "10:20" in site time. */
export function fmtTime(iso: string): string {
  const p = siteParts(iso);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** "27 Nov 2026, 10:20" in site time. */
export function fmtDateTime(iso: string): string {
  return `${fmtDate(iso)}, ${fmtTime(iso)}`;
}

/** "27 Nov, 10:20" in site time (short). */
export function fmtShort(iso: string): string {
  const p = siteParts(iso);
  return `${p.d} ${MONTHS[p.mo]}, ${pad(p.h)}:${pad(p.mi)}`;
}

/**
 * Date range in site time:
 * - same day:   "27 Nov 2026, 10:00–11:20"
 * - same month: "24–30 Nov 2026"
 * - same year:  "28 Nov – 2 Dec 2026"
 * - otherwise:  "30 Dec 2026 – 2 Jan 2027"
 */
export function fmtRange(startIso: string, endIso: string): string {
  const a = siteParts(startIso);
  const b = siteParts(endIso);
  if (a.y === b.y && a.mo === b.mo && a.d === b.d) return `${fmtDate(startIso)}, ${fmtTime(startIso)}–${fmtTime(endIso)}`;
  if (a.y === b.y && a.mo === b.mo) return `${a.d}–${b.d} ${MONTHS[b.mo]} ${b.y}`;
  if (a.y === b.y) return `${a.d} ${MONTHS[a.mo]} – ${b.d} ${MONTHS[b.mo]} ${b.y}`;
  return `${fmtDate(startIso)} – ${fmtDate(endIso)}`;
}

/**
 * Date-and-time range in site time, for notes that need the exact window:
 * - same day:  "27 Nov 2026, 10:00–11:20"
 * - same year: "28 Nov, 08:00 – 29 Nov 2026, 19:00"
 * - otherwise: "30 Dec 2026, 22:00 – 2 Jan 2027, 08:00"
 */
export function fmtDateTimeRange(startIso: string, endIso: string): string {
  const a = siteParts(startIso);
  const b = siteParts(endIso);
  if (a.y === b.y && a.mo === b.mo && a.d === b.d) return fmtRange(startIso, endIso);
  if (a.y === b.y) return `${fmtShort(startIso)} – ${fmtDateTime(endIso)}`;
  return `${fmtDateTime(startIso)} – ${fmtDateTime(endIso)}`;
}

export function addMinutes(iso: string, minutes: number): string {
  return toSiteIso(ms(iso) + minutes * 60_000);
}
