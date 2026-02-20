import axios from 'axios';
import cache from './cache.js';

const HAMQTH_BASE = 'https://www.hamqth.com/xml.php';

async function getSession() {
  const cached = cache.get('hamqth:session');
  if (cached) return cached;
  const user = process.env.HAMQTH_USER;
  const pass = process.env.HAMQTH_PASS;
  if (!user || !pass) throw new Error('HamQTH credentials not configured');
  const url = `${HAMQTH_BASE}?u=${encodeURIComponent(user)}&p=${encodeURIComponent(pass)}`;
  const { data } = await axios.get(url, { responseType: 'text', timeout: 15000 });
  const session = data.match(/<session_id>(.*?)<\/session_id>/)?.[1];
  if (!session) throw new Error('Failed to get HamQTH session');
  cache.set('hamqth:session', session, { ttl: 1000 * 60 * 50 });
  return session;
}

export async function lookupHamqthCallsign(call) {
  const cacheKey = `callsign:${call.toUpperCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return { ...cached, source: 'cache' };

  const session = await getSession();
  const url = `${HAMQTH_BASE}?id=${session}&callsign=${encodeURIComponent(call)}&prg=SolarRadio`;
  const { data } = await axios.get(url, { responseType: 'text', timeout: 15000 });
  const lat = parseFloat(data.match(/<lat>(.*?)<\/lat>/)?.[1]);
  const lon = parseFloat(data.match(/<lon>(.*?)<\/lon>/)?.[1]);
  const name = data.match(/<nick>(.*?)<\/nick>/)?.[1] || data.match(/<name>(.*?)<\/name>/)?.[1];
  if (Number.isNaN(lat) || Number.isNaN(lon)) {
    throw new Error('Callsign location not found');
  }
  const result = { call: call.toUpperCase(), lat, lon, name, source: 'live' };
  cache.set(cacheKey, result, { ttl: 1000 * 60 * 60 });
  return result;
}

export default lookupHamqthCallsign;
