// Simulation scenarios. A running simulation emits one full reading set per
// interval; the scenario bends the deterministic baseline.

import type { Device, DeviceType, Scenario } from "./types.ts";
import { sampleDevice } from "./history.ts";

export const SCENARIOS: { id: Scenario; name: string; description: string; tone: "neutral" | "warning" | "critical" }[] = [
  { id: "normal", name: "Normal operation", description: "Baseline behaviour with natural noise.", tone: "neutral" },
  { id: "temp_ramp", name: "Gradual temperature rise", description: "Temperatures climb ~35 °C over three minutes.", tone: "warning" },
  { id: "temp_spike", name: "Temperature spikes", description: "Random short spikes of 18–28 °C.", tone: "warning" },
  { id: "vibration", name: "Vibration anomaly", description: "Vibration builds into ISO 10816 zone D.", tone: "critical" },
  { id: "energy_excess", name: "Excessive energy use", description: "Power, current and energy rise ~40 %.", tone: "warning" },
  { id: "power_drop", name: "Reduced power output", description: "Generation or load falls to ~45 %.", tone: "warning" },
  { id: "dropout", name: "Missing data / disconnects", description: "Dropped heartbeats, null and malformed values.", tone: "critical" },
];

export const INTERVALS = [1, 3, 5] as const;
export const DURATIONS = [5, 10, 15, 20, 30] as const;
export const DEFAULT_DURATION = 10;
export const MAX_DURATION = 30;

const isTemp = (k: string) => k.endsWith("_temp") && k !== "ambient_temp";
const ramp = (elapsedSec: number, overSec: number) => Math.min(1, Math.max(0, elapsedSec / overSec));
const ENERGY_KEYS = new Set(["power_consumption", "energy_consumption", "current"]);
const OUTPUT_KEYS = new Set(["power_generation", "power_consumption", "operating_load"]);

/**
 * The attributes each scenario bends. A scenario only makes sense for a device
 * type that has at least one of them; "normal" and "dropout" fit every type.
 */
const TOUCHES: Partial<Record<Scenario, (key: string) => boolean>> = {
  temp_ramp: isTemp,
  temp_spike: isTemp,
  vibration: (k) => k === "vibration",
  energy_excess: (k) => ENERGY_KEYS.has(k),
  power_drop: (k) => OUTPUT_KEYS.has(k) || k === "rotor_speed",
};

/** Does the scenario change any reading of this device type? */
export function scenarioApplies(id: Scenario, type: Pick<DeviceType, "attributes">): boolean {
  const touches = TOUCHES[id];
  return !touches || type.attributes.some((a) => touches(a.key));
}

/** The scenarios worth offering for a device type, in display order. */
export function scenariosFor(type: Pick<DeviceType, "attributes">) {
  return SCENARIOS.filter((sc) => scenarioApplies(sc.id, type));
}

export interface SimTick {
  /** Null values are missing; NaN marks a malformed payload. */
  values: Record<string, number | null>;
  /** True when the whole heartbeat was dropped. */
  disconnected: boolean;
}

export function simTick(device: Device, type: DeviceType, scenario: Scenario, startedAt: number, t: number, r: () => number): SimTick {
  // A scenario that does not fit the type (none of its attributes) runs as normal
  // operation, so side effects never fire without the main one.
  if (!scenarioApplies(scenario, type)) scenario = "normal";
  const base = sampleDevice(device, type, t, true);
  const e = (t - startedAt) / 1000;
  const values: Record<string, number | null> = {};
  const jitter = () => (r() - 0.5) * 2;

  if (scenario === "dropout" && r() < 0.14) {
    for (const a of type.attributes) values[a.key] = null;
    return { values, disconnected: true };
  }

  for (const a of type.attributes) {
    let v = base[a.key] ?? a.simBase;
    v += jitter() * a.simNoise * 0.4;
    switch (scenario) {
      case "temp_ramp":
        if (isTemp(a.key)) v += 35 * ramp(e, 180);
        break;
      case "temp_spike":
        if (isTemp(a.key) && r() < 0.12) v += 18 + r() * 10;
        break;
      case "vibration":
        if (a.key === "vibration") v += 5.6 * ramp(e, 90) + jitter() * 0.35;
        if (isTemp(a.key)) v += 4 * ramp(e, 240);
        break;
      case "energy_excess":
        if (ENERGY_KEYS.has(a.key)) v *= 1 + 0.42 * ramp(e, 60);
        if (a.key === "operating_load") v = Math.min(a.max, v * (1 + 0.25 * ramp(e, 60)));
        break;
      case "power_drop":
        if (OUTPUT_KEYS.has(a.key)) v *= 1 - 0.55 * ramp(e, 45);
        if (a.key === "rotor_speed") v *= 1 - 0.3 * ramp(e, 45);
        break;
      case "dropout": {
        const x = r();
        if (x < 0.07) {
          values[a.key] = null;
          continue;
        }
        if (x < 0.1) {
          values[a.key] = NaN;
          continue;
        }
        if (x < 0.115) v = a.max * 12; // implausible sensor value
        break;
      }
    }
    const p = 10 ** a.decimals;
    values[a.key] = Math.round(Math.max(a.key === "ambient_temp" ? -60 : 0, v) * p) / p;
  }
  return { values, disconnected: false };
}
