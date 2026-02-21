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
import PropagationHeatmap from './components/PropagationHeatmap';
import { PROPAGATION_BANDS } from './constants/propagation';

const PSK_MODES = ['ALL', 'FT8', 'FT4', 'WSPR', 'JT65', 'JT9', 'PSK31', 'JS8CALL'];
const PSK_WINDOWS = [15, 30, 60, 120];
const PSK_BANDS = ['ALL','160m','80m','60m','40m','30m','20m','17m','15m','12m','10m','6m','2m','70cm'];

const LINK_BUDGET_BANDS = ['80m', '60m', '40m', '30m', '20m', '17m', '15m', '12m', '10m'];
const BAND_CENTERS = {
  '80m': 3.75,
  '60m': 5.35,
  '40m': 7.15,
  '30m': 10.125,
  '20m': 14.175,
  '17m': 18.118,
  '15m': 21.225,
  '12m': 24.940,
  '10m': 28.850
};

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

function getBandFromFrequency(mhz) {
  if (!mhz) return '—';
  const freq = parseFloat(mhz);
  
  // Strict ranges first
  if (freq >= 1.8 && freq <= 2.0) return '160m';
  if (freq >= 3.5 && freq <= 4.0) return '80m';
  if (freq >= 5.3 && freq <= 5.45) return '60m';
  if (freq >= 7.0 && freq <= 7.3) return '40m';
  if (freq >= 10.1 && freq <= 10.15) return '30m';
  if (freq >= 14.0 && freq <= 14.35) return '20m';
  if (freq >= 18.068 && freq <= 18.168) return '17m';
  if (freq >= 21.0 && freq <= 21.45) return '15m';
  if (freq >= 24.89 && freq <= 24.99) return '12m';
  if (freq >= 28.0 && freq <= 29.7) return '10m';
  if (freq >= 50.0 && freq <= 54.0) return '6m';
  if (freq >= 144.0 && freq <= 148.0) return '2m';
  if (freq >= 420.0 && freq <= 450.0) return '70cm';

  // Loose matching for simplified integer inputs (e.g. from server/propagation.js)
  // Check within +/- 0.5 MHz of standard integer band centers
  if (Math.abs(freq - 1.8) < 0.2) return '160m';
  if (Math.abs(freq - 3.5) < 0.5) return '80m';
  if (Math.abs(freq - 5.3) < 0.2) return '60m';
  if (Math.abs(freq - 7.0) < 0.3) return '40m';
  if (Math.abs(freq - 10.1) < 0.2 || Math.abs(freq - 10.0) < 0.2) return '30m';
  if (Math.abs(freq - 14.0) < 0.4) return '20m';
  if (Math.abs(freq - 18.1) < 0.2 || Math.abs(freq - 18.0) < 0.2) return '17m';
  if (Math.abs(freq - 21.0) < 0.5) return '15m';
  if (Math.abs(freq - 24.9) < 0.2 || Math.abs(freq - 24.0) < 1.0) return '12m';
  if (Math.abs(freq - 28.0) < 2.0) return '10m';

  return `${freq.toFixed(1)} MHz`;
}

// S-Unit Helper Functions
// Standard HF: S9 = -73dBm, S0 = -127dBm (6dB per S-unit)
// Above S9, we usually measure in dB (S9+10, S9+20, etc.)
// We will map slider values 0-15 to these values.
// 0-9: S0-S9
// 10: S9+10
// 11: S9+20
// ... and so on? Or maybe we just stick to 10 and 11 being +10 and +20.
// Let's allow the slider to go up to 12 (S9+30) to be safe, or just 11 for +20.
// Prompt says "S0 to S9+20". So 0-11 seems sufficient.
// 0=S0, 9=S9, 10=S9+10, 11=S9+20.

function sUnitToDbm(s) {
  if (s <= 9) {
    return -127 + (s * 6);
  }
  // For s > 9, each step is +10dB
  return -73 + ((s - 9) * 10);
}

function dbmToSUnit(dbm) {
  if (dbm <= -73) {
    // S0 to S9 range
    const s = Math.round((dbm + 127) / 6);
    return Math.max(0, Math.min(9, s));
  }
  // Above S9
  const over = dbm + 73;
  const steps = Math.round(over / 10);
  return 9 + steps;
}

function getSUnitLabel(s) {
  if (s <= 9) return `S${s}`;
  return `S9+${(s - 9) * 10}dB`;
}

function getInitialNoiseForBand(band) {
  // Simple lookup for default noise floors
  if (!band) return -115; // Default generic
  if (['160m', '80m', '60m'].includes(band)) return -95; // ~S5
  if (['40m', '30m'].includes(band)) return -105; // ~S3
  return -115; // ~S1-S2 for 20m and up
}

const IBP_BEACONS_LIST = [
  '4U1UN', 'VE8AT', 'W6WX', 'KH6WO', 'ZL6B', 'VK6RBP', 'JA2IGY', 'RR9O', 
  'VR2B', '4S7B', 'ZS6DN', '5Z4B', '4X6TU', 'OH2B', 'CS3B', 'LU4AA', 'OA4B', 'YV5B'
];

function App() {
  const [source, setSource] = useState(null);
  const [dest, setDest] = useState(null);
  const [beacons, setBeacons] = useState([]);
  const [activeBeacon, setActiveBeacon] = useState(null);
  const [recentBeacons, setRecentBeacons] = useState(() => 
    IBP_BEACONS_LIST.map(call => ({
      beacon: { call }, // Placeholder until we get real data
      timestamp: null,
      band: null,
      frequencyKHz: null
    }))
  );
  const [lastHeardAt, setLastHeardAt] = useState(null);
  const [callsign, setCallsign] = useState('');
  const [propagation, setPropagation] = useState(null);
  const [error, setError] = useState('');
  const [showGreyline, setShowGreyline] = useState(true);
  const [showMuf, setShowMuf] = useState(false);
  const [overlayOpacity, setOverlayOpacity] = useState(0.2);
  const [showPsk, setShowPsk] = useState(false);
  const [pskData, setPskData] = useState([]);
  const [pskMode, setPskMode] = useState('ALL');
  const [pskBand, setPskBand] = useState('ALL');
  const [pskWindow, setPskWindow] = useState(30);
  const [pskScope, setPskScope] = useState('global');
  const [pskCallsign, setPskCallsign] = useState('');
  const [pskLoading, setPskLoading] = useState(false);
  const [pskError, setPskError] = useState('');
  const [pskMessage, setPskMessage] = useState('');
  const [rbnReporters, setRbnReporters] = useState([]);
  const [rbnMessage, setRbnMessage] = useState('');
  const [rbnPartial, setRbnPartial] = useState(false);
  const [mapCenter, setMapCenter] = useState(null);

  // Link Budget State
  const [txPower, setTxPower] = useState(100);
  const [antGain, setAntGain] = useState(0);
  // Default to -115 dBm (S2)
  const [rxNoise, setRxNoise] = useState(-115);
  const [selectedLinkBand, setSelectedLinkBand] = useState('20m'); // Default
  const [linkBudget, setLinkBudget] = useState(null);

  useEffect(() => {
    // When propagation (path) changes, reset defaults based on new band/distance
    if (!propagation || !propagation.bestBand) return;
    
    console.log('Recalculating Tx Power for new propagation path:', propagation);

    // 1. Determine Optimal Band and set as selected
    const optimalBandName = getBandFromFrequency(propagation.bestBand);
    // If the optimal band isn't in our list (e.g. 160m or 6m), default to 20m or keep as is if valid
    const validBand = LINK_BUDGET_BANDS.includes(optimalBandName) ? optimalBandName : '20m';
    setSelectedLinkBand(validBand);

    // 2. Update Noise Floor to best guess for the new band
    const newNoiseDbm = getInitialNoiseForBand(validBand);
    
    // update noise state
    setRxNoise(newNoiseDbm);

    // 3. Update Tx Power to achieve ~10dB SNR ("Good" viability)
    // We use the NEW noise floor for calculation, not the state (which may be stale in this render cycle)
    if (propagation.distanceKm) {
      const freqMHz = BAND_CENTERS[validBand] || propagation.bestBand;
      const distKm = propagation.distanceKm;
      
      // Calculate FSPL
      const fspl = 32.44 + 20 * Math.log10(freqMHz) + 20 * Math.log10(distKm);

      // Excess Path Loss (Refined for Multi-Hop)
      const systemLoss = 15;
      const hopCount = Math.max(1, Math.ceil(distKm / 3500));
      const perHopLoss = 8 * Math.pow(14 / freqMHz, 1.5);
      const groundReflectLoss = (hopCount > 1) ? (hopCount - 1) * 3 : 0;
      const excessLoss = systemLoss + (hopCount * perHopLoss) + groundReflectLoss;
      const totalPathLoss = fspl + excessLoss;
      
      // Target SNR = 10dB ("Good")
      // Formula: ReqTxPower(dBm) = TargetSNR + Noise(dBm) - AntGain(dB) + TotalPathLoss(dB)
      const targetSnr = 10;
      // We use current antGain state (preserved)
      const reqTxPowerDbm = targetSnr + newNoiseDbm - antGain + totalPathLoss;
      
      // Convert dBm to Watts (dBm - 30 = dBW)
      const reqTxPowerWatts = Math.pow(10, (reqTxPowerDbm - 30) / 10);
      
      // Clamp to slider range (1 - 200W)
      let newTxPower = Math.ceil(reqTxPowerWatts);
      if (newTxPower < 1) newTxPower = 1;
      if (newTxPower > 200) newTxPower = 200;
      
      console.log('New calculated Tx Power:', newTxPower, 'W (based on', distKm.toFixed(1), 'km)');
      setTxPower(newTxPower);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propagation]); // Only run when propagation object changes (new path), NOT when antGain changes!

  const upsertActiveBeacon = useCallback((payload) => {
    if (!payload || !payload.beacon) return;
    const timestamp = payload.timestamp || new Date().toISOString();
    
    // We only care if it's one of our 18 monitored beacons
    if (!IBP_BEACONS_LIST.includes(payload.beacon.call)) return;

    setActiveBeacon({ ...payload, timestamp });
    setLastHeardAt(timestamp);
    
    setRecentBeacons(prev => {
      // Create a map for easy lookup
      const map = new Map(prev.map(b => [b.beacon.call, b]));
      
      // Update the specific beacon
      map.set(payload.beacon.call, { 
        ...map.get(payload.beacon.call),
        ...payload, 
        timestamp 
      });

      // Convert back to array and sort by recency
      return Array.from(map.values()).sort((a, b) => {
        if (!a.timestamp) return 1;
        if (!b.timestamp) return -1;
        return new Date(b.timestamp) - new Date(a.timestamp);
      });
    });
  }, []);

  useEffect(() => {
    axios.get('/api/beacons').then((res) => setBeacons(res.data.beacons));
    axios.get('/api/beacons/active').then((res) => upsertActiveBeacon(res.data.active));
    const onActive = (data) => upsertActiveBeacon(data);
    socket.on('beacon:active', onActive);
    return () => socket.off('beacon:active', onActive);
  }, [upsertActiveBeacon]);

  useEffect(() => {
    async function fetchRbn() {
      if (!activeBeacon?.beacon?.call) {
         setRbnReporters([]);
         setRbnMessage('');
         setRbnPartial(false);
         return;
       }
       try {
         const res = await axios.get('/api/rbn/active', { params: { call: activeBeacon.beacon.call } });
         setRbnReporters(res.data.reporters || []);
         setRbnMessage(res.data.message || '');
         setRbnPartial(Boolean(res.data.partial));
       } catch (err) {
         if (err?.response?.status === 503) {
           setRbnReporters([]);
           setRbnMessage('RBN not configured');
           setRbnPartial(false);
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
      setPskMessage('');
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
        if (!cancelled) {
          const points = res.data.points || [];
          const total = res.data.total ?? points.length;
          const metaMessage = res.data?.meta?.message;
          if (metaMessage) setPskMessage(metaMessage);
          else if (total === 0) setPskMessage('PSKReporter returned no reports for this selection');
          setPskData(points);
        }
      } catch (err) {
        if (!cancelled) {
          const friendly = err?.response?.data?.message || 'Failed to load PSKReporter';
          setPskError(friendly);
          setPskMessage(err?.response?.data?.meta?.message || '');
          setPskData([]);
        }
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



  const onSourceDragEnd = useCallback((e) => {
    const { lat, lng } = e.target.getLatLng();
    setSource({ lat, lng });
  }, []);

  const onDestDragEnd = useCallback((e) => {
    const { lat, lng } = e.target.getLatLng();
    setDest({ lat, lng });
  }, []);

  const sourceEventHandlers = useMemo(
    () => ({
      dragend: onSourceDragEnd,
    }),
    [onSourceDragEnd],
  );

  const destEventHandlers = useMemo(
    () => ({
      dragend: onDestDragEnd,
    }),
    [onDestDragEnd],
  );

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

  useEffect(() => {
    if (!propagation || !propagation.distanceKm) {
      setLinkBudget(null);
      return;
    }

    const freqMHz = BAND_CENTERS[selectedLinkBand] || 14.175;
    const distKm = propagation.distanceKm;
    
    // Free Space Path Loss (FSPL) formula
    const fspl = 32.44 + 20 * Math.log10(freqMHz) + 20 * Math.log10(distKm);

    // Excess Path Loss (Refined for Multi-Hop)
    
    // 1. System Loss (Hardware + Polarization): Increased to 15dB
    const systemLoss = 15;
    
    // 2. Hop Count Estimation (Simple F-layer model ~3500km max per hop)
    // Long hops are harder, but 3000km is likely 1 long hop or 2 medium ones.
    const hopCount = Math.max(1, Math.ceil(distKm / 3500));
    
    // 3. Per-Hop Loss (Absorption + Scatter)
    // Stronger frequency dependence: Lower bands absorb much more.
    // Base loss per hop ~8dB at 14MHz, scaling with frequency
    // Formula: 8 * (14 / freqMHz)^1.5
    // e.g. 7MHz -> 8 * 2.8 = 22dB per hop. 28MHz -> 8 * 0.35 = 3dB.
    const perHopLoss = 8 * Math.pow(14 / freqMHz, 1.5);
    
    // 4. Ground Reflection Loss (only if > 1 hop)
    // Typically 2-4dB per ground bounce.
    const groundReflectLoss = (hopCount > 1) ? (hopCount - 1) * 3 : 0;
    
    const excessLoss = systemLoss + (hopCount * perHopLoss) + groundReflectLoss;
    const totalPathLoss = fspl + excessLoss;
    
    // Convert Watts to dBm
    const txPowerdBm = 10 * Math.log10(txPower * 1000);
    
    // Rx Power = Tx Power (dBm) + Gain (dB) - Path Loss (dB)
    const rxPower = txPowerdBm + parseFloat(antGain) - totalPathLoss;
    
    // SNR = Rx Power (dBm) - Noise Floor (dBm)
    const snr = rxPower - rxNoise;

    // Required Power for 10dB SNR
    const reqPowerdBm = 10 + rxNoise - parseFloat(antGain) + totalPathLoss;
    const reqPowerWatts = Math.pow(10, reqPowerdBm / 10) / 1000;

    // MUF Check
    const muf = propagation.muf || 0;
    const isAboveMuf = freqMHz > (muf * 1.1); // 10% margin for "maybe"

    let viability = 'No Copy';
    let color = '#ff4d4d'; // Red
    
    if (isAboveMuf) {
      viability = 'No Copy (Freq > MUF)';
      color = '#888'; // Grey/Red
    } else if (snr > 20) {
      viability = 'Excellent';
      color = '#00cc66'; // Green
    } else if (snr > 10) {
      viability = 'Good';
      color = '#ffcc00'; // Yellow
    } else if (snr > 0) {
      viability = 'Marginal';
      color = '#ff9933'; // Orange
    }

    setLinkBudget({
      fspl: totalPathLoss.toFixed(1),
      rxPower: rxPower.toFixed(1),
      snr: snr.toFixed(1),
      reqPower: reqPowerWatts < 1 ? (reqPowerWatts * 1000).toFixed(0) + ' mW' : reqPowerWatts.toFixed(1) + ' W',
      viability,
      color
    });
  }, [propagation, txPower, antGain, rxNoise, selectedLinkBand]);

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

  const rbnDisplayMessage = useMemo(() => {
    if (rbnMessage === 'RBN not configured') return rbnMessage;
    if (rbnPartial) {
      if (rbnReporters.length === 0) return 'No RBN spots yet';
      return 'RBN data may be partial';
    }
    if (!rbnMessage) return '';
    if (rbnMessage.toLowerCase().includes('timed out')) return '';
    return rbnMessage;
  }, [rbnMessage, rbnPartial, rbnReporters.length]);

  const formatLastHeard = useCallback((ts) => {
    if (!ts) return '—';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, { hour12: false, timeZoneName: 'short' });
  }, []);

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
            center={[21.5, -80]}
            zoom={4}
            minZoom={1}
            worldCopyJump
            zoomControl={false}
            scrollWheelZoom={true}
            doubleClickZoom={false}
          >
            <ClickHandler />
            <TileLayer
              attribution='&copy; <a href="http://osm.org/copyright">OSM</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {source && (
              <Marker
                position={[source.lat, source.lng]}
                icon={sourceIcon}
                draggable={true}
                eventHandlers={sourceEventHandlers}
              >
                <Tooltip>Source</Tooltip>
              </Marker>
            )}
            {dest && (
              <Marker
                position={[dest.lat, dest.lng]}
                icon={destIcon}
                draggable={true}
                eventHandlers={destEventHandlers}
              >
                <Tooltip>Destination</Tooltip>
              </Marker>
            )}
            {path && <Polyline positions={path} color={linkBudget?.color || "#5ad0ff"} />}
            <Pane name="overlay-pane" className="overlay-pane" style={{ pointerEvents: 'none' }}>
              {showGreyline && <GreylineLayer />}
              {showMuf && (
                <MufOverlay
                  url={`/api/kc2g/muf.svg`}
                  opacity={overlayOpacity}
                  pane="overlay-pane"
                />
              )}
              {showPsk && <PskOverlay data={pskData} isReception={pskScope === 'reception'} />}
              <PropagationHeatmap 
                enabled={true} 
                selectedBands={[selectedLinkBand]} 
                opacity={overlayOpacity}
              />
            </Pane>
            {beacons.map((b) => {
              const isActive = activeBeacon?.beacon?.call === b.call;
              const isDimmed = activeBeacon && !isActive;
              const lastHeard = isActive ? formatLastHeard(lastHeardAt) : null;
              
              return (
                <CircleMarker
                  key={b.call}
                  center={[b.lat, b.lng]}
                  radius={isActive ? 10 : 6}
                  className={isActive ? 'active-beacon-marker beacon-pulse' : (isDimmed ? 'beacon-marker dimmed' : 'beacon-marker')}
                  pathOptions={{
                    color: isActive ? '#5ad0ff' : (isDimmed ? '#445566' : '#8aa8c5'),
                    fillColor: isActive ? '#5ad0ff' : (isDimmed ? '#1a2233' : '#2b3b56'),
                    fillOpacity: isActive ? 0.8 : (isDimmed ? 0.4 : 0.6),
                    weight: isDimmed ? 1 : 3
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
                      {isActive && (
                        <div className="muted">Last heard: {lastHeard}</div>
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
            <MapControls defaultCenter={[21.5, -80]} defaultZoom={4} mapCenter={mapCenter} />
          </MapContainer>
        </div>
        <aside className="panel">
          <div className="panel-columns">
            <div className="panel-column">
              <OverlayControls
                showGreyline={showGreyline}
                onToggleGreyline={() => setShowGreyline((s) => !s)}
                showMuf={showMuf}
                onToggleMuf={() => setShowMuf((s) => !s)}
                overlayOpacity={overlayOpacity}
                onOverlayOpacityChange={setOverlayOpacity}
                psk={showPsk}
                onTogglePsk={() => setShowPsk((s) => !s)}
              />
              {showPsk && (
                <div className="panel-section">
                  <div className="section-header">
                    <span>PSKReporter</span>
                    {pskLoading && <span className="pill">Loading…</span>}
                  </div>
                  <div className="control-group" style={{ marginBottom: 16 }}>
                    <div className="control-row">
                      <label>Scope</label>
                      <select value={pskScope} onChange={(e) => setPskScope(e.target.value)}>
                        <option value="global">Global activity</option>
                        <option value="reception">Reception of callsign</option>
                      </select>
                    </div>
                    <div className="control-row">
                      <label>Band</label>
                      <select value={pskBand} onChange={(e) => setPskBand(e.target.value)}>
                        {PSK_BANDS.map((b) => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                    <div className="control-row">
                      <label>Mode</label>
                      <select value={pskMode} onChange={(e) => setPskMode(e.target.value)}>
                        {PSK_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                    <div className="control-row">
                      <label>Window</label>
                      <select value={pskWindow} onChange={(e) => setPskWindow(Number(e.target.value))}>
                        {PSK_WINDOWS.map((w) => <option key={w} value={w}>{w} min</option>)}
                      </select>
                    </div>
                    {pskScope === 'reception' && (
                      <div className="control-row">
                        <label>Callsign</label>
                        <input
                          type="text"
                          placeholder="N0CALL"
                          value={pskCallsign}
                          onChange={(e) => setPskCallsign(e.target.value.toUpperCase())}
                        />
                      </div>
                    )}
                  </div>
                  {pskError && <div className="pill" style={{ color: 'var(--error)' }}>{pskError}</div>}
                  {!pskError && (
                    <div className="stat">
                      <span>Points</span>
                      <strong>{pskData.length}</strong>
                      {pskMessage && (
                        <>
                          <span>Status</span>
                          <strong className="muted">{pskMessage}</strong>
                        </>
                      )}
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
                  <>
                    <div className="stat">
                      <span>Source</span>
                      <strong>{source.lat.toFixed(2)}, {source.lng.toFixed(2)}</strong>
                      <span>Destination</span>
                      <strong>{dest ? `${dest.lat.toFixed(2)}, ${dest.lng.toFixed(2)}` : '—'}</strong>
                      <span>MUF</span>
                      <strong>{propagation ? `${propagation.muf} MHz` : '—'}</strong>
                      <span>Optimal Band</span>
                      <strong>{propagation ? getBandFromFrequency(propagation.bestBand) : '—'}</strong>
                      <span>Confidence</span>
                      <strong>{propagation ? `${Math.round(propagation.confidence * 100)}%` : '—'}</strong>
                    </div>
                    {dest && propagation && (
                      <div className="stat" style={{ marginTop: '10px', borderTop: '1px solid var(--border)', paddingTop: '10px' }}>
                        <div className="section-header" style={{ gridColumn: '1 / -1', marginBottom: '8px' }}>
                          <span>Link Budget</span>
                        </div>
                        <div style={{ height: '8px', gridColumn: '1 / -1' }}></div>

                        <span>Band</span>
                        <select 
                          value={selectedLinkBand} 
                          onChange={(e) => setSelectedLinkBand(e.target.value)}
                          style={{ width: '100%', marginBottom: '8px' }}
                        >
                          {LINK_BUDGET_BANDS.map(b => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>

                        <span>Tx Power</span>
                        <strong style={{ textAlign: 'right' }}>{txPower} W</strong>
                        <input 
                          type="range" 
                          min="1"
                          max="200"
                          step="1"
                          value={txPower} 
                          onChange={(e) => setTxPower(Number(e.target.value))}
                          style={{ gridColumn: '1 / -1', width: '100%', marginBottom: '8px' }}
                        />

                        <span>Ant. Gain</span>
                        <strong style={{ textAlign: 'right' }}>{antGain > 0 ? '+' : ''}{antGain} dB</strong>
                        <input 
                          type="range" 
                          min="-10"
                          max="15"
                          step="0.5"
                          value={antGain} 
                          onChange={(e) => setAntGain(Number(e.target.value))}
                          style={{ gridColumn: '1 / -1', width: '100%', marginBottom: '8px' }}
                        />

                        <span>Noise Floor</span>
                        <strong style={{ textAlign: 'right' }}>{getSUnitLabel(dbmToSUnit(rxNoise))} ({rxNoise} dBm)</strong>
                        <input 
                          type="range" 
                          min="0"
                          max="11"
                          step="1"
                          value={dbmToSUnit(rxNoise)} 
                          onChange={(e) => {
                            setRxNoise(sUnitToDbm(Number(e.target.value)));
                          }}
                          style={{ gridColumn: '1 / -1', width: '100%' }}
                        />
                        
                        {linkBudget && (
                          <>
                            <div style={{ height: '16px', gridColumn: '1 / -1' }}></div>
                            <span>Path Loss</span>
                            <strong>{linkBudget.fspl} dB</strong>
                            <span>Rx Power</span>
                            <strong>{linkBudget.rxPower} dBm</strong>
                            <span>SNR</span>
                            <strong style={{ color: linkBudget.color }}>{linkBudget.snr} dB</strong>
                            <span>Viability</span>
                            <strong style={{ color: linkBudget.color }}>{linkBudget.viability}</strong>
                            <span>Req. Power (10dB)</span>
                            <strong>{linkBudget.reqPower}</strong>
                          </>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="pill">Click map to drop Source, then Destination</div>
                )}
              </div>
            </div>
            <div className="panel-column">
              <div className="panel-section">
                <div className="section-header">
                  <span>Live Beacons</span>
                </div>
                {recentBeacons.length > 0 ? (
                  <div className="beacon-list" style={{ display: 'grid', gap: 8 }}>
                    {recentBeacons.map((item, i) => {
                      const b = item.beacon;
                      if (!b) return null;
                      const isLatest = i === 0;
                      return (
                        <div 
                          key={`${b.call}-${item.timestamp}-${i}`} 
                          className={`active-beacon-card ${isLatest ? 'latest' : ''}`}
                          onClick={() => {
                            if (b.lat !== undefined && b.lng !== undefined) {
                              setMapCenter([b.lat, b.lng]);
                            }
                            setActiveBeacon(item);
                          }}
                          style={{ 
                            cursor: 'pointer',
                            opacity: isLatest ? 1 : 0.85, 
                            transform: isLatest ? 'scale(1)' : 'scale(0.99)',
                            transition: 'all 0.2s ease',
                            border: isLatest ? '1px solid var(--accent)' : '1px solid var(--border)',
                            display: 'grid',
                            gridTemplateColumns: '1fr auto',
                            gap: 8,
                            padding: 10,
                            position: 'relative',
                            zIndex: isLatest ? 2 : 1
                          }}
                        >
                          <div>
                            <strong style={{ color: isLatest ? 'var(--accent)' : 'inherit' }}>{b.call}</strong>
                            <div className="muted">{b.locator}</div>
                          </div>
                          <div className="muted" style={{ textAlign: 'right', fontSize: '0.85rem' }}>
                            <div>{b.power} W</div>
                          {item.band && item.frequencyKHz ? (
                            <div>{item.band} · {item.frequencyKHz} kHz</div>
                          ) : (
                            <div>No recent reports</div>
                          )}
                          <div>{item.timestamp ? formatLastHeard(item.timestamp) : '—'}</div>
                        </div>
                          {isLatest && rbnDisplayMessage && (
                            <div className="pill" style={{ marginTop: 4, gridColumn: '1 / -1', fontSize: '0.8rem' }}>{rbnDisplayMessage}</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="pill">Waiting for beacon data…</div>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default App;
