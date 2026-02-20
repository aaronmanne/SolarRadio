import { Router } from 'express';
import axios from 'axios';
import cache from '../utils/cache.js';

const router = Router();

const KC2G_URL = 'https://prop.kc2g.com/renders/current/mufd-normal-now.svg';
const CACHE_KEY = 'kc2g:muf:svg';
const CACHE_TTL = 1000 * 60 * 10; // 10 minutes

function stripBackground(svg) {
  return svg
    .replace(/<rect[^>]*fill="?#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})"[^>]*>.*?<\/rect>/gs, '')
    .replace(/<path[^>]*fill="?(?:#fff|#ffffff|white)"?[^>]*>.*?<\/path>/gs, '')
    .replace(/<g[^>]*id="?(?:background|basemap)"?[^>]*>.*?<\/g>/gs, '')
    .replace(/fill="?#f0f0f0"/g, 'fill="none"')
    .replace(/style="[^"]*background[^\"]*"/g, '')
    .replace(/<rect[^>]*id="?bg"?[^>]*\/>/g, '')
    .replace(/<svg([^>]*)style="[^"]*background:[^\"]*"/i, '<svg$1');
}

router.get('/muf.svg', async (_req, res) => {
  const cached = cache.get(CACHE_KEY);
  if (cached) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(cached);
  }

  try {
    const { data } = await axios.get(KC2G_URL, { responseType: 'text', timeout: 15000, headers: { 'User-Agent': 'SolarRadio/1.0' } });
    const cleaned = stripBackground(data);
    cache.set(CACHE_KEY, cleaned, { ttl: CACHE_TTL });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(cleaned);
  } catch (err) {
    console.error('KC2G fetch failed', err.message || err);
    res.status(502).json({ error: 'Failed to fetch MUF overlay' });
  }
});

export default router;
