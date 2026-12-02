// The seven platform screens (shared by server and client components).

export const SCREENS = [
  { n: "01", title: "Dashboard", href: "/dashboard", desc: "Fleet totals, health, live ingestion and the 3D map." },
  { n: "02", title: "Devices", href: "/devices", desc: "Hierarchy, device types and the registry." },
  { n: "03", title: "Device view", href: "/devices/MTR-113", desc: "Live readings, history and simulation for one asset." },
  { n: "04", title: "Rules", href: "/rules", desc: "Thresholds, ranges, sudden change and sustained conditions." },
  { n: "05", title: "Alerts", href: "/alerts", desc: "Acknowledge, resolve and audit every alert." },
  { n: "06", title: "Processing", href: "/processing", desc: "Ingestion rate, latency, failed records and running simulations." },
  { n: "07", title: "AI & reports", href: "/ai", desc: "Ask questions of the fleet; export CSV reports." },
];
