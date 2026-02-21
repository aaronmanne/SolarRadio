import { Router } from 'express';
import net from 'net';
import cache from '../utils/cache.js';
import lookupHamqthCallsign from '../utils/hamqth.js';

const router = Router();

const RBN_HOST = 'reversebeacon.net';
const RBN_PORT = 7000;
const CACHE_TTL = 1000 * 60 * 5;
const GEO_CACHE_TTL = 1000 * 60 * 60 * 6;
const RBN_TIMEOUT_MS = Number.isFinite(Number.parseInt(process.env.RBN_TIMEOUT_MS, 10))
  ? Number.parseInt(process.env.RBN_TIMEOUT_MS, 10)
  : 8000;
const RBN_MAX_REPORTERS = Number.isFinite(Number.parseInt(process.env.RBN_MAX_REPORTERS, 10))
  ? Number.parseInt(process.env.RBN_MAX_REPORTERS, 10)
  : 20;

function parseSpot(line) {
  const parts = line.trim().split(/\s+/);
  if (parts.length < 6) return null;
  const [spotter, , freq, , call, , , , , snr] = [
    parts[0],
    parts[1],
    parts[2],
    parts[3],
    parts[4],
    parts[5],
  ];
  return { spotter, freq, call, snr };
}

async function geolocateCallsign(call) {
  const cacheKey = `rbn:geo:${call}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  try {
    const res = await lookupHamqthCallsign(call);
    const loc = { lat: res.lat, lon: res.lon };
    cache.set(cacheKey, loc, { ttl: GEO_CACHE_TTL });
    return loc;
  } catch (err) {
    return null;
  }
}

async function fetchRbn(call) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    let buffer = '';
    const reporters = new Map();
    let timedOut = false;
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      reject(err);
    };

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      client.destroy();
      finish({ spots: [...reporters.values()], partial: true, message: 'Timed out waiting for RBN reporters' });
    }, RBN_TIMEOUT_MS);

    client.connect(RBN_PORT, RBN_HOST, () => {
      const callsign = process.env.RBN_CALLSIGN;
      if (!callsign) {
        client.destroy();
        return fail(new Error('RBN not configured'));
      }
      client.write(`call ${callsign}\n`);
      client.write('filter dx all\n');
      client.write('set/raw\n');
    });

    client.on('data', (data) => {
      if (settled) return;
      buffer += data.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      lines.forEach((line) => {
        if (!line.includes(call)) return;
        const spot = parseSpot(line);
        if (spot?.call?.toUpperCase() !== call.toUpperCase()) return;
        reporters.set(spot.spotter.toUpperCase(), spot);
      });
      if (reporters.size >= RBN_MAX_REPORTERS) {
        client.destroy();
        finish({ spots: [...reporters.values()], partial: false });
      }
    });

    client.on('close', () => {
      finish({
        spots: [...reporters.values()],
        partial: timedOut && reporters.size < RBN_MAX_REPORTERS,
        message: timedOut ? 'Timed out waiting for RBN reporters' : undefined,
      });
    });

    client.on('error', (err) => {
      fail(err);
    });
  });
}

router.get('/active', async (req, res) => {
  const { call } = req.query;
  if (!call) return res.status(400).json({ error: 'call is required' });

  const cacheKey = `rbn:active:${call.toUpperCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const { spots, partial, message } = await fetchRbn(call.toUpperCase());
    const reporters = [];
    for (const spot of spots.slice(0, 30)) {
      const geo = await geolocateCallsign(spot.spotter);
      if (geo) {
        reporters.push({ call: spot.spotter, lat: geo.lat, lon: geo.lon, snr: spot.snr });
      }
      if (reporters.length >= 12) break;
    }
    const payload = { reporters, partial: Boolean(partial) };
    if (message) payload.message = message;
    cache.set(cacheKey, payload, { ttl: CACHE_TTL });
    res.json(payload);
  } catch (err) {
    if (err.message === 'RBN not configured') {
      return res.status(503).json({ message: 'RBN not configured', reporters: [] });
    }
    console.warn('RBN error', err.message || err);
    res.status(502).json({ error: 'Failed to fetch RBN' });
  }
});

export default router;
