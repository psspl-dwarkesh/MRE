"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useIotReady } from "@/lib/iot/IotProvider";
import { MAX_DECIMALS } from "@/lib/iot/engine";
import type { AttributeDef, Device, DeviceType, Entity, Health } from "@/lib/iot/types";
import { childrenOf, descendantIds, devicesUnder, entityPath, fmtVal, healthMap, isOpen, relTime, runningSimFor, siteOf, typeOf } from "@/lib/iot/select";
import { devicesCsv, downloadCsv, stamp } from "@/lib/iot/export";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { Conn, EmptyState, Field, HealthBadge, Modal, Segmented, Tabs } from "./kit";
import { DeviceIcon, ICON_KINDS } from "./DeviceIcon";

type Tab = "registry" | "hierarchy" | "types";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const pathLabel = (entities: Entity[], id: string) =>
  entityPath(entities, id)
    .map((e) => e.name)
    .join(" › ");

/** The deepest first descendant: a sensible default position for a new device. */
function firstLeaf(entities: Entity[], id: string): string {
  let cur = id;
  for (let kid = childrenOf(entities, cur)[0]; kid; kid = childrenOf(entities, cur)[0]) cur = kid.id;
  return cur;
}

export function DevicesScreen() {
  const { s } = useIotReady();
  const router = useRouter();
  const params = useSearchParams();
  const tab = (["registry", "hierarchy", "types"].includes(params.get("tab") ?? "") ? params.get("tab") : "registry") as Tab;
  const setTab = (t: Tab) => {
    if (t !== tab) router.replace(t === "registry" ? "/devices" : `/devices?tab=${t}`, { scroll: false });
  };

  return (
    <div className="stack-6">
      <PageHeader
        eyebrow="02 · Entity & device management"
        icon="devices"
        title="Devices"
        subtitle="Configure the hierarchy, define device types and their attributes, and register devices against them. Nothing is hard-coded to an industry."
      />
      <div className="panel">
        <Tabs
          label="Device management sections"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "registry", label: "Device registry", count: s.devices.length },
            { id: "hierarchy", label: "Hierarchy", count: s.entities.length },
            { id: "types", label: "Device types", count: s.types.length },
          ]}
        />
        {tab === "registry" && <Registry initialLoc={params.get("entity") ?? params.get("loc")} />}
        {tab === "hierarchy" && <Hierarchy initial={params.get("entity")} />}
        {tab === "types" && <Types />}
      </div>
      <style>{DEVICES_CSS}</style>
    </div>
  );
}

/* ====================================================================
   Registry
   ==================================================================== */

function Registry({ initialLoc }: { initialLoc: string | null }) {
  const { s, engine } = useIotReady();
  const router = useRouter();
  const health = healthMap(s);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [loc, setLocState] = useState(() => (initialLoc && s.entities.some((e) => e.id === initialLoc) ? initialLoc : ""));
  const [hf, setHf] = useState<"" | Health>("");
  const [registering, setRegistering] = useState(false);
  const [moving, setMoving] = useState<Device[] | null>(null);
  const [deleting, setDeleting] = useState<Device | null>(null);
  const [notice, setNotice] = useState("");
  const statusRef = useRef<HTMLSpanElement>(null);

  // A location removed in the hierarchy no longer filters anything.
  const activeLoc = loc && s.entities.some((e) => e.id === loc) ? loc : "";
  const setLoc = (id: string) => {
    setLocState(id);
    router.replace(id ? `/devices?entity=${encodeURIComponent(id)}` : "/devices", { scroll: false });
  };

  const rows = useMemo(() => {
    const under = activeLoc ? descendantIds(s.entities, activeLoc) : null;
    const needle = q.trim().toLowerCase();
    return s.devices.filter(
      (d) =>
        (!type || d.typeId === type) &&
        (!under || under.has(d.entityId)) &&
        (!hf || health[d.id] === hf) &&
        (!needle || `${d.id} ${d.name} ${d.meta.manufacturer} ${d.meta.model}`.toLowerCase().includes(needle)),
    );
  }, [s.devices, s.entities, q, type, activeLoc, hf, health]);

  const filtered = !!(q || type || activeLoc || hf);
  const defaultPosition = activeLoc
    ? firstLeaf(s.entities, activeLoc)
    : s.entities.some((e) => e.id === "IN-GJ-AHM-A")
      ? "IN-GJ-AHM-A"
      : s.entities[0]
        ? firstLeaf(s.entities, s.entities[0].id)
        : "";

  // Export exactly the rows on screen.
  const exportRows = () => downloadCsv(`device-registry-${stamp(s.now)}${filtered ? "-filtered" : ""}.csv`, devicesCsv(s, rows));

  return (
    <>
      <div className="toolbar">
        <span className="search">
          <Icon name="search" size={14} />
          <input type="text" placeholder="Search id, name, make or model" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search devices" />
        </span>
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Device type">
          <option value="">All types</option>
          {s.types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <EntitySelect value={activeLoc} onChange={setLoc} placeholder="All locations" label="Location" />
        <Segmented
          small
          label="Health"
          value={hf}
          onChange={setHf}
          options={[
            { id: "", label: "Any" },
            { id: "healthy", label: "Healthy" },
            { id: "warning", label: "Warning" },
            { id: "critical", label: "Critical" },
            { id: "offline", label: "Offline" },
          ]}
        />
        <span className="grow" />
        <button className="btn btn-sm" onClick={exportRows} disabled={rows.length === 0} title={filtered ? "Exports the devices listed below" : "Exports the whole registry"}>
          <Icon name="download" size={14} /> Export {rows.length} as CSV
        </button>
        <button className="btn btn-sm btn-primary" onClick={() => setRegistering(true)}>
          <Icon name="plus" size={14} /> Register device
        </button>
      </div>
      <Notice text={notice} statusRef={statusRef} onDismiss={() => setNotice("")} />
      {rows.length === 0 ? (
        <EmptyState
          icon="search"
          title={s.devices.length === 0 ? "No devices registered" : "No devices match these filters"}
          action={
            filtered ? (
              <button
                className="btn btn-sm"
                onClick={() => {
                  setQ("");
                  setType("");
                  setLoc("");
                  setHf("");
                }}
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Device</th>
                <th>Type</th>
                <th>Location</th>
                <th>Health</th>
                <th>Connectivity</th>
                <th>Key reading</th>
                <th>Last seen</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const t = typeOf(s, d.typeId);
                const key = t?.attributes[0];
                const sim = runningSimFor(s, d.id);
                return (
                  <tr key={d.id} onClick={() => router.push(`/devices/${encodeURIComponent(d.id)}`)} className={health[d.id] === "critical" ? "row-critical" : health[d.id] === "warning" ? "row-warning" : undefined}>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        {t && <DeviceIcon kind={t.icon} size={30} spin={t.icon === "genset" && d.connectivity === "online"} />}
                        <div className="col">
                          <Link href={`/devices/${encodeURIComponent(d.id)}`} onClick={(e) => e.stopPropagation()} style={{ fontWeight: 600, color: "var(--ink)" }}>
                            {d.name}
                          </Link>
                          <span className="t-meta mono">{d.id}</span>
                        </div>
                        {sim && <span className="badge badge-action">Simulating</span>}
                      </div>
                    </td>
                    <td>{t?.name ?? d.typeId}</td>
                    <td>
                      <div className="col">
                        <span>{siteOf(s.entities, d.entityId)?.name}</span>
                        <span className="t-meta">{entityPath(s.entities, d.entityId)[0]?.name}</span>
                      </div>
                    </td>
                    <td>
                      <HealthBadge health={health[d.id]} />
                    </td>
                    <td>
                      <Conn online={d.connectivity === "online"} />
                    </td>
                    <td className="num">
                      {key ? (
                        <>
                          {fmtVal(s.latest[d.id]?.values[key.key], key.decimals)} <span className="t-meta">{key.unit}</span>
                          <div className="t-meta">{key.name}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="t-meta">{relTime(d.lastSeen, s.now)}</td>
                    <td className="num-cell" onClick={(e) => e.stopPropagation()}>
                      <DeviceActions device={d} onMove={() => setMoving([d])} onDelete={() => setDeleting(d)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="t-meta" style={{ padding: "10px 16px" }}>
        {rows.length} of {s.devices.length} devices · registrations, moves and deletions are stored in this browser only.
      </p>
      {registering && (
        <RegisterModal
          defaultEntityId={defaultPosition}
          onClose={() => setRegistering(false)}
          onSave={(input) => {
            const id = engine.registerDevice(input);
            setRegistering(false);
            router.push(`/devices/${encodeURIComponent(id)}`);
          }}
        />
      )}
      {moving && (
        <MoveDevicesModal
          devices={moving}
          onClose={() => setMoving(null)}
          onMoved={(n, dest) => {
            setMoving(null);
            setNotice(`Moved ${n === 1 ? moving[0].name : plural(n, "device")} to ${dest.name}.`);
          }}
        />
      )}
      {deleting && (
        <DeleteDeviceModal
          device={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(d) => {
            setDeleting(null);
            setNotice(`Deleted ${d.name} (${d.id}).`);
            // Its row and buttons are gone; keep keyboard focus on the confirmation.
            statusRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

type RegisterInput = { name: string; typeId: string; entityId: string; meta: Device["meta"]; id?: string };

/** Move and delete controls for one device row. */
function DeviceActions({ device, onMove, onDelete }: { device: Device; onMove: () => void; onDelete: () => void }) {
  return (
    <span className="dev-actions">
      <button type="button" className="btn btn-ghost btn-sm" onClick={onMove} aria-label={`Move ${device.name}`} title="Move to another hierarchy position">
        <Icon name="tree" size={14} />
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={onDelete} aria-label={`Delete ${device.name}`} title="Delete device">
        <Icon name="trash" size={14} />
      </button>
    </span>
  );
}

/** Polite confirmation line. The live region stays mounted so screen readers announce changes. */
function Notice({ text, statusRef, onDismiss }: { text: string; statusRef: React.RefObject<HTMLSpanElement | null>; onDismiss: () => void }) {
  return (
    <div className="dev-notice" data-on={!!text}>
      {text && <Icon name="check" size={14} />}
      <span ref={statusRef} role="status" tabIndex={-1} className="grow">
        {text}
      </span>
      {text && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDismiss} aria-label="Dismiss message">
          <Icon name="close" size={12} />
        </button>
      )}
    </div>
  );
}

export function EntitySelect({ value, onChange, placeholder, label, required }: { value: string; onChange: (v: string) => void; placeholder?: string; label: string; required?: boolean }) {
  const { s } = useIotReady();
  const opts: { e: Entity; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const e of childrenOf(s.entities, parent)) {
      opts.push({ e, depth });
      walk(e.id, depth + 1);
    }
  };
  walk(null, 0);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} required={required}>
      {placeholder != null && <option value="">{placeholder}</option>}
      {opts.map(({ e, depth }) => (
        <option key={e.id} value={e.id}>
          {"  ".repeat(depth)}
          {depth ? "└ " : ""}
          {e.name} ({e.level})
        </option>
      ))}
    </select>
  );
}

function RegisterModal({ defaultEntityId, onClose, onSave }: { defaultEntityId: string; onClose: () => void; onSave: (input: RegisterInput) => void }) {
  const { s } = useIotReady();
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [typeId, setTypeId] = useState(s.types[0]?.id ?? "");
  const [entityId, setEntityId] = useState(defaultEntityId);
  const [manufacturer, setManufacturer] = useState("");
  const [model, setModel] = useState("");
  const [serial, setSerial] = useState("");
  const [installedAt, setInstalledAt] = useState("2026-12-01");
  const [error, setError] = useState<string | null>(null);
  const type = typeOf(s, typeId);

  const save = () => {
    const cleanId = id.trim();
    if (!name.trim()) return setError("Give the device a name.");
    if (!typeId) return setError("Choose a device type.");
    if (!entityId) return setError("Choose where the device sits in the hierarchy.");
    if (cleanId && !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(cleanId)) return setError("Use letters, digits, hyphens or underscores for the device id.");
    if (cleanId && s.devices.some((d) => d.id.toLowerCase() === cleanId.toLowerCase())) return setError(`Device id ${cleanId.toUpperCase()} is already registered.`);
    if (installedAt.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(installedAt.trim())) return setError("Enter the installation date as YYYY-MM-DD.");
    setError(null);
    onSave({
      name,
      typeId,
      entityId,
      id: cleanId || undefined,
      meta: { manufacturer: manufacturer.trim() || "—", model: model.trim() || "—", serial: serial.trim() || "—", installedAt: installedAt.trim() || "—" },
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Register device"
      subtitle="The device inherits its attributes from the device type master."
      width={620}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            Register device
          </button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Device name">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Motor 006" />
        </Field>
        <Field label="Device id (optional)" hint="Generated when left blank">
          <input type="text" value={id} onChange={(e) => setId(e.target.value)} placeholder="e.g. MTR-006" />
        </Field>
        <Field label="Device type">
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {s.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Hierarchy position">
          <EntitySelect value={entityId} onChange={setEntityId} label="Hierarchy position" placeholder={s.entities.some((e) => e.id === entityId) ? undefined : "Choose a position…"} required />
        </Field>
        <Field label="Manufacturer">
          <input type="text" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
        </Field>
        <Field label="Model">
          <input type="text" value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field label="Serial number">
          <input type="text" value={serial} onChange={(e) => setSerial(e.target.value)} />
        </Field>
        <Field label="Installed">
          <input type="text" value={installedAt} onChange={(e) => setInstalledAt(e.target.value)} placeholder="YYYY-MM-DD" inputMode="numeric" />
        </Field>
        {type && (
          <div className="full">
            <span className="kicker">Attributes from {type.name}</span>
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {type.attributes.map((a) => (
                <span key={a.key} className="badge badge-neutral">
                  {a.name} · {a.unit}
                </span>
              ))}
            </div>
          </div>
        )}
        {error && (
          <p className="form-error full" role="alert">
            <Icon name="warn" size={14} /> {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Re-parent one or more devices. With several devices the user picks which ones to move. */
export function MoveDevicesModal({ devices, from, onClose, onMoved }: { devices: Device[]; from?: Entity; onClose: () => void; onMoved: (count: number, dest: Entity) => void }) {
  const { s, engine } = useIotReady();
  const single = devices.length === 1;
  const [target, setTarget] = useState("");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(devices.map((d) => d.id)));
  const [error, setError] = useState<string | null>(null);
  const fromDepth = from ? entityPath(s.entities, from.id).length : 0;

  const togglePick = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const save = () => {
    const dest = s.entities.find((e) => e.id === target);
    if (!dest) return setError("Choose the new hierarchy position.");
    const chosen = devices.filter((d) => picked.has(d.id));
    if (chosen.length === 0) return setError("Select at least one device to move.");
    const moves = chosen.filter((d) => s.devices.find((x) => x.id === d.id)?.entityId !== dest.id);
    if (moves.length === 0) return setError(single ? `${devices[0].name} is already at ${dest.name}. Choose a different position.` : `The selected devices are already at ${dest.name}.`);
    let moved = 0;
    for (const d of moves) {
      const err = engine.moveDevice(d.id, dest.id);
      if (err) return setError(moved ? `Moved ${moved} of ${moves.length}. ${err}` : err);
      moved++;
    }
    onMoved(moved, dest);
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={single ? `Move ${devices[0].name}` : from ? `Move devices from ${from.name}` : "Move devices"}
      subtitle={single ? "Choose where the device sits in the hierarchy. Rules, alerts and history stay with the device." : "Choose where the devices sit in the hierarchy. Rules, alerts and history stay with each device."}
      width={single ? 520 : 600}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            <Icon name="tree" size={14} /> {single ? "Move device" : `Move ${plural(picked.size, "device")}`}
          </button>
        </>
      }
    >
      <div className="stack-4">
        <Field label="Move to">
          <EntitySelect value={target} onChange={setTarget} label="Move to" placeholder="Choose a position…" required />
        </Field>
        {single ? (
          <p className="t-meta">
            Currently at <strong style={{ color: "var(--ink)" }}>{pathLabel(s.entities, devices[0].entityId)}</strong>
          </p>
        ) : (
          <fieldset className="dev-pick">
            <legend className="visually-hidden">Devices to move</legend>
            <div className="spread wrap" style={{ gap: 4 }}>
              <span className="kicker" aria-hidden>
                Devices to move · {picked.size} of {devices.length}
              </span>
              <span className="row" style={{ gap: 2 }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set(devices.map((d) => d.id)))} disabled={picked.size === devices.length}>
                  Select all
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())} disabled={picked.size === 0}>
                  Clear
                </button>
              </span>
            </div>
            <ul className="dev-pick-list">
              {devices.map((d) => {
                // Only show where a device sits below the source entity; its full path is in the dialog title.
                const below = entityPath(s.entities, d.entityId).slice(fromDepth);
                return (
                  <li key={d.id}>
                    <label className="dev-pick-row">
                      <input type="checkbox" checked={picked.has(d.id)} onChange={() => togglePick(d.id)} />
                      <span className="grow">
                        <strong>{d.name}</strong> <span className="t-meta mono">{d.id}</span>
                        {below.length > 0 && <span className="t-meta dev-pick-path">{below.map((e) => e.name).join(" › ")}</span>}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {error && (
          <p className="form-error" role="alert">
            <Icon name="warn" size={14} /> {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** Confirm, then remove a device from the registry. */
export function DeleteDeviceModal({ device, onClose, onDeleted }: { device: Device; onClose: () => void; onDeleted: (device: Device) => void }) {
  const { s, engine } = useIotReady();
  const sim = runningSimFor(s, device.id);
  const openAlerts = s.alerts.filter((a) => a.deviceId === device.id && isOpen(a)).length;
  const type = typeOf(s, device.typeId);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Delete ${device.name}?`}
      subtitle={`${device.id}${type ? ` · ${type.name}` : ""} · ${pathLabel(s.entities, device.entityId)}`}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            style={{ background: "var(--critical)" }}
            onClick={() => {
              engine.deleteDevice(device.id);
              onDeleted(device);
            }}
          >
            <Icon name="trash" size={14} /> Delete device
          </button>
        </>
      }
    >
      <div className="stack-3">
        <p className="t-body">
          The device leaves the registry, the hierarchy and the fleet map{sim ? ", and its running simulation stops" : ""}.{" "}
          {openAlerts === 0
            ? "Alerts it raised stay in the alert history."
            : openAlerts === 1
              ? "Its open alert is closed automatically and kept in the alert history."
              : `Its ${openAlerts} open alerts are closed automatically and kept in the alert history.`}
        </p>
        <p className="t-meta">Changes are stored in this browser only. Reset demo restores the sample fleet.</p>
      </div>
    </Modal>
  );
}

/* ====================================================================
   Hierarchy
   ==================================================================== */

const HCOL: Record<Health, string> = { healthy: "#1f7a4d", warning: "#d08a1e", critical: "#b42318", offline: "#9aa8b0" };
const HRANK: Record<Health, number> = { critical: 3, offline: 2, warning: 1, healthy: 0 };
const LIST_LIMIT = 12;

type EntityEdit = { mode: "add" | "rename"; parentId: string | null; id?: string; name: string; level: string };

const startEntity = (entities: Entity[], initial: string | null) =>
  initial && entities.some((e) => e.id === initial) ? initial : entities.some((e) => e.id === "IN") ? "IN" : (entities[0]?.id ?? "");

/** Netherlands starts collapsed, unless the starting entity sits inside it. */
const startCollapsed = (entities: Entity[], start: string) => {
  const open = new Set(entityPath(entities, start).slice(0, -1).map((p) => p.id));
  return new Set(["NL"].filter((id) => !open.has(id)));
};

function Hierarchy({ initial }: { initial: string | null }) {
  const { s, engine } = useIotReady();
  const health = healthMap(s);
  const [selected, setSelected] = useState<string>(() => startEntity(s.entities, initial));
  const [collapsed, setCollapsed] = useState<Set<string>>(() => startCollapsed(s.entities, startEntity(s.entities, initial)));
  const [edit, setEdit] = useState<EntityEdit | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<{ id: string; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Entity | null>(null);
  const [moving, setMoving] = useState<Device[] | null>(null);
  const [deletingDevice, setDeletingDevice] = useState<Device | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState("");
  const itemRefs = useRef(new Map<string, HTMLLIElement>());
  const statusRef = useRef<HTMLSpanElement>(null);
  const sel = s.entities.find((e) => e.id === selected) ?? s.entities[0];

  const rollup = (id: string) => {
    const devs = devicesUnder(s, id);
    const worst = devs.reduce<Health>((w, d) => (HRANK[health[d.id]] > HRANK[w] ? health[d.id] : w), "healthy");
    return { count: devs.length, worst };
  };

  /** Expand the given entities so their descendants are visible. */
  const expand = (ids: string[]) => setCollapsed((c) => (ids.some((x) => c.has(x)) ? new Set([...c].filter((x) => !ids.includes(x))) : c));
  const ancestorsOf = (id: string) =>
    entityPath(s.entities, id)
      .slice(0, -1)
      .map((p) => p.id);

  /** Select an entity, reveal it in the tree and clear messages that belonged to the previous one. */
  const select = (id: string, reveal: string[] = ancestorsOf(id)) => {
    setSelected(id);
    setBlocked(null);
    setShowAll(false);
    setNotice("");
    expand(reveal);
  };

  const toggle = (id: string) => {
    const collapsing = !collapsed.has(id);
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
    // Collapsing an ancestor of the selection moves the selection up so it stays visible.
    if (collapsing && sel && sel.id !== id && ancestorsOf(sel.id).includes(id)) select(id);
  };

  // Visible nodes in tree order drive the keyboard model (WAI-ARIA tree, selection follows focus).
  const visible: Entity[] = [];
  const walk = (pid: string | null) => {
    for (const e of childrenOf(s.entities, pid)) {
      visible.push(e);
      if (!collapsed.has(e.id)) walk(e.id);
    }
  };
  walk(null);
  const activeId = sel && visible.some((v) => v.id === sel.id) ? sel.id : visible[0]?.id;

  const go = (id: string) => {
    select(id);
    itemRefs.current.get(id)?.focus();
  };

  const onTreeKey = (ev: ReactKeyboardEvent<HTMLUListElement>) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const fromId = (ev.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')?.dataset.id ?? activeId;
    const i = visible.findIndex((v) => v.id === fromId);
    const cur = visible[i];
    if (!cur) return;
    const kids = childrenOf(s.entities, cur.id);
    const expanded = kids.length > 0 && !collapsed.has(cur.id);
    switch (ev.key) {
      case "ArrowDown":
        if (visible[i + 1]) go(visible[i + 1].id);
        break;
      case "ArrowUp":
        if (i > 0) go(visible[i - 1].id);
        break;
      case "Home":
        go(visible[0].id);
        break;
      case "End":
        go(visible[visible.length - 1].id);
        break;
      case "ArrowRight":
        if (kids.length && !expanded) toggle(cur.id);
        else if (expanded) go(kids[0].id);
        break;
      case "ArrowLeft":
        if (expanded) toggle(cur.id);
        else if (cur.parentId) go(cur.parentId);
        break;
      case "Enter":
      case " ":
        go(cur.id);
        break;
      default: {
        // Type-ahead: jump to the next visible entity starting with the typed character.
        if (ev.key.length !== 1 || !/\S/.test(ev.key)) return;
        const ch = ev.key.toLowerCase();
        const hit = [...visible.slice(i + 1), ...visible.slice(0, i + 1)].find((v) => v.name.toLowerCase().startsWith(ch));
        if (hit) go(hit.id);
      }
    }
    ev.preventDefault();
  };

  const renderNode = (e: Entity, depth: number): React.ReactNode => {
    const kids = childrenOf(s.entities, e.id);
    const r = rollup(e.id);
    const open = kids.length > 0 && !collapsed.has(e.id);
    const isSel = sel?.id === e.id;
    return (
      <li
        key={e.id}
        role="treeitem"
        data-id={e.id}
        ref={(n) => {
          if (n) itemRefs.current.set(e.id, n);
          else itemRefs.current.delete(e.id);
        }}
        tabIndex={e.id === activeId ? 0 : -1}
        aria-label={`${e.name}, ${e.level}, ${plural(r.count, "device")}`}
        aria-level={depth + 1}
        aria-expanded={kids.length ? open : undefined}
        aria-selected={isSel}
      >
        <div className="hier-row" style={{ paddingLeft: 4 + depth * 18 }} onClick={() => go(e.id)}>
          <span
            className="hier-toggle"
            data-leaf={kids.length === 0}
            aria-hidden
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={(ev) => {
              if (!kids.length) return;
              ev.stopPropagation();
              toggle(e.id);
            }}
          >
            {kids.length > 0 && (
              <span className="hier-chev" data-open={open}>
                <Icon name="chevron" size={12} />
              </span>
            )}
          </span>
          <span className="hier-dot" style={{ background: r.count ? HCOL[r.worst] : "#d7e1e5" }} aria-hidden />
          <span className="hier-name" style={{ fontWeight: depth === 0 ? 600 : 500 }} title={e.name}>
            {e.name}
          </span>
          <span className="t-meta hier-level">{e.level}</span>
          <span className="badge badge-neutral hier-count">{r.count}</span>
        </div>
        {open && (
          <ul role="group" className="hier-list">
            {kids.map((k) => renderNode(k, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  const path = sel ? entityPath(s.entities, sel.id) : [];
  const allDevices = sel ? devicesUnder(s, sel.id) : [];
  const shownDevices = showAll ? allDevices : allDevices.slice(0, LIST_LIMIT);
  const kids = sel ? childrenOf(s.entities, sel.id) : [];
  const depth = path.length;

  const openEdit = (e: EntityEdit) => {
    setBlocked(null);
    setEditError(null);
    setEdit(e);
  };
  const closeEdit = () => {
    setEdit(null);
    setEditError(null);
  };

  const saveEdit = () => {
    if (!edit) return;
    if (!edit.name.trim()) return setEditError("Enter a name.");
    if (edit.mode === "add") {
      const id = engine.addEntity(edit.parentId, edit.name, edit.level);
      // The new node is not in this render's state yet, so reveal its parent chain directly.
      select(id, edit.parentId ? entityPath(s.entities, edit.parentId).map((p) => p.id) : []);
      setNotice(`Added ${edit.name.trim()}.`);
    } else if (edit.id) engine.renameEntity(edit.id, edit.name, edit.level);
    closeEdit();
  };

  const requestDelete = () => {
    if (!sel) return;
    if (kids.length) return setBlocked({ id: sel.id, message: `${sel.name} still has ${plural(kids.length, "child entity", "child entities")}. Delete those first.` });
    if (allDevices.length) return setBlocked({ id: sel.id, message: `${sel.name} still holds ${plural(allDevices.length, "device")}. Move or delete ${allDevices.length === 1 ? "it" : "them"} first.` });
    setBlocked(null);
    setConfirmDelete(sel);
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    const err = engine.deleteEntity(target.id);
    if (err) return setBlocked({ id: target.id, message: err });
    const next = target.parentId ?? s.entities.find((e) => e.parentId === null && e.id !== target.id)?.id ?? "";
    select(next);
    setNotice(`Deleted ${target.name}.`);
  };

  return (
    <div className="hier">
      <div className="hier-pane">
        <div className="spread" style={{ padding: "4px 6px 10px" }}>
          <span className="kicker" id="hier-label">
            Hierarchy
          </span>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn btn-sm btn-ghost" onClick={() => setCollapsed(new Set())}>
              Expand all
            </button>
            <button className="btn btn-sm" onClick={() => openEdit({ mode: "add", parentId: null, name: "", level: "Country" })}>
              <Icon name="plus" size={13} /> Root
            </button>
          </div>
        </div>
        <ul role="tree" aria-label="Entity hierarchy" className="hier-list" onKeyDown={onTreeKey}>
          {childrenOf(s.entities, null).map((e) => renderNode(e, 0))}
        </ul>
        <p className="t-meta hier-help">Arrow keys move through the tree; Right and Left expand and collapse.</p>
      </div>
      {sel ? (
        <div className="hier-detail stack-4">
          <div className="spread wrap">
            <div className="col" style={{ gap: 4, minWidth: 0 }}>
              <nav aria-label="Entity path" className="t-meta row wrap" style={{ gap: 4 }}>
                {path.map((p, i) => (
                  <span key={p.id} className="row hier-crumb-item">
                    {i > 0 && <Icon name="chevron" size={10} />}
                    <button className="btn btn-ghost btn-sm hier-crumb" onClick={() => select(p.id)} aria-current={i === path.length - 1 ? "location" : undefined} title={p.name}>
                      <span className="hier-crumb-text">{p.name}</span>
                    </button>
                  </span>
                ))}
              </nav>
              <h3 className="t-panel">{sel.name}</h3>
              <span className="t-meta">
                {sel.level} · level {depth} · <span className="mono">{sel.id}</span>
                {sel.geo ? ` · ${sel.geo.lat.toFixed(3)}, ${sel.geo.lng.toFixed(3)}` : ""}
              </span>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <button className="btn btn-sm" onClick={() => openEdit({ mode: "add", parentId: sel.id, name: "", level: depth >= 3 ? "Unit" : depth === 2 ? "Site" : "Region" })}>
                <Icon name="plus" size={13} /> Add child
              </button>
              <button className="btn btn-sm" onClick={() => openEdit({ mode: "rename", parentId: sel.parentId, id: sel.id, name: sel.name, level: sel.level })}>
                <Icon name="edit" size={13} /> Rename
              </button>
              <button className="btn btn-sm" onClick={requestDelete}>
                <Icon name="trash" size={13} /> Delete
              </button>
              {sel.geo && (
                <Link className="btn btn-sm" href={`/dashboard?entity=${sel.id}`}>
                  <Icon name="globe" size={13} /> Map
                </Link>
              )}
            </div>
          </div>
          {blocked && blocked.id === sel.id && (
            <p className="form-error" role="alert">
              <Icon name="warn" size={14} /> {blocked.message}
            </p>
          )}
          <Notice text={notice} statusRef={statusRef} onDismiss={() => setNotice("")} />
          <div className="grid-3">
            <div className="panel panel-pad">
              <div className="t-meta">Child entities</div>
              <div style={{ fontSize: 22, fontWeight: 640 }}>{kids.length}</div>
            </div>
            <div className="panel panel-pad">
              <div className="t-meta">Devices (all levels)</div>
              <div style={{ fontSize: 22, fontWeight: 640 }}>{allDevices.length}</div>
            </div>
            <div className="panel panel-pad">
              <div className="t-meta">Online</div>
              <div style={{ fontSize: 22, fontWeight: 640 }}>{allDevices.filter((d) => d.connectivity === "online").length}</div>
            </div>
          </div>
          <div>
            <div className="spread wrap" style={{ gap: 8 }}>
              <span className="kicker">Devices under {sel.name}</span>
              {allDevices.length > 0 && (
                <button className="btn btn-sm" onClick={() => setMoving(allDevices)}>
                  <Icon name="tree" size={13} /> Move devices…
                </button>
              )}
            </div>
            {allDevices.length === 0 ? (
              <p className="t-meta" style={{ marginTop: 8 }}>
                No devices yet. Register one from the Device registry and place it here.
              </p>
            ) : (
              <ul style={{ listStyle: "none", margin: "8px 0 0", padding: 0 }} className="stack-2">
                {shownDevices.map((d) => (
                  <li key={d.id} className="dev-item">
                    <Link href={`/devices/${encodeURIComponent(d.id)}`} className="row dev-item-main">
                      <DeviceIcon kind={typeOf(s, d.typeId)?.icon ?? "generic"} size={24} />
                      <strong>{d.name}</strong>
                      <span className="t-meta mono">{d.id}</span>
                    </Link>
                    <span className="row wrap dev-item-meta">
                      {d.entityId === sel.id ? null : (
                        <span className="t-meta">
                          {entityPath(s.entities, d.entityId)
                            .slice(depth)
                            .map((x) => x.name)
                            .join(" › ")}
                        </span>
                      )}
                      <HealthBadge health={health[d.id]} />
                      <DeviceActions device={d} onMove={() => setMoving([d])} onDelete={() => setDeletingDevice(d)} />
                    </span>
                  </li>
                ))}
                {allDevices.length > LIST_LIMIT && (
                  <li>
                    <button className="btn btn-ghost btn-sm" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
                      {showAll ? "Show fewer" : `Show all ${allDevices.length} devices`}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="hier-detail">
          <EmptyState icon="tree" title="No entities yet" body="Add a root entity, such as a country, to start the hierarchy." />
        </div>
      )}
      <Modal
        open={!!edit}
        onClose={closeEdit}
        title={edit?.mode === "add" ? (edit.parentId ? `Add under ${s.entities.find((e) => e.id === edit.parentId)?.name}` : "Add root entity") : "Rename entity"}
        subtitle="Levels are labels you choose — the hierarchy has no fixed depth."
        footer={
          <>
            <button className="btn" onClick={closeEdit}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveEdit}>
              {edit?.mode === "add" ? "Add entity" : "Save"}
            </button>
          </>
        }
      >
        {edit && (
          <div className="form-grid">
            <Field label="Name">
              <input
                type="text"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                onKeyDown={(e) => {
                  // Without preventDefault the same Enter press would activate the opener button
                  // that the closing modal hands focus back to, reopening the dialog.
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    saveEdit();
                  }
                }}
                placeholder="e.g. Pune Plant"
              />
            </Field>
            <Field label="Level label">
              <input type="text" value={edit.level} onChange={(e) => setEdit({ ...edit, level: e.target.value })} list="levels" />
            </Field>
            <datalist id="levels">
              {["Country", "State", "Region", "Site", "Plant", "Unit", "Line", "Array", "Zone"].map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
            {editError && (
              <p className="form-error full" role="alert">
                <Icon name="warn" size={14} /> {editError}
              </p>
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title={`Delete ${confirmDelete?.name ?? "entity"}?`}
        subtitle={confirmDelete ? `${confirmDelete.level} · ${pathLabel(s.entities, confirmDelete.id)}` : undefined}
        footer={
          <>
            <button className="btn" onClick={() => setConfirmDelete(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" style={{ background: "var(--critical)" }} onClick={doDelete}>
              <Icon name="trash" size={14} /> Delete entity
            </button>
          </>
        }
      >
        <div className="stack-3">
          <p className="t-body">It has no child entities and no devices, so nothing else changes. Dashboards and filters stop listing it.</p>
          <p className="t-meta">Changes are stored in this browser only. Reset demo restores the sample hierarchy.</p>
        </div>
      </Modal>
      {moving && (
        <MoveDevicesModal
          devices={moving}
          from={moving.length > 1 ? sel : undefined}
          onClose={() => setMoving(null)}
          onMoved={(n, dest) => {
            setMoving(null);
            setBlocked(null);
            setNotice(`Moved ${n === 1 ? moving[0].name : plural(n, "device")} to ${dest.name}.`);
          }}
        />
      )}
      {deletingDevice && (
        <DeleteDeviceModal
          device={deletingDevice}
          onClose={() => setDeletingDevice(null)}
          onDeleted={(d) => {
            setDeletingDevice(null);
            setBlocked(null);
            setNotice(`Deleted ${d.name} (${d.id}).`);
            statusRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/* ====================================================================
   Device types
   ==================================================================== */

const NUM_FIELDS = [
  { k: "min", label: "Min" },
  { k: "max", label: "Max" },
  { k: "simBase", label: "Normal" },
  { k: "simNoise", label: "Noise" },
  { k: "decimals", label: "Decimals" },
] as const;
type NumKey = (typeof NUM_FIELDS)[number]["k"];

/** Editor row: numbers are kept as typed text so a field can be empty or hold a lone "-" while editing. */
type DraftAttr = Omit<AttributeDef, NumKey | "dataType"> & Record<NumKey, string> & { uid: number };
type TypeDraft = { id?: string; name: string; icon: DeviceType["icon"]; description: string; attributes: DraftAttr[] };

let attrUid = 0;
const blankAttr = (): DraftAttr => ({ uid: ++attrUid, key: "", name: "", unit: "", min: "0", max: "100", simBase: "50", simNoise: "1", decimals: "1" });
const toDraftAttr = (a: AttributeDef): DraftAttr => ({
  uid: ++attrUid,
  key: a.key,
  name: a.name,
  unit: a.unit,
  min: String(a.min),
  max: String(a.max),
  simBase: String(a.simBase),
  simNoise: String(a.simNoise),
  decimals: String(a.decimals),
});
const keyFromName = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");

function Types() {
  const { s, engine } = useIotReady();
  const [edit, setEdit] = useState<TypeDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // A long attribute table can push the message below the fold; bring it into view.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [error]);

  const open = (draft: TypeDraft) => {
    setError(null);
    setEdit(draft);
  };
  const close = () => {
    setEdit(null);
    setError(null);
  };

  const save = () => {
    if (!edit) return;
    const name = edit.name.trim();
    if (!name) return setError("Name the device type.");
    if (s.types.some((t) => t.id !== edit.id && t.name.trim().toLowerCase() === name.toLowerCase())) return setError(`A device type called ${name} already exists.`);
    if (edit.attributes.length === 0) return setError("Add at least one attribute.");
    const keys = new Set<string>();
    const attributes: AttributeDef[] = [];
    for (const [i, a] of edit.attributes.entries()) {
      const label = a.name.trim();
      if (!label) return setError(`Attribute ${i + 1} needs a name.`);
      const key = a.key || keyFromName(label);
      if (!key) return setError(`${label}: use at least one letter or digit in the name.`);
      if (keys.has(key)) return setError(`Attribute key "${key}" is used twice.`);
      keys.add(key);
      const n = {} as Record<NumKey, number>;
      for (const { k, label: field } of NUM_FIELDS) {
        const raw = a[k].trim();
        const v = Number(raw);
        if (raw === "" || !Number.isFinite(v)) return setError(`${label}: ${field.toLowerCase()} must be a number.`);
        n[k] = v;
      }
      if (!Number.isInteger(n.decimals) || n.decimals < 0 || n.decimals > MAX_DECIMALS) return setError(`${label}: decimals must be a whole number from 0 to ${MAX_DECIMALS}.`);
      if (!(n.max > n.min)) return setError(`${label}: max must be above min.`);
      if (n.simNoise < 0) return setError(`${label}: noise cannot be negative.`);
      attributes.push({
        key,
        name: label,
        unit: a.unit.trim(),
        dataType: n.decimals === 0 ? "integer" : "number",
        min: n.min,
        max: n.max,
        simBase: Math.min(n.max, Math.max(n.min, n.simBase)),
        simNoise: n.simNoise,
        decimals: n.decimals,
      });
    }
    const input = { name, icon: edit.icon, description: edit.description.trim(), attributes };
    if (edit.id) engine.updateDeviceType(edit.id, input);
    else engine.addDeviceType(input);
    close();
  };

  const setAttr = (uid: number, p: Partial<DraftAttr>) => edit && setEdit({ ...edit, attributes: edit.attributes.map((a) => (a.uid === uid ? { ...a, ...p } : a)) });

  const onIconKey = (ev: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!edit) return;
    const step = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    ev.preventDefault();
    const i = (ICON_KINDS.indexOf(edit.icon) + step + ICON_KINDS.length) % ICON_KINDS.length;
    setEdit({ ...edit, icon: ICON_KINDS[i] });
    ev.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[i]?.focus();
  };

  const editingType = edit?.id ? s.types.find((t) => t.id === edit.id) : undefined;

  return (
    <div style={{ padding: 16 }} className="stack-4">
      <div className="spread wrap">
        <p className="t-meta" style={{ maxWidth: "70ch" }}>
          Device types are the master for every device: attributes, units, operating ranges and simulation defaults. Adding a type needs no code change — register devices against it straight away.
        </p>
        <button className="btn btn-sm btn-primary" onClick={() => open({ name: "", icon: "generic", description: "", attributes: [blankAttr()] })}>
          <Icon name="plus" size={14} /> New device type
        </button>
      </div>
      <div className="grid-2">
        {s.types.map((t) => {
          const n = s.devices.filter((d) => d.typeId === t.id).length;
          return (
            <section key={t.id} className="panel">
              <div className="panel-head">
                <div className="row" style={{ gap: 10 }}>
                  <DeviceIcon kind={t.icon} size={38} spin={t.icon === "genset"} />
                  <div className="col">
                    <strong>{t.name}</strong>
                    <span className="t-meta">
                      {t.attributes.length} attributes · {n} device{n === 1 ? "" : "s"}
                    </span>
                  </div>
                </div>
                <button className="btn btn-sm" aria-label={`Edit ${t.name}`} onClick={() => open({ id: t.id, name: t.name, icon: t.icon, description: t.description, attributes: t.attributes.map(toDraftAttr) })}>
                  <Icon name="edit" size={13} /> Edit
                </button>
              </div>
              <p className="t-meta" style={{ padding: "10px 16px 0" }}>
                {t.description}
              </p>
              <div className="table-wrap">
                <table className="table table-compact table-static">
                  <thead>
                    <tr>
                      <th>Attribute</th>
                      <th>Key</th>
                      <th>Unit</th>
                      <th className="num-cell">Range</th>
                      <th className="num-cell">Normal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {t.attributes.map((a) => (
                      <tr key={a.key}>
                        <td>{a.name}</td>
                        <td className="mono t-meta">{a.key}</td>
                        <td>{a.unit}</td>
                        <td className="num-cell">
                          {a.min}–{a.max}
                        </td>
                        <td className="num-cell">{a.simBase}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
      <Modal
        open={!!edit}
        onClose={close}
        title={editingType ? `Edit ${editingType.name}` : "New device type"}
        subtitle="Attributes define what devices of this type report. Normal value and noise drive the simulator."
        width={860}
        footer={
          <>
            <button className="btn" onClick={close}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save}>
              Save device type
            </button>
          </>
        }
      >
        {edit && (
          <div className="stack-4">
            <div className="form-grid">
              <Field label="Name">
                <input type="text" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="e.g. Compressor" />
              </Field>
              <div className="field" style={{ display: "flex" }}>
                <span style={{ fontSize: 12, lineHeight: "16px", color: "var(--muted)", fontWeight: 500 }} id="type-icon-label">
                  Icon
                </span>
                <div className="row wrap" style={{ gap: 6 }} role="radiogroup" aria-labelledby="type-icon-label" onKeyDown={onIconKey}>
                  {ICON_KINDS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      role="radio"
                      aria-checked={edit.icon === k}
                      aria-label={k}
                      tabIndex={edit.icon === k ? 0 : -1}
                      onClick={() => setEdit({ ...edit, icon: k })}
                      className="type-icon"
                    >
                      <DeviceIcon kind={k} size={32} />
                    </button>
                  ))}
                </div>
              </div>
              <Field label="Description" full>
                <input type="text" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              </Field>
            </div>
            <div className="table-wrap">
              <table className="table table-static table-compact">
                <thead>
                  <tr>
                    <th>Attribute name</th>
                    <th>Unit</th>
                    {NUM_FIELDS.map(({ k, label }) => (
                      <th key={k}>{label}</th>
                    ))}
                    <th aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {edit.attributes.map((a, i) => {
                    const rowName = a.name.trim() || `attribute ${i + 1}`;
                    return (
                      <tr key={a.uid}>
                        <td>
                          <input type="text" value={a.name} onChange={(e) => setAttr(a.uid, { name: e.target.value })} aria-label={`Attribute ${i + 1} name`} style={{ width: 170 }} />
                        </td>
                        <td>
                          <input type="text" value={a.unit} onChange={(e) => setAttr(a.uid, { unit: e.target.value })} aria-label={`Unit for ${rowName}`} style={{ width: 64 }} />
                        </td>
                        {NUM_FIELDS.map(({ k, label }) => (
                          <td key={k}>
                            <input
                              type="number"
                              value={a[k]}
                              onChange={(e) => setAttr(a.uid, { [k]: e.target.value })}
                              aria-label={`${label} for ${rowName}`}
                              style={{ width: 76 }}
                              step={k === "decimals" ? 1 : "any"}
                              min={k === "decimals" ? 0 : undefined}
                              max={k === "decimals" ? MAX_DECIMALS : undefined}
                            />
                          </td>
                        ))}
                        <td>
                          <button className="btn btn-ghost btn-sm" aria-label={`Remove ${rowName}`} onClick={() => setEdit({ ...edit, attributes: edit.attributes.filter((x) => x.uid !== a.uid) })}>
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <button className="btn btn-sm" onClick={() => setEdit({ ...edit, attributes: [...edit.attributes, blankAttr()] })}>
              <Icon name="plus" size={13} /> Add attribute
            </button>
            {edit.id && <p className="hint">Removing an attribute keeps rules that reference it; they simply stop matching.</p>}
            {error && (
              <p ref={errorRef} className="form-error" role="alert">
                <Icon name="warn" size={14} /> {error}
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ====================================================================
   Styles scoped to this screen
   ==================================================================== */

const DEVICES_CSS = `
.hier { display: grid; grid-template-columns: minmax(250px, 360px) minmax(0, 1fr); min-height: 460px; }
.hier-pane { border-right: 1px solid var(--border); padding: 10px; min-width: 0; }
.hier-detail { padding: 18px; min-width: 0; }
.hier-list { list-style: none; margin: 0; padding: 0; }
.hier-row { display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 3px 8px 3px 4px; border-radius: 6px; cursor: pointer; }
.hier-row:hover { background: var(--hover); }
.hier [role="treeitem"][aria-selected="true"] > .hier-row { background: var(--selected); box-shadow: inset 2px 0 0 var(--action); }
.hier [role="treeitem"]:focus { outline: none; }
.hier [role="treeitem"]:focus-visible > .hier-row { outline: 2px solid var(--action); outline-offset: -2px; }
.hier-toggle { flex: none; width: 24px; height: 24px; display: inline-grid; place-items: center; border-radius: 6px; color: var(--muted); }
.hier-toggle[data-leaf="false"]:hover { background: var(--surface); color: var(--ink); }
.hier-chev { display: inline-flex; transition: transform .2s; }
.hier-chev[data-open="true"] { transform: rotate(90deg); }
.hier-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.hier-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hier-level { flex: none; }
.hier-count { flex: none; height: 18px; padding: 0 6px; }
.hier-help { padding: 10px 6px 0; }
.hier-crumb-item { gap: 4px; min-width: 0; max-width: 100%; }
.hier-crumb-item > svg { flex: none; }
.hier-crumb { height: 22px; padding: 0 4px; min-width: 0; max-width: 100%; }
.hier-crumb-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dev-item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 12px; padding: 4px 6px 4px 10px; border: 1px solid var(--border); border-radius: 8px; }
.dev-item-main { gap: 8px; color: var(--ink); min-width: 0; }
.dev-item-meta { gap: 8px; margin-left: auto; justify-content: flex-end; }
.dev-actions { display: inline-flex; gap: 2px; justify-content: flex-end; }
.dev-actions .btn { padding: 0 7px; }
.dev-notice { display: flex; align-items: center; gap: 8px; padding: 6px 10px 6px 14px; font-size: 13px; color: var(--ok); background: var(--ok-soft); border-bottom: 1px solid var(--border); }
.hier-detail .dev-notice { border: 1px solid #c4e2d1; border-radius: 8px; }
.dev-notice[data-on="false"] { padding: 0; border: 0; background: none; }
.dev-notice [role="status"]:focus { outline: none; }
.dev-pick { border: 0; margin-inline: 0; padding: 0; min-width: 0; }
.dev-pick-list { list-style: none; margin: 6px 0 0; padding: 0; max-height: 280px; overflow: auto; border: 1px solid var(--border); border-radius: 8px; }
.dev-pick-list li + li { border-top: 1px solid var(--border); }
.dev-pick-row { display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px; cursor: pointer; }
.dev-pick-row input { margin-top: 3px; width: 16px; height: 16px; flex: none; }
.dev-pick-path { display: block; }
.type-icon { border: 0; padding: 0; background: none; cursor: pointer; border-radius: 10px; outline: 2px solid transparent; outline-offset: 2px; }
.type-icon[aria-checked="true"] { outline-color: var(--action); }
@media (max-width: 820px) {
  .hier { grid-template-columns: minmax(0, 1fr); }
  .hier-pane { border-right: 0; border-bottom: 1px solid var(--border); }
}
@media (max-width: 720px) {
  .hier-toggle { width: 32px; height: 32px; }
  .hier-crumb { height: 32px; }
  .dev-item-main { min-height: 32px; }
  .dev-actions .btn { min-width: 32px; justify-content: center; }
  .hier-help { display: none; }
}
`;
