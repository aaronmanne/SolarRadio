import cache from '../utils/cache.js';
import { getPool } from './pool.js';

const WSPR_BAND_CODE = {
  '160m': 1,
  '80m': 3,
  '60m': 5,
  '40m': 7,
  '30m': 10,
  '20m': 14,
  '17m': 18,
  '15m': 21,
  '12m': 24,
  '10m': 28,
};

const WSPR_CODE_TO_BAND = Object.entries(WSPR_BAND_CODE).reduce((acc, [band, code]) => {
  acc[String(code)] = band;
  return acc;
}, {});

function snapGrid(value, gridDeg) {
  return Math.floor(value / gridDeg) * gridDeg + gridDeg / 2;
}

export async function getLatestNoaaFromDb() {
  const pool = getPool();
  if (!pool) return null;
  const { rows } = await pool.query(
    `SELECT DISTINCT ON (metric_type) metric_type, observed_at, value, units, raw
     FROM noaa_measurements
     ORDER BY metric_type, observed_at DESC`
  );
  if (!rows.length) return null;
  const res = {};
  rows.forEach((r) => {
    res[r.metric_type] = r;
  });
  return res;
}

export async function queryWsprLiveGridDb({ bbox, bands, gridDeg, windowMin }) {
  const pool = getPool();
  if (!pool) return null;
  const bandCodes = bands
    .map((b) => WSPR_BAND_CODE[b])
    .filter((n) => Number.isFinite(n));
  if (!bandCodes.length) return { points: [], maxCount: 0, source: 'db-empty' };

  const { minLat, maxLat, minLon, maxLon } = bbox;
  const { rows } = await pool.query(
    `SELECT
        (floor(rx_lat / $1) * $1 + $1 / 2)::float8 AS lat,
        (floor(rx_lon / $1) * $1 + $1 / 2)::float8 AS lon,
        band_code,
        band_label,
        count(*) AS c,
        max(spotted_at) AS latest
     FROM wspr_spots
     WHERE spotted_at >= now() - ($2::text || ' minutes')::interval
       AND rx_lat BETWEEN $3 AND $4
       AND rx_lon BETWEEN $5 AND $6
       AND band_code = ANY($7)
     GROUP BY lat, lon, band_code, band_label`,
    [gridDeg, windowMin, minLat, maxLat, minLon, maxLon, bandCodes]
  );
  const points = rows.map((r) => ({
    lat: Number(r.lat),
    lon: Number(r.lon),
    band: WSPR_CODE_TO_BAND[String(r.band_code)] || r.band_label || `${r.band_code}m`,
    count: Number(r.c),
    latest: r.latest,
  }));
  const maxCount = Math.max(...points.map((p) => p.count), 1);
  return {
    points: points.map((p) => ({ ...p, liveScore: Math.max(0, Math.min(1, p.count / 10)) })),
    maxCount,
    source: 'db',
  };
}

export async function queryWsprDensityGridDb({ bbox, gridDeg }) {
  const pool = getPool();
  if (!pool) return null;
  const { minLat, maxLat, minLon, maxLon } = bbox;
  const { rows } = await pool.query(
    `SELECT
        (floor(rx_lat / $1) * $1 + $1 / 2)::float8 AS lat,
        (floor(rx_lon / $1) * $1 + $1 / 2)::float8 AS lon,
        count(DISTINCT rx_sign) AS c
     FROM wspr_spots
     WHERE spotted_at >= now() - interval '24 hours'
       AND rx_lat BETWEEN $2 AND $3
       AND rx_lon BETWEEN $4 AND $5
     GROUP BY lat, lon`,
    [gridDeg, minLat, maxLat, minLon, maxLon]
  );
  const points = rows.map((r) => ({ lat: Number(r.lat), lon: Number(r.lon), count: Number(r.c) }));
  const maxCount = Math.max(...points.map((p) => p.count), 1);
  return {
    points: points.map((p) => ({ ...p, densityScore: Math.max(0, Math.min(1, Math.log1p(p.count) / Math.log1p(20))) })),
    maxCount,
    source: 'db',
  };
}

function buildGridAggregates(rows, gridDeg) {
  const grid = new Map();
  rows.forEach((r) => {
    const lat = snapGrid(Number(r.rx_lat), gridDeg);
    const lon = snapGrid(Number(r.rx_lon), gridDeg);
    const key = `${lat},${lon}`;
    const entry = grid.get(key) || { lat, lon, count: 0, latest: 0 };
    entry.count += 1;
    const t = new Date(r.report_time).getTime();
    if (Number.isFinite(t) && t > entry.latest) entry.latest = t;
    grid.set(key, entry);
  });
  const values = [...grid.values()];
  const max = Math.max(...values.map((v) => v.count), 1);
  return values.map((v) => ({ ...v, intensity: v.count / max }));
}

export async function queryPskHeatmapDb({ band = 'ALL', mode = 'ALL', window = 30, grid = 2 }) {
  const pool = getPool();
  if (!pool) return null;
  const params = [window];
  const wheres = ["report_time >= now() - ($1::text || ' minutes')::interval"];
  let idx = 2;
  if (band && band !== 'ALL') {
    wheres.push(`band = $${idx++}`);
    params.push(band);
  }
  if (mode && mode !== 'ALL') {
    wheres.push(`mode = $${idx++}`);
    params.push(mode);
  }
  const sql = `SELECT rx_lat, rx_lon, report_time FROM psk_spots WHERE ${wheres.join(' AND ')}`;
  const { rows } = await pool.query(sql, params);
  if (!rows.length) return { points: [], total: 0, source: 'db-empty' };
  const points = buildGridAggregates(rows, Number(grid));
  return { points, total: rows.length, source: 'db' };
}

export async function queryPskReceptionDb({ callsign, band = 'ALL', mode = 'ALL', window = 30, grid = 5 }) {
  const pool = getPool();
  if (!pool) return null;
  const params = [window, `%${callsign}%`];
  const wheres = [
    "report_time >= now() - ($1::text || ' minutes')::interval",
    '(tx_call ILIKE $2)',
  ];
  let idx = 3;
  if (band && band !== 'ALL') {
    wheres.push(`band = $${idx++}`);
    params.push(band);
  }
  if (mode && mode !== 'ALL') {
    wheres.push(`mode = $${idx++}`);
    params.push(mode);
  }
  const sql = `SELECT rx_lat, rx_lon, report_time FROM psk_spots WHERE ${wheres.join(' AND ')}`;
  const { rows } = await pool.query(sql, params);
  if (!rows.length) return { points: [], total: 0, source: 'db-empty' };
  const points = buildGridAggregates(rows, Number(grid));
  return { points, total: rows.length, source: 'db' };
}

export function warmCache(key, payload, ttlMs = 1000 * 60 * 5) {
  cache.set(key, payload, { ttl: ttlMs });
}

export const wsprBandCode = WSPR_BAND_CODE;
export const wsprCodeToBand = WSPR_CODE_TO_BAND;
