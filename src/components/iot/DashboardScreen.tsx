"use client";

import Link from "next/link";
import { useMemo, type CSSProperties } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useIotReady } from "@/lib/iot/IotProvider";
import { alertCounts, childrenOf, descendantIds, devicesUnder, entityPath, fleetSummary, healthMap, isOpen, relTime, siteOf, typeOf } from "@/lib/iot/select";
import { percentile } from "@/lib/iot/ingest";
import type { Entity, Health } from "@/lib/iot/types";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { Conn, HealthBadge, LiveTag, SeverityBadge, Stat } from "./kit";
import { BarList, Donut, RateBars, Sparkline } from "./charts";
import { DeviceIcon } from "./DeviceIcon";
import { FleetMap, type MapSite } from "./FleetMap";

const RANK: Record<Health, number> = { critical: 3, offline: 2, warning: 1, healthy: 0 };
/** Gives a small text link a 32 px tall hit area without changing the line it sits on. */
const TAP: CSSProperties = { display: "inline-block", padding: "8px 0", margin: "-8px 0" };
/** Option label indent per hierarchy level (non-breaking: browsers collapse plain spaces in options). */
const INDENT = String.fromCharCode(0xa0).repeat(3);

interface LocationGroup {
  root: Entity;
  /** Geo-bearing descendants (states, provinces, sites) in tree order, with depth below the root. */
  places: { entity: Entity; depth: number }[];
}

/** Every location the dashboard can be filtered to, grouped by country, in hierarchy order. */
function locationGroups(entities: Entity[]): LocationGroup[] {
  return childrenOf(entities, null).map((root) => {
    const places: LocationGroup["places"] = [];
    const walk = (parentId: string, depth: number) => {
      for (const e of childrenOf(entities, parentId)) {
        if (e.geo) places.push({ entity: e, depth });
        walk(e.id, depth + 1);
      }
    };
    walk(root.id, 0);
    return { root, places };
  });
}

export function DashboardScreen() {
  const { s } = useIotReady();
  const router = useRouter();
  const params = useSearchParams();
  const entityId = params.get("entity");
  const focus = entityId ? s.entities.find((e) => e.id === entityId) ?? null : null;
  const focusId = focus?.id ?? null;

  // Keyed on the device and entity lists only, so the map's marker sync does not re-run on every clock tick.
  const devices = useMemo(() => devicesUnder({ devices: s.devices, entities: s.entities }, focusId), [s.devices, s.entities, focusId]);
  const ids = useMemo(() => new Set(devices.map((d) => d.id)), [devices]);
  const health = healthMap(s);
  const f = fleetSummary(s, focusId);
  const alerts = s.alerts.filter((a) => ids.has(a.deviceId));
  const counts = alertCounts(alerts);
  const rate5 = s.ingest.rate.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const lat = [...s.ingest.latency].sort((a, b) => a - b);
  const latency = (p: number) => (lat.length ? `${percentile(lat, p).toFixed(2)} ms` : "—");

  // Sites inside the filter (or the site above it, for a unit), so the map buttons and count match the markers.
  const sites: MapSite[] = useMemo(() => {
    const scope = { devices: s.devices, entities: s.entities };
    const inside = focusId ? descendantIds(s.entities, focusId) : null;
    const above = focusId ? new Set(entityPath(s.entities, focusId).map((e) => e.id)) : null;
    return s.entities
      .filter((e) => e.level === "Site" && e.geo && (!inside || inside.has(e.id) || above?.has(e.id)))
      .map((e) => {
        const devs = devicesUnder(scope, e.id);
        const worst = devs.reduce<Health>((w, d) => (RANK[health[d.id]] > RANK[w] ? health[d.id] : w), "healthy");
        return { entity: e, count: devs.length, worst };
      });
  }, [s.devices, s.entities, health, focusId]);
  // The map frames the filter itself, or its nearest ancestor with a location (e.g. a unit's site).
  const sitesWithIssues = sites.filter((x) => x.worst !== "healthy").length;
  const mapFocus = useMemo(() => (focusId ? ([...entityPath(s.entities, focusId)].reverse().find((e) => e.geo) ?? null) : null), [s.entities, focusId]);
  const typeName = useMemo(() => {
    const m = new Map(s.types.map((t) => [t.id, t.name]));
    return (id: string) => m.get(id) ?? id;
  }, [s.types]);

  const roots = childrenOf(s.entities, null);
  const groups = useMemo(() => locationGroups(s.entities), [s.entities]);
  // A filter that is not in the list (e.g. a unit id from a link) still gets an option, so the select shows it.
  const focusListed = !focus || groups.some((g) => g.root.id === focus.id || g.places.some((p) => p.entity.id === focus.id));
  const attention = devices
    .filter((d) => health[d.id] !== "healthy")
    .sort((a, b) => RANK[health[b.id]] - RANK[health[a.id]])
    .slice(0, 6);
  const recent = [...alerts].filter(isOpen).sort((a, b) => b.lastT - a.lastT).slice(0, 6);
  const types = s.types
    .map((t) => {
      const ds = devices.filter((d) => d.typeId === t.id);
      return {
        type: t,
        total: ds.length,
        online: ds.filter((d) => d.connectivity === "online").length,
        issues: ds.filter((d) => health[d.id] === "critical" || health[d.id] === "warning").length,
      };
    })
    .filter((t) => !focus || t.total > 0);

  // Drill-downs keep the location filter so the lists match the tiles.
  const loc = focusId ? encodeURIComponent(focusId) : null;
  const devicesHref = loc ? `/devices?loc=${loc}` : "/devices";
  const alertsHref = loc ? `/alerts?location=${loc}` : "/alerts";
  const sitesHref = loc ? `/devices?tab=hierarchy&entity=${loc}` : "/devices?tab=hierarchy";
  const alertHref = (id: string) => `/alerts?focus=${encodeURIComponent(id)}${loc ? `&location=${loc}` : ""}`;

  const setEntity = (id: string) => router.replace(id ? `/dashboard?entity=${encodeURIComponent(id)}` : "/dashboard", { scroll: false });

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="01 · Overall dashboard"
        icon="dashboard"
        title={focus ? `${focus.name} overview` : "Fleet overview"}
        subtitle="Every device across the hierarchy (connectivity, health and alerts) on one operating picture."
        right={
          <div className="row wrap" style={{ gap: 10 }}>
            <LiveTag label={`Live · ${new Date(s.now).toLocaleTimeString("en-GB")}`} />
            <label className="visually-hidden" htmlFor="dash-entity">
              Filter by location
            </label>
            <select id="dash-entity" value={focusId ?? ""} onChange={(e) => setEntity(e.target.value)}>
              <option value="">All locations</option>
              {focus && !focusListed && <option value={focus.id}>{focus.name}</option>}
              {groups.map(({ root, places }) => (
                <optgroup key={root.id} label={root.name}>
                  <option value={root.id}>{root.name} · all</option>
                  {places.map(({ entity, depth }) => (
                    <option key={entity.id} value={entity.id}>
                      {`${INDENT.repeat(depth)}${entity.name}`}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        }
      />

      <div className="grid-4">
        <Stat
          label="Devices online"
          icon="devices"
          value={
            <>
              {f.online}
              <span className="muted" style={{ fontSize: 18, fontWeight: 500 }}>
                {" "}
                / {f.total}
              </span>
            </>
          }
          sub={`${f.offline} offline · ${types.length} device ${types.length === 1 ? "type" : "types"}`}
          tone={f.offline ? "warning" : "ok"}
          href={devicesHref}
        />
        <Stat
          label="Sites monitored"
          icon="pin"
          value={sites.length}
          sub={sitesWithIssues ? `${sitesWithIssues} with active issues` : "All sites healthy"}
          tone={sitesWithIssues ? "warning" : "ok"}
          href={sitesHref}
        />
        <Stat label="Open alerts" icon="alerts" value={counts.open} sub={`${counts.critical} critical · ${counts.acknowledged} acknowledged`} tone={counts.critical ? "critical" : counts.open ? "warning" : "ok"} href={alertsHref} />
        <Stat
          label="Ingestion rate"
          icon="pulse"
          value={
            <>
              {Math.round(rate5)}
              <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>
                {" "}
                readings/s
              </span>
            </>
          }
          sub={`p95 ${latency(95)} · measured live`}
          spark={<Sparkline values={s.ingest.rate.slice(-30)} width={92} height={28} />}
          href="/processing"
        />
      </div>

      <div className="grid-main-side">
        <section className="panel" aria-labelledby="map-h">
          <div className="panel-head">
            <div className="col" style={{ gap: 2 }}>
              <h2 id="map-h" className="t-panel">
                Fleet map
              </h2>
              <span className="t-meta">3D globe · click a site to fly in · markers show live health</span>
            </div>
            <span className="t-meta">
              {sites.length} {sites.length === 1 ? "site" : "sites"}
            </span>
          </div>
          <div style={{ padding: 10 }}>
            <FleetMap devices={devices} health={health} sites={sites} typeName={typeName} focus={mapFocus} />
          </div>
        </section>

        <div className="stack-4">
          <section className="panel panel-pad" aria-labelledby="health-h">
            <div className="spread" style={{ marginBottom: 12 }}>
              <h2 id="health-h" className="t-panel">
                Device health
              </h2>
              <Link href={devicesHref} className="t-meta" style={TAP}>
                Registry →
              </Link>
            </div>
            <div className="row" style={{ gap: 18 }}>
              <Donut
                label="Device health distribution"
                segments={[
                  { label: "Healthy", value: f.healthy, color: "#1f7a4d" },
                  { label: "Warning", value: f.warning, color: "#d08a1e" },
                  { label: "Critical", value: f.critical, color: "#b42318" },
                  { label: "Offline", value: f.offline, color: "#9aa8b0" },
                ]}
                center={
                  <div>
                    <div style={{ fontSize: 26, fontWeight: 650 }}>{Math.round((f.healthy / Math.max(1, f.total)) * 100)}%</div>
                    <div className="t-meta">healthy</div>
                  </div>
                }
              />
              <div className="col grow" style={{ gap: 8 }}>
                {(
                  [
                    ["Healthy", f.healthy, "#1f7a4d"],
                    ["Warning", f.warning, "#d08a1e"],
                    ["Critical", f.critical, "#b42318"],
                    ["Offline", f.offline, "#9aa8b0"],
                  ] as const
                ).map(([l, v, c]) => (
                  <div key={l} className="spread">
                    <span className="row" style={{ gap: 8 }}>
                      <span style={{ width: 9, height: 9, borderRadius: 3, background: c }} />
                      {l}
                    </span>
                    <span className="num" style={{ fontWeight: 600 }}>
                      {v}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="panel" aria-labelledby="recent-h">
            <div className="panel-head">
              <h2 id="recent-h" className="t-panel">
                Recent alerts
              </h2>
              <Link href={alertsHref} className="t-meta" style={TAP}>
                All alerts →
              </Link>
            </div>
            {recent.length === 0 ? (
              <p className="t-meta" style={{ padding: 16 }}>
                No open alerts for this selection.
              </p>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {recent.map((a) => (
                  <li key={a.id} style={{ borderBottom: "1px solid var(--border)" }}>
                    <Link href={alertHref(a.id)} className="col" style={{ padding: "10px 16px", gap: 4, color: "inherit" }}>
                      <span className="spread">
                        <SeverityBadge severity={a.severity} />
                        <span className="t-meta">{relTime(a.lastT, s.now)}</span>
                      </span>
                      <span style={{ fontWeight: 500 }}>{a.message}</span>
                      <span className="t-meta">
                        {a.threshold} · {a.occurrences}× · {a.status}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <div className="grid-3">
        <section className="panel panel-pad" aria-labelledby="loc-h">
          <h2 id="loc-h" className="t-panel" style={{ marginBottom: 12 }}>
            By location
          </h2>
          <div className="stack-3">
            {roots.map((r) => {
              const sum = fleetSummary(s, r.id);
              const open = s.alerts.filter((a) => isOpen(a) && devicesUnder(s, r.id).some((d) => d.id === a.deviceId)).length;
              return (
                <button
                  key={r.id}
                  onClick={() => setEntity(focus?.id === r.id ? "" : r.id)}
                  className="panel"
                  aria-pressed={focus?.id === r.id}
                  style={{ width: "100%", textAlign: "left", padding: 12, cursor: "pointer", font: "inherit", color: "inherit", borderColor: focus?.id === r.id ? "var(--action)" : undefined }}
                >
                  <div className="spread">
                    <strong>{r.name}</strong>
                    <span className="t-meta">
                      {sum.total} devices · {childrenOf(s.entities, r.id).length} regions
                    </span>
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 8, height: 6 }}>
                    {(
                      [
                        [sum.healthy, "#1f7a4d"],
                        [sum.warning, "#d08a1e"],
                        [sum.critical, "#b42318"],
                        [sum.offline, "#9aa8b0"],
                      ] as const
                    ).map(([v, c], i) => (v ? <span key={i} style={{ flex: v, height: 6, borderRadius: 4, background: c }} /> : null))}
                  </div>
                  <div className="t-meta" style={{ marginTop: 6 }}>
                    {sum.online} online · {sum.critical} critical · {sum.warning} warning · {open} open alerts
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel panel-pad" aria-labelledby="type-h">
          <h2 id="type-h" className="t-panel" style={{ marginBottom: 12 }}>
            By device type
          </h2>
          <div className="stack-3">
            {types.map((t) => (
              <div key={t.type.id} className="row" style={{ gap: 12 }}>
                <DeviceIcon kind={t.type.icon} size={34} spin={t.type.icon === "genset"} />
                <div className="grow">
                  <BarList items={[{ label: t.type.name, value: t.online, max: t.total, display: `${t.online}/${t.total} online${t.issues ? ` · ${t.issues} issues` : ""}`, tone: t.issues ? "warning" : undefined }]} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="panel panel-pad panel-night" aria-labelledby="ing-h">
          <div className="spread" style={{ marginBottom: 8 }}>
            <h2 id="ing-h" className="t-panel">
              Live ingestion
            </h2>
            <span className="live-tag" style={{ color: "var(--glow)" }}>
              <i aria-hidden />
              60 s
            </span>
          </div>
          <RateBars values={s.ingest.rate} color="#3fd1b5" height={72} label="Readings accepted per second over the last minute" />
          <div className="grid-3" style={{ gap: 8, marginTop: 12 }}>
            <div>
              <div className="t-meta">Accepted</div>
              <div className="num" style={{ fontSize: 18, fontWeight: 600 }}>
                {s.ingest.accepted.toLocaleString("en-GB")}
              </div>
            </div>
            <div>
              <div className="t-meta">Failed</div>
              <div className="num" style={{ fontSize: 18, fontWeight: 600 }}>
                {s.ingest.failed.toLocaleString("en-GB")}
              </div>
            </div>
            <div>
              <div className="t-meta">p50 latency</div>
              <div className="num" style={{ fontSize: 18, fontWeight: 600 }}>
                {latency(50)}
              </div>
            </div>
          </div>
          <p className="t-meta" style={{ marginTop: 10 }}>
            Measured live since the page opened. <Link href="/processing" style={{ ...TAP, color: "#7fe0cb" }}>Processing & performance →</Link>
          </p>
        </section>
      </div>

      <section className="panel" aria-labelledby="att-h">
        <div className="panel-head">
          <h2 id="att-h" className="t-panel">
            Needs attention
          </h2>
          <span className="t-meta">Critical, offline and warning devices</span>
        </div>
        {attention.length === 0 ? (
          <p className="t-meta" style={{ padding: 16 }}>
            Every device in this selection is healthy.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead>
                <tr>
                  <th>Device</th>
                  <th>Type</th>
                  <th>Site</th>
                  <th>Health</th>
                  <th>Connectivity</th>
                  <th>Last seen</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {attention.map((d) => (
                  <tr key={d.id} onClick={() => router.push(`/devices/${d.id}`)} className={health[d.id] === "critical" ? "row-critical" : health[d.id] === "warning" ? "row-warning" : undefined}>
                    <td>
                      <Link href={`/devices/${d.id}`} onClick={(e) => e.stopPropagation()} style={{ fontWeight: 600, color: "var(--ink)" }}>
                        {d.name}
                      </Link>{" "}
                      <span className="t-meta mono">{d.id}</span>
                    </td>
                    <td>{typeOf(s, d.typeId)?.name}</td>
                    <td>{siteOf(s.entities, d.entityId)?.name}</td>
                    <td>
                      <HealthBadge health={health[d.id]} />
                    </td>
                    <td>
                      <Conn online={d.connectivity === "online"} />
                    </td>
                    <td className="t-meta">{relTime(d.lastSeen, s.now)}</td>
                    <td className="num-cell">
                      <Icon name="chevron" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
