"use client";

// 3D fleet map: MapLibre globe with OpenFreeMap vector tiles, AWS Terrain
// Tiles for relief and extruded buildings. Device markers carry live health.
// Falls back to an illustrated map when WebGL or tiles are unavailable.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { LayerSpecification, MapSourceDataEvent, Map as MlMap, Marker, ProjectionSpecification, SkySpecification, StyleSpecification, TerrainSpecification } from "maplibre-gl";
import type { Device, Entity, Health } from "@/lib/iot/types";
import { Icon } from "@/components/ui";

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const DEM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

/**
 * The map draws a globe up to GLOBE_ZOOM and hands over to flat Web Mercator by FLAT_ZOOM.
 * MapLibre drapes terrain (and its fog) only on the flat path, so 3D relief is limited to FLAT_ZOOM and closer.
 */
const GLOBE_ZOOM = 11;
const FLAT_ZOOM = 12;
const PROJECTION: ProjectionSpecification = { type: ["interpolate", ["linear"], ["zoom"], GLOBE_ZOOM, "vertical-perspective", FLAT_ZOOM, "mercator"] };
const SKY: SkySpecification = { "sky-color": "#b9d6e3", "horizon-color": "#eef5f6", "fog-color": "#eef5f6", "sky-horizon-blend": 0.6, "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 6, 0.4, 9, 0] };
const TERRAIN: TerrainSpecification = { source: "dem", exaggeration: 1.5 };
const HILLSHADE: LayerSpecification = { id: "hillshade", type: "hillshade", source: "dem-shade", paint: { "hillshade-exaggeration": 0.35, "hillshade-shadow-color": "#4d6670" } };

const ORDER_OPS = new Set(["<", "<=", ">", ">="]);
const isGet = (v: unknown) => Array.isArray(v) && v[0] === "get" && v.length === 2 && typeof v[1] === "string";

/**
 * Compares a feature property against a number only where the property is a number.
 * Features without it are still excluded, as before, but no longer raise a type error.
 */
function guardComparisons<T>(expr: T): T {
  if (!Array.isArray(expr)) return expr;
  const [op, a, b] = expr as unknown[];
  if (expr.length === 3 && typeof op === "string" && ORDER_OPS.has(op)) {
    const prop = isGet(a) && typeof b === "number" ? a : isGet(b) && typeof a === "number" ? b : null;
    if (prop) return ["all", ["==", ["typeof", prop], "number"], expr] as T;
  }
  return expr.map(guardComparisons) as T;
}

/** Null-safe feature properties in the base style (OpenFreeMap leaves some ranks, shield lengths and building heights out). */
function prepareLayer(layer: LayerSpecification): LayerSpecification {
  if (layer.type === "background") return layer;
  const next = { ...layer };
  if (next.filter) next.filter = guardComparisons(next.filter);
  if (next.type === "fill-extrusion" && next.paint) {
    const paint = { ...next.paint };
    for (const key of ["fill-extrusion-height", "fill-extrusion-base"] as const) {
      const value = paint[key];
      if (isGet(value)) paint[key] = ["to-number", value, 0];
    }
    next.paint = paint;
  }
  return next;
}

/**
 * Adapts the third-party base style before MapLibre commits it: globe projection, sky,
 * elevation sources with hillshade under the labels, and null-safe feature properties.
 */
function prepareStyle(style: StyleSpecification): StyleSpecification {
  const layers = style.layers.map(prepareLayer);
  const firstSymbol = layers.findIndex((l) => l.type === "symbol");
  layers.splice(firstSymbol < 0 ? layers.length : firstSymbol, 0, HILLSHADE);
  return {
    ...style,
    projection: PROJECTION,
    sky: SKY,
    sources: {
      ...style.sources,
      dem: { type: "raster-dem", tiles: [DEM], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: "Terrain: Mapzen / AWS Open Data" },
      "dem-shade": { type: "raster-dem", tiles: [DEM], encoding: "terrarium", tileSize: 256, maxzoom: 14 },
    },
    layers,
  };
}

/** Same breakpoint as the phone rules in platform.css (the map is 360 px tall there). */
const PHONE_QUERY = "(max-width: 720px)";
const TOUCH_QUERY = "(pointer: coarse)";

type MapLibre = typeof import("maplibre-gl");

export interface MapSite {
  entity: Entity;
  count: number;
  worst: Health;
}

interface Props {
  devices: Device[];
  health: Record<string, Health>;
  simulating: Set<string>;
  sites: MapSite[];
  typeName: (typeId: string) => string;
  /** Geo-bearing entity to frame (country, state or site). Null or no geo frames the globe. */
  focus?: Entity | null;
  /** Fixed height in px. By default the stylesheet sizes the map (460 px, 360 px on phones). */
  height?: number;
}

/** A marker plus the popup nodes it updates in place (never re-created while open). */
interface MarkerRec {
  marker: Marker;
  el: HTMLDivElement;
  name: HTMLElement;
  meta: HTMLElement;
  status: HTMLElement;
  sim: HTMLElement;
  /** Signature of what is rendered, so unchanged markers are left alone. */
  key: string;
}

const HEALTHS: Health[] = ["healthy", "warning", "critical", "offline"];
const HEALTH_LABEL: Record<Health, string> = { healthy: "Healthy", warning: "Warning", critical: "Critical", offline: "Offline" };
const HCOLOR: Record<Health, string> = { healthy: "#1f7a4d", warning: "#9a5b00", critical: "#b42318", offline: "#6b7a84" };
const PRESSED = { borderColor: "var(--action)", color: "var(--action)" } as const;

// Open framed on the Netherlands / Amsterdam, the operations home base.
const GLOBE = { center: [6, 50] as [number, number], zoom: 3.4, pitch: 0, bearing: 0 };

function cameraAt(lng: number | undefined, lat: number | undefined, isSite: boolean) {
  if (lng == null || lat == null) return GLOBE;
  return { center: [lng, lat] as [number, number], zoom: isSite ? 14.2 : 4.4, pitch: isSite ? 62 : 20, bearing: isSite ? -24 : 0 };
}

const cameraFor = (e?: Entity | null) => cameraAt(e?.geo?.lng, e?.geo?.lat, e?.level === "Site");

/** Which overlay button matches a framing: the globe, a site, or none (a country or state). */
const viewFor = (e?: Entity | null) => (!e?.geo ? "globe" : e.level === "Site" ? e.id : "");

const shortSiteName = (name: string) => name.replace(/ (Power Plant|Plant|Energy Centre)$/, "");

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function useMediaQuery(query: string) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

function child<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, css = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (css) node.style.cssText = css;
  parent.appendChild(node);
  return node;
}

function createMarker(ml: MapLibre, map: MlMap, d: Device): MarkerRec {
  const el = document.createElement("div");
  el.className = "map-marker";
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  el.setAttribute("aria-expanded", "false");

  // The popup body is built once and updated in place: replacing it would
  // re-run MapLibre's focus logic and swap the link out from under a click.
  const body = document.createElement("div");
  body.style.minWidth = "180px";
  const name = child(body, "div", "font-weight:600");
  const meta = child(body, "div", "font-size:12px;color:#4f606b");
  const line = child(body, "div", "margin:6px 0;font-size:12px");
  const status = child(line, "b");
  const sim = child(line, "span");
  const link = child(body, "a", "display:inline-flex;align-items:center;min-height:32px;font-weight:600");
  link.href = `/devices/${encodeURIComponent(d.id)}`;
  link.dataset.deviceLink = "";
  link.textContent = "Open device dashboard →";

  const popup = new ml.Popup({ offset: 14, closeButton: false, focusAfterOpen: false }).setDOMContent(body);
  const marker = new ml.Marker({ element: el }).setLngLat([d.geo.lng, d.geo.lat]).setPopup(popup).addTo(map);
  popup.on("open", () => el.setAttribute("aria-expanded", "true"));
  popup.on("close", () => el.setAttribute("aria-expanded", "false"));

  el.addEventListener("keydown", (ev) => {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    // Also suppresses MapLibre's own keypress toggle, which would close it again.
    ev.preventDefault();
    marker.togglePopup();
    if (popup.isOpen()) link.focus({ preventScroll: true });
  });
  body.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    ev.stopPropagation();
    if (popup.isOpen()) marker.togglePopup();
    el.focus({ preventScroll: true });
  });

  return { marker, el, name, meta, status, sim, key: "" };
}

export function FleetMap({ devices, health, simulating, sites, typeName, focus, height }: Props) {
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const mlRef = useRef<MapLibre | null>(null);
  const markers = useRef(new Map<string, MarkerRec>());
  const framed = useRef("globe");
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [styled, setStyled] = useState(false);
  const compact = useMediaQuery(PHONE_QUERY);
  const touch = useMediaQuery(TOUCH_QUERY);

  // The pressed overlay button follows the filter; a click on the overlay overrides it until the filter changes.
  const focusId = focus?.id ?? null;
  const [view, setView] = useState(() => viewFor(focus));
  const [viewFocusId, setViewFocusId] = useState(focusId);
  if (viewFocusId !== focusId) {
    setViewFocusId(focusId);
    setView(viewFor(focus));
  }

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    let map: MlMap | null = null;
    const markerStore = markers.current;
    if (!box.current) return;
    if (!webglAvailable()) {
      queueMicrotask(() => !cancelled && setFailed(true));
      return;
    }
    // Fall back only when the base map is unreachable: no vector tile within 20 s. Waiting for a
    // complete load instead would drop a working map while a long flight keeps tiles loading.
    const guard = setTimeout(() => !cancelled && setFailed(true), 20000);

    import("maplibre-gl")
      .then(({ default: ml }) => {
        if (cancelled || !box.current) return;
        map = new ml.Map({
          container: box.current,
          center: GLOBE.center,
          zoom: GLOBE.zoom,
          pitch: GLOBE.pitch,
          attributionControl: { compact: true },
          maxPitch: 75,
        });
        map.setStyle(STYLE, { transformStyle: (_previous, next) => prepareStyle(next) });
        mlRef.current = ml;
        mapRef.current = map;
        setLoaded(true);
        map.addControl(new ml.NavigationControl({ visualizePitch: true }), "top-right");

        // Relief only on the flat, zoomed-in view. It is added once a zoom settles there and
        // removed as soon as a zoom-out reaches the globe, before that frame is drawn.
        // While it is shown the camera keeps the height it was framed at instead of re-seating on
        // the surface as elevation tiles arrive and after each pan: no hop after landing, and the
        // re-seat (which MapLibre runs through its globe transform) does not support terrain.
        const syncTerrain = () => {
          if (!map) return;
          const want = map.getZoom() >= FLAT_ZOOM;
          if (want === !!map.getTerrain()) return;
          try {
            map.setTerrain(want ? TERRAIN : null);
            map.setCenterClampedToGround(!want);
          } catch {
            /* style still loading (retried on style.load) or terrain unsupported */
          }
        };
        let styleReady = false;
        map.on("style.load", () => {
          styleReady = true;
          setStyled(true);
          syncTerrain();
        });
        const onTile = (e: MapSourceDataEvent) => {
          if (!e.tile || e.source.type !== "vector") return;
          clearTimeout(guard);
          map?.off("sourcedata", onTile);
        };
        map.on("sourcedata", onTile);
        // A few POI icons the style references are not in its sprite; draw them as nothing instead of warning.
        map.on("styleimagemissing", ({ id }) => {
          if (map && !map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
        });
        map.on("zoomend", syncTerrain);
        map.on("zoom", () => {
          if (map?.getTerrain() && map.getZoom() < FLAT_ZOOM) syncTerrain();
        });
        map.on("error", (e) => {
          // A style that never loads means no usable map. Later tile errors leave the working map in place.
          if (!styleReady && /style/i.test(String((e as { error?: Error }).error?.message ?? ""))) setFailed(true);
        });
      })
      .catch(() => !cancelled && setFailed(true));

    return () => {
      cancelled = true;
      clearTimeout(guard);
      markerStore.forEach(({ marker }) => marker.remove());
      markerStore.clear();
      map?.remove();
      mapRef.current = null;
      mlRef.current = null;
    };
  }, []);

  // Popup links navigate client-side so live state (ingest counters, buffers) survives.
  // Modified clicks keep the browser's default (new tab or window).
  useEffect(() => {
    const host = box.current;
    if (!host) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[data-device-link]");
      const href = link?.getAttribute("href");
      if (!href) return;
      e.preventDefault();
      router.push(href);
    };
    host.addEventListener("click", onClick);
    return () => host.removeEventListener("click", onClick);
  }, [router]);

  // Sync markers with devices (DOM only; no React state). Only markers whose content changed are touched.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml || !loaded) return;
    const store = markers.current;
    const seen = new Set<string>();
    for (const d of devices) {
      seen.add(d.id);
      let m = store.get(d.id);
      if (!m) {
        m = createMarker(ml, map, d);
        store.set(d.id, m);
      }
      const h = health[d.id] ?? "healthy";
      const sim = simulating.has(d.id);
      const type = typeName(d.typeId);
      const key = `${d.name}|${type}|${h}|${sim}|${d.geo.lng},${d.geo.lat}`;
      if (m.key === key) continue;
      m.key = key;
      m.el.dataset.h = h;
      m.el.dataset.sim = String(sim);
      m.el.setAttribute("aria-label", `${d.name}, ${HEALTH_LABEL[h]}${sim ? ", simulating" : ""}`);
      m.name.textContent = d.name;
      m.meta.textContent = `${d.id} · ${type}`;
      m.status.textContent = `● ${HEALTH_LABEL[h]}`;
      m.status.style.color = HCOLOR[h];
      m.sim.textContent = sim ? " · simulating" : "";
      const at = m.marker.getLngLat();
      if (at.lng !== d.geo.lng || at.lat !== d.geo.lat) m.marker.setLngLat([d.geo.lng, d.geo.lat]);
    }
    for (const [id, m] of store) {
      if (!seen.has(id)) {
        m.marker.remove();
        store.delete(id);
      }
    }
  }, [devices, health, simulating, loaded, typeName]);

  // Frame the filter: a country or state, a site in 3D, or back to the globe when cleared.
  const focusLng = focus?.geo?.lng;
  const focusLat = focus?.geo?.lat;
  const focusIsSite = focus?.level === "Site";
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    const key = focusLng == null || focusLat == null ? "globe" : `${focusLng},${focusLat},${focusIsSite}`;
    if (framed.current === key) return;
    framed.current = key;
    map.flyTo({ ...cameraAt(focusLng, focusLat, focusIsSite), duration: 2200, essential: true });
  }, [focusLng, focusLat, focusIsSite, loaded]);

  // On touch screens one finger scrolls the page; two fingers move the map.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    if (touch) map.cooperativeGestures.enable();
    else map.cooperativeGestures.disable();
  }, [touch, loaded]);

  const fly = (key: string, e?: Entity) => {
    setView(key);
    mapRef.current?.flyTo({ ...cameraFor(e), duration: e?.geo ? 2400 : 2000, essential: true });
  };

  if (failed) return <MapFallback devices={devices} health={health} sites={sites} height={height} />;

  return (
    <>
      <div className="fleet-map" style={height ? { height } : undefined}>
        <div ref={box} style={{ position: "absolute", inset: 0 }} aria-label="3D fleet map" role="region" />
        {!styled && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" }}>
            <span className="t-meta">Loading 3D map…</span>
          </div>
        )}
        <div
          className="map-overlay"
          role="group"
          aria-label="Fly to"
          style={{
            left: 12,
            top: 12,
            padding: 6,
            display: "flex",
            gap: 4,
            maxWidth: "calc(100% - 64px)",
            ...(compact ? { flexWrap: "nowrap", overflowX: "auto", scrollbarWidth: "thin" } : { flexWrap: "wrap" }),
          }}
        >
          <button className="btn btn-sm" aria-pressed={view === "globe"} onClick={() => fly("globe")} style={{ ...(compact ? { flex: "none", height: 32 } : null), ...(view === "globe" ? PRESSED : null) }}>
            <Icon name="globe" size={14} /> Globe
          </button>
          {sites.map((s) => (
            <button
              key={s.entity.id}
              className="btn btn-sm"
              onClick={() => fly(s.entity.id, s.entity)}
              aria-pressed={view === s.entity.id}
              style={{ ...(compact ? { flex: "none", height: 32 } : null), ...(view === s.entity.id ? PRESSED : null) }}
              title={`Fly to ${s.entity.name} in 3D`}
            >
              <span className="map-dot" data-h={s.worst} aria-hidden />
              {shortSiteName(s.entity.name)}
            </button>
          ))}
        </div>
        {!compact && (
          <div className="map-overlay t-meta" style={{ left: 12, bottom: 12, padding: "6px 10px", display: "flex", gap: 12 }}>
            <LegendItems />
          </div>
        )}
      </div>
      {/* On phones the legend sits under the map so it never covers the map or its attribution. */}
      {compact && (
        <div className="row wrap t-meta" style={{ gap: "4px 14px", padding: "10px 4px 2px" }}>
          <LegendItems />
        </div>
      )}
    </>
  );
}

function LegendItems() {
  return HEALTHS.map((h) => (
    <span key={h} className="row" style={{ gap: 5 }}>
      <span className="map-dot" data-h={h} aria-hidden />
      {HEALTH_LABEL[h]}
    </span>
  ));
}

/* ---------------- illustrated fallback ---------------- */

// Equirectangular crop around 0–110°E, 0–60°N.
const FW = 760;
const FH = 420;
const fx = (lng: number) => ((lng + 5) / 120) * FW;
const fy = (lat: number) => ((62 - lat) / 68) * FH;
const LAND_DOTS: [number, number][] = [];
for (let la = -4; la <= 60; la += 2.2) for (let lo = -4; lo <= 114; lo += 2.2) if (LAND(lo, la)) LAND_DOTS.push([fx(lo), fy(la)]);

type Box = [x0: number, y0: number, x1: number, y1: number];
interface SiteLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * Places one label per site beside its dot: right or left, above or below,
 * whichever stays inside the drawing and clear of other labels and dots.
 * Falls back to the short site name when the full one has no clean spot.
 */
function placeLabels(points: { id: string; cx: number; cy: number; full: string; short: string }[], fs: number, dotR: number): SiteLabel[] {
  const taken: Box[] = [];
  const dots: Box[] = points.map((p) => [p.cx - dotR, p.cy - dotR, p.cx + dotR, p.cy + dotR]);
  const gap = dotR + fs * 0.35;
  const out: SiteLabel[] = [];
  const order = points.map((p, i) => ({ p, i })).sort((a, b) => a.p.cy - b.p.cy);
  for (const { p, i } of order) {
    let best: { label: SiteLabel; box: Box; cost: number } | null = null;
    for (const text of [p.full, p.short]) {
      const w = text.length * fs * 0.6;
      for (const [side, vert] of [
        ["right", "above"],
        ["left", "above"],
        ["right", "below"],
        ["left", "below"],
      ] as const) {
        const x0 = side === "right" ? p.cx + gap : p.cx - gap - w;
        const baseline = vert === "above" ? p.cy - dotR * 0.4 : p.cy + dotR * 0.4 + fs;
        const box: Box = [x0, baseline - fs, x0 + w, baseline + fs * 0.25];
        const outside = Math.max(0, -box[0]) + Math.max(0, box[2] - FW) + Math.max(0, -box[1]) + Math.max(0, box[3] - FH);
        let cost = outside * fs * 10;
        for (const t of taken) cost += overlap(box, t);
        dots.forEach((d, j) => {
          if (j !== i) cost += overlap(box, d) * 4;
        });
        if (text === p.short) cost += 1; // prefer the full name when both fit
        if (!best || cost < best.cost) best = { label: { id: p.id, text, x: side === "right" ? p.cx + gap : p.cx - gap, y: baseline, anchor: side === "right" ? "start" : "end" }, box, cost };
      }
      if (best && best.cost === 0) break;
    }
    taken.push(best!.box);
    out.push(best!.label);
  }
  return out;
}

function MapFallback({ devices, health, sites, height }: { devices: Device[]; health: Record<string, Health>; sites: MapSite[]; height?: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  // Rendered pixels per drawing unit, so labels and dots stay legible on narrow screens.
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height: h } = entry.contentRect;
      if (width > 0 && h > 0) setScale(Math.min(width / FW, h / FH));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const k = Math.min(1.8, Math.max(1, 1 / scale));
  const fs = 12 * k;
  const dotR = 5 * k;
  const placed = useMemo(() => {
    const points = sites.flatMap((s) => (s.entity.geo ? [{ id: s.entity.id, cx: fx(s.entity.geo.lng), cy: fy(s.entity.geo.lat), full: `${s.entity.name} · ${s.count}`, short: `${shortSiteName(s.entity.name)} · ${s.count}` }] : []));
    return placeLabels(points, fs, dotR);
  }, [sites, fs, dotR]);
  const critical = devices.filter((d) => health[d.id] === "critical").length;

  return (
    <div className="fleet-map panel-night" style={{ ...(height ? { height } : null), background: "linear-gradient(160deg,#13303b,#0d1f28)" }}>
      <svg ref={svgRef} viewBox={`0 0 ${FW} ${FH}`} style={{ width: "100%", height: "100%" }} role="img" aria-label="Illustrated fleet map">
        {LAND_DOTS.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r={1.6 * Math.sqrt(k)} fill="#3f6b78" />
        ))}
        {sites.map((s) =>
          s.entity.geo ? (
            <g key={s.entity.id}>
              <circle cx={fx(s.entity.geo.lng)} cy={fy(s.entity.geo.lat)} r={dotR * 2.6} fill={HCOLOR[s.worst]} opacity={0.2} />
              <circle cx={fx(s.entity.geo.lng)} cy={fy(s.entity.geo.lat)} r={dotR} fill={HCOLOR[s.worst]} stroke="#fff" strokeWidth={1.5 * k} />
            </g>
          ) : null,
        )}
        {placed.map((l) => (
          <text key={l.id} x={l.x} y={l.y} textAnchor={l.anchor} fill="#e4eef0" fontSize={fs} fontWeight={600} style={{ paintOrder: "stroke" }} stroke="#0d1f28" strokeWidth={3 * k} strokeLinejoin="round">
            {l.text}
          </text>
        ))}
      </svg>
      <div className="map-overlay t-meta" style={{ left: 12, bottom: 12, padding: "6px 10px", maxWidth: "calc(100% - 24px)", background: "rgba(13, 31, 40, 0.86)", borderColor: "rgba(255, 255, 255, 0.12)", color: "#c9d8dc" }}>
        Showing {devices.length} {devices.length === 1 ? "device" : "devices"} by site. {critical} critical.
      </div>
    </div>
  );
}

/** Very coarse land mask for the fallback illustration (Europe, Africa top, Asia). */
function LAND(lng: number, lat: number): boolean {
  if (lat > 36 && lat < 60 && lng > -4 && lng < 40) return lat < 71 - (lng > 25 ? 5 : 0);
  if (lat > 5 && lat < 37 && lng > -4 && lng < 35) return lat > 10 || lng > 10;
  if (lat > 12 && lat < 38 && lng > 35 && lng < 60) return !(lat < 25 && lng > 50 && lng < 57);
  if (lat > 8 && lat < 35 && lng > 68 && lng < 90) return lat > 22 || (lng > 73 + (22 - lat) * 0.3 && lng < 88 - (22 - lat) * 0.6);
  if (lat > 20 && lat < 55 && lng > 60 && lng < 114) return true;
  if (lat > 1 && lat < 22 && lng > 92 && lng < 110) return lng < 104 || lat > 8;
  return false;
}
