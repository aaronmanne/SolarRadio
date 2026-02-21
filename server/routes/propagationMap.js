import { Router } from 'express';
import axios from 'axios';
import cache from '../utils/cache.js';
import { queryWsprDensityGridDb, queryWsprLiveGridDb, wsprBandCode, wsprCodeToBand } from '../db/queries.js';
import { runIngestionCycle } from '../db/ingestion.js';

const router = Router();

// Rate limiting (stricter than PSKReporter)
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX = 100;
const rateMap = new Map();

const WSPR_URL = 'https://db1.wspr.live/';
const NOAA_KP_URL = 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json';
const NOAA_F107_URL = 'https://services.swpc.noaa.gov/json/f107_cm_flux.json';
const NOAA_XRAY_URL = 'https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json';

const NOAA_TTL_MS = 1000 * 60 * 5; // 5 minutes
const WSPR_TTL_MS = 1000 * 60 * 2; // 2 minutes

// WSPR.live uses integer band codes (MHz center). Map them explicitly to avoid parseInt('20m') bugs.
const WSPR_BAND_CODE = wsprBandCode;
const WSPR_CODE_TO_BAND = wsprCodeToBand;

// Scoring constants
const LIVE_REF = 10; // spots in window that yield liveScore ~1
const DENSITY_REF = 20; // distinct RX count reference for densityScore
const SURPRISE_BOOST_FACTOR = 0.6; // scales delta boost when low forecast but live spots appear
const QUIET_OPEN_PENALTY_FACTOR = 0.45; // scales delta penalty when forecast says open but it's quiet

function rateLimit(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip) || { count: 0, start: now };
  if (now - entry.start > RATE_LIMIT_WINDOW_MS) {
    entry.count = 0;
    entry.start = now;
  }
  entry.count += 1;
  rateMap.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function safeNumber(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function buildCacheKey(prefix, params) {
  return `${prefix}:${Object.entries(params)
    .sort(([a], [b]) => (a > b ? 1 : -1))
    .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : v}`)
    .join('|')}`;
}

function clamp(val, min, max) {
  return Math.min(Math.max(val, min), max);
}

// Format a Date in UTC as 'YYYY-MM-DD HH:MM:SS' (no milliseconds)
function formatUtcDateTime(date) {
  const iso = date.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

function parseBbox(bboxStr) {
  if (!bboxStr) return null;
  const parts = bboxStr.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return null;
  let [minLon, minLat, maxLon, maxLat] = parts;
  minLon = clamp(minLon, -180, 180);
  maxLon = clamp(maxLon, -180, 180);
  minLat = clamp(minLat, -90, 90);
  maxLat = clamp(maxLat, -90, 90);
  if (minLat >= maxLat || minLon >= maxLon) return null;
  return { minLon, minLat, maxLon, maxLat };
}

function parseBands(bandsStr) {
  if (!bandsStr) return ['20m'];
  const list = bandsStr.split(',').map((b) => b.trim()).filter(Boolean);
  const valid = list.filter((b) => WSPR_BAND_CODE[b]);
  return valid.length ? valid : ['20m'];
}

function localHour(utcDate, lon) {
  const utcHours = utcDate.getUTCHours() + utcDate.getUTCMinutes() / 60;
  let hr = utcHours + lon / 15;
  while (hr < 0) hr += 24;
  while (hr >= 24) hr -= 24;
  return hr;
}

function isDaylight(utcDate, lon) {
  const hr = localHour(utcDate, lon);
  return hr >= 6 && hr <= 18;
}

async function fetchNoaaKp() {
  const key = 'noaa:kp';
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const { data } = await axios.get(NOAA_KP_URL, { timeout: 15000 });
    const latest = Array.isArray(data) ? data[data.length - 1] : null;
    const kp = latest?.kp_index ?? latest?.estimated_kp ?? latest?.kp ?? null;
    const payload = { kp: typeof kp === 'number' ? kp : Number(kp) || null, raw: latest };
    cache.set(key, payload, { ttl: NOAA_TTL_MS });
    return payload;
  } catch (err) {
    const db = await import('../db/queries.js');
    const latestDb = await db.getLatestNoaaFromDb();
    if (latestDb?.kp) {
      const payload = { kp: latestDb.kp.value, raw: latestDb.kp.raw };
      cache.set(key, payload, { ttl: NOAA_TTL_MS });
      return payload;
    }
    throw err;
  }
}

async function fetchNoaaF107() {
  const key = 'noaa:f107';
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const { data } = await axios.get(NOAA_F107_URL, { timeout: 15000 });
    const arr = Array.isArray(data) ? data : [];
    let latest = null;
    let latestTime = -Infinity;
    arr.forEach((item) => {
      const t = Date.parse(item?.time_tag);
      if (!Number.isFinite(t)) return;
      if (t > latestTime) {
        latest = item;
        latestTime = t;
      }
    });

    // Prefer reporting_schedule "Noon" for the latest day if available
    const latestDateStr = latest?.time_tag ? latest.time_tag.slice(0, 10) : null;
    const noonEntry = latestDateStr
      ? arr.find((item) => item?.time_tag?.startsWith(latestDateStr) && item.reporting_schedule === 'Noon')
      : null;
    const chosen = noonEntry || latest || {};

    const f107Val = Number(chosen['f10.7'] ?? chosen['f107']);
    const payload = { f107: Number.isFinite(f107Val) ? f107Val : null, raw: chosen };
    cache.set(key, payload, { ttl: NOAA_TTL_MS });
    return payload;
  } catch (err) {
    const db = await import('../db/queries.js');
    const latestDb = await db.getLatestNoaaFromDb();
    if (latestDb?.f107) {
      const payload = { f107: latestDb.f107.value, raw: latestDb.f107.raw };
      cache.set(key, payload, { ttl: NOAA_TTL_MS });
      return payload;
    }
    throw err;
  }
}

async function fetchNoaaXray() {
  const key = 'noaa:xray';
  const cached = cache.get(key);
  if (cached) return cached;
  try {
    const { data } = await axios.get(NOAA_XRAY_URL, { timeout: 15000 });
    const arr = Array.isArray(data) ? data : [];
    const latest = arr[arr.length - 1] || null;
    const payload = { latest }; // pass through
    cache.set(key, payload, { ttl: NOAA_TTL_MS });
    return payload;
  } catch (err) {
    const db = await import('../db/queries.js');
    const latestDb = await db.getLatestNoaaFromDb();
    if (latestDb?.xray) {
      const payload = { latest: latestDb.xray.raw };
      cache.set(key, payload, { ttl: NOAA_TTL_MS });
      return payload;
    }
    const payload = { latest: null };
    cache.set(key, payload, { ttl: NOAA_TTL_MS });
    return payload;
  }
}

function forecastScoreForBand({ f107, kp, band, isDay }) {
  const freq = WSPR_BAND_CODE[band] || 14;
  const fluxScore = clamp01((Number(f107 || 0) - 70) / 80); // 0 at 70, ~1 at 150
  const kpPenalty = clamp01(((Number(kp || 0) - 1) / 8)); // start reducing above 1, severe at 9
  const base = clamp01(fluxScore * (1 - kpPenalty * 0.7));
  // day/night modifier: higher bands benefit from day, lose at night; low bands opposite but minor
  let dnAdj = 0;
  if (freq >= 14) dnAdj = isDay ? 0.15 : -0.2;
  else if (freq <= 7) dnAdj = isDay ? -0.05 : 0.08;
  const score = clamp01(base + dnAdj);
  return score;
}

async function queryClickhouse(query) {
  const url = `${WSPR_URL}?query=${encodeURIComponent(query)}&default_format=JSON`;
  const { data } = await axios.get(url, { timeout: 20000 });
  return data;
}

async function fetchLiveGrid({ bbox, bands, gridDeg, windowMin, utcNow }) {
  console.log('[DEBUG] fetchLiveGrid args:', { bbox, bands, gridDeg, windowMin });
  const cacheKey = buildCacheKey('wspr:live', { bbox: Object.values(bbox), bands, gridDeg, windowMin, utcNow: utcNow.toISOString() });
  const cached = cache.get(cacheKey);
  if (cached) return { ...cached, source: 'cache' };

  // Try DB first
  const dbResult = await queryWsprLiveGridDb({ bbox, bands, gridDeg, windowMin });
  console.log('[DEBUG] queryWsprLiveGridDb result:', dbResult ? `points=${dbResult.points.length}` : 'null');

  if (dbResult && dbResult.points.length > 0) {
    const payload = { ...dbResult, source: dbResult.source || 'db' };
    cache.set(cacheKey, payload, { ttl: WSPR_TTL_MS });
    return payload;
  }

  // Fallback to clickhouse
  const bandCodes = bands.map((b) => WSPR_BAND_CODE[b]).filter((n) => Number.isFinite(n));
  console.log('[DEBUG] bandCodes:', bandCodes);
  
  if (!bandCodes.length) {
    return { points: [], maxCount: 0, source: 'empty' };
  }

  const { minLat, maxLat, minLon, maxLon } = bbox;
  const g = gridDeg;
  const baseTime = formatUtcDateTime(utcNow);
  const query = `SELECT toFloat32(floor(rx_lat/${g})*${g}+${g}/2) AS lat, toFloat32(floor(rx_lon/${g})*${g}+${g}/2) AS lon, band, count() AS c, max(time) AS latest
FROM rx
WHERE time >= toDateTime('${baseTime}') - INTERVAL ${windowMin} MINUTE AND time <= toDateTime('${baseTime}')
  AND rx_lat BETWEEN ${minLat} AND ${maxLat}
  AND rx_lon BETWEEN ${minLon} AND ${maxLon}
  AND band IN (${bandCodes.join(',')})
GROUP BY lat, lon, band
FORMAT JSON`;

  console.log('[DEBUG] Clickhouse Query:', query);

  const data = await queryClickhouse(query);
  console.log('[DEBUG] Clickhouse Raw Response:', data ? `rows=${data.rows}, data.length=${data.data?.length}` : 'null');

  const rows = Array.isArray(data?.data) ? data.data : [];
  const points = rows.map((r) => ({
    lat: r.lat,
    lon: r.lon,
    band: WSPR_CODE_TO_BAND[String(r.band)] || `${r.band}m`,
    count: r.c,
    latest: r.latest,
  }));
  console.log('[DEBUG] Parsed Points:', points.length);

  const maxCount = Math.max(...points.map((r) => r.count), 1);
  const normalized = points.map((p) => ({
    ...p,
    liveScore: clamp01(p.count / LIVE_REF),
  }));
  const payload = { points: normalized, maxCount, source: 'live' };
  cache.set(cacheKey, payload, { ttl: WSPR_TTL_MS });
  return payload;
}

async function fetchDensityGrid({ bbox, gridDeg, utcNow }) {
  const cacheKey = buildCacheKey('wspr:density', { bbox: Object.values(bbox), gridDeg, utcNow: utcNow.toISOString() });
  const cached = cache.get(cacheKey);
  if (cached) return { ...cached, source: 'cache' };
  // Try DB first
  const dbResult = await queryWsprDensityGridDb({ bbox, gridDeg });
  if (dbResult) {
    const payload = { ...dbResult, source: dbResult.source || 'db' };
    cache.set(cacheKey, payload, { ttl: WSPR_TTL_MS });
    return payload;
  }

  const { minLat, maxLat, minLon, maxLon } = bbox;
  const g = gridDeg;
  const baseTime = formatUtcDateTime(utcNow);
  const query = `SELECT toFloat32(floor(rx_lat/${g})*${g}+${g}/2) AS lat, toFloat32(floor(rx_lon/${g})*${g}+${g}/2) AS lon, countDistinct(rx_sign) AS c
FROM rx
WHERE time >= toDateTime('${baseTime}') - INTERVAL 24 HOUR AND time <= toDateTime('${baseTime}')
  AND rx_lat BETWEEN ${minLat} AND ${maxLat}
  AND rx_lon BETWEEN ${minLon} AND ${maxLon}
GROUP BY lat, lon
FORMAT JSON`;
  const data = await queryClickhouse(query);
  const rows = Array.isArray(data?.data) ? data.data : [];
  const points = rows.map((r) => ({ lat: r.lat, lon: r.lon, count: r.c }));
  const maxCount = Math.max(...points.map((r) => r.count), 1);
  const normalized = points.map((p) => ({ ...p, densityScore: clamp01(Math.log1p(p.count) / Math.log1p(DENSITY_REF)) }));
  const payload = { points: normalized, maxCount, source: 'live' };
  cache.set(cacheKey, payload, { ttl: WSPR_TTL_MS });
  return payload;
}

function mergeScores({ gridDeg, bbox, bands, live, density, f107, kp, utcNow }) {
  // We want a "paint splatter" effect, so we focus ONLY on where actual live data exists.
  // We do NOT iterate the full world grid anymore, which eliminates the "blocky vertical box" look.
  
  const densityMap = new Map(); // key: "lat,lon" -> point
  (density.points || []).forEach((p) => densityMap.set(`${p.lat},${p.lon}`, p));

  const result = [];
  
  // We only care about points that have live traffic.
  (live.points || []).forEach((p) => {
    // Only process requested bands
    if (!bands.includes(p.band)) return;

    const densityPoint = densityMap.get(`${p.lat},${p.lon}`);
    const rxCount = densityPoint ? densityPoint.count : 0;
    
    // Calculate pure live intensity
    // We can boost it slightly so even moderate traffic looks "hot"
    // Boost factor: treat even 2 spots as full intensity
    const rawLiveScore = clamp01(p.count / 2); 
    
    // We can still calculate a forecast score for metadata, but it won't drive the visual opacity
    const daylight = isDaylight(utcNow, p.lon);
    const forecast = forecastScoreForBand({ f107, kp, band: p.band, isDay: daylight });

    // The result is just the live point. 
    // visual intensity = liveScore. 
    // We ignore forecast for the "paint" itself.
    
    result.push({
      lat: p.lat,
      lon: p.lon,
      band: p.band,
      forecastScore: forecast,
      liveScore: rawLiveScore,
      densityScore: clamp01(Math.log1p(rxCount) / Math.log1p(DENSITY_REF)),
      opennessScore: rawLiveScore, // Direct mapping: traffic = color
      spotCountRecent: p.count,
      uniqueRxCount24h: rxCount,
      reasons: ['Live traffic detected'],
      delta: 0,
    });
  });

  return result;
}

router.get('/', async (req, res) => {
  if (!rateLimit(req.ip)) return res.status(429).json({ error: 'Rate limit exceeded' });

  let bbox = parseBbox(req.query.bbox);
  if (!bbox) {
    // Default to whole world if no bbox provided
    bbox = { minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 };
  }

  const bands = parseBands(req.query.bands);
  const gridDeg = Math.max(1, Math.min(10, Number(req.query.gridDeg) || 5));
  const windowMin = Math.max(5, Math.min(120, Number(req.query.windowMin) || 30));
  const timeParam = req.query.time ? new Date(req.query.time) : new Date();
  const utcNow = Number.isNaN(timeParam.getTime()) ? new Date() : timeParam;

  try {
    const [kpData, f107Data, xrayData, liveGrid, densityGrid] = await Promise.all([
      fetchNoaaKp(),
      fetchNoaaF107(),
      fetchNoaaXray(),
      fetchLiveGrid({ bbox, bands, gridDeg, windowMin, utcNow }),
      fetchDensityGrid({ bbox, gridDeg, utcNow }),
    ]);

    console.log('[DEBUG] Route Handler: LiveGrid points:', liveGrid.points.length, 'DensityGrid points:', densityGrid.points.length);

    const features = mergeScores({
      gridDeg,
      bbox,
      bands,
      live: liveGrid,
      density: densityGrid,
      f107: f107Data.f107,
      kp: kpData.kp ?? 0,
      utcNow,
    }).map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: {
        band: p.band,
        forecastScore: p.forecastScore,
        liveScore: p.liveScore,
        densityScore: p.densityScore,
        opennessScore: p.opennessScore,
        delta: p.delta,
        spotCountRecent: p.spotCountRecent,
        uniqueRxCount24h: p.uniqueRxCount24h,
        reasons: p.reasons,
      },
    }));

    res.json({
      type: 'FeatureCollection',
      features,
      meta: {
        bbox,
        gridDeg,
        windowMin,
        bands,
        sources: {
          wsprLive: liveGrid.source,
          wsprDensity: densityGrid.source,
          noaaKp: 'live',
          noaaF107: 'live',
          noaaXray: xrayData.latest ? 'live' : 'unavailable',
        },
        indicators: {
          f107: f107Data.f107,
          kp: kpData.kp,
          xray: xrayData.latest,
        },
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error('propagation-map error', err?.response?.data || err.message || err);
    res.status(500).json({ error: 'Failed to compute propagation map' });
  }
});

export default router;

// Warm helper invoked on startup
export async function warmDefault() {
  const bbox = { minLon: -180, minLat: -90, maxLon: 180, maxLat: 90 };
  const bands = ['20m'];
  const gridDeg = 10;
  const windowMin = 30;
  const utcNow = new Date();
  try {
    await fetchLiveGrid({ bbox, bands, gridDeg, windowMin, utcNow });
    await fetchDensityGrid({ bbox, gridDeg, utcNow });
  } catch (err) {
    // ignore warm errors
  }
}
