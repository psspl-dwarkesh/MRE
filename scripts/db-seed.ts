// Asset Performance — Postgres (Supabase) seed.
//
// Builds the demo fleet + case domain from the same TypeScript fixtures the app
// runs from, then writes them into Postgres. Safe to re-run: it recreates the
// schema (drop + create) and upserts every row. Sample data only.
//
// Run:
//   npm run db:seed
// with DATABASE_URL set (read from the environment or from .env.local).
//
// The connection is a Supabase transaction pooler URI; DDL is executed one
// statement at a time and all inserts use ON CONFLICT DO UPDATE.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

import {
  SEED_ENTITIES,
  SEED_TYPES,
  buildDevices,
  buildRules,
  buildAlerts,
} from "../src/lib/iot/seed.ts";
import { seedData } from "../src/lib/domain/fixtures.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

// Match db-check's fixed clock so seeded relative times are deterministic.
const NOW = Date.UTC(2026, 11, 2, 9, 0, 0);

/** epoch ms -> ISO for a timestamptz param (undefined/null -> null). */
const ts = (ms: number | null | undefined): string | null =>
  ms == null ? null : new Date(ms).toISOString();

/** JSON value for a jsonb param (serialize ourselves so arrays stay JSON). */
const j = (v: unknown): string | null => (v == null ? null : JSON.stringify(v));

function resolveDatabaseUrl(): string {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim()) {
    return process.env.DATABASE_URL.trim();
  }
  // Fall back to parsing .env.local (gitignored) so a bare `npm run db:seed` works.
  try {
    const envPath = join(HERE, "..", ".env.local");
    const text = readFileSync(envPath, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*DATABASE_URL\s*=\s*(.*)\s*$/);
      if (m) {
        let v = m[1].trim();
        if (
          (v.startsWith('"') && v.endsWith('"')) ||
          (v.startsWith("'") && v.endsWith("'"))
        ) {
          v = v.slice(1, -1);
        }
        if (v) return v;
      }
    }
  } catch {
    /* no .env.local */
  }
  throw new Error(
    "DATABASE_URL is not set. Put it in .env.local or pass it inline, e.g.\n" +
      '  DATABASE_URL="postgresql://..." npm run db:seed',
  );
}

async function runSchema(client: pg.Client) {
  const sql = readFileSync(join(HERE, "db-schema.sql"), "utf8");
  // Strip line comments, then split on ';' — the pooler handles DDL best one
  // statement at a time (simple query, no parameters).
  const stripped = sql
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n");
  const statements = stripped
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const stmt of statements) {
    await client.query(stmt);
  }
  return statements.length;
}

/** Build an upsert and run it. `cols` are column names; `conflict` the PK cols. */
async function upsert(
  client: pg.Client,
  table: string,
  cols: string[],
  conflict: string[],
  rows: unknown[][],
) {
  if (rows.length === 0) return 0;
  const updates = cols
    .filter((c) => !conflict.includes(c))
    .map((c) => `${c} = EXCLUDED.${c}`);
  const setClause = updates.length
    ? `DO UPDATE SET ${updates.join(", ")}`
    : "DO NOTHING";
  const placeholders = (i: number) =>
    `(${cols.map((_, k) => `$${i * cols.length + k + 1}`).join(", ")})`;
  const values: unknown[] = [];
  const tuples: string[] = [];
  rows.forEach((r, i) => {
    tuples.push(placeholders(i));
    values.push(...r);
  });
  const text =
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES ${tuples.join(", ")} ` +
    `ON CONFLICT (${conflict.join(", ")}) ${setClause}`;
  await client.query(text, values);
  return rows.length;
}

async function main() {
  const connectionString = resolveDatabaseUrl();
  const client = new pg.Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();

  // ---- Build data from fixtures (robust to whatever the modules return) ----
  const entities = SEED_ENTITIES;
  const types = SEED_TYPES;
  const devices = buildDevices(entities, NOW);
  const rules = buildRules(NOW);
  const alerts = buildAlerts(devices, NOW);
  const dom = seedData();

  const counts: Record<string, number> = {};

  try {
    const stmtCount = await runSchema(client);
    console.log(`Schema applied (${stmtCount} statements).`);

    // ---------------- IoT ----------------

    // Entities in topological order (parent before child) so the self-FK holds.
    const inserted = new Set<string>();
    const ordered: typeof entities = [];
    let guard = 0;
    while (ordered.length < entities.length && guard++ < entities.length + 5) {
      for (const e of entities) {
        if (inserted.has(e.id)) continue;
        if (e.parentId == null || inserted.has(e.parentId)) {
          ordered.push(e);
          inserted.add(e.id);
        }
      }
    }
    counts.entities = await upsert(
      client,
      "entities",
      ["id", "name", "parent_id", "level", "geo_lat", "geo_lng"],
      ["id"],
      ordered.map((e) => [
        e.id,
        e.name,
        e.parentId,
        e.level,
        e.geo?.lat ?? null,
        e.geo?.lng ?? null,
      ]),
    );

    counts.device_types = await upsert(
      client,
      "device_types",
      ["id", "name", "icon", "description"],
      ["id"],
      types.map((t) => [t.id, t.name, t.icon, t.description]),
    );

    const attrRows: unknown[][] = [];
    for (const t of types) {
      t.attributes.forEach((a, i) =>
        attrRows.push([
          t.id,
          a.key,
          a.name,
          a.dataType,
          a.unit,
          a.min,
          a.max,
          a.simBase,
          a.simNoise,
          a.decimals,
          i,
        ]),
      );
    }
    counts.device_type_attributes = await upsert(
      client,
      "device_type_attributes",
      ["device_type_id", "key", "name", "data_type", "unit", "min", "max", "sim_base", "sim_noise", "decimals", "ord"],
      ["device_type_id", "key"],
      attrRows,
    );

    counts.devices = await upsert(
      client,
      "devices",
      ["id", "name", "type_id", "entity_id", "connectivity", "last_seen", "meta", "geo_lat", "geo_lng", "condition", "condition_since"],
      ["id"],
      devices.map((d) => [
        d.id,
        d.name,
        d.typeId,
        d.entityId,
        d.connectivity,
        ts(d.lastSeen),
        j(d.meta),
        d.geo.lat,
        d.geo.lng,
        d.condition,
        ts(d.conditionSince),
      ]),
    );

    counts.rules = await upsert(
      client,
      "rules",
      ["id", "name", "enabled", "device_type_id", "device_id", "attr", "op", "value", "value2", "window_sec", "severity", "action", "created_at"],
      ["id"],
      rules.map((r) => [
        r.id,
        r.name,
        r.enabled,
        r.deviceTypeId,
        r.deviceId,
        r.attr,
        r.op,
        r.value,
        r.value2 ?? null,
        r.windowSec ?? null,
        r.severity,
        r.action,
        ts(r.createdAt),
      ]),
    );

    counts.alerts = await upsert(
      client,
      "alerts",
      ["id", "rule_id", "rule_name", "device_id", "entity_id", "attr", "severity", "value", "threshold", "message", "t", "last_t", "occurrences", "status", "ack_by", "ack_at", "resolved_by", "resolved_at", "note"],
      ["id"],
      alerts.map((a) => [
        a.id,
        a.ruleId,
        a.ruleName,
        a.deviceId,
        a.entityId,
        a.attr,
        a.severity,
        a.value,
        a.threshold,
        a.message,
        ts(a.t),
        ts(a.lastT),
        a.occurrences,
        a.status,
        a.ackBy ?? null,
        ts(a.ackAt),
        a.resolvedBy ?? null,
        ts(a.resolvedAt),
        a.note ?? null,
      ]),
    );

    // ---------------- Case domain ----------------

    counts.sites = await upsert(
      client,
      "sites",
      ["id", "name", "kind", "timezone", "timezone_label"],
      ["id"],
      dom.sites.map((s) => [s.id, s.name, s.kind, s.timezone, s.timezoneLabel]),
    );

    counts.assets = await upsert(
      client,
      "assets",
      ["id", "site_id", "name", "type", "model"],
      ["id"],
      dom.assets.map((a) => [a.id, a.siteId, a.name, a.type, a.model]),
    );

    counts.sources = await upsert(
      client,
      "sources",
      ["id", "name", "kind", "site_id", "format", "method", "cadence_minutes", "health", "health_note", "last_received_at", "importable"],
      ["id"],
      dom.sources.map((s) => [
        s.id,
        s.name,
        s.kind,
        s.siteId,
        s.format,
        s.method,
        s.cadenceMinutes,
        s.health,
        s.healthNote,
        s.lastReceivedAt,
        s.importable,
      ]),
    );

    counts.investigations = await upsert(
      client,
      "investigations",
      ["id", "asset_id", "title", "category", "priority", "opened_at", "window_start", "window_end", "finding", "signal", "estimated_impact_eur", "impact_basis", "next_action", "initial"],
      ["id"],
      dom.investigations.map((v) => [
        v.id,
        v.assetId,
        v.title,
        v.category,
        v.priority,
        v.openedAt,
        v.windowStart,
        v.windowEnd,
        v.finding,
        j(v.signal),
        v.estimatedImpactEur,
        v.impactBasis,
        v.nextAction,
        j(v.initial),
      ]),
    );

    const baselineRows = Object.entries(dom.baselines).map(([invId, b]) => [
      invId,
      b.revision,
      b.description,
      b.unit,
      b.intervalMinutes,
      j(b.intervals),
    ]);
    counts.baselines = await upsert(
      client,
      "baselines",
      ["investigation_id", "revision", "description", "unit", "interval_minutes", "intervals"],
      ["investigation_id"],
      baselineRows,
    );

    const seriesRows = Object.entries(dom.series).map(([invId, pts]) => [
      invId,
      j(pts),
    ]);
    counts.series = await upsert(
      client,
      "series",
      ["investigation_id", "points"],
      ["investigation_id"],
      seriesRows,
    );

    counts.mappings = await upsert(
      client,
      "mappings",
      ["source_id", "original_asset_key", "site_id", "status", "asset_id", "candidate_asset_id", "decided_by", "decided_at", "note"],
      ["source_id", "original_asset_key"],
      dom.mappings.map((m) => [
        m.sourceId,
        m.originalAssetKey,
        m.siteId,
        m.status,
        m.assetId,
        m.candidateAssetId,
        m.decidedBy,
        m.decidedAt,
        m.note,
      ]),
    );

    const rawRowRows: unknown[][] = [];
    for (const [sourceId, rows] of Object.entries(dom.rawRows)) {
      for (const r of rows) {
        rawRowRows.push([
          sourceId,
          r.sourceRecordId,
          r.originalAssetKey,
          r.observedAt,
          r.receivedAt,
          r.metric,
          r.unit,
          r.value,
          j(r.payload ?? null),
        ]);
      }
    }
    counts.raw_rows = await upsert(
      client,
      "raw_rows",
      ["source_id", "source_record_id", "original_asset_key", "observed_at", "received_at", "metric", "unit", "value", "payload"],
      ["source_id", "source_record_id"],
      rawRowRows,
    );

    const evidenceRows: unknown[][] = [];
    for (const [invId, refs] of Object.entries(dom.evidence)) {
      for (const e of refs) {
        evidenceRows.push([
          invId,
          e.id,
          e.label,
          e.sourceId,
          e.sourceRecordId,
          e.observedAt,
          e.kind,
          e.detail,
        ]);
      }
    }
    counts.evidence = await upsert(
      client,
      "evidence",
      ["investigation_id", "id", "label", "source_id", "source_record_id", "observed_at", "kind", "detail"],
      ["investigation_id", "id"],
      evidenceRows,
    );

    // ---- Verify by re-reading counts from the live DB ----
    console.log("\nLive row counts (SELECT count(*) from the database):");
    const tables = [
      "entities",
      "device_types",
      "device_type_attributes",
      "devices",
      "rules",
      "alerts",
      "sites",
      "assets",
      "sources",
      "investigations",
      "baselines",
      "series",
      "mappings",
      "raw_rows",
      "evidence",
    ];
    for (const t of tables) {
      const res = await client.query(`SELECT count(*)::int AS n FROM ${t}`);
      const live = res.rows[0].n as number;
      const built = counts[t] ?? 0;
      const mark = live === built ? "ok" : "MISMATCH";
      console.log(
        `  ${t.padEnd(24)} ${String(live).padStart(4)}  (inserted ${built}) [${mark}]`,
      );
    }
    console.log("\nSeed complete.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exitCode = 1;
});
