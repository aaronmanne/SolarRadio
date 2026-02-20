import { useEffect, useMemo, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, CircleMarker } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './index.css';
import L from 'leaflet';
import axios from 'axios';
import socket from './socket';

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


function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function greatCircle(lat1, lon1, lat2, lon2, numPoints = 64) {
  const toRad = (d) => (d * Math.PI) / 180;
  const toDeg = (r) => (r * 180) / Math.PI;
  const φ1 = toRad(lat1);
  const λ1 = toRad(lon1);
  const φ2 = toRad(lat2);
  const λ2 = toRad(lon2);
  const d = 2 * Math.asin(Math.sqrt(Math.sin((φ2 - φ1) / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin((λ2 - λ1) / 2) ** 2));
  const points = [];
  for (let i = 0; i <= numPoints; i++) {
    const f = i / numPoints;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(φ1) * Math.cos(λ1) + B * Math.cos(φ2) * Math.cos(λ2);
    const y = A * Math.cos(φ1) * Math.sin(λ1) + B * Math.cos(φ2) * Math.sin(λ2);
    const z = A * Math.sin(φ1) + B * Math.sin(φ2);
    const φi = Math.atan2(z, Math.sqrt(x ** 2 + y ** 2));
    const λi = Math.atan2(y, x);
    points.push([toDeg(φi), toDeg(λi)]);
  }
  return points;
}

function App() {
  const [source, setSource] = useState(null);
  const [dest, setDest] = useState(null);
  const [beacons, setBeacons] = useState([]);
  const [activeBeacon, setActiveBeacon] = useState(null);
  const [callsign, setCallsign] = useState('');
  const [propagation, setPropagation] = useState(null);
  const [distanceKm, setDistanceKm] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    axios.get('/api/beacons').then((res) => setBeacons(res.data.beacons));
    axios.get('/api/beacons/active').then((res) => setActiveBeacon(res.data.active));
    const onActive = (data) => setActiveBeacon(data);
    socket.on('beacon:active', onActive);
    return () => socket.off('beacon:active', onActive);
  }, []);

  const handleMapClick = useCallback(
    (e) => {
      const { lat, lng } = e.latlng;
      if (!source || (source && dest)) {
        setSource({ lat, lng });
        setDest(null);
        setPropagation(null);
        setDistanceKm(null);
      } else {
        setDest({ lat, lng });
      }
    },
    [source, dest]
  );

  useEffect(() => {
    if (source && dest) {
      const km = haversine(source.lat, source.lng, dest.lat, dest.lng);
      setDistanceKm(km);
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
    }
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
    } catch (err) {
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
