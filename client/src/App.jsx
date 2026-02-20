import { useEffect, useMemo, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, CircleMarker } from 'react-leaflet';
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

  useEffect(() => {
    axios.get('/api/beacons').then((res) => setBeacons(res.data.beacons));
    axios.get('/api/beacons/active').then((res) => setActiveBeacon(res.data.active));
    const onActive = (data) => setActiveBeacon(data);
    socket.on('beacon:active', onActive);
    return () => socket.off('beacon:active', onActive);
  }, []);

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
            whenCreated={(map) => {
              map.on('click', handleMapClick);
            }}
          >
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
            {showGreyline && <GreylineLayer />}
            {showMuf && (
              <MufOverlay
                url={`https://prop.kc2g.com/renders/current/mufd-normal-now.svg`}
                opacity={mufOpacity}
              />
            )}
            {showPsk && <PskOverlay data={pskData} isReception={pskScope === 'reception'} />}
            {beacons.map((b, idx) => {
              const isActive = activeBeacon?.index === idx;
              return (
                <CircleMarker
                  key={b.call}
                  center={[b.lat, b.lng]}
                  radius={isActive ? 10 : 6}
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
          </MapContainer>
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
              <span>Beacons (NCDXF)</span>
              {activeBeacon && (
                <span className="pill">
                  Active: {beacons[activeBeacon.index]?.call} · {activeBeacon.band} ({activeBeacon.frequencyKHz} kHz)
                </span>
              )}
            </div>
            <div className="beacon-list">
              {beacons.map((b, idx) => {
                const isActive = activeBeacon?.index === idx;
                return (
                  <div className={`beacon-item ${isActive ? 'active' : ''}`} key={b.call}>
                    <div>
                      <strong>{b.call}</strong>
                      <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>{b.locator}</div>
                    </div>
                    <div style={{ textAlign: 'right', color: 'var(--muted)', fontSize: '0.9rem' }}>
                      <div>{b.power} W</div>
                      <div>{b.frequencies.join(', ')} kHz</div>
                      {isActive && activeBeacon?.band && (
                        <div style={{ color: '#5ad0ff' }}>{activeBeacon.band} · {activeBeacon.frequencyKHz} kHz</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
