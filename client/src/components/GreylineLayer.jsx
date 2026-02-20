import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Polygon, Tooltip } from 'react-leaflet';

// Compute greyline terminator polygon (night region) for current time
// based on simplified solar position calculation.
function computeNightPolygon(steps = 720) {
  const now = new Date();
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;

  // Equation of time & declination approximation (NOAA / SPA simplified)
  const dayOfYear = Math.floor(
    (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      Date.UTC(now.getUTCFullYear(), 0, 0)) /
      86400000
  );

  const fractionalDay =
    (now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600) /
    24;

  const gamma = 2 * Math.PI * (dayOfYear - 1 + fractionalDay) / 365;

  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const timeEq =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  const subSolarLat = decl * deg;
  const subSolarLon = -((fractionalDay * 1440 + timeEq) % 1440) / 4; // degrees

  const points = [];
  for (let i = 0; i < steps; i += 1) {
    const lon = -180 + (360 * i) / (steps - 1);
    const hourAngle = ((lon - subSolarLon) * rad + Math.PI) % (2 * Math.PI) - Math.PI;
    const lat = Math.atan(-Math.cos(hourAngle) / Math.tan(decl)) * deg;
    points.push([lat, lon]);
  }

  // Build polygon covering night side (terminator line + poles)
  const polygon = [
    ...points,
    [90, 180],
    [90, -180],
  ];

  return { polygon, subSolarLat, subSolarLon };
}

const tooltipStyle = {
  background: 'rgba(11, 18, 33, 0.9)',
  color: '#e6edf3',
  borderRadius: '8px',
  border: '1px solid rgba(255,255,255,0.08)',
};

export default function GreylineLayer({ color = '#2fb3e6', opacity = 0.28 }) {
  const [{ polygon }, setData] = useState(() => computeNightPolygon());

  useEffect(() => {
    const id = setInterval(() => {
      setData(computeNightPolygon());
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const positions = useMemo(() => polygon, [polygon]);

  return (
    <Polygon
      positions={positions}
      pathOptions={{ color, weight: 1, opacity: 0.6, fillOpacity: opacity, fillColor: color }}
      interactive={false}
    >
      <Tooltip direction="top" sticky offset={[0, -8]} opacity={0.95} className="greyline-tooltip">
        <div style={tooltipStyle}>
          <strong>Greyline</strong>
          <div>Night region updated every minute</div>
        </div>
      </Tooltip>
    </Polygon>
  );
}

GreylineLayer.propTypes = {
  color: PropTypes.string,
  opacity: PropTypes.number,
};
