import { Router } from 'express';
import net from 'net';
import cache from '../utils/cache.js';
import lookupHamqthCallsign from '../utils/hamqth.js';

const router = Router();

const RBN_HOST = 'reversebeacon.net';
const RBN_PORT = 7000;
const CACHE_TTL = 1000 * 60 * 5;
const GEO_CACHE_TTL = 1000 * 60 * 60 * 6;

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

    const timeout = setTimeout(() => {
      client.destroy();
      reject(new Error('RBN timeout'));
    }, 8000);

    client.connect(RBN_PORT, RBN_HOST, () => {
      const callsign = process.env.RBN_CALLSIGN;
      if (!callsign) {
        clearTimeout(timeout);
        client.destroy();
        return reject(new Error('RBN not configured'));
      }
      client.write(`call ${callsign}\n`);
      client.write('filter dx all\n');
      client.write('set/raw\n');
    });

    client.on('data', (data) => {
      buffer += data.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop();
      lines.forEach((line) => {
        if (!line.includes(call)) return;
        const spot = parseSpot(line);
        if (spot?.call?.toUpperCase() !== call.toUpperCase()) return;
        reporters.set(spot.spotter.toUpperCase(), spot);
      });
      if (reporters.size >= 20) {
        clearTimeout(timeout);
        client.destroy();
        resolve([...reporters.values()]);
      }
    });

    client.on('close', () => {
      clearTimeout(timeout);
      resolve([...reporters.values()]);
    });

    client.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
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
    const spots = await fetchRbn(call.toUpperCase());
    const reporters = [];
    for (const spot of spots.slice(0, 30)) {
      const geo = await geolocateCallsign(spot.spotter);
      if (geo) {
        reporters.push({ call: spot.spotter, lat: geo.lat, lon: geo.lon, snr: spot.snr });
      }
      if (reporters.length >= 12) break;
    }
    const payload = { reporters };
    cache.set(cacheKey, payload, { ttl: CACHE_TTL });
    res.json(payload);
  } catch (err) {
    if (err.message === 'RBN not configured') {
      return res.status(503).json({ message: 'RBN not configured', reporters: [] });
    }
    console.error('RBN error', err.message || err);
    res.status(502).json({ error: 'Failed to fetch RBN' });
  }
});

export default router;
