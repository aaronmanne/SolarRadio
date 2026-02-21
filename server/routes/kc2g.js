import { Router } from 'express';
import axios from 'axios';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import cache from '../utils/cache.js';

const router = Router();

const KC2G_URL = 'https://prop.kc2g.com/renders/current/mufd-normal-now.svg';
const CACHE_KEY = 'kc2g:muf:svg';
const CACHE_TTL = 1000 * 60 * 10; // 10 minutes

const idsToRemove = [
  'patch_1',
  'patch_2',
  'patch_3',
  'FeatureArtist_1',
  'FeatureArtist_2',
  'FeatureArtist_3',
  'FeatureArtist_4',
  'matplotlib.axis_1',
  'matplotlib.axis_2',
];

function findElementById(node, id) {
  if (!node || node.nodeType !== 1) return null;
  if (node.getAttribute && node.getAttribute('id') === id) return node;
  for (let i = 0; i < node.childNodes.length; i += 1) {
    const found = findElementById(node.childNodes[i], id);
    if (found) return found;
  }
  return null;
}

function hasImageDescendant(node) {
  if (!node || node.nodeType !== 1) return false;
  if (node.tagName === 'image') return true;
  for (let i = 0; i < node.childNodes.length; i += 1) {
    if (hasImageDescendant(node.childNodes[i])) return true;
  }
  return false;
}

function removeById(doc, id) {
  const el = findElementById(doc.documentElement, id);
  if (el && el.parentNode) {
    el.parentNode.removeChild(el);
  }
}

function cleanSvg(svg) {
  const parser = new DOMParser({ errorHandler: () => {} });
  const doc = parser.parseFromString(svg, 'image/svg+xml');

  // Fallback: if parsing fails, return the original string
  const parseErrors = doc.getElementsByTagName('parsererror');
  if (parseErrors && parseErrors.length) {
    return svg;
  }

  // Remove known unwanted groups/patches
  idsToRemove.forEach((id) => removeById(doc, id));

  // Prune axes_1 children to only the raster image, contours, and optional feature overlay
  const axes1 = findElementById(doc.documentElement, 'axes_1');
  if (axes1) {
    const children = Array.from(axes1.childNodes);
    children.forEach((child) => {
      if (child.nodeType !== 1) return;
      const childId = child.getAttribute('id');
      const keep =
        hasImageDescendant(child) ||
        childId === 'GeoContourSet_1' ||
        childId === 'FeatureArtist_5';
      if (!keep) {
        axes1.removeChild(child);
      }
    });
  }

  // Ensure axes_2 (legend) stays intact; no action needed beyond previous removals

  const serializer = new XMLSerializer();
  return serializer.serializeToString(doc);
}

router.get('/muf.svg', async (_req, res) => {
  const cached = cache.get(CACHE_KEY);
  if (cached) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(cached);
  }

  try {
    const { data } = await axios.get(KC2G_URL, { responseType: 'text', timeout: 15000, headers: { 'User-Agent': 'SolarRadio/1.0' } });
    const cleaned = cleanSvg(data);
    cache.set(CACHE_KEY, cleaned, { ttl: CACHE_TTL });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(cleaned);
  } catch (err) {
    console.error('KC2G fetch failed', err.message || err);
    res.status(502).json({ error: 'Failed to fetch MUF overlay' });
  }
});

export default router;
