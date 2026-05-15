import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { Polygon } from 'react-leaflet';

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

  const subSolarLat = (decl * 180) / Math.PI;
  // Calculate sub-solar longitude.
  // 1440 minutes in a day = 360 degrees rotation.
  // 1 degree = 4 minutes.
  // Sun moves East to West (negative longitude direction).
  // At 00:00 UTC (fractionalDay=0), Sun is near 180 deg (Pacific).
  // So we start at 180 and subtract rotation.
  const solarTimeMin = (fractionalDay * 1440 + timeEq) % 1440;
  const subSolarLon = 180 - solarTimeMin / 4;

  const points = [];
  // Use more steps for smoothness
  const numSteps = steps; 
  
  for (let i = 0; i <= numSteps; i++) {
    const lon = -180 + (360 * i) / numSteps;
    // Hour angle is the angular distance between the sun's longitude and the current longitude
    // H = (Lon - SunLon) in radians
    const hourAngle = (lon - subSolarLon) * (Math.PI / 180);
    
    // Terminator latitude formula:
    // tan(lat) = -cos(H) / tan(decl)
    // lat = atan(-cos(H) / tan(decl))
    
    // Protect against decl=0 (Equinox) to avoid division by zero
    // Use a very small epsilon if decl is close to 0
    const safeDecl = Math.abs(decl) < 1e-6 ? (decl >= 0 ? 1e-6 : -1e-6) : decl;
    
    // Calculate lat in radians
    const latRad = Math.atan(-Math.cos(hourAngle) / Math.tan(safeDecl));
    const lat = latRad * (180 / Math.PI);
    
    points.push([lat, lon]);
  }

  // Determine closing direction based on season (Sun's declination)
  // If decl > 0 (Northern Summer), North Pole is Lit (Day). We want Night polygon.
  // Night is at South Pole. So we must enclose South (-90).
  // If decl < 0 (Northern Winter), North Pole is Dark (Night). We want Night polygon.
  // Night is at North Pole. So we must enclose North (90).
  
  // Note: 'points' goes from West (-180) to East (180).
  // To close the loop, we go from End (180) to Start (-180).
  // If we add [90, 180] then [90, -180], we trace the top edge (North).
  // If we add [-90, 180] then [-90, -180], we trace the bottom edge (South).
  
  // Closing Lat:
  // If subSolarLat > 0 (Summer in North), enclose South (-90).
  // If subSolarLat < 0 (Winter in North), enclose North (90).
  const closingLat = subSolarLat > 0 ? -90 : 90;
  
  const polygon = [
    ...points,
    [closingLat, 180],
    [closingLat, -180]
  ];

  return { polygon, subSolarLat, subSolarLon };
}

export default function GreylineLayer({ color = '#2fb3e6', opacity = 0.28 }) {
  // Initialize state with null or initial calculation
  // Since computeNightPolygon is pure, we can call it initially
  const [data, setData] = useState(() => computeNightPolygon());

  useEffect(() => {
    // Update every minute
    const id = setInterval(() => {
      setData(computeNightPolygon());
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const positions = useMemo(() => data ? data.polygon : [], [data]);
  
  if (!data) return null;

  return (
    <Polygon
      positions={positions}
      pathOptions={{ color, weight: 1, opacity: 0.6, fillOpacity: opacity, fillColor: color }}
      interactive={false}
    />
  );
}

GreylineLayer.propTypes = {
  color: PropTypes.string,
  opacity: PropTypes.number,
};
