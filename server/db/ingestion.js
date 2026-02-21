import axios from 'axios';
import xml2js from 'xml2js';
import { getPool } from './pool.js';
import locatorToLatLon from '../utils/maidenhead.js';

const NOAA_KP_URL = 'https://services.swpc.noaa.gov/json/planetary_k_index_1m.json';
const NOAA_F107_URL = 'https://services.swpc.noaa.gov/json/f107_cm_flux.json';
const NOAA_XRAY_URL = 'https://services.swpc.noaa.gov/json/goes/primary/xrays-1-day.json';

const PSK_URL = process.env.PSKREPORTER_URL || 'https://retrieve.pskreporter.info/query';

const WSPR_URL = 'https://db1.wspr.live/';
const WSPR_BANDS = {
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

async function upsertIngestionState(pool, source, from, to, meta = {}) {
  await pool.query(
    `INSERT INTO ingestion_state(source, last_fetched_from, last_fetched_to, meta)
     VALUES($1, $2, $3, $4)
     ON CONFLICT (source) DO UPDATE SET last_fetched_from = EXCLUDED.last_fetched_from,
       last_fetched_to = EXCLUDED.last_fetched_to,
       meta = EXCLUDED.meta`,
    [source, from, to, meta]
  );
}

async function fetchNoaaKpF107Xray() {
  const [kpRes, fRes, xRes] = await Promise.all([
    axios.get(NOAA_KP_URL, { timeout: 15000 }),
    axios.get(NOAA_F107_URL, { timeout: 15000 }),
    axios.get(NOAA_XRAY_URL, { timeout: 15000 }).catch(() => ({ data: [] })),
  ]);

  const kpArr = Array.isArray(kpRes.data) ? kpRes.data : [];
  const fArr = Array.isArray(fRes.data) ? fRes.data : [];
  const xArr = Array.isArray(xRes.data) ? xRes.data : [];

  return { kpArr, fArr, xArr };
}

function normalizeNoaaKp(kpArr) {
  return kpArr
    .map((row) => {
      const t = row?.time_tag || row?.timestamp || row?.time;
      const v = row?.kp_index ?? row?.estimated_kp ?? row?.kp;
      const ts = t ? new Date(t) : null;
      if (!ts || Number.isNaN(ts.getTime())) return null;
      const val = Number(v);
      return { metric_type: 'kp', observed_at: ts.toISOString(), value: Number.isFinite(val) ? val : null, units: 'kp', raw: row };
    })
    .filter(Boolean);
}

function normalizeNoaaF107(fArr) {
  return fArr
    .map((row) => {
      const t = row?.time_tag || row?.timestamp || row?.time;
      const ts = t ? new Date(t) : null;
      if (!ts || Number.isNaN(ts.getTime())) return null;
      const val = Number(row['f10.7'] ?? row['f107'] ?? row['flux'] ?? row['f107_cm_flux'] ?? row['f107_cm']);
      return { metric_type: 'f107', observed_at: ts.toISOString(), value: Number.isFinite(val) ? val : null, units: 'sfu', raw: row };
    })
    .filter(Boolean);
}

function normalizeNoaaXray(xArr) {
  return xArr
    .map((row) => {
      const t = row?.time_tag || row?.timestamp || row?.time;
      const ts = t ? new Date(t) : null;
      if (!ts || Number.isNaN(ts.getTime())) return null;
      const val = Number(row?.flux);
      const units = row?.units || row?.unit || 'w/m2';
      return { metric_type: 'xray', observed_at: ts.toISOString(), value: Number.isFinite(val) ? val : null, units, raw: row };
    })
    .filter(Boolean);
}

async function ingestNoaa(pool) {
  const { kpArr, fArr, xArr } = await fetchNoaaKpF107Xray();
  const rows = [...normalizeNoaaKp(kpArr), ...normalizeNoaaF107(fArr), ...normalizeNoaaXray(xArr)];
  if (!rows.length) return { count: 0 };
  const values = [];
  const params = [];
  let i = 1;
  rows.forEach((r) => {
    values.push(`($${i++}, $${i++}, $${i++}, $${i++}, $${i++})`);
    params.push(r.metric_type, r.observed_at, r.value, r.units, r.raw);
  });
  const sql = `INSERT INTO noaa_measurements(metric_type, observed_at, value, units, raw)
               VALUES ${values.join(',')}
               ON CONFLICT (metric_type, observed_at) DO UPDATE SET value = EXCLUDED.value, units = EXCLUDED.units, raw = EXCLUDED.raw`;
  await pool.query(sql, params);
  const minT = rows.reduce((m, r) => (m && m < r.observed_at ? m : r.observed_at), rows[0]?.observed_at);
  const maxT = rows.reduce((m, r) => (m && m > r.observed_at ? m : r.observed_at), rows[0]?.observed_at);
  await upsertIngestionState(pool, 'noaa', minT, maxT, { count: rows.length });
  return { count: rows.length };
}

async function fetchPskReports(windowMinutes = 30) {
  const params = {
    noactivesenders: 1,
    statistics: 1,
    flowStartSeconds: windowMinutes * 60,
  };
  const { data } = await axios.get(PSK_URL, { params, timeout: 20000, responseType: 'text' });
  const parsed = await xml2js.parseStringPromise(data, { explicitArray: false, mergeAttrs: true });
  return parsed;
}

function collectReceptionNodes(xml) {
  const nodes = [];
  const legacy = xml?.receptions?.reception;
  if (legacy) nodes.push(...(Array.isArray(legacy) ? legacy : [legacy]));

  const reports = xml?.receptionReports?.receptionReport;
  if (reports) nodes.push(...(Array.isArray(reports) ? reports : [reports]));
  return nodes;
}

function normalizePsk(xml) {
  const nodes = collectReceptionNodes(xml);
  return nodes
    .map((s) => {
      const locator = s.rxLocator || s.rxlocator || s.receiverLocator || s.receiverlocator || s.senderLocator || s.senderlocator;
      const lat = s.rxLatitude || s.rxlatitude || s.receiverLatitude || s.receiverlatitude;
      const lon = s.rxLongitude || s.rxlongitude || s.receiverLongitude || s.receiverlongitude;
      const t = s.lastHeard || s.lasttime || s.time || s.rxTime || s.flowStartSeconds || s.receiverFlowStartSeconds;
      const mode = s.mode || s.modes || s.modulation || null;
      const band = s.band || s.frequencyBand || null;
      const txCall = s.senderCallsign || s.senderCall || s.sender || s.txCall || s.txcall;
      let derived = { lat, lon };
      if ((!lat || !lon) && locator) {
        const ll = locatorToLatLon(locator);
        if (ll) derived = ll;
      }
      const latNum = Number(derived.lat);
      const lonNum = Number(derived.lon);
      const ts = Number(t);
      if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || !Number.isFinite(ts)) return null;
      return { lat: latNum, lon: lonNum, locator, mode, band, tx_call: txCall, report_time: new Date(ts * 1000).toISOString(), raw: s };
    })
    .filter(Boolean);
}

async function ingestPsk(pool, windowMinutes = 30) {
  const xml = await fetchPskReports(windowMinutes);
  const reports = normalizePsk(xml);
  if (!reports.length) return { count: 0 };
  const values = [];
  const params = [];
  let i = 1;
  reports.forEach((r) => {
    values.push(`($${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++})`);
    params.push(r.lat, r.lon, r.locator, r.tx_call, r.mode, r.band, r.report_time, r.raw);
  });
  const sql = `INSERT INTO psk_spots (rx_lat, rx_lon, rx_locator, tx_call, mode, band, report_time, raw)
               VALUES ${values.join(',')}
               ON CONFLICT (tx_call, rx_lat, rx_lon, mode, band, report_time) DO NOTHING`;
  await pool.query(sql, params);
  const minT = reports.reduce((m, r) => (m && m < r.report_time ? m : r.report_time), reports[0].report_time);
  const maxT = reports.reduce((m, r) => (m && m > r.report_time ? m : r.report_time), reports[0].report_time);
  await upsertIngestionState(pool, 'psk', minT, maxT, { count: reports.length, windowMinutes });
  return { count: reports.length };
}

async function queryClickhouse(query) {
  const url = `${WSPR_URL}?query=${encodeURIComponent(query)}&default_format=JSON`;
  const { data } = await axios.get(url, { timeout: 20000 });
  return data;
}

async function ingestWspr(pool, windowMinutes = 30) {
  const bandCodes = Object.values(WSPR_BANDS);
  const query = `SELECT rx_sign, tx_sign, time, freq, band, rx_lat, rx_lon
    FROM rx
    WHERE time >= now() - INTERVAL ${windowMinutes} MINUTE
      AND band IN (${bandCodes.join(',')})`;
  const data = await queryClickhouse(query);
  const rows = Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return { count: 0 };
  const values = [];
  const params = [];
  let i = 1;
  rows.forEach((r) => {
    const ts = new Date(r.time * 1000);
    const bandCode = Number(r.band);
    // skip non-hf bands (no 50/144/430) — enforced by bandCodes already
    values.push(`($${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++}, $${i++})`);
    params.push(r.rx_lat, r.rx_lon, bandCode, WSPR_BANDS_INV[bandCode] || `${bandCode}m`, ts.toISOString(), r.tx_sign, r.rx_sign, r.freq, r);
  });
  const sql = `INSERT INTO wspr_spots (rx_lat, rx_lon, band_code, band_label, spotted_at, tx_sign, rx_sign, freq_hz, raw)
               VALUES ${values.join(',')}
               ON CONFLICT (tx_sign, rx_sign, freq_hz, spotted_at) DO NOTHING`;
  await pool.query(sql, params);
  const minT = rows.reduce((m, r) => (m && m < r.time ? m : r.time), rows[0].time) * 1000;
  const maxT = rows.reduce((m, r) => (m && m > r.time ? m : r.time), rows[0].time) * 1000;
  await upsertIngestionState(pool, 'wspr', new Date(minT).toISOString(), new Date(maxT).toISOString(), { count: rows.length, windowMinutes });
  return { count: rows.length };
}

const WSPR_BANDS_INV = Object.entries(WSPR_BANDS).reduce((acc, [k, v]) => {
  acc[v] = k;
  return acc;
}, {});

async function cleanupRetention(pool, days = 7) {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  await pool.query('DELETE FROM noaa_measurements WHERE observed_at < $1', [cutoff]);
  await pool.query('DELETE FROM psk_spots WHERE report_time < $1', [cutoff]);
  await pool.query('DELETE FROM wspr_spots WHERE spotted_at < $1', [cutoff]);
}

export async function runIngestionCycle({ windowMinutes = 30 } = {}) {
  const pool = getPool();
  if (!pool) return { enabled: false };
  const results = {};
  try {
    results.noaa = await ingestNoaa(pool);
  } catch (err) {
    console.error('[ingest] NOAA failed', err?.message || err);
  }
  try {
    results.psk = await ingestPsk(pool, windowMinutes);
  } catch (err) {
    console.error('[ingest] PSKReporter failed', err?.message || err);
  }
  try {
    results.wspr = await ingestWspr(pool, windowMinutes);
  } catch (err) {
    console.error('[ingest] WSPR failed', err?.message || err);
  }
  return { enabled: true, results };
}

export async function runRetention() {
  const pool = getPool();
  if (!pool) return { enabled: false };
  await cleanupRetention(pool, 7);
  return { enabled: true };
}

export default {
  runIngestionCycle,
  runRetention,
};
