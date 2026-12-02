import type { Metadata, Viewport } from "next";
import "@fontsource-variable/instrument-sans";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";
import "./platform.css";

export const metadata: Metadata = {
  title: {
    default: "Asset Performance — industrial IoT asset intelligence preview",
    template: "%s · Asset Performance",
  },
  description:
    "A configurable industrial IoT monitoring preview — devices, live simulation, rules, alerts, analytics — with priced investigations. Sample data only.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#172b38",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
