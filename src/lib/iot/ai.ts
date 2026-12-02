// Deterministic analytics assistant. It reads the question for a scope (named
// devices, or countries, sites and other locations) and a topic, runs the
// matching analysis over the live platform state and returns the facts it used.
// No language model is called; answers are reproducible.

import type { AttributeDef, Device, DeviceType, Entity, Health } from "./types.ts";
import type { IotState } from "./state.ts";
import { historySeries, DAY, HOUR } from "./history.ts";
import { SEVERITY_RANK, alertCounts, childrenOf, devicesUnder, entityPath, healthMap, isOpen, relTime, rootOf, siteOf, typeOf, fmtVal } from "./select.ts";

export interface AiTable {
  columns: string[];
  rows: (string | number)[][];
  /** Optional link per row. */
  links?: (string | null)[];
}

export interface AiAnswer {
  intent: string;
  title: string;
  summary: string[];
  highlights: { label: string; value: string; tone?: "critical" | "warning" | "ok" | "neutral" }[];
  table?: AiTable;
  links: { href: string; label: string }[];
  basis: string;
}

export const SUGGESTIONS = [
  "Which devices show abnormal temperature behaviour?",
  "Show energy consumption trends by location",
  "Which assets triggered the most critical alerts in the last 24 hours?",
  "Compare performance between India and Malaysia",
  "Which devices show signs of degradation?",
  "Summarise fleet health",
  "What is underperformance costing us?",
  "Which assets look healthy but run inefficiently?",
];

/** The featured underperformance case: GEN-07, investigation INV-2007. */
const CASE_DEVICE = "GEN-07";
const CASE_HREF = "/investigations/INV-2007";

const TEMP = (k: string) => k.endsWith("_temp") && k !== "ambient_temp";
const pct = (n: number) => `${Math.round(n * 100)} %`;
const dev = (id: string) => `/devices/${encodeURIComponent(id)}`;
const cap = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const num = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("en-GB")}`;
const kwhFmt = (n: number) => Math.round(n).toLocaleString("en-GB");
const listJoin = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const signed = (n: number, decimals: number) => `${n >= 0 ? "+" : "−"}${fmtVal(Math.abs(n), decimals)}`;
const HEALTH_ORDER: Record<Health, number> = { critical: 0, offline: 1, warning: 2, healthy: 3 };

function siteName(s: IotState, d: Device) {
  return siteOf(s.entities, d.entityId)?.name ?? "—";
}

/** "Shah Alam Plant › Line 1, Malaysia": the site downwards, then the country. */
function locationOf(s: IotState, d: Device) {
  const path = entityPath(s.entities, d.entityId);
  const site = path.findIndex((e) => e.level === "Site");
  if (site <= 0) return path.map((e) => e.name).join(" › ") || "an unassigned location";
  return `${path
    .slice(site)
    .map((e) => e.name)
    .join(" › ")}, ${placeName(path[0])}`;
}

/* ---------------- scope ---------------- */

/** What the question is about: named devices, or every device under the named locations. */
interface Scope {
  /** Short label for titles, e.g. "Malaysia" or "GEN-07 and GEN-09". */
  label: string;
  /** Phrase for sentences, e.g. "in the Netherlands", "at Shah Alam Plant", "for MTR-113". */
  where: string;
  entities: Entity[];
  /** Every device in scope. */
  ids: Set<string>;
}

const inScope = (scope: Scope | null, deviceId: string) => !scope || scope.ids.has(deviceId);

const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A whole word or phrase: not preceded or followed by a letter or digit. */
const phrase = (pattern: string) => new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`);

/** Generic words dropped from a site name so "Eemshaven" or "Shah Alam" also name the site. */
const SITE_SUFFIX = /\s+(power plant|plant|energy centre|energy center|site|works|factory|facility)$/;
/** Other common ways of naming the seeded countries. */
const DEMONYMS: Record<string, string[]> = { india: ["indian"], malaysia: ["malaysian"], netherlands: ["dutch", "holland"] };
/** Country names that read with an article: "in the Netherlands". */
const WITH_ARTICLE = /^(netherlands|united |philippines|czech republic|maldives|bahamas|gambia)/i;

function placeName(e: Entity) {
  return WITH_ARTICLE.test(e.name) ? `the ${e.name}` : e.name;
}

function preposition(e: Entity) {
  return e.parentId === null || /^(country|state|province|region|district|county|territory)$/i.test(e.level) ? "in" : "at";
}

/** Devices named by id ("GEN-07", "gen 07") or by a numbered name ("Motor 113"). */
function namedDevices(q: string, s: IotState): Device[] {
  return s.devices.filter((d) => {
    const id = d.id.toLowerCase();
    if (id.length >= 3 && /[0-9_-]/.test(id) && phrase(escapeRe(id).replace(/-/g, "[- ]?")).test(q)) return true;
    const name = d.name.toLowerCase().trim();
    return name.length >= 4 && /\d/.test(name) && phrase(escapeRe(name)).test(q);
  });
}

/** Locations named in the question, most specific first, in hierarchy order. */
function namedEntities(q: string, s: IotState): Entity[] {
  const hits: { e: Entity; start: number; end: number }[] = [];
  for (const e of s.entities) {
    const name = e.name.toLowerCase().trim();
    const aliases = [name, name.replace(SITE_SUFFIX, ""), ...(e.parentId === null ? DEMONYMS[name] ?? [] : [])];
    for (const alias of aliases) {
      if (alias.length < 3) continue;
      const m = phrase(escapeRe(alias)).exec(q);
      if (m) {
        hits.push({ e, start: m.index, end: m.index + alias.length });
        break;
      }
    }
  }
  // "Engine Hall 1" also contains "Engine Hall": keep only the longest match over the same words.
  const longest = hits.filter((h) => !hits.some((g) => g !== h && g.start <= h.start && g.end >= h.end && g.end - g.start > h.end - h.start));
  // "Shah Alam Plant in Malaysia": the site is the scope, not the whole country.
  const specific = longest.filter((h) => !longest.some((g) => g !== h && entityPath(s.entities, g.e.id).some((p) => p.id === h.e.id)));
  const keep = new Set(specific.map((h) => h.e.id));
  return s.entities.filter((e) => keep.has(e.id));
}

function entityScope(s: IotState, entities: Entity[]): Scope {
  const ids = new Set<string>();
  for (const e of entities) for (const d of devicesUnder(s, e.id)) ids.add(d.id);
  return {
    label: listJoin(entities.map((e) => e.name)),
    where: `${preposition(entities[0])} ${listJoin(entities.map(placeName))}`,
    entities,
    ids,
  };
}

function deviceScope(devices: Device[]): Scope {
  const label = listJoin(devices.map((d) => d.id));
  return { label, where: `for ${label}`, entities: [], ids: new Set(devices.map((d) => d.id)) };
}

/* ---------------- channels named in a question ---------------- */

const CHANNEL_FAMILIES: { id: string; re: RegExp; label: string; keys: (k: string) => boolean }[] = [
  { id: "ambient", re: /ambient/, label: "ambient temperature", keys: (k) => k === "ambient_temp" },
  { id: "temp", re: /(?<!ambient )(\btemp|_temp|thermal|overheat|\bhot|°c)/, label: "temperature", keys: TEMP },
  { id: "vibration", re: /vibrat/, label: "vibration", keys: (k) => k === "vibration" },
  { id: "output", re: /(output|generat)/, label: "power output", keys: (k) => k === "power_generation" },
  { id: "consumption", re: /(consum|\bdraw|power use|\bkwh\b)/, label: "power consumption", keys: (k) => k === "power_consumption" || k === "energy_consumption" },
  { id: "speed", re: /(speed|\brpm\b)/, label: "speed", keys: (k) => k.endsWith("_speed") },
  { id: "load", re: /\bload\b/, label: "load", keys: (k) => k === "operating_load" || k === "load_demand" },
  { id: "current", re: /(\bcurrent\b|\bamps?\b)/, label: "current", keys: (k) => k === "current" },
  { id: "voltage", re: /volt/, label: "voltage", keys: (k) => k === "voltage" },
  { id: "power", re: /\b(power|energy)\b/, label: "power", keys: (k) => k === "power_generation" || k === "power_consumption" },
];

/**
 * Channels the question asks about. An attribute named in full wins
 * ("exhaust temperature"); otherwise a family word ("temperature") selects
 * every channel of that kind. `missing` lists families the attributes lack.
 */
function channelsAsked(q: string, attrs: AttributeDef[]): { attrs: AttributeDef[]; missing: string[] } {
  const exact = attrs.filter((a) => phrase(escapeRe(a.name.toLowerCase())).test(q));
  if (exact.length) return { attrs: exact, missing: [] };
  let families = CHANNEL_FAMILIES.filter((f) => f.re.test(q));
  if (families.some((f) => f.id === "output" || f.id === "consumption")) families = families.filter((f) => f.id !== "power");
  const picked: AttributeDef[] = [];
  const missing: string[] = [];
  for (const f of families) {
    const found = attrs.filter((a) => f.keys(a.key));
    if (!found.length) missing.push(f.label);
    for (const a of found) if (!picked.includes(a)) picked.push(a);
  }
  return { attrs: picked, missing };
}

/* ---------------- shared calculations ---------------- */

/** Least-squares slope per day of 3-hourly samples over the last seven days. */
function trendOf(d: Device, type: DeviceType, key: string, now: number): { slope: number; current: number } | null {
  const to = Math.min(now, d.connectivity === "offline" ? d.lastSeen : now);
  const pts = historySeries({ ...d, connectivity: "online" }, type, key, now - 7 * DAY, to, 3 * HOUR).filter((p) => p.v != null) as { t: number; v: number }[];
  if (pts.length < 10) return null;
  return { slope: regressionSlope(pts) * DAY, current: pts[pts.length - 1].v };
}

function summarise(s: IotState, devs: Device[]) {
  const h = healthMap(s);
  const out = { total: devs.length, online: 0, offline: 0, healthy: 0, warning: 0, critical: 0 };
  for (const d of devs) {
    if (d.connectivity === "online") out.online++;
    else out.offline++;
    const x = h[d.id];
    if (x === "healthy") out.healthy++;
    else if (x === "warning") out.warning++;
    else if (x === "critical") out.critical++;
  }
  return out;
}

function worstOpenAlert(s: IotState, deviceId: string) {
  return s.alerts
    .filter((a) => a.deviceId === deviceId && isOpen(a))
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.lastT - a.lastT)[0];
}

/* ---------------- analyses ---------------- */

function abnormalTemperature(s: IotState, scope: Scope | null): AiAnswer {
  type Item = { row: AiTable["rows"][number]; link: string; rank: number };
  const items: Item[] = [];
  for (const d of s.devices) {
    if (!inScope(scope, d.id)) continue;
    const type = typeOf(s, d.typeId);
    const latest = s.latest[d.id];
    if (!type || !latest) continue;
    for (const a of type.attributes.filter((x) => TEMP(x.key))) {
      const v = latest.values[a.key];
      if (v == null) continue;
      const excess = v - a.simBase;
      const nearLimit = v >= a.max * 0.92;
      if (excess < 10 && !nearLimit) continue;
      const rank = v > a.max ? 2 : nearLimit ? 1 : 0;
      const status = rank === 2 ? "Above limit" : rank === 1 ? "Near limit" : "Elevated";
      items.push({
        row: [d.id, d.name, a.name, `${fmtVal(v, 1)} ${a.unit}`, `${num(a.simBase)} ${a.unit}`, `${num(a.max)} ${a.unit}`, status, d.connectivity === "offline" ? "Last value before going offline" : "Live"],
        link: dev(d.id),
        rank,
      });
    }
  }
  // Rows and their links move together; the sort is stable, so device order holds within a status.
  items.sort((x, y) => y.rank - x.rank);
  const rows = items.map((i) => i.row);
  const above = items.filter((i) => i.rank === 2).length;
  const where = scope ? ` ${scope.where}` : "";
  return {
    intent: "abnormal_temperature",
    title: `Devices with abnormal temperature behaviour${where}`,
    summary: rows.length
      ? [
          `${plural(rows.length, "temperature channel")}${where} ${rows.length === 1 ? "is" : "are"} running more than 10 °C above the normal operating point or within 8 % of the limit; ${above} ${above === 1 ? "is" : "are"} above the limit.`,
          above ? "Start with the devices above the limit. An offline device keeps its last reported value until it reconnects." : "None is above its limit yet. An offline device keeps its last reported value until it reconnects.",
        ]
      : [`No temperature channel${where} is more than 10 °C above its normal operating point. Start a temperature scenario on a device dashboard to see this analysis react.`],
    highlights: [
      { label: "Channels flagged", value: String(rows.length), tone: rows.length ? "warning" : "ok" },
      { label: "Above limit", value: String(above), tone: above ? "critical" : "ok" },
    ],
    table: { columns: ["Device", "Name", "Channel", "Latest", "Normal", "Limit", "Status", "Source"], rows, links: items.map((i) => i.link) },
    links: [{ href: "/rules", label: "Review temperature rules" }],
    basis: "Latest accepted reading per temperature channel compared with the device type's operating point and limit.",
  };
}

function energyByLocation(s: IotState, now: number, scope: Scope | null): AiAnswer {
  // Group devices by their site (or the deepest location when there is no site level).
  const groups = new Map<string, Device[]>();
  for (const d of s.devices) {
    if (!inScope(scope, d.id)) continue;
    const site = siteOf(s.entities, d.entityId);
    if (!site) continue;
    groups.set(site.id, [...(groups.get(site.id) ?? []), d]);
  }
  type Site = { name: string; country: string; devices: number; kwh: number; prev: number; gen: number };
  const sites: Site[] = [];
  for (const e of s.entities) {
    const devs = groups.get(e.id);
    if (!devs) continue;
    let kwh = 0;
    let prev = 0;
    let gen = 0;
    for (const d of devs) {
      const type = typeOf(s, d.typeId);
      if (!type) continue;
      if (d.typeId !== "meter" && type.attributes.some((a) => a.key === "power_consumption")) {
        kwh += sum(historySeries(d, type, "power_consumption", now - DAY, now, HOUR));
        prev += sum(historySeries(d, type, "power_consumption", now - 2 * DAY, now - DAY, HOUR));
      }
      if (type.attributes.some((a) => a.key === "power_generation")) gen += sum(historySeries(d, type, "power_generation", now - DAY, now, HOUR));
    }
    if (!kwh && !gen) continue;
    sites.push({ name: e.name, country: rootOf(s.entities, e.id)?.name ?? "", devices: devs.length, kwh, prev, gen });
  }
  const change = (x: Site) => (x.prev ? `${signed(((x.kwh - x.prev) / x.prev) * 100, 1)} %` : null);
  const total = sites.reduce((a, x) => a + x.kwh, 0);
  const genMwh = sites.reduce((a, x) => a + x.gen, 0) / 1000;
  const consumers = sites.filter((x) => x.kwh > 0).sort((a, b) => b.kwh - a.kwh);
  const top = consumers[0];
  const where = scope ? ` ${scope.where}` : "";
  const hasMeters = [...groups.values()].some((devs) => devs.some((d) => d.typeId === "meter"));
  // Sites with generation but no counted consumption are listed too, so say how
  // many of the listed sites the consumption figure covers.
  const generationOnly = sites.length - consumers.length;
  const coverage = generationOnly
    ? `at ${consumers.length} of ${plural(sites.length, "site")} in the last 24 hours; the other ${generationOnly === 1 ? "site reports" : `${generationOnly} report`} generation only`
    : `across ${plural(consumers.length, "site")} in the last 24 hours`;
  const summary: string[] = [];
  if (total > 0) summary.push(`Equipment${where} consumed about ${kwhFmt(total)} kWh ${coverage}.`);
  else if (genMwh > 0) summary.push(hasMeters ? `No motors or pumps${where} report consumption; meters are left out to avoid double counting.` : `No equipment${where} reports consumption.`);
  if (top && consumers.length > 1) summary.push(`${top.name} is the largest consumer at ${kwhFmt(top.kwh)} kWh${change(top) ? ` (${change(top)} against the previous 24 hours)` : ""}.`);
  if (top && consumers.length === 1 && change(top)) summary.push(`${top.name} used ${kwhFmt(top.kwh)} kWh, ${change(top)} against the previous 24 hours.`);
  if (genMwh > 0) summary.push(`Generator sets${where} produced about ${kwhFmt(genMwh)} MWh in the last 24 hours, shown separately from consumption.`);
  if (!summary.length) summary.push(`No consumption or generation was recorded${where} in the last 24 hours.`);
  return {
    intent: "energy_by_location",
    title: scope ? `Energy ${scope.where} — last 24 hours` : "Energy consumption by location — last 24 hours",
    summary,
    highlights: [
      ...(total > 0 || genMwh === 0 ? [{ label: "Consumption, 24 h", value: `${kwhFmt(total)} kWh` }] : []),
      ...(genMwh > 0 ? [{ label: "Generation, 24 h", value: `${kwhFmt(genMwh)} MWh` }] : []),
      { label: "Sites", value: String(sites.length) },
    ],
    table: {
      columns: ["Site", "Country", "Devices", "Consumption 24 h (kWh)", "vs previous 24 h", "Generation 24 h (MWh)"],
      rows: sites.map((x) => [x.name, x.country, x.devices, x.kwh ? kwhFmt(x.kwh) : "—", x.kwh ? change(x) ?? "—" : "—", x.gen ? kwhFmt(x.gen / 1000) : "—"]),
    },
    links:
      scope && scope.entities.length === 1
        ? [{ href: `/dashboard?entity=${encodeURIComponent(scope.entities[0].id)}`, label: `Dashboard filtered to ${scope.entities[0].name}` }]
        : [{ href: "/dashboard", label: "Open the fleet dashboard" }],
    basis: "Hourly power samples integrated over 24 hours per site; motors and pumps for consumption, generator sets for generation. Meters are excluded to avoid double counting.",
  };
}

function criticalAlerts(s: IotState, now: number, scope: Scope | null): AiAnswer {
  const since = now - DAY;
  const recent = s.alerts.filter((a) => a.lastT >= since && inScope(scope, a.deviceId));
  const byDevice = new Map<string, { critical: number; warning: number; occ: number; last: number }>();
  for (const a of recent) {
    const x = byDevice.get(a.deviceId) ?? { critical: 0, warning: 0, occ: 0, last: 0 };
    if (a.severity === "critical") x.critical++;
    if (a.severity === "warning") x.warning++;
    x.occ += a.occurrences;
    x.last = Math.max(x.last, a.lastT);
    byDevice.set(a.deviceId, x);
  }
  const ranked = [...byDevice.entries()].sort((a, b) => b[1].critical - a[1].critical || b[1].occ - a[1].occ);
  const rows = ranked.map(([id, x]) => {
    const d = s.devices.find((y) => y.id === id);
    return [id, d?.name ?? id, d ? siteName(s, d) : "", x.critical, x.warning, x.occ, new Date(x.last).toISOString().slice(11, 16) + " UTC"];
  });
  const crit = recent.filter((a) => a.severity === "critical").length;
  const lead = ranked[0];
  const where = scope ? ` ${scope.where}` : "";
  return {
    intent: "critical_alerts_24h",
    title: `Alerts by asset${where} — last 24 hours`,
    summary: [
      `${plural(recent.length, "alert")}${where} ${recent.length === 1 ? "was" : "were"} raised or repeated in the last 24 hours, ${crit} of them critical.`,
      lead ? `${lead[0]} leads with ${lead[1].critical} critical and ${plural(lead[1].warning, "warning alert")} (${plural(lead[1].occ, "rule hit")}).` : "",
    ].filter(Boolean),
    highlights: [
      { label: "Alerts, 24 h", value: String(recent.length) },
      { label: "Critical", value: String(crit), tone: crit ? "critical" : "ok" },
    ],
    table: { columns: ["Device", "Name", "Site", "Critical", "Warning", "Rule hits", "Last hit"], rows, links: ranked.map(([id]) => dev(id)) },
    links: [{ href: "/alerts?severity=critical", label: "Open critical alerts" }],
    basis: "Alerts whose last occurrence falls in the last 24 hours, grouped by device; repeats of an open alert are counted as rule hits.",
  };
}

function openAlerts(q: string, s: IotState, now: number, scope: Scope | null): AiAnswer {
  const sev = /critical/.test(q) && !/warning/.test(q) ? "critical" : /warning/.test(q) && !/critical/.test(q) ? "warning" : null;
  const list = s.alerts
    .filter((a) => isOpen(a) && inScope(scope, a.deviceId) && (!sev || a.severity === sev))
    .sort(
      (a, b) =>
        SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
        Number(a.status === "acknowledged") - Number(b.status === "acknowledged") ||
        b.lastT - a.lastT,
    );
  const kind = sev ? `open ${sev} alert` : "open alert";
  const where = scope ? scope.where : "across the fleet";
  const count = (x: string) => list.filter((a) => a.severity === x).length;
  const acked = list.filter((a) => a.status === "acknowledged").length;
  const first = list[0];
  const firstDevice = first && s.devices.find((d) => d.id === first.deviceId);
  return {
    intent: "open_alerts",
    title: `Open ${sev ? `${sev} ` : ""}alerts${scope ? ` ${scope.where}` : ""}`,
    summary: list.length
      ? [
          `${cap(plural(list.length, kind))} ${where}${sev ? "" : `: ${count("critical")} critical, ${count("warning")} warning${count("info") ? `, ${count("info")} info` : ""}`}. ${acked ? `${acked} ${acked === 1 ? "is" : "are"} acknowledged and awaiting resolution.` : "None is acknowledged yet."}`,
          `Start with ${first.id} (${first.ruleName}) on ${firstDevice?.name ?? first.deviceId}: ${first.severity}, ${plural(first.occurrences, "rule hit")}, last hit ${relTime(first.lastT, now)}.`,
        ]
      : [`No ${kind}s ${where}.`],
    highlights: [
      { label: "Open", value: String(list.length), tone: list.length ? "warning" : "ok" },
      { label: "Critical", value: String(count("critical")), tone: count("critical") ? "critical" : "ok" },
      { label: "Acknowledged", value: String(acked) },
    ],
    table: {
      columns: ["Alert", "Device", "Rule", "Severity", "Status", "Rule hits", "Last hit"],
      rows: list.map((a) => [a.id, a.deviceId, a.ruleName, cap(a.severity), cap(a.status), a.occurrences, relTime(a.lastT, now)]),
      links: list.map((a) => `/alerts?focus=${encodeURIComponent(a.id)}`),
    },
    links: [{ href: sev === "critical" ? "/alerts?severity=critical" : "/alerts", label: "Open the alert inbox" }],
    basis: "Alerts that are active or acknowledged: worst severity first, then unacknowledged before acknowledged, then the most recent hit.",
  };
}

function alertsAnswer(q: string, s: IotState, now: number, scope: Scope | null): AiAnswer {
  const byAsset = /(asset|device|equipment|machine|\bmost\b|noisy|trigger|last 24|24 ?h|today|past day|\bper\b|\bby\b)/.test(q);
  return byAsset ? criticalAlerts(s, now, scope) : openAlerts(q, s, now, scope);
}

function connectivity(s: IotState, now: number, scope: Scope | null): AiAnswer {
  const devs = s.devices.filter((d) => inScope(scope, d.id));
  const offline = devs.filter((d) => d.connectivity === "offline").sort((a, b) => a.lastSeen - b.lastSeen);
  const online = devs.length - offline.length;
  const where = scope ? scope.where : "in the fleet";
  const openFor = (d: Device) => s.alerts.filter((a) => a.deviceId === d.id && isOpen(a)).length;
  return {
    intent: "connectivity",
    title: `Device connectivity${scope ? ` ${scope.where}` : ""}`,
    summary: [
      `${online} of ${plural(devs.length, "device")} ${where} ${online === 1 ? "is" : "are"} online; ${offline.length} ${offline.length === 1 ? "is" : "are"} offline.`,
      offline.length
        ? `Silent longest: ${offline
            .slice(0, 4)
            .map((d) => `${d.name}, last seen ${relTime(d.lastSeen, now)}`)
            .join("; ")}.`
        : "Every device is reporting.",
      ...(offline.length ? ["An offline device keeps its last reported values until it reconnects."] : []),
    ],
    highlights: [
      { label: "Online", value: `${online}/${devs.length}`, tone: "ok" },
      { label: "Offline", value: String(offline.length), tone: offline.length ? "warning" : "ok" },
    ],
    table: {
      columns: ["Device", "Name", "Type", "Site", "Last seen", "Open alerts"],
      rows: offline.map((d) => [d.id, d.name, typeOf(s, d.typeId)?.name ?? "", siteName(s, d), relTime(d.lastSeen, now), openFor(d)]),
      links: offline.map((d) => dev(d.id)),
    },
    links: [{ href: "/devices", label: "Device registry" }],
    basis: "Each device's connectivity and the time of its last communication.",
  };
}

function compareRegions(s: IotState, now: number, regions: Entity[]): AiAnswer {
  const h = healthMap(s);
  const rows = regions.map((r) => {
    const devs = devicesUnder(s, r.id);
    const f = summarise(s, devs);
    const ids = new Set(devs.map((d) => d.id));
    const open = s.alerts.filter((a) => isOpen(a) && ids.has(a.deviceId));
    const healthy = devs.filter((d) => h[d.id] === "healthy").length;
    let kwh = 0;
    let mwh = 0;
    for (const d of devs) {
      const type = typeOf(s, d.typeId);
      if (!type) continue;
      if (d.typeId !== "meter" && type.attributes.some((a) => a.key === "power_consumption")) kwh += sum(historySeries(d, type, "power_consumption", now - DAY, now, HOUR));
      if (type.attributes.some((a) => a.key === "power_generation")) mwh += sum(historySeries(d, type, "power_generation", now - DAY, now, HOUR)) / 1000;
    }
    return { r, devs, f, open, healthy, share: healthy / Math.max(1, devs.length), kwh, mwh };
  });
  const many = rows.length > 1;
  const best = Math.max(...rows.map((x) => x.share));
  const leaders = rows.filter((x) => x.share === best);
  const verdict = !many
    ? ""
    : leaders.length === rows.length
      ? `All ${rows.length} have the same share of healthy devices (${pct(best)}).`
      : `${listJoin(leaders.map((x) => x.r.name))} ${leaders.length === 1 ? "has" : "have"} the highest share of healthy devices.`;
  const allRoots = regions.every((r) => r.parentId === null);
  const title = !many
    ? `Regional performance — ${rows[0]?.r.name ?? "no location"}`
    : rows.length > 3
      ? `Performance comparison — ${rows.length} ${allRoots ? "regions" : "locations"}`
      : `Performance comparison — ${rows.map((x) => x.r.name).join(" vs ")}`;
  return {
    intent: "compare_regions",
    title,
    summary: [
      ...rows.map(
        (x) =>
          `${x.r.name}: ${plural(x.devs.length, "device")}, ${pct(x.f.online / Math.max(1, x.f.total))} online, ${pct(x.share)} healthy, ${plural(x.open.length, "open alert")}${x.f.critical ? ` (${plural(x.f.critical, "device")} critical)` : ""}.`,
      ),
      verdict,
    ].filter(Boolean),
    highlights: rows.map((x) => ({ label: `${x.r.name} healthy`, value: pct(x.share), tone: x.f.critical ? ("warning" as const) : ("ok" as const) })),
    table: {
      columns: [allRoots ? "Region" : "Location", "Devices", "Online", "Healthy", "Warning", "Critical", "Open alerts", "Consumption 24 h (kWh)", "Generation 24 h (MWh)"],
      rows: rows.map((x) => [x.r.name, x.devs.length, x.f.online, x.healthy, x.f.warning, x.f.critical, x.open.length, kwhFmt(x.kwh), x.mwh ? x.mwh.toFixed(1) : "—"]),
    },
    links: rows.map((x) => ({ href: `/dashboard?entity=${encodeURIComponent(x.r.id)}`, label: `Dashboard filtered to ${x.r.name}` })),
    basis: "Current connectivity and open alerts per location, plus 24-hour integrated power from deterministic history.",
  };
}

function degradation(s: IotState, now: number, scope: Scope | null): AiAnswer {
  type Hit = { d: Device; key: string; name: string; slope: number; current: number; limit: number; unit: string; days: number | null };
  const hits: Hit[] = [];
  for (const d of s.devices) {
    if (!inScope(scope, d.id)) continue;
    const type = typeOf(s, d.typeId);
    if (!type) continue;
    for (const key of ["bearing_temp", "vibration", "gearbox_temp", "power_generation"]) {
      const a = type.attributes.find((x) => x.key === key);
      if (!a) continue;
      const tr = trendOf(d, type, key, now);
      if (!tr) continue;
      const falling = key === "power_generation";
      const rel = falling ? -tr.slope / a.simBase : tr.slope / Math.max(1, a.max - a.simBase);
      if (rel < 0.035) continue;
      const days = falling ? null : tr.slope > 0 ? Math.max(0, (a.max - tr.current) / tr.slope) : null;
      hits.push({ d, key, name: a.name, slope: tr.slope, current: tr.current, limit: a.max, unit: a.unit, days });
    }
  }
  hits.sort((x, y) => (x.days ?? 999) - (y.days ?? 999));
  const where = scope ? ` ${scope.where}` : "";
  return {
    intent: "degradation",
    title: `Devices showing signs of degradation${where} — 7-day trend`,
    summary: hits.length
      ? [
          `${plural(hits.length, "channel")}${where} ${hits.length === 1 ? "shows" : "show"} a sustained 7-day trend in the unhealthy direction.`,
          ...hits.slice(0, 3).map((x) =>
            x.days != null
              ? `${x.d.name}: ${x.name.toLowerCase()} rising ${fmtVal(x.slope, 2)} ${x.unit}/day; at this rate it reaches the ${x.limit} ${x.unit} limit in about ${x.days < 1 ? "less than a day" : `${Math.round(x.days)} days`}.`
              : `${x.d.name}: ${x.name.toLowerCase()} falling ${fmtVal(Math.abs(x.slope), 0)} ${x.unit}/day against the fleet's expected output.`,
          ),
          "This is a linear trend, not a trained failure model. Treat it as a prompt to inspect.",
        ]
      : [`No channel${where} shows a sustained 7-day trend toward its limit.`],
    highlights: [{ label: "Trending channels", value: String(hits.length), tone: hits.length ? "warning" : "ok" }],
    table: {
      columns: ["Device", "Name", "Channel", "Current", "Trend / day", "Limit", "Est. time to limit"],
      rows: hits.map((x) => [x.d.id, x.d.name, x.name, `${fmtVal(x.current, 1)} ${x.unit}`, `${signed(x.slope, 2)} ${x.unit}`, x.key === "power_generation" ? "—" : `${x.limit} ${x.unit}`, x.days == null ? "Output loss" : x.days < 1 ? "< 1 day" : `~${Math.round(x.days)} days`]),
      links: hits.map((x) => dev(x.d.id)),
    },
    links: [{ href: CASE_HREF, label: "GEN-07 underperformance case" }],
    basis: "Least-squares slope of 3-hourly samples over seven days, scaled against each channel's operating headroom.",
  };
}

function healthSummary(s: IotState, scope: Scope | null): AiAnswer {
  const devs = s.devices.filter((d) => inScope(scope, d.id));
  const f = summarise(s, devs);
  const c = alertCounts(s.alerts.filter((a) => inScope(scope, a.deviceId)));
  const running = s.sims.filter((x) => x.status === "running" && inScope(scope, x.deviceId)).length;
  const h = healthMap(s);
  const attention = devs.filter((d) => h[d.id] !== "healthy").sort((a, b) => HEALTH_ORDER[h[a.id]] - HEALTH_ORDER[h[b.id]]);
  const roots = childrenOf(s.entities, null).length;
  const entity = scope?.entities.length === 1 ? scope.entities[0] : null;
  return {
    intent: "health_summary",
    title: scope ? `Health summary — ${scope.label}` : "Fleet health summary",
    summary: [
      `${plural(f.total, "device")} ${scope ? scope.where : `across ${plural(roots, "country", "countries")}`}: ${f.online} online, ${f.offline} offline${running ? `, ${running} under simulation` : ""}.`,
      `${f.healthy} healthy, ${f.warning} warning and ${f.critical} critical. ${plural(c.open, "alert")} ${c.open === 1 ? "is" : "are"} open (${c.critical} critical), ${c.acknowledged} of them acknowledged.`,
      attention.length
        ? `Needs attention first: ${attention
            .slice(0, 4)
            .map((d) => `${d.name} (${h[d.id]})`)
            .join(", ")}.`
        : `Every device${scope ? ` ${scope.where}` : ""} is online with no open alert.`,
    ],
    highlights: [
      { label: "Healthy", value: `${f.healthy}/${f.total}`, tone: "ok" },
      { label: "Critical", value: String(f.critical), tone: f.critical ? "critical" : "ok" },
      { label: "Offline", value: String(f.offline), tone: f.offline ? "warning" : "ok" },
      { label: "Open alerts", value: String(c.open), tone: c.open ? "warning" : "ok" },
    ],
    table: {
      columns: ["Device", "Name", "Type", "Site", "Health", "Connectivity"],
      rows: attention.map((d) => [d.id, d.name, typeOf(s, d.typeId)?.name ?? "", siteName(s, d), cap(h[d.id]), cap(d.connectivity)]),
      links: attention.map((d) => dev(d.id)),
    },
    links: [
      entity ? { href: `/dashboard?entity=${encodeURIComponent(entity.id)}`, label: `Dashboard filtered to ${entity.name}` } : { href: "/dashboard", label: "Fleet dashboard" },
      { href: "/alerts", label: "Alert inbox" },
    ],
    basis: "Device connectivity and the worst open alert per device.",
  };
}

function financial(s: IotState): AiAnswer {
  const gen = s.devices.find((d) => d.id === CASE_DEVICE);
  const open = s.alerts.find((a) => a.deviceId === CASE_DEVICE && isOpen(a));
  return {
    intent: "financial",
    title: "Where underperformance is costing money",
    summary: [
      "Genset 07 at Eemshaven Energy Centre has delivered below its expected output for the load demand for ten days while running normally — the pattern that does not raise an equipment fault.",
      "The investigation case reconciles SCADA output with an inspection record: on the sample window, 0.4 MWh of eligible lost energy is worth €30 at €75/MWh, with export-limited and missing intervals excluded.",
      "The case export carries every interval and exclusion so the figure can be checked.",
    ],
    highlights: [
      { label: "Eligible gap", value: "0.4 MWh" },
      { label: "Exposure at €75/MWh", value: "€30" },
      { label: "GEN-07 alert", value: open ? cap(open.status) : "None open", tone: open ? "warning" : "ok" },
    ],
    links: [
      { href: CASE_HREF, label: "Open the GEN-07 investigation" },
      { href: "/ai?q=Which%20assets%20look%20healthy%20but%20run%20inefficiently%3F", label: "Find other quiet losses" },
      ...(gen ? [{ href: dev(gen.id), label: "GEN-07 device dashboard" }] : []),
    ],
    basis: "Sample investigation case INV-2007; the calculation itself lives in the case view.",
  };
}

/** Mean of a channel over the window, ignoring gaps. */
function meanOf(d: Device, type: DeviceType, key: string, from: number, to: number): number | null {
  const pts = historySeries(d, type, key, from, to, HOUR).filter((p) => p.v != null);
  return pts.length ? pts.reduce((a, p) => a + (p.v as number), 0) / pts.length : null;
}

/** €/MWh — the same sample tariff the investigation cases use. */
const SAMPLE_TARIFF = 75;

/**
 * Efficiency against the device type's own reference: output per unit of
 * demand for generator sets, power per unit of load for driven equipment,
 * and draw against the reference for meters. 1.00 = as expected.
 */
function inefficientButHealthy(s: IotState, now: number, scope: Scope | null): AiAnswer {
  const h = healthMap(s);
  const from = now - DAY;
  type Hit = { d: Device; ratio: number; kw: number; kind: "shortfall" | "excess"; channel: string };
  const hits: Hit[] = [];
  for (const d of s.devices) {
    if (d.connectivity === "offline" || !inScope(scope, d.id)) continue;
    const type = typeOf(s, d.typeId);
    if (!type) continue;
    const base = (k: string) => type.attributes.find((a) => a.key === k)?.simBase ?? null;
    const genBase = base("power_generation");
    const demandBase = base("load_demand");
    const useBase = base("power_consumption");
    const loadBase = base("operating_load");
    let hit: Hit | null = null;
    if (genBase != null && demandBase != null) {
      const p = meanOf(d, type, "power_generation", from, now);
      const l = meanOf(d, type, "load_demand", from, now);
      if (p != null && l != null) {
        const expected = genBase * (l / demandBase);
        hit = { d, ratio: p / expected, kw: expected - p, kind: "shortfall", channel: "Output vs load demand" };
      }
    } else if (useBase != null) {
      const p = meanOf(d, type, "power_consumption", from, now);
      const l = loadBase != null ? meanOf(d, type, "operating_load", from, now) : null;
      if (p != null) {
        const expected = l != null && loadBase ? useBase * (l / loadBase) : useBase;
        hit = { d, ratio: p / expected, kw: p - expected, kind: "excess", channel: l != null ? "Power per unit of load" : "Draw vs reference" };
      }
    }
    if (!hit) continue;
    const off = hit.kind === "shortfall" ? 1 - hit.ratio : hit.ratio - 1;
    if (off >= 0.08) hits.push(hit);
  }
  hits.sort((a, b) => b.kw - a.kw);
  const rows: AiTable["rows"] = [];
  const links: string[] = [];
  let atStake = 0;
  for (const x of hits) {
    const mwh = (x.kw * 24) / 1000;
    const eur = mwh * SAMPLE_TARIFF;
    atStake += eur;
    const alert = worstOpenAlert(s, x.d.id);
    rows.push([
      x.d.id,
      x.d.name,
      siteName(s, x.d),
      cap(h[x.d.id]),
      alert ? `${cap(alert.severity)} · ${alert.id}` : "None",
      x.channel,
      `${Math.round(x.ratio * 100)} %`,
      `${x.kind === "shortfall" ? "−" : "+"}${fmtVal(mwh, 2)} MWh`,
      `€${Math.round(eur).toLocaleString("en-GB")}`,
    ]);
    links.push(dev(x.d.id));
  }
  // "Looks healthy" means exactly that: healthy status, no open alert.
  const quiet = hits.filter((x) => h[x.d.id] === "healthy").length;
  const warned = hits.filter((x) => h[x.d.id] === "warning").length;
  const critical = hits.filter((x) => h[x.d.id] === "critical").length;
  const parts = [
    quiet ? `${quiet} ${quiet === 1 ? "shows" : "show"} as healthy with no open alert, so a status view reports ${quiet === 1 ? "it" : "them"} as fine` : "",
    warned ? `${warned} ${warned === 1 ? "carries" : "carry"} only a warning alert` : "",
    critical ? `${critical} ${critical === 1 ? "has" : "have"} a critical alert` : "",
  ].filter(Boolean);
  const stake = `€${Math.round(atStake).toLocaleString("en-GB")}`;
  const where = scope ? ` ${scope.where}` : "";
  const largest = hits[0];
  const single = scope && !scope.entities.length && scope.ids.size === 1 ? s.devices.find((d) => scope.ids.has(d.id)) : undefined;
  const none = !single
    ? `Every online asset${where} ran within 8 % of its expected efficiency over the last 24 hours.`
    : single.connectivity === "offline"
      ? `${single.id} is offline; efficiency is assessed for online assets only.`
      : `${single.id} ran within 8 % of its expected efficiency over the last 24 hours.`;
  const alertNote = quiet === hits.length ? "No alert is open for them, so only this check shows the loss." : "An alert flags the symptom; this view puts a value on it.";
  const mwhOf = (x: Hit) => fmtVal((x.kw * 24) / 1000, 2);
  const one = (x: Hit) => {
    const status = h[x.d.id] === "healthy" ? "it shows as healthy with no open alert" : h[x.d.id] === "warning" ? "it carries only a warning alert" : "it has a critical alert";
    const measure = x.kind === "shortfall" ? "of its expected output for the load demand" : "of its reference power for the work done";
    return [
      `${x.d.id} ran at ${Math.round(x.ratio * 100)} % ${measure} over the last 24 hours while online; ${status}.`,
      `That is about ${stake} a day (${mwhOf(x)} MWh) at the €${SAMPLE_TARIFF}/MWh sample tariff. ${quiet ? "No alert is open, so only this check shows the loss." : "The alert flags the symptom; this view puts a value on it."}`,
    ];
  };
  return {
    intent: "quiet_loss",
    title: single ? `Efficiency check — ${single.id}, last 24 hours` : `Assets running below expected efficiency${where} — last 24 hours`,
    summary: !hits.length
      ? [none]
      : single
        ? [...one(largest), "Open the device to see the trend, or the investigation to see which intervals count as loss."]
        : [
            `${plural(hits.length, "asset")}${where} ran more than 8 % off ${hits.length === 1 ? "its" : "their"} expected efficiency over the last 24 hours while online. Of these, ${listJoin(parts)}.`,
            `Together that is about ${stake} a day at the €${SAMPLE_TARIFF}/MWh sample tariff. ${largest.d.name} is the largest at ${mwhOf(largest)} MWh. ${alertNote}`,
            "Open the device to see the trend, or the investigation to see which intervals count as loss.",
          ],
    highlights: hits.length
      ? [
          { label: "Assets flagged", value: String(hits.length), tone: "warning" },
          { label: "Showing healthy", value: String(quiet), tone: quiet ? "warning" : "neutral" },
          { label: "With an open alert", value: String(warned + critical), tone: "neutral" },
          { label: "Value at stake, 24 h", value: stake, tone: "warning" },
        ]
      : [
          { label: "Assets flagged", value: "0", tone: "ok" },
          { label: "Value at stake, 24 h", value: stake, tone: "ok" },
        ],
    table: { columns: ["Device", "Name", "Site", "Health", "Open alert", "Measure", "Efficiency", "Energy, 24 h", `At €${SAMPLE_TARIFF}/MWh`], rows, links },
    links: [{ href: CASE_HREF, label: "GEN-07 investigation case" }],
    basis: "Hourly means over 24 hours. Generator sets: output against the reference output for the measured load demand. Driven equipment: power per unit of load against the type reference. Meters: draw against the reference. Sample tariff €75/MWh.",
  };
}

function deviceSummary(s: IotState, d: Device, now: number, q: string): AiAnswer {
  const type = typeOf(s, d.typeId);
  const latest = s.latest[d.id];
  const h = healthMap(s)[d.id];
  const open = s.alerts.filter((a) => a.deviceId === d.id && isOpen(a)).sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.lastT - a.lastT);
  const attrs = type?.attributes ?? [];
  const asked = channelsAsked(q, attrs);
  const trends = new Map(attrs.map((a) => [a.key, type ? trendOf(d, type, a.key, now) : null]));
  const valueOf = (a: AttributeDef) => latest?.values[a.key] ?? null;
  const withUnit = (v: number | null, a: AttributeDef) => (v == null ? "—" : `${fmtVal(v, a.decimals)} ${a.unit}`);
  const trendText = (a: AttributeDef) => {
    const tr = trends.get(a.key);
    return tr ? `${signed(tr.slope, 2)} ${a.unit}/day` : "—";
  };
  const toneOf = (a: AttributeDef, v: number | null) => (v == null ? undefined : v > a.max || v < a.min ? ("critical" as const) : v >= a.max * 0.92 ? ("warning" as const) : undefined);

  const channelLines = asked.attrs.map(
    (a) =>
      `${a.name}: ${withUnit(valueOf(a), a)} ${d.connectivity === "offline" ? "at the last reading" : "now"}, against a normal ${num(a.simBase)} ${a.unit} and an operating range of ${num(a.min)}–${num(a.max)} ${a.unit}; 7-day trend ${trendText(a)}.`,
  );
  const missingLine = asked.missing.length ? [`${d.name} does not report ${listJoin(asked.missing)}.`] : [];
  // Without a named channel, report the channels that are trending toward a limit.
  const trending = attrs.filter((a) => {
    const tr = trends.get(a.key);
    if (!tr || a.key === "ambient_temp") return false;
    const rel = a.key === "power_generation" ? -tr.slope / a.simBase : tr.slope / Math.max(1, a.max - a.simBase);
    return rel >= 0.035;
  });
  const trendLine = trending.length
    ? `Over the last 7 days: ${trending.map((a) => `${a.name.toLowerCase()} ${trendText(a)}`).join("; ")}.`
    : "No channel shows a sustained 7-day trend toward its limit.";
  const status = d.connectivity === "offline" ? `offline${latest ? `, last reading ${relTime(latest.t, now)}` : ""}` : `${h}; online`;

  return {
    intent: "device",
    title: `${d.name} (${d.id})`,
    summary: [
      `${type?.name ?? "Device"} at ${locationOf(s, d)}. Health: ${status}.`,
      open.length ? `Open alerts: ${open.map((a) => `${a.ruleName} (${a.severity}, ${a.occurrences}×)`).join("; ")}.` : "No open alerts.",
      ...channelLines,
      ...missingLine,
      ...(asked.attrs.length ? [] : [trendLine]),
    ],
    highlights: [
      { label: "Health", value: cap(h), tone: h === "healthy" ? "ok" : h === "critical" ? "critical" : "warning" },
      { label: "Open alerts", value: String(open.length), tone: open.length ? "warning" : "ok" },
      ...asked.attrs.slice(0, 2).map((a) => ({ label: a.name, value: withUnit(valueOf(a), a), tone: toneOf(a, valueOf(a)) })),
    ],
    table:
      type && latest
        ? {
            columns: ["Channel", "Latest", "Unit", "Normal", "Range", "7-day trend / day"],
            rows: attrs.map((a) => [a.name, fmtVal(valueOf(a), a.decimals), a.unit, a.simBase, `${num(a.min)}–${num(a.max)}`, trendText(a).replace(/\/day$/, "")]),
          }
        : undefined,
    links: [
      { href: dev(d.id), label: "Open device dashboard" },
      ...(open[0] ? [{ href: `/alerts?focus=${encodeURIComponent(open[0].id)}`, label: `Open alert ${open[0].id}` }] : []),
      ...(d.id === CASE_DEVICE ? [{ href: CASE_HREF, label: "GEN-07 investigation case" }] : []),
    ],
    basis: "Latest reading set, open alerts and the least-squares 7-day trend per channel for the device.",
  };
}

/** The device plus up to five devices of the same type, same site first. */
function withPeers(s: IotState, d: Device): Device[] {
  const site = siteOf(s.entities, d.entityId)?.id;
  const same = s.devices.filter((x) => x.id !== d.id && x.typeId === d.typeId);
  const local = same.filter((x) => siteOf(s.entities, x.entityId)?.id === site);
  return [d, ...(local.length ? local : same).slice(0, 5)];
}

function compareDevices(s: IotState, devices: Device[], q: string): AiAnswer {
  const h = healthMap(s);
  const types = devices.map((d) => typeOf(s, d.typeId));
  const union: AttributeDef[] = [];
  for (const t of types) for (const a of t?.attributes ?? []) if (!union.some((x) => x.key === a.key)) union.push(a);
  const asked = channelsAsked(q, union).attrs;
  const shared = union.filter((a) => a.key !== "ambient_temp" && types.every((t) => t?.attributes.some((x) => x.key === a.key)));
  const cols = (asked.length ? asked : shared).slice(0, 6);
  const value = (d: Device, a: AttributeDef) => s.latest[d.id]?.values[a.key] ?? null;
  const openCount = (d: Device) => s.alerts.filter((a) => a.deviceId === d.id && isOpen(a)).length;
  // Spread lines for the channels asked about, or the main power channel the devices share.
  const spreadAttrs = (asked.length ? asked : shared.filter((a) => a.key === "power_generation" || a.key === "power_consumption")).slice(0, 2);
  const spread = spreadAttrs.flatMap((a) => {
    const vals = devices.map((d) => ({ d, v: value(d, a) })).filter((x): x is { d: Device; v: number } => x.v != null);
    if (vals.length < 2) return [];
    const hi = vals.reduce((m, x) => (x.v > m.v ? x : m));
    const lo = vals.reduce((m, x) => (x.v < m.v ? x : m));
    return [`${a.name}: highest on ${hi.d.id} (${fmtVal(hi.v, a.decimals)} ${a.unit}), lowest on ${lo.d.id} (${fmtVal(lo.v, a.decimals)} ${a.unit}).`];
  });
  const ids = devices.map((d) => d.id);
  return {
    intent: "compare_devices",
    title: `Device comparison — ${ids.length > 3 ? `${ids[0]} and ${ids.length - 1} peers` : ids.join(" vs ")}`,
    summary: [
      ...devices.map((d) => {
        const n = openCount(d);
        return `${d.name} (${d.id}): ${h[d.id]}, ${d.connectivity}, ${plural(n, "open alert")}.`;
      }),
      ...spread,
    ],
    highlights: devices.slice(0, 6).map((d) => ({ label: d.id, value: cap(h[d.id]), tone: h[d.id] === "healthy" ? ("ok" as const) : h[d.id] === "critical" ? ("critical" as const) : ("warning" as const) })),
    table: {
      columns: ["Device", "Name", "Site", "Health", "Open alerts", ...cols.map((a) => `${a.name} (${a.unit})`)],
      rows: devices.map((d) => [d.id, d.name, siteName(s, d), cap(h[d.id]), openCount(d), ...cols.map((a) => fmtVal(value(d, a), a.decimals))]),
      links: devices.map((d) => dev(d.id)),
    },
    links: devices.slice(0, 4).map((d) => ({ href: dev(d.id), label: `${d.id} device dashboard` })),
    basis: "Latest accepted reading per channel and open alerts per device.",
  };
}

function fallback(): AiAnswer {
  return {
    intent: "help",
    title: "Here is what I can analyse",
    summary: [
      "I answer from the platform's own data — devices, live readings, history, rules and alerts — and show the rows I used.",
      "Ask about temperatures, energy, alerts, offline devices, degradation, fleet health, the cost of underperformance or assets that look healthy but run inefficiently, or compare regions or devices.",
      "Name a country, site or device — for example Malaysia, Eemshaven or MTR-113 — to narrow the answer.",
    ],
    highlights: [],
    links: [],
    basis: "Deterministic analytics engine; no language model is called in this preview.",
  };
}

/* ---------------- router ---------------- */

type Topic = "quiet_loss" | "financial" | "connectivity" | "degradation" | "energy" | "temperature" | "alerts" | "health";

/** First match wins. Words are anchored so "Europe" is not "euro" and "snapshot" is not "hot". */
const TOPICS: [Topic, RegExp][] = [
  ["quiet_loss", /(ineffic|efficien|look.{0,12}healthy|appear.{0,12}healthy|despite|quiet loss|hidden loss)/],
  ["financial", /(\bcost|money|€|\beur(o|os)?\b|financ|revenue|\bloss(es)?\b|underperform|tariff)/],
  ["connectivity", /(offline|online|connectivity|disconnect|not reporting|stopped reporting|last seen|communicat)/],
  ["degradation", /(degrad|\bwear|deteriorat|predict|maintenance|failing|failure|remaining life|declin|falling)/],
  ["energy", /(energy|consum|\bkwh\b|\bmwh\b|power use|electric|generation)/],
  ["temperature", /(\btemp|_temp|overheat|\bhot|thermal|°c)/],
  ["alerts", /(\balerts?\b|\balarms?\b|noisy|triggered|rule hits?)/],
  ["degradation", /trend/],
  ["health", /(health|summar|status|overview|fleet|doing|perform|condition|attention|critical|warning|problem|issue)/],
];
const COMPARE = /(compar|versus|\bvs\b|differen|side by side)/;
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

function topicOf(q: string): Topic | null {
  return TOPICS.find(([, re]) => re.test(q))?.[0] ?? null;
}

/** "top 3", "top five": how many rows the question asks for. */
function topN(q: string): number | null {
  const m = /\btop[- ]?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/.exec(q);
  if (!m) return null;
  const n = NUMBERS[m[1]] ?? Number(m[1]);
  return n >= 1 ? n : null;
}

function limitRows(a: AiAnswer, n: number | null): AiAnswer {
  if (!n || !a.table || a.table.rows.length <= n) return a;
  return {
    ...a,
    summary: [...a.summary, `Showing the top ${n} of ${a.table.rows.length}.`],
    table: { ...a.table, rows: a.table.rows.slice(0, n), links: a.table.links?.slice(0, n) },
  };
}

/** A cost question scoped away from GEN-07 still says where the priced case is. */
function withCaseNote(s: IotState, a: AiAnswer): AiAnswer {
  const gen = s.devices.find((d) => d.id === CASE_DEVICE);
  if (!gen) return a;
  return {
    ...a,
    summary: [...a.summary, `The priced underperformance case, ${gen.name} (${gen.id}), is at ${locationOf(s, gen)}.`],
    links: [...a.links.filter((l) => l.href !== CASE_HREF), { href: CASE_HREF, label: "Open the GEN-07 investigation" }],
  };
}

/** Locations at the same level as `e` (all sites, all countries), for "compare Malaysia". */
function peersOf(s: IotState, e: Entity): Entity[] {
  const same = s.entities.filter((x) => (e.parentId === null ? x.parentId === null : x.level === e.level));
  return same.length > 1 ? same : childrenOf(s.entities, null);
}

function route(q: string, s: IotState, now: number): AiAnswer {
  const devices = namedDevices(q, s);
  const topic = topicOf(q);
  const compare = COMPARE.test(q);

  // A named device scopes the answer to that device.
  if (devices.length) {
    const scope = deviceScope(devices);
    if (topic === "quiet_loss") return inefficientButHealthy(s, now, scope);
    if (topic === "financial") return scope.ids.has(CASE_DEVICE) ? financial(s) : withCaseNote(s, inefficientButHealthy(s, now, scope));
    if (topic === "alerts") return alertsAnswer(q, s, now, scope);
    if (devices.length > 1) return compareDevices(s, devices, q);
    if (compare) return compareDevices(s, withPeers(s, devices[0]), q);
    return deviceSummary(s, devices[0], now, q);
  }

  // Otherwise named locations scope it; two or more without a topic are compared.
  const entities = namedEntities(q, s);
  const scope = entities.length ? entityScope(s, entities) : null;
  if (compare || (entities.length > 1 && (topic === null || topic === "health"))) {
    if (!entities.length && topic === "energy") return energyByLocation(s, now, null);
    if (entities.length > 1) return compareRegions(s, now, entities);
    if (entities.length === 1) return compareRegions(s, now, peersOf(s, entities[0]));
    return compareRegions(s, now, /\b(sites?|plants?)\b/.test(q) ? s.entities.filter((e) => e.level === "Site") : childrenOf(s.entities, null));
  }
  switch (topic) {
    case "quiet_loss":
      return inefficientButHealthy(s, now, scope);
    case "financial":
      return !scope || scope.ids.has(CASE_DEVICE) ? financial(s) : withCaseNote(s, inefficientButHealthy(s, now, scope));
    case "connectivity":
      return connectivity(s, now, scope);
    case "degradation":
      return degradation(s, now, scope);
    case "energy":
      return energyByLocation(s, now, scope);
    case "temperature":
      return abnormalTemperature(s, scope);
    case "alerts":
      return alertsAnswer(q, s, now, scope);
    case "health":
      return healthSummary(s, scope);
  }
  return scope ? healthSummary(s, scope) : fallback();
}

export function answer(question: string, s: IotState, now: number): AiAnswer {
  const q = question.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  return limitRows(route(q, s, now), topN(q));
}

/* ---------------- helpers ---------------- */

function sum(pts: { v: number | null }[]) {
  let s = 0;
  for (const p of pts) if (p.v != null) s += p.v;
  return s;
}

function regressionSlope(pts: { t: number; v: number }[]): number {
  const n = pts.length;
  const t0 = pts[0].t;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const p of pts) {
    const x = p.t - t0;
    sx += x;
    sy += p.v;
    sxx += x * x;
    sxy += x * p.v;
  }
  const den = n * sxx - sx * sx;
  return den === 0 ? 0 : (n * sxy - sx * sy) / den;
}
