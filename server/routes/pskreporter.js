import { Router } from 'express';
import axios from 'axios';
import xml2js from 'xml2js';
import cache from '../utils/cache.js';
import locatorToLatLon from '../utils/maidenhead.js';

const router = Router();

const RETRIEVE_URL = 'https://retrieve.pskreporter.info/query';
const DEFAULT_TTL_MS = 1000 * 60 * 3; // 3 minutes
const RATE_LIMIT_WINDOW = 60 * 1000; // 1 minute
const RATE_LIMIT_MAX = 30; // requests per IP per minute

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
    .sort(([a], [b]) => (a > b ? 1 : -1))
    .map(([k, v]) => `${k}=${v}`)
    .join('|')}`;
}

async function fetchPsk(params) {
  const { data } = await axios.get(RETRIEVE_URL, {
    params,
    timeout: 20000,
    responseType: 'text',
  });
  const parsed = await xml2js.parseStringPromise(data, { explicitArray: false, mergeAttrs: true });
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

function normalizeReportsFromXml(xml) {
  const spots = xml?.receptions?.reception;
  if (!spots) return [];
  const arr = Array.isArray(spots) ? spots : [spots];
  return arr
    .map((s) => ({
      lat: s.rxLatitude || s.rxlatitude,
      lon: s.rxLongitude || s.rxlongitude,
      locator: s.rxLocator || s.rxlocator,
      t: s.time || s.lasttime || s.rxTime,
      snr: s.snr,
    }))
    .map((s) => {
      if ((!s.lat || !s.lon) && s.locator) {
        const ll = locatorToLatLon(s.locator);
        if (ll) return { ...s, ...ll };
      }
      return s;
    })
    .filter((s) => !Number.isNaN(parseFloat(s.lat)) && !Number.isNaN(parseFloat(s.lon)));
}

router.get('/heatmap', async (req, res) => {
  if (!rateLimit(req.ip)) return res.status(429).json({ error: 'Rate limit exceeded' });
  const {
    band = '20m',
    mode = 'ALL',
    window: timeWindow = 30,
    scope = 'global',
    grid = 2,
  } = req.query;

  const cacheKey = buildCacheKey('heat', { band, mode, timeWindow, scope, grid });
  const cached = cache.get(cacheKey);
  if (cached) return res.json({ source: 'cache', ...cached });

  const params = {
    noactivesenders: 1,
    statistics: 1,
    flowStartSeconds: parseInt(timeWindow, 10) * 60,
  };
  if (mode && mode !== 'ALL') params.mode = mode;
  if (band) params.band = band;

  try {
    const xml = await fetchPsk(params);
    const reports = normalizeReportsFromXml(xml);
    const aggregated = aggregateToGrid(reports, Number(grid) || 2);
    const payload = { points: aggregated, total: reports.length };
    cache.set(cacheKey, payload, { ttl: DEFAULT_TTL_MS });
    res.json({ source: 'live', ...payload });
  } catch (err) {
    console.error(err.message || err);
    res.status(500).json({ error: 'PSKReporter fetch failed' });
  }
});

router.get('/reception', async (req, res) => {
  if (!rateLimit(req.ip)) return res.status(429).json({ error: 'Rate limit exceeded' });
  const {
    callsign,
    band = '20m',
    mode = 'ALL',
    window: timeWindow = 30,
  } = req.query;

  if (!callsign) return res.status(400).json({ error: 'callsign is required' });

  const cacheKey = buildCacheKey('rx', { callsign, band, mode, timeWindow });
  const cached = cache.get(cacheKey);
  if (cached) return res.json({ source: 'cache', ...cached });

  const params = {
    callsign,
    rr: 1,
    flowStartSeconds: parseInt(timeWindow, 10) * 60,
  };
  if (mode && mode !== 'ALL') params.mode = mode;
  if (band) params.band = band;

  try {
    const xml = await fetchPsk(params);
    const reports = normalizeReportsFromXml(xml);
    const aggregated = aggregateToGrid(reports, 5);
    const payload = { points: aggregated, total: reports.length };
    cache.set(cacheKey, payload, { ttl: DEFAULT_TTL_MS });
    res.json({ source: 'live', ...payload });
  } catch (err) {
    console.error(err.message || err);
    res.status(500).json({ error: 'PSKReporter fetch failed' });
  }
});

export default router;
