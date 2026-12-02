-- Asset Performance — normalized persistence schema (sample data only).
--
-- Mirrors the TypeScript fixtures the app runs from:
--   IoT platform  : src/lib/iot/{types,seed,state}.ts
--   Case domain   : src/lib/domain/{types,fixtures}.ts
--
-- Drop-and-recreate so the seed is a clean source of truth. String PKs match the
-- fixture ids (e.g. 'GEN-07', 'MTR-001'). Nested/variable-shape data is jsonb.
-- Epoch-ms fields from the IoT model are stored as timestamptz; domain ISO
-- strings carry their own offset and go straight into timestamptz.

DROP TABLE IF EXISTS alerts CASCADE;
DROP TABLE IF EXISTS rules CASCADE;
DROP TABLE IF EXISTS devices CASCADE;
DROP TABLE IF EXISTS device_type_attributes CASCADE;
DROP TABLE IF EXISTS device_types CASCADE;
DROP TABLE IF EXISTS entities CASCADE;

DROP TABLE IF EXISTS evidence CASCADE;
DROP TABLE IF EXISTS raw_rows CASCADE;
DROP TABLE IF EXISTS mappings CASCADE;
DROP TABLE IF EXISTS series CASCADE;
DROP TABLE IF EXISTS baselines CASCADE;
DROP TABLE IF EXISTS investigations CASCADE;
DROP TABLE IF EXISTS sources CASCADE;
DROP TABLE IF EXISTS assets CASCADE;
DROP TABLE IF EXISTS sites CASCADE;

-- ============================================================
-- IoT platform
-- ============================================================

-- Asset hierarchy (Country > State/Province > Site > Unit). Depth is unrestricted;
-- parent_id is a self reference. geo is optional (nearest ancestor carries it).
CREATE TABLE IF NOT EXISTS entities (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  parent_id  text REFERENCES entities(id),
  level      text NOT NULL,
  geo_lat    double precision,
  geo_lng    double precision
);

CREATE TABLE IF NOT EXISTS device_types (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  icon        text NOT NULL,
  description text NOT NULL
);

-- Attribute definitions per device type (normalized out of the type's jsonb).
CREATE TABLE IF NOT EXISTS device_type_attributes (
  device_type_id text NOT NULL REFERENCES device_types(id) ON DELETE CASCADE,
  key            text NOT NULL,
  name           text NOT NULL,
  data_type      text NOT NULL,
  unit           text NOT NULL,
  min            double precision NOT NULL,
  max            double precision NOT NULL,
  sim_base       double precision NOT NULL,
  sim_noise      double precision NOT NULL,
  decimals       integer NOT NULL,
  ord            integer NOT NULL,
  PRIMARY KEY (device_type_id, key)
);

CREATE TABLE IF NOT EXISTS devices (
  id              text PRIMARY KEY,
  name            text NOT NULL,
  type_id         text NOT NULL REFERENCES device_types(id),
  entity_id       text NOT NULL REFERENCES entities(id),
  connectivity    text NOT NULL,
  last_seen       timestamptz NOT NULL,
  meta            jsonb NOT NULL,
  geo_lat         double precision NOT NULL,
  geo_lng         double precision NOT NULL,
  condition       text NOT NULL,
  condition_since timestamptz
);

CREATE TABLE IF NOT EXISTS rules (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  enabled        boolean NOT NULL,
  device_type_id text REFERENCES device_types(id),
  device_id      text REFERENCES devices(id),
  attr           text NOT NULL,
  op             text NOT NULL,
  value          double precision NOT NULL,
  value2         double precision,
  window_sec     integer,
  severity       text NOT NULL,
  action         text NOT NULL,
  created_at     timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts (
  id           text PRIMARY KEY,
  rule_id      text NOT NULL REFERENCES rules(id),
  rule_name    text NOT NULL,
  device_id    text NOT NULL REFERENCES devices(id),
  entity_id    text NOT NULL REFERENCES entities(id),
  attr         text NOT NULL,
  severity     text NOT NULL,
  value        double precision NOT NULL,
  threshold    text NOT NULL,
  message      text NOT NULL,
  t            timestamptz NOT NULL,
  last_t       timestamptz NOT NULL,
  occurrences  integer NOT NULL,
  status       text NOT NULL,
  ack_by       text,
  ack_at       timestamptz,
  resolved_by  text,
  resolved_at  timestamptz,
  note         text
);

-- ============================================================
-- Case / investigation domain
-- ============================================================

CREATE TABLE IF NOT EXISTS sites (
  id             text PRIMARY KEY,
  name           text NOT NULL,
  kind           text NOT NULL,
  timezone       text NOT NULL,
  timezone_label text NOT NULL
);

CREATE TABLE IF NOT EXISTS assets (
  id      text PRIMARY KEY,
  site_id text NOT NULL REFERENCES sites(id),
  name    text NOT NULL,
  type    text NOT NULL,
  model   text NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
  id               text PRIMARY KEY,
  name             text NOT NULL,
  kind             text NOT NULL,
  site_id          text NOT NULL REFERENCES sites(id),
  format           text NOT NULL,
  method           text NOT NULL,
  cadence_minutes  integer,
  health           text NOT NULL,
  health_note      text NOT NULL,
  last_received_at timestamptz,
  importable       boolean NOT NULL
);

CREATE TABLE IF NOT EXISTS investigations (
  id                  text PRIMARY KEY,
  asset_id            text NOT NULL REFERENCES assets(id),
  title               text NOT NULL,
  category            text NOT NULL,
  priority            text NOT NULL,
  opened_at           timestamptz NOT NULL,
  window_start        timestamptz NOT NULL,
  window_end          timestamptz NOT NULL,
  finding             text NOT NULL,
  signal              jsonb NOT NULL,
  estimated_impact_eur double precision,
  impact_basis        text NOT NULL,
  next_action         text NOT NULL,
  initial             jsonb NOT NULL
);

-- Baseline + series are keyed by investigation; their interval/point lists keep
-- their natural order in jsonb.
CREATE TABLE IF NOT EXISTS baselines (
  investigation_id text PRIMARY KEY REFERENCES investigations(id) ON DELETE CASCADE,
  revision         text NOT NULL,
  description      text NOT NULL,
  unit             text NOT NULL,
  interval_minutes integer NOT NULL,
  intervals        jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS series (
  investigation_id text PRIMARY KEY REFERENCES investigations(id) ON DELETE CASCADE,
  points           jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS mappings (
  source_id          text NOT NULL REFERENCES sources(id),
  original_asset_key text NOT NULL,
  site_id            text NOT NULL REFERENCES sites(id),
  status             text NOT NULL,
  asset_id           text REFERENCES assets(id),
  candidate_asset_id text REFERENCES assets(id),
  decided_by         text,
  decided_at         timestamptz,
  note               text NOT NULL,
  PRIMARY KEY (source_id, original_asset_key)
);

-- Raw source rows (import batches). Unique on (source_id, source_record_id).
CREATE TABLE IF NOT EXISTS raw_rows (
  source_id         text NOT NULL REFERENCES sources(id),
  source_record_id  text NOT NULL,
  original_asset_key text NOT NULL,
  observed_at       text NOT NULL,
  received_at       text NOT NULL,
  metric            text NOT NULL,
  unit              text NOT NULL,
  value             double precision,
  payload           jsonb,
  PRIMARY KEY (source_id, source_record_id)
);

CREATE TABLE IF NOT EXISTS evidence (
  investigation_id text NOT NULL REFERENCES investigations(id) ON DELETE CASCADE,
  id               text NOT NULL,
  label            text NOT NULL,
  source_id        text NOT NULL REFERENCES sources(id),
  source_record_id text,
  observed_at      timestamptz NOT NULL,
  kind             text NOT NULL,
  detail           text NOT NULL,
  PRIMARY KEY (investigation_id, id)
);
