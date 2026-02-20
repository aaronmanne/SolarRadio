import { useEffect, useMemo, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, CircleMarker, Pane, LayerGroup, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './index.css';
import L from 'leaflet';
import axios from 'axios';
import socket from './socket';
import { haversine, greatCircle } from './utils/geo';
import GreylineLayer from './components/GreylineLayer';
import MufOverlay from './components/MufOverlay';
import OverlayControls from './components/OverlayControls';
import PskOverlay from './components/PskOverlay';
import MapControls from './components/MapControls';

const sourceIcon = new L.Icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

const destIcon = new L.Icon({
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});

function App() {
  const [source, setSource] = useState(null);
  const [dest, setDest] = useState(null);
  const [beacons, setBeacons] = useState([]);
  const [activeBeacon, setActiveBeacon] = useState(null);
  const [callsign, setCallsign] = useState('');
  const [propagation, setPropagation] = useState(null);
  const [error, setError] = useState('');
  const [selectedBand, setSelectedBand] = useState('20');
  const [showGreyline, setShowGreyline] = useState(true);
  const [showMuf, setShowMuf] = useState(false);
  const [mufOpacity, setMufOpacity] = useState(0.45);
  const [showPsk, setShowPsk] = useState(false);
  const [pskData, setPskData] = useState([]);
  const [pskMode, setPskMode] = useState('ALL');
  const [pskBand, setPskBand] = useState('20m');
  const [pskWindow, setPskWindow] = useState(30);
  const [pskScope, setPskScope] = useState('global');
  const [pskCallsign, setPskCallsign] = useState('');
  const [pskLoading, setPskLoading] = useState(false);
  const [pskError, setPskError] = useState('');
  const [rbnReporters, setRbnReporters] = useState([]);
  const [rbnMessage, setRbnMessage] = useState('');

  useEffect(() => {
    axios.get('/api/beacons').then((res) => setBeacons(res.data.beacons));
    axios.get('/api/beacons/active').then((res) => setActiveBeacon(res.data.active));
    const onActive = (data) => setActiveBeacon(data);
    socket.on('beacon:active', onActive);
    return () => socket.off('beacon:active', onActive);
  }, []);

  useEffect(() => {
    async function fetchRbn() {
      if (!activeBeacon?.beacon?.call) {
        setRbnReporters([]);
        setRbnMessage('');
        return;
      }
      try {
        const res = await axios.get('/api/rbn/active', { params: { call: activeBeacon.beacon.call } });
        setRbnReporters(res.data.reporters || []);
        setRbnMessage(res.data.message || '');
      } catch (err) {
        if (err?.response?.status === 503) {
          setRbnReporters([]);
          setRbnMessage('RBN not configured');
        }
      }
    }
    fetchRbn();
    const id = setInterval(fetchRbn, 1000 * 60 * 5);
    return () => clearInterval(id);
  }, [activeBeacon?.beacon?.call]);

  useEffect(() => {
    if (!showPsk) return undefined;
    let cancelled = false;
    async function loadPsk() {
      setPskLoading(true);
      setPskError('');
      try {
        const endpoint = pskScope === 'reception' ? '/api/pskreporter/reception' : '/api/pskreporter/heatmap';
        const params = {
          band: pskBand,
          mode: pskMode,
          window: pskWindow,
        };
        if (pskScope === 'reception') {
          if (!pskCallsign) {
            setPskError('Enter callsign for reception view');
            setPskData([]);
            setPskLoading(false);
            return;
          }
          params.callsign = pskCallsign;
        } else {
          params.scope = 'global';
        }
        const res = await axios.get(endpoint, { params });
        if (!cancelled) setPskData(res.data.points || []);
      } catch {
        if (!cancelled) setPskError('Failed to load PSKReporter');
      } finally {
        if (!cancelled) setPskLoading(false);
      }
    }
    loadPsk();
    const id = setInterval(loadPsk, 1000 * 60 * 3);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [showPsk, pskBand, pskMode, pskWindow, pskScope, pskCallsign]);

  const handleMapClick = useCallback(
    (e) => {
      const { lat, lng } = e.latlng;
      if (!source || (source && dest)) {
        setSource({ lat, lng });
        setDest(null);
        setPropagation(null);
      } else {
        setDest({ lat, lng });
      }
    },
    [source, dest]
  );

  useEffect(() => {
    if (!source || !dest) return;

    axios
      .get('/api/propagation', {
        params: {
          srcLat: source.lat,
          srcLng: source.lng,
          dstLat: dest.lat,
          dstLng: dest.lng,
        },
      })
      .then((res) => setPropagation(res.data))
      .catch(() => setPropagation(null));
  }, [source, dest]);

  const distanceKm = useMemo(() => {
    if (!source || !dest) return null;
    return haversine(source.lat, source.lng, dest.lat, dest.lng);
  }, [source, dest]);

  const path = useMemo(() => {
    if (!source || !dest) return null;
    return greatCircle(source.lat, source.lng, dest.lat, dest.lng);
  }, [source, dest]);

  const handleSearch = async () => {
    setError('');
    if (!callsign.trim()) return;
    try {
      const res = await axios.get(`/api/callsign/${encodeURIComponent(callsign.trim())}`);
      setSource({ lat: res.data.lat, lng: res.data.lon });
    } catch {
      setError('Callsign not found');
    }
  };

  const ClickHandler = () => {
    useMapEvents({ click: handleMapClick });
    return null;
  };

  const reporterPolylines = useMemo(() => {
    if (!activeBeacon?.beacon || !rbnReporters.length) return [];
    return rbnReporters
      .filter((r) => !Number.isNaN(r.lat) && !Number.isNaN(r.lon))
      .map((r) => [
        [activeBeacon.beacon.lat, activeBeacon.beacon.lng],
        [r.lat, r.lon],
      ]);
  }, [activeBeacon, rbnReporters]);

  return (
    <div className="app-shell">
      <div className="top-bar">
        <h1>SolarRadio</h1>
        <div className="search">
          <input
            aria-label="Search callsign"
            placeholder="Search callsign (HamQTH)"
            value={callsign}
            onChange={(e) => setCallsign(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
          />
          <button onClick={handleSearch}>Locate</button>
        </div>
        {error && <span style={{ color: 'var(--error)' }}>{error}</span>}
      </div>
      <div className="layout">
        <div className="map-container">
          <MapContainer
            className="map"
            center={[20, 0]}
            zoom={2}
            minZoom={2}
            worldCopyJump
            zoomControl={false}
            scrollWheelZoom={false}
          >
            <ClickHandler />
            <TileLayer
              attribution='&copy; <a href="http://osm.org/copyright">OSM</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {source && (
              <Marker position={[source.lat, source.lng]} icon={sourceIcon}>
                <Tooltip>Source</Tooltip>
              </Marker>
            )}
            {dest && (
              <Marker position={[dest.lat, dest.lng]} icon={destIcon}>
                <Tooltip>Destination</Tooltip>
              </Marker>
            )}
            {path && <Polyline positions={path} color="#5ad0ff" />}
            <Pane name="overlay-pane" className="overlay-pane" style={{ pointerEvents: 'none' }}>
              {showGreyline && <GreylineLayer />}
              {showMuf && (
                <MufOverlay
                  url={`/api/kc2g/muf.svg`}
                  opacity={mufOpacity}
                  pane="overlay-pane"
                />
              )}
              {showPsk && <PskOverlay data={pskData} isReception={pskScope === 'reception'} />}
            </Pane>
            {beacons.map((b, idx) => {
              const isActive = activeBeacon?.index === idx;
              return (
                <CircleMarker
                  key={b.call}
                  center={[b.lat, b.lng]}
                  radius={isActive ? 10 : 6}
                  className={isActive ? 'active-beacon-marker' : ''}
                  pathOptions={{
                    color: isActive ? '#5ad0ff' : '#8aa8c5',
                    fillColor: isActive ? '#5ad0ff' : '#2b3b56',
                    fillOpacity: isActive ? 0.8 : 0.6,
                  }}
                >
                  <Tooltip>
                    <div>
                      <strong>{b.call}</strong>
                      <div>{b.locator}</div>
                      <div>{b.power}W</div>
                      <div>{b.frequencies.join(', ')} kHz</div>
                      {isActive && activeBeacon?.band && (
                        <div style={{ color: '#5ad0ff' }}>Active on {activeBeacon.band} ({activeBeacon.frequencyKHz} kHz)</div>
                      )}
                    </div>
                  </Tooltip>
                </CircleMarker>
              );
            })}
            {reporterPolylines.length > 0 && (
              <LayerGroup pane="shadowPane">
                {reporterPolylines.map((line, i) => (
                  <Polyline key={`rbn-${i}`} positions={line} color="#5ad0ff" weight={2} opacity={0.7} dashArray="4 4" />
                ))}
              </LayerGroup>
            )}
          </MapContainer>
          <MapControls defaultCenter={[20, 0]} defaultZoom={2} />
        </div>
        <aside className="panel">
          <OverlayControls
            selectedBand={selectedBand}
            onBandChange={setSelectedBand}
            showGreyline={showGreyline}
            onToggleGreyline={() => setShowGreyline((s) => !s)}
            showMuf={showMuf}
            onToggleMuf={() => setShowMuf((s) => !s)}
            mufOpacity={mufOpacity}
            onMufOpacityChange={setMufOpacity}
            psk={showPsk}
            onTogglePsk={() => setShowPsk((s) => !s)}
            pskMode={pskMode}
            onPskModeChange={setPskMode}
            pskBand={pskBand}
            onPskBandChange={setPskBand}
            pskWindow={pskWindow}
            onPskWindowChange={setPskWindow}
            pskScope={pskScope}
            onPskScopeChange={setPskScope}
            pskCallsign={pskCallsign}
            onPskCallsignChange={setPskCallsign}
          />
          {showPsk && (
            <div className="panel-section">
              <div className="section-header">
                <span>PSKReporter</span>
                {pskLoading && <span className="pill">Loading…</span>}
              </div>
              {pskError && <div className="pill" style={{ color: 'var(--error)' }}>{pskError}</div>}
              {!pskError && (
                <div className="stat">
                  <span>Scope</span>
                  <strong>{pskScope === 'reception' ? 'Reception of callsign' : 'Global activity'}</strong>
                  <span>Band</span>
                  <strong>{pskBand}</strong>
                  <span>Mode</span>
                  <strong>{pskMode}</strong>
                  <span>Window</span>
                  <strong>{pskWindow} min</strong>
                  {pskScope === 'reception' && (
                    <>
                      <span>Callsign</span>
                      <strong>{pskCallsign || '—'}</strong>
                    </>
                  )}
                  <span>Points</span>
                  <strong>{pskData.length}</strong>
                  <span>Legend</span>
                  <div className="legend">
                    {[ '#20304d', '#2f5f98', '#3b82f6', '#60a5fa', '#93c5fd', '#c7d2fe' ].map((c) => (
                      <span key={c} className="legend-swatch" style={{ background: c }} />
                    ))}
                    <span className="muted">Low → High</span>
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="panel-section">
            <div className="section-header">
              <span>Path Analysis</span>
              {distanceKm && <span className="pill">{distanceKm.toFixed(0)} km / {(distanceKm * 0.621371).toFixed(0)} mi</span>}
            </div>
            {source ? (
              <div className="stat">
                <span>Source</span>
                <strong>{source.lat.toFixed(2)}, {source.lng.toFixed(2)}</strong>
                <span>Destination</span>
                <strong>{dest ? `${dest.lat.toFixed(2)}, ${dest.lng.toFixed(2)}` : '—'}</strong>
                <span>MUF</span>
                <strong>{propagation ? `${propagation.muf} MHz` : '—'}</strong>
                <span>Best Band</span>
                <strong>{propagation ? `${propagation.bestBand} MHz` : '—'}</strong>
                <span>Confidence</span>
                <strong>{propagation ? `${Math.round(propagation.confidence * 100)}%` : '—'}</strong>
              </div>
            ) : (
              <div className="pill">Click map to drop Source, then Destination</div>
            )}
          </div>

          <div className="panel-section">
            <div className="section-header">
              <span>Active beacon</span>
            </div>
            {activeBeacon ? (
              <div className="active-beacon-card">
                <div>
                  <strong>{beacons[activeBeacon.index]?.call}</strong>
                  <div className="muted">{beacons[activeBeacon.index]?.locator}</div>
                </div>
                <div className="muted" style={{ textAlign: 'right' }}>
                  <div>{beacons[activeBeacon.index]?.power} W</div>
                  <div>{activeBeacon.band} · {activeBeacon.frequencyKHz} kHz</div>
                </div>
                {rbnMessage && <div className="pill" style={{ marginTop: 8 }}>{rbnMessage}</div>}
              </div>
            ) : (
              <div className="pill">Waiting for beacon data…</div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
