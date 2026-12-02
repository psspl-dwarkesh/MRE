// The video script: ordered scenes. Each scene becomes one audio file + one clip + one segment.
// type "slide" -> rendered from slide.html. type "app" -> recorded from the running app.
// ops (app scenes) are interpreted by capture.mjs; every interaction is best-effort (try/catch).
// vo = spoken text (written for the voice); cc = optional caption text override (written for reading).

export const VOICE_ID = "47c38ca4-5f35-497b-b1a3-415245fb35e1"; // Cartesia "Daniel - Modern Assistant"
export const MODEL_ID = "sonic-2";

export const SCENES = [
  {
    id: "00-intro",
    type: "slide",
    kicker: "Industrial IoT · Asset Intelligence",
    title: "Asset Performance",
    subtitle: "A guided walkthrough of the platform",
    vo: "Meet Asset Performance — the platform that turns raw sensor data into decisions you can act on. Across motors, pumps, gearboxes, generator sets and energy meters, it watches your whole fleet, and puts the money at stake next to every finding. Here is the full tour, screen by screen.",
  },

  { id: "01-welcome-slide", type: "slide", kicker: "The tour begins", title: "The Welcome Page", subtitle: "Five questions, one click away",
    vo: "We start where every visitor starts — the welcome page." },
  {
    id: "01-welcome-app", type: "app", url: "/",
    vo: "It is built around the five questions an operations team asks every single morning. What is happening to my equipment right now? Which assets should I investigate first? How much money am I losing? Which assets look healthy, but quietly run inefficiently? And can we really combine millions of readings in real time? Each question links straight to the screen that answers it. Below, a six-step pipeline shows how a single reading becomes a decision, and a map of the seven screens that make up the platform.",
    ops: [["settle", 1500], ["scroll", { ms: 24000 }]],
  },

  { id: "02-dashboard-slide", type: "slide", kicker: "Screen 01", title: "Fleet Dashboard", subtitle: "One operating picture",
    vo: "First stop — the fleet dashboard." },
  {
    id: "02-dashboard-app", type: "app", url: "/dashboard",
    vo: "This is the whole fleet on one screen. Up top: total devices, overall health, open alerts, and the live ingestion rate — all measured as data actually flows in. The health donut breaks the fleet down by state, and this three-D map places every site across India, Malaysia and the Netherlands. The numbers, the breakdown, and the map all move together when you filter to a site, and the filter stays in the address bar, so the view is shareable.",
    cc: "This is the whole fleet on one screen. Up top: total devices, overall health, open alerts, and the live ingestion rate — all measured as data actually flows in. The health donut breaks the fleet down by state, and this 3D map places every site across India, Malaysia and the Netherlands. The numbers, the breakdown, and the map all move together when you filter to a site, and the filter stays in the address bar, so the view is shareable.",
    ops: [
      ["settle", 2500],
      ["scroll", { ms: 5000, frac: 0.4 }],
      ["wait", 6000],
      ["scroll", { ms: 800, to: "top" }],
      ["selectOption", { select: "#dash-entity", match: "Eemshaven" }],
      ["wait", 3000],
      ["scroll", { ms: 4000, frac: 0.4 }],
    ],
  },

  { id: "03-devices-slide", type: "slide", kicker: "Screen 02", title: "Devices & Configuration", subtitle: "Nothing hard-coded",
    vo: "Next, how the platform is configured." },
  {
    id: "03-devices-app", type: "app", url: "/devices",
    vo: "Here is the twist — nothing is hard-coded to one industry. The registry lets you search, register, edit and export any device. The hierarchy is a fully editable tree: add, rename or move any level, because the structure is yours to define. And the device types decide what each kind of asset reports — its attributes, its normal operating point, and the expected noise around it.",
    ops: [
      ["settle", 1200],
      ["scroll", { ms: 5500, frac: 0.5 }],
      ["wait", 800],
      ["scroll", { ms: 700, to: "top" }],
      ["clickTab", "Hierarchy"],
      ["wait", 1000],
      ["scroll", { ms: 4000, frac: 0.6 }],
      ["scroll", { ms: 700, to: "top" }],
      ["clickTab", "Device types"],
      ["wait", 1000],
      ["scroll", { ms: 4500, frac: 0.6 }],
    ],
  },

  { id: "04-device-slide", type: "slide", kicker: "Screen 03", title: "Device View", subtitle: "One asset, live",
    vo: "Now let's zoom into a single device." },
  {
    id: "04-device-app", type: "app", url: "/devices/MTR-113",
    vo: "Open any device, and you see everything it reports — live, with each reading against its normal range. The trend chart switches from the live tail to the last hour, day, or week, with minimum, maximum and average, and the rule thresholds drawn right on it. Alongside sit the device's details, the rules watching it, and every alert it has raised — and any series exports to C-S-V.",
    cc: "Open any device, and you see everything it reports — live, with each reading against its normal range. The trend chart switches from the live tail to the last hour, day, or week, with minimum, maximum and average, and the rule thresholds drawn right on it. Alongside sit the device's details, the rules watching it, and every alert it has raised — and any series exports to CSV.",
    ops: [
      ["settle", 1500],
      ["wait", 3500],
      ["scroll", { ms: 3000, frac: 0.6 }],
      ["clickName", "24h"],
      ["wait", 2500],
      ["clickName", "7d"],
      ["wait", 2500],
      ["scroll", { ms: 9000 }],
    ],
  },

  { id: "05-rules-slide", type: "slide", kicker: "Screen 04", title: "Rule Engine", subtitle: "The logic layer",
    vo: "Those alerts come from the rule engine." },
  {
    id: "05-rules-app", type: "app", url: "/rules",
    vo: "Rules run on every accepted reading, with six condition types — greater than, less than, equals, range, sudden change, and sustained. Each rule is scoped to a device type or a single device, and keeps a full execution history. And crucially, a repeating problem folds into one alert, instead of flooding the inbox with duplicates.",
    ops: [["settle", 1200], ["scroll", { ms: 18000 }]],
  },

  { id: "06-alerts-slide", type: "slide", kicker: "Screen 05", title: "Alert Management", subtitle: "Someone owns it",
    vo: "When a rule fires, it lands here." },
  {
    id: "06-alerts-app", type: "app", url: "/alerts",
    vo: "The inbox sorts by severity — info, warning, critical — and new alerts arrive as live toasts. You can filter, bulk-acknowledge to show someone owns a problem, and resolve with a reviewer and a note to close it. Every alert keeps its full trail, and the filtered view exports straight to C-S-V.",
    cc: "The inbox sorts by severity — info, warning, critical — and new alerts arrive as live toasts. You can filter, bulk-acknowledge to show someone owns a problem, and resolve with a reviewer and a note to close it. Every alert keeps its full trail, and the filtered view exports straight to CSV.",
    ops: [["settle", 1200], ["scroll", { ms: 16000 }]],
  },

  { id: "07-processing-slide", type: "slide", kicker: "Screen 06", title: "Processing & Performance", subtitle: "Measured, not promised",
    vo: "Can it handle the volume? Let's look." },
  {
    id: "07-processing-app", type: "app", url: "/processing",
    vo: "Under the hood, every reading is measured as it flows. Ingestion rate, peak rate and processing latency are tracked live, alongside accepted and failed records, and how many devices are reporting. Each reading is validated, normalised, and passed to the rule engine — and anything missing, malformed, or physically implausible is rejected before storage, with the reason. Nothing bad is silently stored.",
    ops: [["settle", 1200], ["wait", 5000], ["scroll", { ms: 14000 }]],
  },

  { id: "08-ai-slide", type: "slide", kicker: "Screen 07", title: "AI Analytics & Reports", subtitle: "Answers with receipts",
    vo: "Have a question? Just ask." },
  {
    id: "08-ai-app", type: "app", url: "/ai?q=Which%20assets%20look%20healthy%20but%20run%20inefficiently%3F",
    vo: "Ask about temperatures, energy, alerts, regions, or degradation — including which assets look healthy but quietly waste power. Every answer shows the exact rows it used and links back to them, so nothing is a black box. It is deterministic analytics, not a guessing machine, and each report exports to C-S-V.",
    cc: "Ask about temperatures, energy, alerts, regions, or degradation — including which assets look healthy but quietly waste power. Every answer shows the exact rows it used and links back to them, so nothing is a black box. It is deterministic analytics, not a guessing machine, and each report exports to CSV.",
    ops: [["settle", 2000], ["scroll", { ms: 15000 }]],
  },

  { id: "09-invest-slide", type: "slide", kicker: "Screen 08", title: "Priced Investigations", subtitle: "What it's worth",
    vo: "And finally — the payoff." },
  {
    id: "09-invest-app", type: "app", url: "/assets",
    vo: "The investigation queue ranks work by safety first, then money at stake, then confidence. This is the priced case for generator seven. It is running, with no alarm — but it is below expected power. The platform prices the gap from its own intervals — zero point four megawatt hours, thirty euros — excluding the intervals held back by a grid limit or missing data. So it is evidence, not a guess. Change the tariff to one hundred euros, and the exposure becomes forty — while the energy gap stays fixed. Explain finding traces every number to its source, and Export case hands a reviewer the whole thing.",
    cc: "The investigation queue ranks work by safety first, then money at stake, then confidence. This is the priced case for generator 07. It is running, with no alarm — but it is below expected power. The platform prices the gap from its own intervals — 0.4 MWh, €30 — excluding the intervals held back by a grid limit or missing data. So it is evidence, not a guess. Change the tariff to €100/MWh, and the exposure becomes €40 — while the energy gap stays fixed. Explain finding traces every number to its source, and Export case hands a reviewer the whole thing.",
    ops: [
      ["settle", 1500],
      ["wait", 2500],
      ["clickHref", { href: "/investigations/INV-2007", fallback: "/investigations/INV-2007" }],
      ["settle", 1500],
      ["wait", 2500],
      ["scroll", { ms: 9000, frac: 0.55 }],
      ["selectTariff", 100],
      ["wait", 3500],
    ],
  },

  {
    id: "10-outro", type: "slide", kicker: "One platform, the whole loop", title: "Asset Performance",
    subtitle: "Sensor data, turned into commercial intelligence",
    vo: "That is Asset Performance — from a single reading all the way to a priced decision. One platform, one connected story. Thanks for watching.",
  },
];
