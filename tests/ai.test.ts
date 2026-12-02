import { describe, expect, it } from "vitest";
import { answer, SUGGESTIONS, type AiAnswer } from "../src/lib/iot/ai.ts";
import { initIotState, type IotState } from "../src/lib/iot/state.ts";

const NOW = Date.UTC(2026, 11, 2, 9, 0, 0);
const ask = (q: string, s: IotState = initIotState(NOW)) => answer(q, s, NOW);
const col = (a: AiAnswer, name: string) => {
  const i = a.table!.columns.indexOf(name);
  expect(i, `column ${name}`).toBeGreaterThanOrEqual(0);
  return a.table!.rows.map((r) => r[i]);
};
const text = (a: AiAnswer) => a.summary.join(" ");

describe("assistant routing", () => {
  const s = initIotState(NOW);

  it("sends every suggested question to its own analysis", () => {
    const expected: Record<string, string> = {
      "Which devices show abnormal temperature behaviour?": "abnormal_temperature",
      "Show energy consumption trends by location": "energy_by_location",
      "Which assets triggered the most critical alerts in the last 24 hours?": "critical_alerts_24h",
      "Compare performance between India and Malaysia": "compare_regions",
      "Which devices show signs of degradation?": "degradation",
      "Summarise fleet health": "health_summary",
      "What is underperformance costing us?": "financial",
      "Which assets look healthy but run inefficiently?": "quiet_loss",
    };
    expect(Object.keys(expected)).toEqual(SUGGESTIONS);
    for (const q of SUGGESTIONS) expect(ask(q, s).intent, q).toBe(expected[q]);
  });

  it("does not read topic words inside other words", () => {
    expect(ask("Which devices are in Europe?", s).intent).toBe("help");
    expect(ask("Give me a snapshot of fleet health", s).intent).toBe("health_summary");
    expect(ask("Which device is running hottest?", s).intent).toBe("abnormal_temperature");
    expect(ask("How much energy did we use?", s).intent).toBe("energy_by_location");
    expect(ask("Which devices show signs of degradation?", s).intent).toBe("degradation");
  });

  it("answers alert and connectivity questions", () => {
    const top = ask("top 3 alerts", s);
    expect(top.intent).toBe("open_alerts");
    expect(top.table!.rows).toHaveLength(3);
    expect(top.table!.rows[0][0]).toBe("AL-1042"); // the open critical alert leads
    expect(top.table!.links!.slice(0, 3)).toEqual(top.table!.rows.map((r) => `/alerts?focus=${r[0]}`));

    const off = ask("How many devices are offline in Malaysia?", s);
    expect(off.intent).toBe("connectivity");
    expect(off.table!.rows.map((r) => r[0])).toEqual(["EM-114"]);
    expect(text(off)).not.toMatch(/highest share/);
  });

  it("survives device ids that contain regular-expression characters", () => {
    const t = initIotState(NOW);
    t.devices.push({ ...t.devices[0], id: "CMP(1)+", name: "Compressor (test) 1" });
    expect(() => ask("What is the status of CMP(1)+?", t)).not.toThrow();
    expect(ask("What is the status of CMP(1)+?", t).title).toContain("CMP(1)+");
  });

  it("is deterministic", () => {
    for (const q of [...SUGGESTIONS, "energy in Netherlands", "Compare GEN-07 and GEN-09"]) expect(ask(q, s)).toEqual(ask(q, s));
  });
});

describe("assistant scope", () => {
  const s = initIotState(NOW);

  it("scopes to a named device even when a topic word matches", () => {
    const temp = ask("What is the temperature of MTR-113?", s);
    expect(temp.intent).toBe("device");
    expect(temp.title).toContain("MTR-113");
    expect(text(temp)).toMatch(/Bearing temperature: [\d.]+ °C now/);

    const trend = ask("What is GEN-07's power output trend?", s);
    expect(trend.intent).toBe("device");
    expect(text(trend)).toMatch(/Power output: [\d,]+ kW now.*7-day trend/);
    expect(trend.links.map((l) => l.href)).toContain("/investigations/INV-2007");
  });

  it("compares named devices side by side", () => {
    const a = ask("Compare GEN-07 and GEN-09", s);
    expect(a.intent).toBe("compare_devices");
    expect(a.table!.rows.map((r) => r[0])).toEqual(["GEN-07", "GEN-09"]);
    expect(text(a)).toMatch(/lowest on GEN-07/);
  });

  it("scopes health, energy and temperature to a named location", () => {
    const health = ask("What is the health of Malaysia?", s);
    expect(health.intent).toBe("health_summary");
    expect(health.title).toBe("Health summary — Malaysia");
    expect(text(health)).toMatch(/^8 devices in Malaysia/);
    expect(health.links[0].href).toBe("/dashboard?entity=MY");

    const india = ask("What is the energy consumption in India?", s);
    expect(india.intent).toBe("energy_by_location");
    expect(new Set(col(india, "Country"))).toEqual(new Set(["India"]));
    // The sentence, the Sites highlight and the table agree: Ahmedabad consumes,
    // Thoothukudi only generates.
    expect(india.highlights.find((h) => h.label === "Sites")!.value).toBe("2");
    expect(india.table!.rows).toHaveLength(2);
    expect(text(india)).toMatch(/consumed about [\d,]+ kWh at 1 of 2 sites in the last 24 hours; the other site reports generation only\./);
    const fleet = ask("Show energy consumption trends by location", s);
    const consuming = col(fleet, "Consumption 24 h (kWh)").filter((v) => v !== "—").length;
    const listed = fleet.table!.rows.length;
    expect(fleet.highlights.find((h) => h.label === "Sites")!.value).toBe(String(listed));
    expect(text(fleet)).toContain(consuming === listed ? `across ${listed} sites` : `at ${consuming} of ${listed} sites`);

    const nl = ask("energy in Netherlands", s);
    expect(nl.title).toBe("Energy in the Netherlands — last 24 hours");
    expect(new Set(col(nl, "Country"))).toEqual(new Set(["Netherlands"]));
    expect(text(nl)).toMatch(/Generator sets in the Netherlands produced about [\d,]+ MWh/);

    const site = ask("Any temperature problems at Shah Alam?", s);
    expect(site.intent).toBe("abnormal_temperature");
    expect(site.table!.rows.every((r) => r[0] === "MTR-113")).toBe(true);
  });

  it("only claims a leader when more than one region is compared", () => {
    expect(text(ask("How is Malaysia doing?", s))).not.toMatch(/highest share/);
    const both = ask("Compare performance between India and Malaysia", s);
    expect(both.table!.rows.map((r) => r[0])).toEqual(["India", "Malaysia"]);
    expect(text(both)).toMatch(/India has the highest share of healthy devices/);
  });
});

describe("assistant answers", () => {
  it("keeps temperature rows and their links together after sorting", () => {
    const s = initIotState(NOW);
    s.latest["MTR-113"].values.bearing_temp = 100; // above the 95 °C limit, after GBX-002 in device order
    const a = ask("Which devices show abnormal temperature behaviour?", s);
    const status = col(a, "Status");
    expect(status.slice(0, 2)).toEqual(["Above limit", "Above limit"]);
    expect(a.table!.rows.slice(0, 2).map((r) => r[0])).toEqual(["GBX-002", "MTR-113"]);
    expect(status.indexOf("Elevated")).toBeGreaterThan(status.lastIndexOf("Above limit"));
    a.table!.rows.forEach((r, i) => expect(a.table!.links![i]).toBe(`/devices/${r[0]}`));
  });

  it("does not call alerted assets healthy in the quiet-loss analysis", () => {
    const a = ask("Which assets look healthy but run inefficiently?", initIotState(NOW));
    const healthy = col(a, "Health").filter((h) => h === "Healthy").length;
    expect(a.highlights.find((h) => h.label === "Showing healthy")!.value).toBe(String(healthy));
    expect(col(a, "Health")).toEqual(["Warning", "Warning"]); // GEN-07 and EM-104 carry warning alerts in the seed
    expect(text(a)).not.toMatch(/shows? them as fine|as fine/);
    expect(text(a)).toMatch(/2 carry only a warning alert/);
  });

  it("keeps the GEN-07 case figures and writes values in their own case", () => {
    const fin = ask("What is underperformance costing us?", initIotState(NOW));
    expect(fin.highlights.map((h) => h.value)).toEqual(["0.4 MWh", "€30", "Active"]);
    const energy = ask("How much energy did we use?", initIotState(NOW));
    expect(energy.highlights[0].value).toMatch(/^[\d,]+ kWh$/);
    expect(ask("MTR-113", initIotState(NOW)).highlights[0].value).toBe("Warning");
  });
});
