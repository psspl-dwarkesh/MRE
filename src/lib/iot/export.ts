// CSV exports. String cells are escaped against CSV injection; numbers are
// written as numbers. UTF-8 with CRLF line endings.

import type { Alert, Device } from "./types.ts";
import type { IotState } from "./state.ts";
import type { Point } from "./history.ts";
import { entityPath, healthMap, typeOf } from "./select.ts";
import { thresholdLabel, opLabel } from "./rules.ts";

export type Cell = string | number | null | undefined;

export function cell(value: Cell): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = value;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(header: string[], rows: Cell[][], title?: string): string {
  const lines: string[] = [];
  if (title) lines.push(cell(`# ${title} — sample data`));
  lines.push(header.map(cell).join(","));
  for (const r of rows) lines.push(r.map(cell).join(","));
  return lines.join("\r\n") + "\r\n";
}

const iso = (t: number | null | undefined) => (t == null ? "" : new Date(t).toISOString());

export function telemetryCsv(s: IotState, deviceId: string, series: Record<string, Point[]>): string {
  const d = s.devices.find((x) => x.id === deviceId);
  const type = d && typeOf(s, d.typeId);
  if (!d || !type) return "";
  const keys = type.attributes.map((a) => a.key).filter((k) => series[k]);
  const times = [...new Set(keys.flatMap((k) => series[k].map((p) => p.t)))].sort((a, b) => a - b);
  const idx = Object.fromEntries(keys.map((k) => [k, new Map(series[k].map((p) => [p.t, p.v]))]));
  const header = ["timestamp_utc", "device_id", ...keys.map((k) => `${k}_${type.attributes.find((a) => a.key === k)!.unit}`)];
  const rows = times.map((t) => [iso(t), d.id, ...keys.map((k) => idx[k].get(t) ?? null)]);
  return toCsv(header, rows, `Telemetry ${d.id}`);
}

/** Device registry export. Pass `devices` to export only the rows a filtered list shows. */
export function devicesCsv(s: IotState, devices: Device[] = s.devices): string {
  const h = healthMap(s);
  return toCsv(
    ["device_id", "name", "type", "hierarchy", "connectivity", "health", "last_seen_utc", "manufacturer", "model", "serial", "installed", "lat", "lng"],
    devices.map((d) => [
      d.id,
      d.name,
      typeOf(s, d.typeId)?.name ?? d.typeId,
      entityPath(s.entities, d.entityId).map((e) => e.name).join(" / "),
      d.connectivity,
      h[d.id],
      iso(d.lastSeen),
      d.meta.manufacturer,
      d.meta.model,
      d.meta.serial,
      d.meta.installedAt,
      Number(d.geo.lat.toFixed(5)),
      Number(d.geo.lng.toFixed(5)),
    ]),
    "Device registry",
  );
}

export function alertsCsv(s: IotState, alerts: Alert[] = s.alerts): string {
  return toCsv(
    ["alert_id", "status", "severity", "device_id", "location", "rule_id", "rule", "attribute", "value", "threshold", "first_seen_utc", "last_seen_utc", "occurrences", "acknowledged_by", "acknowledged_utc", "resolved_by", "resolved_utc", "note"],
    alerts.map((a) => [
      a.id,
      a.status,
      a.severity,
      a.deviceId,
      entityPath(s.entities, a.entityId).map((e) => e.name).join(" / "),
      a.ruleId,
      a.ruleName,
      a.attr,
      a.value,
      a.threshold,
      iso(a.t),
      iso(a.lastT),
      a.occurrences,
      a.ackBy,
      iso(a.ackAt),
      a.resolvedBy,
      iso(a.resolvedAt),
      a.note,
    ]),
    "Alerts",
  );
}

export function rulesCsv(s: IotState): string {
  return toCsv(
    ["rule_id", "name", "enabled", "scope_type", "scope_device", "attribute", "operator", "condition", "severity", "evaluated", "triggered", "last_triggered_utc"],
    s.rules.map((r) => {
      const unit = s.types.flatMap((t) => t.attributes).find((a) => a.key === r.attr)?.unit ?? "";
      const st = s.ruleStats[r.id];
      return [r.id, r.name, r.enabled ? "yes" : "no", r.deviceTypeId ?? "all", r.deviceId ?? "all", r.attr, opLabel(r.op), thresholdLabel(r, unit), r.severity, st?.evaluated ?? 0, st?.triggered ?? 0, iso(st?.lastTriggered)];
    }),
    "Rules",
  );
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const stamp = (t: number) => new Date(t).toISOString().slice(0, 16).replace(/[:T]/g, "-");
