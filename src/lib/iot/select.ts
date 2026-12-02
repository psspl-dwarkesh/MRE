// Pure selectors over platform state.

import type { Alert, Device, DeviceType, Entity, Health, Severity } from "./types.ts";
import type { IotState } from "./state.ts";

export const SEVERITY_RANK: Record<Severity, number> = { critical: 3, warning: 2, info: 1 };

export function typeOf(s: Pick<IotState, "types">, typeId: string): DeviceType | undefined {
  return s.types.find((t) => t.id === typeId);
}

export function deviceById(s: Pick<IotState, "devices">, id: string): Device | undefined {
  return s.devices.find((d) => d.id === id);
}

export const isOpen = (a: Alert) => a.status !== "resolved";

const healthCache = new WeakMap<Alert[], WeakMap<Device[], Record<string, Health>>>();

/** Health per device: offline beats everything, then the worst open alert. */
export function healthMap(s: Pick<IotState, "devices" | "alerts">): Record<string, Health> {
  let inner = healthCache.get(s.alerts);
  if (!inner) healthCache.set(s.alerts, (inner = new WeakMap()));
  const hit = inner.get(s.devices);
  if (hit) return hit;
  const worst: Record<string, number> = {};
  for (const a of s.alerts) {
    if (!isOpen(a)) continue;
    worst[a.deviceId] = Math.max(worst[a.deviceId] ?? 0, SEVERITY_RANK[a.severity]);
  }
  const out: Record<string, Health> = {};
  for (const d of s.devices) {
    out[d.id] = d.connectivity === "offline" ? "offline" : worst[d.id] === 3 ? "critical" : worst[d.id] === 2 ? "warning" : "healthy";
  }
  inner.set(s.devices, out);
  return out;
}

export function childrenOf(entities: Entity[], parentId: string | null): Entity[] {
  return entities.filter((e) => e.parentId === parentId);
}

export function descendantIds(entities: Entity[], id: string): Set<string> {
  const out = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of entities) {
      if (e.parentId && out.has(e.parentId) && !out.has(e.id)) {
        out.add(e.id);
        grew = true;
      }
    }
  }
  return out;
}

export function entityPath(entities: Entity[], id: string): Entity[] {
  const path: Entity[] = [];
  let e = entities.find((x) => x.id === id);
  while (e) {
    path.unshift(e);
    e = e.parentId ? entities.find((x) => x.id === e!.parentId) : undefined;
  }
  return path;
}

export function rootOf(entities: Entity[], id: string): Entity | undefined {
  return entityPath(entities, id)[0];
}

export function siteOf(entities: Entity[], id: string): Entity | undefined {
  const path = entityPath(entities, id);
  return [...path].reverse().find((e) => e.level === "Site") ?? path[path.length - 1];
}

export function devicesUnder(s: Pick<IotState, "devices" | "entities">, entityId: string | null): Device[] {
  if (!entityId) return s.devices;
  const ids = descendantIds(s.entities, entityId);
  return s.devices.filter((d) => ids.has(d.entityId));
}

export function runningSimFor(s: Pick<IotState, "sims">, deviceId: string) {
  return s.sims.find((x) => x.deviceId === deviceId && x.status === "running");
}

export interface FleetSummary {
  total: number;
  online: number;
  offline: number;
  healthy: number;
  warning: number;
  critical: number;
  simulating: number;
}

export function fleetSummary(s: IotState, entityId: string | null = null): FleetSummary {
  const devs = devicesUnder(s, entityId);
  const h = healthMap(s);
  const running = new Set(s.sims.filter((x) => x.status === "running").map((x) => x.deviceId));
  const out: FleetSummary = { total: devs.length, online: 0, offline: 0, healthy: 0, warning: 0, critical: 0, simulating: 0 };
  for (const d of devs) {
    if (d.connectivity === "online") out.online++;
    else out.offline++;
    const x = h[d.id];
    if (x === "healthy") out.healthy++;
    else if (x === "warning") out.warning++;
    else if (x === "critical") out.critical++;
    if (running.has(d.id)) out.simulating++;
  }
  return out;
}

export function alertCounts(alerts: Alert[]) {
  const c = { active: 0, acknowledged: 0, resolved: 0, critical: 0, warning: 0, info: 0, open: 0 };
  for (const a of alerts) {
    c[a.status]++;
    if (isOpen(a)) {
      c.open++;
      c[a.severity]++;
    }
  }
  return c;
}

/** Group devices under the top-level entity (country). */
export function byRoot(s: IotState) {
  const h = healthMap(s);
  return childrenOf(s.entities, null).map((root) => {
    const devs = devicesUnder(s, root.id);
    return {
      entity: root,
      total: devs.length,
      online: devs.filter((d) => d.connectivity === "online").length,
      critical: devs.filter((d) => h[d.id] === "critical").length,
      warning: devs.filter((d) => h[d.id] === "warning").length,
      openAlerts: s.alerts.filter((a) => isOpen(a) && devs.some((d) => d.id === a.deviceId)).length,
    };
  });
}

export function byType(s: IotState) {
  const h = healthMap(s);
  return s.types.map((t) => {
    const devs = s.devices.filter((d) => d.typeId === t.id);
    return {
      type: t,
      total: devs.length,
      online: devs.filter((d) => d.connectivity === "online").length,
      issues: devs.filter((d) => h[d.id] === "critical" || h[d.id] === "warning").length,
    };
  });
}

export function relTime(t: number, now: number): string {
  const s = Math.round((now - t) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function fmtClock(t: number): string {
  return new Date(t).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Fraction digits that are always safe to pass to Intl number formatting: a whole
 * number from 0 to `max`. Bad configuration (negative, fractional, huge or
 * non-numeric decimals) must never make formatting throw a RangeError.
 */
export function safeDecimals(decimals: unknown, max = 20): number {
  if (typeof decimals !== "number" || !Number.isFinite(decimals)) return 0;
  return Math.min(max, Math.max(0, Math.trunc(decimals)));
}

export function fmtVal(v: number | null | undefined, decimals = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const d = safeDecimals(decimals);
  return v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
}
