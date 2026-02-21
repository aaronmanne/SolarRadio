import { Router } from 'express';
import axios from 'axios';
import xml2js from 'xml2js';
import cache from '../utils/cache.js';
import locatorToLatLon from '../utils/maidenhead.js';
import { queryPskHeatmapDb, queryPskReceptionDb } from '../db/queries.js';
import { runIngestionCycle } from '../db/ingestion.js';

const router = Router();

const RETRIEVE_URL = process.env.PSKREPORTER_URL || 'https://retrieve.pskreporter.info/query';
const DEFAULT_TTL_MS = 1000 * 60 * 3; // 3 minutes (fresh)
const STALE_TTL_MS = 1000 * 60 * 15; // 15 minutes (allow serving when upstream fails)
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = 30; // requests per IP per minute
const FETCH_TIMEOUT_MS = 20000;

const rateMap = new Map();

function rateLimit(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip) || { count: 0, start: now };
  if (now - entry.start > RATE_LIMIT_WINDOW) {
    entry.count = 0;
    entry.start = now;
  }
  entry.count += 1;
  rateMap.set(ip, entry);
  return entry.count <= RATE_LIMIT_MAX;
}

function buildCacheKey(prefix, params) {
  return `${prefix}:${Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => (a > b ? 1 : -1))
    .map(([k, v]) => `${k}=${v}`)
    .join('|')}`;
}

function buildCacheKeys(prefix, params) {
  const base = buildCacheKey(prefix, params);
  return { fresh: base, stale: `${base}:stale` };
}

function stampPayload(payload, sourceStatus) {
  return {
    source: sourceStatus === 'live' ? 'live' : sourceStatus === 'cache' ? 'cache' : sourceStatus,
    ...payload,
    meta: {
      ...(payload.meta || {}),
      sourceStatus,
    },
  };
}

function cachePayload(keys, payload) {
  cache.set(keys.fresh, payload, { ttl: DEFAULT_TTL_MS });
  cache.set(keys.stale, payload, { ttl: STALE_TTL_MS });
}

async function fetchPsk(params) {
  const { data } = await axios.get(RETRIEVE_URL, {
    params,
    timeout: FETCH_TIMEOUT_MS,
    responseType: 'text',
  });
  const parsed = await xml2js.parseStringPromise(data, { explicitArray: false, mergeAttrs: true });

  if (process.env.DEBUG_PSK === '1') {
    try {
      const rootKeys = Object.keys(parsed || {});
      const root = rootKeys[0];
      const node = root ? parsed[root] : undefined;
      const recNode = node?.receptionReport || node?.reception;
      const first = Array.isArray(recNode) ? recNode[0] : recNode;
      console.debug('[psk] root:', root, 'children:', node ? Object.keys(node).slice(0, 10) : []);
      console.debug('[psk] first reception keys:', first ? Object.keys(first).slice(0, 15) : []);
    } catch (e) {
      console.debug('[psk] debug sample failed', e.message || e);
    }
  }

  return parsed;
}

function aggregateToGrid(reports, sizeDeg = 2) {
  const grid = new Map();
  reports.forEach((r) => {
    const lat = parseFloat(r.lat);
    const lon = parseFloat(r.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) return;
    const gLat = Math.floor(lat / sizeDeg) * sizeDeg + sizeDeg / 2;
    const gLon = Math.floor(lon / sizeDeg) * sizeDeg + sizeDeg / 2;
    const key = `${gLat.toFixed(3)},${gLon.toFixed(3)}`;
    const entry = grid.get(key) || { lat: gLat, lon: gLon, count: 0, latest: 0 };
    entry.count += 1;
    const ts = Number(r.t) || 0;
    if (ts > entry.latest) entry.latest = ts;
    grid.set(key, entry);
  });
  const max = Math.max(...[...grid.values()].map((g) => g.count), 1);
  return [...grid.values()].map((g) => ({ ...g, intensity: g.count / max }));
}

function collectReceptionNodes(xml) {
  const nodes = [];
  const legacy = xml?.receptions?.reception;
  if (legacy) nodes.push(...(Array.isArray(legacy) ? legacy : [legacy]));

  const reports = xml?.receptionReports?.receptionReport;
  if (reports) nodes.push(...(Array.isArray(reports) ? reports : [reports]));

  return nodes;
}

function normalizeReportsFromXml(xml) {
  const nodes = collectReceptionNodes(xml);
  const rawCount = nodes.length;

  const reports = nodes
    .map((s) => {
      const lat =
        s.rxLatitude ||
        s.rxlatitude ||
        s.receiverLatitude ||
        s.receiverlatitude ||
        // derive from grid squares if present
        null;
      const lon =
        s.rxLongitude ||
        s.rxlongitude ||
        s.receiverLongitude ||
        s.receiverlongitude ||
        null;

      const locator =
        s.rxLocator ||
        s.rxlocator ||
        s.receiverLocator ||
        s.receiverlocator ||
        // fall back to sender if receiver missing
        s.senderLocator ||
        s.senderlocator;

      const t =
        s.lastHeard ||
        s.lasttime ||
        s.time ||
        s.rxTime ||
        s.flowStartSeconds ||
        s.receiverFlowStartSeconds;

      const snr = s.snr || s.sNR;

      return { lat, lon, locator, t, snr };
    })
    .map((s) => {
      if ((!s.lat || !s.lon) && s.locator) {
        const ll = locatorToLatLon(s.locator);
        if (ll) return { ...s, ...ll };
      }
      return s;
    })
    .filter((s) => !Number.isNaN(parseFloat(s.lat)) && !Number.isNaN(parseFloat(s.lon)));

  return { reports, rawCount, parsedCount: reports.length };
}

router.get('/heatmap', async (req, res) => {
  if (!rateLimit(req.ip)) return res.status(429).json({ error: 'Rate limit exceeded' });
  const {
    band = 'ALL',
    mode = 'ALL',
    window: timeWindow = 30,
    scope = 'global',
    grid = 2,
  } = req.query;

  const cacheKeys = buildCacheKeys('heat', { band, mode, timeWindow, scope, grid });
  const cached = cache.get(cacheKeys.fresh);
  if (cached) return res.json(stampPayload(cached, 'cache'));

  // Try DB-first
  try {
    const dbResult = await queryPskHeatmapDb({ band, mode, window: Number(timeWindow), grid: Number(grid) });
    if (dbResult && dbResult.source !== 'db-empty') {
      const payload = { points: dbResult.points, total: dbResult.total, meta: { lastFetch: Date.now(), source: 'db' } };
      cachePayload(cacheKeys, payload);
      return res.json(stampPayload(payload, 'db'));
    }
  } catch (err) {
    console.warn('[psk heatmap] db query failed, falling back', err?.message || err);
  }

  const params = {
    noactivesenders: 1,
    statistics: 1,
    flowStartSeconds: parseInt(timeWindow, 10) * 60,
  };
  if (mode && mode !== 'ALL') params.mode = mode;
  if (band && band !== 'ALL') params.band = band;

  try {
    const xml = await fetchPsk(params);
    const { reports, rawCount, parsedCount } = normalizeReportsFromXml(xml);
    const aggregated = aggregateToGrid(reports, Number(grid) || 2);
    const payload = {
      points: aggregated,
      total: parsedCount,
      meta: {
        rawCount,
        parsedCount,
        lastFetch: Date.now(),
        message:
          parsedCount === 0
            ? 'PSKReporter returned no parsable reception reports for the selected filters.'
            : undefined,
      },
    };
    cachePayload(cacheKeys, payload);
    res.json(stampPayload(payload, 'live'));
  } catch (err) {
    const stale = cache.get(cacheKeys.stale);
    const friendly = 'PSKReporter is unavailable. Showing cached data if available.';
    console.error('[psk heatmap] upstream error', err?.message || err);
    if (stale) {
      const payload = {
        ...stale,
        meta: {
          ...(stale.meta || {}),
          message: stale.meta?.message || friendly,
        },
      };
      return res.json(stampPayload(payload, 'stale'));
    }
    return res.status(503).json({ error: 'PSKReporter unavailable', message: friendly });
  }
});

router.get('/reception', async (req, res) => {
  if (!rateLimit(req.ip)) return res.status(429).json({ error: 'Rate limit exceeded' });
  const {
    callsign,
    band = 'ALL',
    mode = 'ALL',
    window: timeWindow = 30,
  } = req.query;

  if (!callsign) return res.status(400).json({ error: 'callsign is required' });

  const cacheKeys = buildCacheKeys('rx', { callsign, band, mode, timeWindow });
  const cached = cache.get(cacheKeys.fresh);
  if (cached) return res.json(stampPayload(cached, 'cache'));

  // Try DB-first
  try {
    const dbResult = await queryPskReceptionDb({ callsign, band, mode, window: Number(timeWindow), grid: 5 });
    if (dbResult && dbResult.source !== 'db-empty') {
      const payload = { points: dbResult.points, total: dbResult.total, meta: { lastFetch: Date.now(), source: 'db' } };
      cachePayload(cacheKeys, payload);
      return res.json(stampPayload(payload, 'db'));
    }
  } catch (err) {
    console.warn('[psk reception] db query failed, falling back', err?.message || err);
  }

  const params = {
    callsign,
    rr: 1,
    flowStartSeconds: parseInt(timeWindow, 10) * 60,
  };
  if (mode && mode !== 'ALL') params.mode = mode;
  if (band && band !== 'ALL') params.band = band;

  try {
    const xml = await fetchPsk(params);
    const { reports, rawCount, parsedCount } = normalizeReportsFromXml(xml);
    const aggregated = aggregateToGrid(reports, 5);
    const payload = {
      points: aggregated,
      total: parsedCount,
      meta: {
        rawCount,
        parsedCount,
        lastFetch: Date.now(),
        message:
          parsedCount === 0
            ? 'PSKReporter returned no parsable reception reports for the selected filters.'
            : undefined,
      },
    };
    cachePayload(cacheKeys, payload);
    res.json(stampPayload(payload, 'live'));
  } catch (err) {
    const stale = cache.get(cacheKeys.stale);
    const friendly = 'PSKReporter is unavailable. Showing cached data if available.';
    console.error('[psk reception] upstream error', err?.message || err);
    if (stale) {
      const payload = {
        ...stale,
        meta: {
          ...(stale.meta || {}),
          message: stale.meta?.message || friendly,
        },
      };
      return res.json(stampPayload(payload, 'stale'));
    }
    return res.status(503).json({ error: 'PSKReporter unavailable', message: friendly });
  }
});

export default router;

// Warm helper invoked from server startup
export async function warmDefault() {
  const params = {
    band: 'ALL',
    mode: 'ALL',
    window: 30,
    scope: 'global',
    grid: 2,
  };
  const cacheKeys = buildCacheKeys('heat', params);
  if (cache.get(cacheKeys.fresh)) return;
  try {
    const dbResult = await queryPskHeatmapDb({ band: 'ALL', mode: 'ALL', window: 30, grid: 2 });
    if (dbResult && dbResult.source !== 'db-empty') {
      const payload = { points: dbResult.points, total: dbResult.total, meta: { lastFetch: Date.now(), source: 'db' } };
      cachePayload(cacheKeys, payload);
    }
  } catch (err) {
    // ignore
  }
}
