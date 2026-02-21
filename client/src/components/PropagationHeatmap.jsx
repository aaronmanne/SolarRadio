// client/src/components/PropagationHeatmap.jsx

import { useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import axios from 'axios';
import { useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { PROPAGATION_BAND_COLORS, PROPAGATION_BANDS } from '../constants/propagation';

function hexToRgb(hex) {
  if (!hex || typeof hex !== 'string') return { r: 255, g: 255, b: 255 };
  const parsed = hex.replace('#', '');
  const int = parsed.length === 3
    ? parseInt(parsed.split('').map((c) => c + c).join(''), 16)
    : parseInt(parsed, 16);
  
  if (isNaN(int)) return { r: 255, g: 255, b: 255 };

  return {
    r: (int >> 16) & 255,
    g: (int >> 8) & 255,
    b: int & 255,
  };
}

function aggregateFeatures(features) {
  if (!features?.length) return [];
  console.log(`[PropagationHeatmap] Aggregating ${features.length} features`);
  const cells = new Map();
  let maxIntensity = 0;
  
  for (const f of features) {
    const [lng, lat] = f.geometry?.coordinates || [];
    if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
    const band = f.properties?.band;
    const openness = Number(f.properties?.opennessScore || 0);
    // Be permissive with openness to ensure visibility
    if (!band || openness <= 0) continue;
    
    // Use exact coordinates for key to avoid misaligning grid points
    // Backend returns grid centers, so we should trust them
    const key = `${lat.toFixed(3)}|${lng.toFixed(3)}`; 
    
    const current = cells.get(key) || {
      lat,
      lng,
      weight: 0,
      count: 0,
    };
    current.weight += openness;
    current.count += 1;
    cells.set(key, current);
    
    if (current.weight > maxIntensity) {
      maxIntensity = current.weight;
    }
  }

  const result = Array.from(cells.values()).map((c) => {
    const weight = c.weight || 0.001;
    // Calculate normalized strength
    const strength = maxIntensity > 0 ? Math.min(1, weight / maxIntensity) : 0;
    
    // Get color based on strength
    // Green (1.0) -> Yellow (0.5) -> Red (0.0)
    // Hue = strength * 120 (0 to 120)
    const h = strength * 2;
    const x = 1 - Math.abs(h % 2 - 1);
    let r = 0, g = 0, b = 0;

    if (h < 1) {
      r = 1; g = x; b = 0;
    } else if (h < 2) {
      r = x; g = 1; b = 0;
    } else {
      r = 0; g = 1; b = 0;
    }

    return {
      lat: c.lat,
      lng: c.lng,
      intensity: weight,
      strength,
      r: Math.round(r * 255),
      g: Math.round(g * 255),
      b: Math.round(b * 255),
      color: `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, 1)`,
    };
  });
  console.log(`[PropagationHeatmap] Aggregated into ${result.length} grid cells (maxIntensity=${maxIntensity.toFixed(2)})`);
  return result;
}

const PropagationCanvasLayer = L.Layer.extend({
  initialize(options) {
    this.options = options || {};
    this._data = [];
    this._opacity = options.opacity ?? 0.45;
  },
  setOpacity(val) {
    this._opacity = val;
    this.redraw();
  },
  onAdd(m) {
    this._map = m;
    const paneName = this.options.pane || 'propagation-heatmap';
    const parent = m.getPane(paneName) || m.createPane(paneName);
    if (parent) {
      parent.classList.add('propagation-heatmap-pane');
      parent.style.zIndex = parent.style.zIndex || '450';
      parent.style.pointerEvents = 'none';
    }
    this._canvas = L.DomUtil.create('canvas', 'propagation-canvas-layer');
    this._canvas.style.pointerEvents = 'none';
    this._canvas.style.position = 'absolute';
    parent.appendChild(this._canvas);
    this._ctx = this._canvas.getContext('2d');
    this._resizeCanvas();
    m.on('moveend zoomend resize', this._reset, this);
    this.redraw();
  },
  onRemove(m) {
    if (this._canvas) {
      L.DomUtil.remove(this._canvas);
    }
    m.off('moveend zoomend resize', this._reset, this);
    this._map = null;
    this._canvas = null;
    this._ctx = null;
  },
  setData(data) {
    this._data = data || [];
    this.redraw();
  },
  _resizeCanvas() {
    if (!this._map || !this._canvas) return;
    const size = this._map.getSize();
    this._canvas.width = size.x;
    this._canvas.height = size.y;
  },
  _reset() {
    if (!this._map || !this._canvas) return;
    this._resizeCanvas();
    const topLeft = this._map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(this._canvas, topLeft);
    this.redraw();
  },
  _drawPoint(x, y, radius, r, g, b, alpha) {
    if (!this._ctx) return;
    const ctx = this._ctx;
    
    // Ensure r,g,b are integers
    const ri = Math.round(r);
    const gi = Math.round(g);
    const bi = Math.round(b);
    
    // Ensure alpha is valid
    const a = isNaN(alpha) ? 0.5 : Math.max(0, Math.min(1, alpha));

    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${ri}, ${gi}, ${bi}, ${a})`);
    gradient.addColorStop(1, `rgba(${ri}, ${gi}, ${bi}, 0)`);

    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  },
  redraw() {
    if (!this._map || !this._ctx || !this._canvas) return;
    const ctx = this._ctx;
    const size = this._map.getSize();
    ctx.clearRect(0, 0, size.x, size.y);
    if (!this._data?.length) return;

    // Use screen blending for additive light effect
    ctx.globalCompositeOperation = 'screen';
    
    const zoom = this._map.getZoom();
    const bounds = this._map.getBounds();
    
    // Significantly larger radius for overlap/connectivity
    // At zoom 2, radius ~120. At zoom 5, radius ~180.
    const baseRadius = 120 * Math.pow(1.2, Math.max(0, zoom - 2));

    for (const point of this._data) {
      const { lat, lng, r, g, b } = point;
      
      // Optimization: Skip points significantly outside the current view
      // We add a margin (e.g. 5 degrees) to avoid popping at edges
      if (!bounds.contains([lat, lng]) && !bounds.pad(0.5).contains([lat, lng])) {
         continue;
      }

      const containerPoint = this._map.latLngToContainerPoint([lat, lng]);
      
      // Fixed low alpha for additive blending to build up intensity
      const alpha = this._opacity * 0.3; // Base intensity scaling
      
      this._drawPoint(containerPoint.x, containerPoint.y, baseRadius, r, g, b, alpha);
    }
    
    ctx.globalCompositeOperation = 'source-over';
  },
});

function createCanvasHeatLayer(map, { pane = 'propagation-heatmap', opacity = 0.45 } = {}) {
  return new PropagationCanvasLayer({ pane, opacity });
}

// Global cache for fetched data
const heatmapCache = new Map();
const REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

function PropagationHeatmapLayer({ enabled, selectedBands, opacity }) {
  const map = useMapEvents({});
  const [geojson, setGeojson] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const canvasLayerRef = useRef(null);

  // Update layer opacity when prop changes
  useEffect(() => {
    if (canvasLayerRef.current) {
      canvasLayerRef.current.setOpacity(opacity);
    }
  }, [opacity]);

  // Data Fetching Logic (Global, Periodic)
  useEffect(() => {
    if (!enabled || !selectedBands.length) {
      setGeojson(null);
      return undefined;
    }

    // Simplified params: global view, fixed grid size
    const params = {
      bands: selectedBands.join(','),
      gridDeg: 2.5, // Fixed reasonable resolution for global view
      windowMin: 30,
    };
    
    const cacheKey = JSON.stringify(params);
    
    const fetchData = async () => {
      // Check cache validity (simple TTL)
      const cached = heatmapCache.get(cacheKey);
      if (cached && (Date.now() - cached.timestamp < REFRESH_INTERVAL_MS)) {
         console.log('[PropagationHeatmap] Using cached data');
         setGeojson(cached.data);
         return;
      }

      setLoading(true);
      setError('');
      try {
        console.log('[PropagationHeatmap] Fetching global data:', params);
        const res = await axios.get('/api/propagation-map', { params });
        
        console.log('[PropagationHeatmap] Received features:', res.data?.features?.length);
        heatmapCache.set(cacheKey, { timestamp: Date.now(), data: res.data });
        setGeojson(res.data);
      } catch (err) {
        console.error('[PropagationHeatmap] Fetch error:', err);
        setError('Failed to load propagation heatmap');
      } finally {
        setLoading(false);
      }
    };

    // Initial fetch
    fetchData();

    // Set up periodic refresh
    const intervalId = setInterval(fetchData, REFRESH_INTERVAL_MS);

    return () => clearInterval(intervalId);
  }, [enabled, selectedBands.join(',')]); // Depend on band selection string

  const features = useMemo(() => geojson?.features || [], [geojson]);
  const aggregated = useMemo(() => aggregateFeatures(features), [features]);

  useEffect(() => {
    if (!map) return undefined;
    const layer = createCanvasHeatLayer(map, { pane: 'propagation-heatmap', opacity });
    canvasLayerRef.current = layer;
    map.addLayer(layer);
    return () => {
      if (canvasLayerRef.current) {
        map.removeLayer(canvasLayerRef.current);
        canvasLayerRef.current = null;
      }
    };
  }, [map]); 

  useEffect(() => {
    if (!canvasLayerRef.current) return;
    if (!enabled) {
      canvasLayerRef.current.setData([]);
      return;
    }
    // With global data, we might have more points, but canvas is fast.
    // If performance is an issue, slicing here might be needed, but let's try rendering all first.
    // Note: aggregated array length is limited by grid cells (max ~2600 for 5 deg, ~10k for 2.5 deg).
    console.log(`[PropagationHeatmap] Updating canvas layer with ${aggregated.length} points`);
    canvasLayerRef.current.setData(aggregated);
  }, [aggregated, enabled]);

  if (!enabled) return null;

  return (
    <>
      {loading && <div className="overlay-badge">Loading propagation…</div>}
      {error && <div className="overlay-badge error">{error}</div>}
    </>
  );
}

PropagationHeatmapLayer.propTypes = {
  enabled: PropTypes.bool.isRequired,
  selectedBands: PropTypes.arrayOf(PropTypes.string).isRequired,
  opacity: PropTypes.number,
};

export default PropagationHeatmapLayer;
