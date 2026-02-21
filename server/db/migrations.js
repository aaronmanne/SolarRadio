import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getPool } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS noaa_measurements (
    metric_type TEXT NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    value DOUBLE PRECISION,
    units TEXT,
    raw JSONB,
    PRIMARY KEY (metric_type, observed_at)
  );`,
  `CREATE TABLE IF NOT EXISTS psk_spots (
    id BIGSERIAL PRIMARY KEY,
    rx_lat DOUBLE PRECISION,
    rx_lon DOUBLE PRECISION,
    rx_locator TEXT,
    tx_call TEXT,
    mode TEXT,
    band TEXT,
    report_time TIMESTAMPTZ NOT NULL,
    raw JSONB,
    UNIQUE (tx_call, rx_lat, rx_lon, mode, band, report_time)
  );`,
  `CREATE TABLE IF NOT EXISTS wspr_spots (
    id BIGSERIAL PRIMARY KEY,
    rx_lat DOUBLE PRECISION,
    rx_lon DOUBLE PRECISION,
    band_code INTEGER,
    band_label TEXT,
    spotted_at TIMESTAMPTZ NOT NULL,
    tx_sign TEXT,
    rx_sign TEXT,
    freq_hz BIGINT,
    raw JSONB,
    UNIQUE (tx_sign, rx_sign, freq_hz, spotted_at)
  );`,
  `CREATE TABLE IF NOT EXISTS ingestion_state (
    source TEXT PRIMARY KEY,
    last_fetched_from TIMESTAMPTZ,
    last_fetched_to TIMESTAMPTZ,
    meta JSONB
  );`,
  `CREATE INDEX IF NOT EXISTS idx_psk_spots_report_time ON psk_spots(report_time DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_psk_spots_band_time ON psk_spots(band, report_time DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_psk_spots_mode_time ON psk_spots(mode, report_time DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_wspr_spots_time_band ON wspr_spots(spotted_at DESC, band_code);`,
  `CREATE INDEX IF NOT EXISTS idx_noaa_measurements_type_time ON noaa_measurements(metric_type, observed_at DESC);`
];

async function runMigration(pool, name, sql) {
  await pool.query('BEGIN');
  try {
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations(name) VALUES($1) ON CONFLICT (name) DO NOTHING', [name]);
    await pool.query('COMMIT');
  } catch (err) {
    await pool.query('ROLLBACK');
    throw err;
  }
}

export async function ensureMigrations() {
  const pool = getPool();
  if (!pool) return false;
  for (let i = 0; i < MIGRATIONS.length; i += 1) {
    const name = `migration_${i + 1}`;
    const sql = MIGRATIONS[i];
    await runMigration(pool, name, sql);
  }
  return true;
}

export default ensureMigrations;
