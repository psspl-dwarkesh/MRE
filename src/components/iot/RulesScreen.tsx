"use client";

// SOW screen 04 — Rule engine: configure, enable and audit threshold rules.

import Link from "next/link";
import { useMemo, useState } from "react";
import type { AttributeDef, Rule, RuleOp, Severity } from "@/lib/iot/types";
import type { IotState, RuleLogEntry } from "@/lib/iot/state";
import { useIotReady } from "@/lib/iot/IotProvider";
import { OPS, checkCondition, ruleScope, thresholdLabel, validateRule } from "@/lib/iot/rules";
import { fmtClock, fmtVal, isOpen, relTime, typeOf } from "@/lib/iot/select";
import { downloadCsv, rulesCsv, stamp } from "@/lib/iot/export";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/ui";
import { EmptyState, Field, Honest, IdChip, Modal, Segmented, SeverityBadge, Stat, Toggle } from "./kit";
import css from "./rules.module.css";

const n = (v: number) => v.toLocaleString("en-GB");

/** First attribute definition for a key across all types (for unit / decimals). */
function attrDef(s: IotState, key: string): AttributeDef | undefined {
  for (const t of s.types) {
    const a = t.attributes.find((x) => x.key === key);
    if (a) return a;
  }
  return undefined;
}

/**
 * The attribute a history entry measured. Entries record it from the reading;
 * entries saved before that fall back to their alert, then to the rule.
 */
function loggedAttr(l: RuleLogEntry): string | undefined {
  return "attr" in l && typeof l.attr === "string" ? l.attr : undefined;
}

type RuleLike = Pick<Rule, "deviceTypeId" | "deviceId" | "attr" | "op" | "value" | "value2" | "windowSec"> & Partial<Rule>;

/** Devices in scope and those whose latest reading satisfies the condition now. */
function firingNow(s: IotState, rule: RuleLike) {
  const full = { id: "preview", name: "preview", enabled: true, severity: "info", action: "alert", createdAt: 0, ...rule } as Rule;
  const scope = ruleScope(full, s.devices, s.types);
  const check = rule.op === "sustained" ? { ...rule, op: "gt" as RuleOp } : rule;
  const hits = scope.filter((d) => {
    const v = s.latest[d.id]?.values[rule.attr];
    if (v == null || d.connectivity === "offline") return false;
    return checkCondition(check, { v, prev: null, t: 0, since: null, decimals: attrDef(s, rule.attr)?.decimals }).hit;
  });
  return { scope, hits };
}

function scopeLabel(s: IotState, r: Pick<Rule, "deviceTypeId" | "deviceId" | "attr">) {
  if (r.deviceId) {
    const d = s.devices.find((x) => x.id === r.deviceId);
    return { main: d?.name ?? r.deviceId, sub: `Single device · ${r.deviceId}` };
  }
  if (r.deviceTypeId) return { main: typeOf(s, r.deviceTypeId)?.name ?? r.deviceTypeId, sub: "All devices of this type" };
  return { main: "All devices", sub: `Every device with ${attrDef(s, r.attr)?.name.toLowerCase() ?? r.attr}` };
}

const KIND: Record<string, { label: string; cls: string }> = {
  opened: { label: "Alert opened", cls: "badge-warning" },
  repeat: { label: "Repeat", cls: "badge-neutral" },
  acknowledged: { label: "Acknowledged", cls: "badge-action" },
  resolved: { label: "Resolved", cls: "badge-ok" },
};

export function RulesScreen() {
  const { s, engine } = useIotReady();
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const [logRule, setLogRule] = useState("");

  const totals = useMemo(() => {
    let evaluated = 0;
    let triggered = 0;
    for (const r of s.rules) {
      evaluated += s.ruleStats[r.id]?.evaluated ?? 0;
      triggered += s.ruleStats[r.id]?.triggered ?? 0;
    }
    const ruleIds = new Set(s.rules.map((r) => r.id));
    const open = s.alerts.filter((a) => isOpen(a) && ruleIds.has(a.ruleId)).length;
    return { evaluated, triggered, open, enabled: s.rules.filter((r) => r.enabled).length };
  }, [s.rules, s.ruleStats, s.alerts]);

  // A filter on a rule that no longer exists (deleted, or a reset) falls back
  // to all rules, matching what the select can show.
  const activeLog = logRule && s.rules.some((r) => r.id === logRule) ? logRule : "";
  const log = useMemo(() => s.ruleLog.filter((l) => !activeLog || l.ruleId === activeLog).slice(0, 100), [s.ruleLog, activeLog]);
  const ruleById = useMemo(() => new Map(s.rules.map((r) => [r.id, r])), [s.rules]);
  const alertById = useMemo(() => new Map(s.alerts.map((a) => [a.id, a])), [s.alerts]);

  return (
    <div className={`stack-6 ${css.page}`}>
      <PageHeader
        eyebrow="04 · Rule engine"
        icon="rules"
        title="Rule engine"
        subtitle="Threshold, range, sudden-change and sustained rules evaluated on every accepted reading. Repeats of an open alert are folded into it rather than raising duplicates."
        right={
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => downloadCsv(`rules-${stamp(s.now)}.csv`, rulesCsv(s))}>
              <Icon name="download" />
              Export CSV
            </button>
            <button className="btn btn-primary" onClick={() => setEditing("new")}>
              <Icon name="plus" />
              New rule
            </button>
          </div>
        }
      />

      <div className="grid-4 reveal" data-d="1">
        <Stat label="Rules enabled" icon="rules" value={`${totals.enabled}/${s.rules.length}`} sub="Disabled rules are kept but not evaluated" />
        <Stat label="Evaluations" icon="cpu" value={n(totals.evaluated)} sub="Rule checks since seed · this browser" />
        <Stat label="Triggers" icon="bolt" value={n(totals.triggered)} sub="Condition met, incl. repeats" tone={totals.triggered ? "warning" : "neutral"} />
        <Stat label="Open alerts from rules" icon="alerts" value={totals.open} href="/alerts" sub="Active or acknowledged" tone={totals.open ? "critical" : "ok"} />
      </div>

      <section className="panel reveal" data-d="2" aria-labelledby="rules-h">
        <div className="panel-head">
          <div className="col" style={{ gap: 2 }}>
            <h2 id="rules-h" className="t-panel">
              Rules
            </h2>
            <span className="t-meta">“Firing now” checks each device&apos;s latest reading against the condition.</span>
          </div>
          <Honest>Sample rules · evaluated in this browser</Honest>
        </div>
        {s.rules.length === 0 ? (
          <EmptyState icon="rules" title="No rules yet" body="Create a rule to start evaluating incoming readings." action={<button className="btn btn-primary" onClick={() => setEditing("new")}>New rule</button>} />
        ) : (
          <div className="table-wrap">
            <table className="table table-static table-compact">
              <thead>
                <tr>
                  <th>On</th>
                  <th>Rule</th>
                  <th>Scope</th>
                  <th>Condition</th>
                  <th>Severity</th>
                  <th className="num-cell">Evaluated</th>
                  <th className="num-cell">Triggered</th>
                  <th>Last triggered</th>
                  <th>Firing now</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {s.rules.map((r) => {
                  const st = s.ruleStats[r.id];
                  const def = attrDef(s, r.attr);
                  const sc = scopeLabel(s, r);
                  const f = firingNow(s, r);
                  const on = r.enabled && f.hits.length > 0;
                  return (
                    <tr key={r.id} className={r.enabled ? undefined : css.disabled}>
                      <td>
                        <Toggle checked={r.enabled} onChange={() => engine.toggleRule(r.id)} label={`${r.enabled ? "Disable" : "Enable"} ${r.name}`} hideLabel />
                      </td>
                      <td>
                        <div className="col" style={{ gap: 2 }}>
                          <strong style={{ fontWeight: 600 }}>{r.name}</strong>
                          <span className="t-meta">
                            <IdChip>{r.id}</IdChip> · {def?.name ?? r.attr}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className={css.scope}>
                          <span>{sc.main}</span>
                          <span className="t-meta">
                            {sc.sub} · {f.scope.length} device{f.scope.length === 1 ? "" : "s"}
                          </span>
                        </div>
                      </td>
                      <td className="mono">{thresholdLabel(r, def?.unit ?? "")}</td>
                      <td>
                        <SeverityBadge severity={r.severity} />
                      </td>
                      <td className="num-cell">{n(st?.evaluated ?? 0)}</td>
                      <td className="num-cell">{n(st?.triggered ?? 0)}</td>
                      <td className="t-meta">{st?.lastTriggered ? relTime(st.lastTriggered, s.now) : "Never"}</td>
                      <td>
                        {r.op === "change" ? (
                          <span className={css.firing} title="Sudden-change rules compare consecutive readings; see the execution history.">
                            <i aria-hidden />—
                          </span>
                        ) : (
                          <span className={css.firing} data-on={on} title={f.hits.map((d) => d.id).join(", ") || "No device currently meets the condition"}>
                            <i aria-hidden />
                            {r.enabled ? `${f.hits.length} of ${f.scope.length}` : "Off"}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={css.actions}>
                          <button className="btn btn-ghost btn-sm" onClick={() => setEditing(r)} aria-label={`Edit ${r.name}`}>
                            <Icon name="edit" />
                          </button>
                          <button className="btn btn-ghost btn-sm" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}>
                            <Icon name="trash" />
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel reveal" data-d="3" aria-labelledby="log-h">
        <div className="panel-head">
          <div className="col" style={{ gap: 2 }}>
            <h2 id="log-h" className="t-panel">
              Execution history
            </h2>
            <span className="t-meta">Alert openings, repeats (logged at most once a minute per alert), acknowledgements and resolutions.</span>
          </div>
          <label className={css.logFilter}>
            <span className="t-meta">Rule</span>
            <select value={activeLog} onChange={(e) => setLogRule(e.target.value)} aria-label="Filter history by rule">
              <option value="">All rules</option>
              {s.rules.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.id} · {r.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        {log.length === 0 ? (
          <EmptyState
            icon="clock"
            title="No executions recorded"
            body={
              activeLog
                ? "This rule hasn't fired yet. Start a simulation scenario on a device to exercise it."
                : "No rule has fired yet. Start a simulation scenario on a device to exercise the rules."
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-static table-compact">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Event</th>
                  <th>Rule</th>
                  <th>Device</th>
                  <th className="num-cell">Value</th>
                  <th>Alert</th>
                </tr>
              </thead>
              <tbody>
                {log.map((l) => {
                  const rule = ruleById.get(l.ruleId);
                  const alert = alertById.get(l.alertId);
                  // Format with the attribute that was measured, not the rule's current one.
                  const key = loggedAttr(l) ?? alert?.attr ?? rule?.attr;
                  const def = key ? attrDef(s, key) : undefined;
                  const k = KIND[l.kind];
                  return (
                    <tr key={l.id}>
                      <td className="t-meta" style={{ whiteSpace: "nowrap" }}>
                        {fmtClock(l.t)}
                      </td>
                      <td>
                        <span className={`badge ${k.cls}`}>{k.label}</span>
                      </td>
                      <td>
                        {rule?.name ?? alert?.ruleName ?? l.ruleId}
                        {!rule && <span className="t-meta"> · deleted</span>}
                      </td>
                      <td>
                        <Link href={`/devices/${encodeURIComponent(l.deviceId)}`}>{l.deviceId}</Link>
                      </td>
                      <td className="num-cell">
                        {fmtVal(l.value, def?.decimals ?? 1)} <span className="t-meta">{def?.unit}</span>
                      </td>
                      <td>
                        <Link href={`/alerts?focus=${encodeURIComponent(l.alertId)}`} className="mono" style={{ fontSize: 12.5 }}>
                          {l.alertId}
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && <RuleModal key={editing === "new" ? "new" : editing.id} rule={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}

      <Modal
        open={!!deleting}
        title="Delete rule?"
        subtitle={deleting ? `${deleting.id} · ${deleting.name}` : undefined}
        onClose={() => setDeleting(null)}
        footer={
          <>
            <button className="btn" onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              style={{ background: "var(--critical)" }}
              onClick={() => {
                if (deleting) {
                  engine.deleteRule(deleting.id);
                  if (deleting.id === logRule) setLogRule("");
                }
                setDeleting(null);
              }}
            >
              <Icon name="trash" />
              Delete rule
            </button>
          </>
        }
      >
        <p className="t-body">
          The rule stops evaluating immediately. Alerts it already raised stay in the alert inbox with their history. To pause a rule instead, switch it off.
        </p>
      </Modal>
    </div>
  );
}

/* ---------------- create / edit ---------------- */

interface Draft {
  name: string;
  typeId: string;
  deviceId: string;
  attr: string;
  op: RuleOp;
  value: string;
  value2: string;
  windowSec: string;
  severity: Severity;
  enabled: boolean;
}

function RuleModal({ rule, onClose }: { rule: Rule | null; onClose: () => void }) {
  const { s, engine } = useIotReady();
  const [d, setD] = useState<Draft>(() =>
    rule
      ? {
          name: rule.name,
          typeId: rule.deviceTypeId ?? "",
          deviceId: rule.deviceId ?? "",
          attr: rule.attr,
          op: rule.op,
          value: String(rule.value),
          value2: rule.value2 != null ? String(rule.value2) : "",
          windowSec: String(rule.windowSec ?? 30),
          severity: rule.severity,
          enabled: rule.enabled,
        }
      : { name: "", typeId: "motor", deviceId: "", attr: "bearing_temp", op: "gt", value: "", value2: "", windowSec: "30", severity: "warning", enabled: true },
  );
  // After the first save attempt the draft is re-validated live, so a message
  // never outlives the problem it describes.
  const [tried, setTried] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  // Attributes available for the chosen scope.
  const attrs = useMemo(() => {
    const device = d.deviceId ? s.devices.find((x) => x.id === d.deviceId) : undefined;
    const type = typeOf(s, device?.typeId ?? d.typeId);
    if (type) return type.attributes;
    const seen = new Map<string, AttributeDef>();
    for (const t of s.types) for (const a of t.attributes) if (!seen.has(a.key)) seen.set(a.key, a);
    return [...seen.values()];
  }, [s, d.deviceId, d.typeId]);
  const attr = attrs.find((a) => a.key === d.attr);
  const attrValue = attr ? d.attr : (attrs[0]?.key ?? "");
  const def = attrs.find((a) => a.key === attrValue);
  const devicesForType = s.devices.filter((x) => !d.typeId || x.typeId === d.typeId);

  const parsed = {
    name: d.name,
    deviceTypeId: d.typeId || null,
    deviceId: d.deviceId || null,
    attr: attrValue,
    op: d.op,
    value: d.value.trim() === "" ? NaN : Number(d.value),
    value2: d.op === "range" ? (d.value2.trim() === "" ? NaN : Number(d.value2)) : undefined,
    windowSec: d.op === "sustained" ? Number(d.windowSec) : undefined,
    severity: d.severity,
    enabled: d.enabled,
  };
  const previewable = Number.isFinite(parsed.value) && (d.op !== "range" || Number.isFinite(parsed.value2)) && !!attrValue;
  const preview = previewable ? firingNow(s, parsed) : null;
  const opMeta = OPS.find((o) => o.id === d.op);
  const error = tried ? validateRule(parsed) : null;

  const save = () => {
    if (validateRule(parsed)) {
      setTried(true);
      return;
    }
    if (rule) engine.updateRule(rule.id, parsed);
    else engine.addRule(parsed);
    onClose();
  };

  return (
    <Modal
      open
      width={640}
      title={rule ? `Edit ${rule.id}` : "New rule"}
      subtitle="Rules are evaluated on every accepted reading in this preview."
      onClose={onClose}
      footer={
        <>
          {/* Next to the button that raised it, so it is visible however far the form is scrolled. */}
          {error && (
            <div className={`form-error ${css.footError}`} role="alert">
              <Icon name="warn" size={14} />
              {error}
            </div>
          )}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save}>
            <Icon name="check" />
            {rule ? "Save changes" : "Create rule"}
          </button>
        </>
      }
    >
      <form
        className="form-grid"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field label="Rule name" full>
          <input type="text" value={d.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Gearbox overheating" required />
        </Field>
        <Field label="Device type">
          <select
            value={d.typeId}
            onChange={(e) => {
              setD((x) => ({ ...x, typeId: e.target.value, deviceId: "" }));
            }}
          >
            <option value="">All device types</option>
            {s.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Device (optional)">
          <select value={d.deviceId} onChange={(e) => set("deviceId", e.target.value)}>
            <option value="">{d.typeId ? `Every ${typeOf(s, d.typeId)?.name.toLowerCase() ?? "device"}` : "Every device"}</option>
            {devicesForType.map((x) => (
              <option key={x.id} value={x.id}>
                {x.id} · {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Attribute" full>
          <select value={attrValue} onChange={(e) => set("attr", e.target.value)}>
            {attrs.map((a) => (
              <option key={a.key} value={a.key}>
                {a.name} ({a.unit}) · normal {a.simBase}, range {a.min}–{a.max}
              </option>
            ))}
          </select>
        </Field>
        <div className="field full" style={{ display: "flex" }}>
          <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>Condition</span>
          <Segmented label="Operator" small options={OPS.map((o) => ({ id: o.id, label: `${o.symbol} ${o.label}` }))} value={d.op} onChange={(v) => set("op", v)} />
          <span className={css.opHelp}>{opMeta?.help}</span>
        </div>
        <Field label={d.op === "range" ? `Low bound (${def?.unit ?? ""})` : d.op === "change" ? `Max change between readings (${def?.unit ?? ""})` : `Threshold (${def?.unit ?? ""})`}>
          <input type="number" step="any" value={d.value} onChange={(e) => set("value", e.target.value)} required />
        </Field>
        {d.op === "range" && (
          <Field label={`High bound (${def?.unit ?? ""})`}>
            <input type="number" step="any" value={d.value2} onChange={(e) => set("value2", e.target.value)} required />
          </Field>
        )}
        {d.op === "sustained" && (
          <Field label="Window (seconds)" hint="The value must stay above the threshold for this long.">
            <input type="number" min={5} step={1} value={d.windowSec} onChange={(e) => set("windowSec", e.target.value)} />
          </Field>
        )}
        <div className="field full" style={{ display: "flex" }}>
          <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 500 }}>Severity</span>
          <Segmented
            label="Severity"
            options={[
              { id: "info", label: "Info" },
              { id: "warning", label: "Warning" },
              { id: "critical", label: "Critical" },
            ]}
            value={d.severity}
            onChange={(v) => set("severity", v as Severity)}
          />
        </div>
        <div className="full">
          <Toggle checked={d.enabled} onChange={(v) => set("enabled", v)} label="Enabled — evaluate on incoming readings" />
        </div>
        <div className="full">
          {preview ? (
            <div className={css.preview} data-on={preview.hits.length > 0} aria-live="polite">
              <Icon name={preview.hits.length ? "warn" : "info"} />
              <span>
                {d.op === "change" ? (
                  <>Sudden-change rules compare consecutive readings, so they can&apos;t be previewed from a single snapshot. Scope: {preview.scope.length} device{preview.scope.length === 1 ? "" : "s"}.</>
                ) : (
                  <>
                    With current readings this would fire on <strong>{preview.hits.length}</strong> of {preview.scope.length} device{preview.scope.length === 1 ? "" : "s"}
                    {preview.hits.length > 0 && (
                      <>
                        : {preview.hits.slice(0, 5).map((x) => x.id).join(", ")}
                        {preview.hits.length > 5 ? ` and ${preview.hits.length - 5} more` : ""}
                      </>
                    )}
                    .{d.op === "sustained" && " (Assuming the condition holds for the whole window.)"}
                  </>
                )}
              </span>
            </div>
          ) : (
            <div className={css.preview}>
              <Icon name="info" />
              <span>Enter a threshold to preview which devices would fire.</span>
            </div>
          )}
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
