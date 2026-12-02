// Pure rule evaluation. The engine owns state (previous values, sustained
// windows, alert dedupe); these functions only decide.

import type { Device, DeviceType, Rule, RuleOp } from "./types.ts";

export const OPS: { id: RuleOp; label: string; symbol: string; help: string }[] = [
  { id: "gt", label: "Greater than", symbol: ">", help: "Fires when the value is above the threshold." },
  { id: "lt", label: "Less than", symbol: "<", help: "Fires when the value is below the threshold." },
  { id: "eq", label: "Equal to", symbol: "=", help: "Fires when the value equals the threshold at its precision." },
  { id: "range", label: "Outside range", symbol: "∉", help: "Fires when the value leaves the band [low, high]." },
  { id: "change", label: "Sudden change", symbol: "Δ", help: "Fires when consecutive readings differ by more than the delta." },
  { id: "sustained", label: "Sustained above", symbol: "⧗", help: "Fires when the value stays above the threshold for the whole window." },
];

export function opLabel(op: RuleOp) {
  return OPS.find((o) => o.id === op)?.label ?? op;
}

const fmt = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });

export function thresholdLabel(rule: Pick<Rule, "op" | "value" | "value2" | "windowSec">, unit: string): string {
  const u = unit ? ` ${unit}` : "";
  switch (rule.op) {
    case "gt":
      return `> ${fmt(rule.value)}${u}`;
    case "lt":
      return `< ${fmt(rule.value)}${u}`;
    case "eq":
      return `= ${fmt(rule.value)}${u}`;
    case "range":
      return `outside ${fmt(rule.value)}–${fmt(rule.value2 ?? rule.value)}${u}`;
    case "change":
      return `Δ > ${fmt(rule.value)}${u} between readings`;
    case "sustained":
      return `> ${fmt(rule.value)}${u} for ${rule.windowSec ?? 30} s`;
  }
}

/** Does the rule watch this device's attribute? */
export function ruleApplies(rule: Rule, device: Device, type: DeviceType | undefined, attr: string): boolean {
  if (!rule.enabled || rule.attr !== attr) return false;
  if (rule.deviceId && rule.deviceId !== device.id) return false;
  if (rule.deviceTypeId && rule.deviceTypeId !== device.typeId) return false;
  return !!type?.attributes.some((a) => a.key === attr);
}

/** Devices a rule currently covers. */
export function ruleScope(rule: Rule, devices: Device[], types: DeviceType[]): Device[] {
  return devices.filter((d) =>
    ruleApplies({ ...rule, enabled: true }, d, types.find((t) => t.id === d.typeId), rule.attr),
  );
}

export interface CheckInput {
  v: number;
  prev: number | null;
  t: number;
  /** When the sustained condition first became true, or null. */
  since: number | null;
  decimals?: number;
}

export interface CheckResult {
  hit: boolean;
  /** Updated sustained-window start (sustained rules only). */
  since: number | null;
}

export function checkCondition(rule: Pick<Rule, "op" | "value" | "value2" | "windowSec">, input: CheckInput): CheckResult {
  const { v, prev, t } = input;
  switch (rule.op) {
    case "gt":
      return { hit: v > rule.value, since: null };
    case "lt":
      return { hit: v < rule.value, since: null };
    case "eq": {
      const tol = 0.5 * 10 ** -(input.decimals ?? 2);
      return { hit: Math.abs(v - rule.value) <= tol, since: null };
    }
    case "range": {
      const lo = Math.min(rule.value, rule.value2 ?? rule.value);
      const hi = Math.max(rule.value, rule.value2 ?? rule.value);
      return { hit: v < lo || v > hi, since: null };
    }
    case "change":
      return { hit: prev != null && Math.abs(v - prev) > rule.value, since: null };
    case "sustained": {
      if (v <= rule.value) return { hit: false, since: null };
      const since = input.since ?? t;
      return { hit: t - since >= (rule.windowSec ?? 30) * 1000, since };
    }
  }
}

export function validateRule(r: Partial<Rule>): string | null {
  if (!r.name?.trim()) return "Give the rule a name.";
  if (!r.attr) return "Choose an attribute.";
  if (r.value == null || !Number.isFinite(r.value)) return "Enter a numeric threshold.";
  if (r.op === "range" && (r.value2 == null || !Number.isFinite(r.value2))) return "Enter the upper bound of the range.";
  if (r.op === "range" && r.value2! <= r.value) return "The upper bound must be above the lower bound.";
  if (r.op === "change" && r.value <= 0) return "The change delta must be above zero.";
  if (r.op === "sustained" && (!r.windowSec || r.windowSec < 5)) return "The window must be at least 5 seconds.";
  return null;
}
