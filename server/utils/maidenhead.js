// Convert Maidenhead locator (e.g., FN31pr) to lat/lon (center of square)
// Supports 4, 6, or 8 character locators.
export function locatorToLatLon(locator) {
  if (!locator || typeof locator !== 'string') return null;
  const loc = locator.trim().toUpperCase();
  if (loc.length < 4) return null;

  const A = 'A'.charCodeAt(0);

  const fieldLon = (loc.charCodeAt(0) - A) * 20 - 180;
  const fieldLat = (loc.charCodeAt(1) - A) * 10 - 90;

  const squareLon = parseInt(loc[2], 10) * 2;
  const squareLat = parseInt(loc[3], 10) * 1;
  if (Number.isNaN(squareLon) || Number.isNaN(squareLat)) return null;

  let lon = fieldLon + squareLon;
  let lat = fieldLat + squareLat;
  let lonSpan = 2;
  let latSpan = 1;

  if (loc.length >= 6) {
    const subsLon = (loc.charCodeAt(4) - A) * (lonSpan / 24);
    const subsLat = (loc.charCodeAt(5) - A) * (latSpan / 24);
    lon += subsLon;
    lat += subsLat;
    lonSpan /= 24;
    latSpan /= 24;
  }

  if (loc.length >= 8) {
    const extLon = parseInt(loc[6], 10) * (lonSpan / 10);
    const extLat = parseInt(loc[7], 10) * (latSpan / 10);
    if (!Number.isNaN(extLon) && !Number.isNaN(extLat)) {
      lon += extLon;
      lat += extLat;
      lonSpan /= 10;
      latSpan /= 10;
    }
  }

  // return center of the square
  return {
    lat: lat + latSpan / 2,
    lon: lon + lonSpan / 2,
  };
}

export default locatorToLatLon;
