import { Router } from 'express';
import axios from 'axios';
import cache from '../utils/cache.js';

const router = Router();

const HAMQTH_BASE = 'https://www.hamqth.com/xml.php';

async function getSession() {
  const cached = cache.get('hamqth:session');
  if (cached) return cached;
  const user = process.env.HAMQTH_USER;
  const pass = process.env.HAMQTH_PASS;
  if (!user || !pass) throw new Error('HamQTH credentials not configured');
  const url = `${HAMQTH_BASE}?u=${encodeURIComponent(user)}&p=${encodeURIComponent(pass)}`;
  const { data } = await axios.get(url, { responseType: 'text' });
  const session = data.match(/<session_id>(.*?)<\/session_id>/)?.[1];
  if (!session) throw new Error('Failed to get HamQTH session');
  cache.set('hamqth:session', session, { ttl: 1000 * 60 * 50 });
  return session;
}

router.get('/:call', async (req, res) => {
  const { call } = req.params;
  const cacheKey = `callsign:${call.toUpperCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return res.json({ source: 'cache', ...cached });

  try {
    const session = await getSession();
    const url = `${HAMQTH_BASE}?id=${session}&callsign=${encodeURIComponent(call)}&prg=SolarRadio`;
    const { data } = await axios.get(url, { responseType: 'text' });
    const lat = parseFloat(data.match(/<lat>(.*?)<\/lat>/)?.[1]);
    const lon = parseFloat(data.match(/<lon>(.*?)<\/lon>/)?.[1]);
    const name = data.match(/<nick>(.*?)<\/nick>/)?.[1] || data.match(/<name>(.*?)<\/name>/)?.[1];
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return res.status(404).json({ error: 'Callsign location not found' });
    }
    const result = { call: call.toUpperCase(), lat, lon, name };
    cache.set(cacheKey, result, { ttl: 1000 * 60 * 60 });
    res.json({ source: 'live', ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Callsign lookup failed' });
  }
});

export default router;
