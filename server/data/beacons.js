export const NCDXF_BEACONS = [
  { name: '4U1UN', call: '4U1UN', lat: 40.7484, lng: -73.9857, locator: 'FN30as', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'VE8AT', call: 'VE8AT', lat: 62.2806, lng: -114.3737, locator: 'DP22tw', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'W6WX', call: 'W6WX', lat: 37.3417, lng: -121.6420, locator: 'CM97bd', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'KH6RS', call: 'KH6RS', lat: 21.3000, lng: -157.8167, locator: 'BL11cg', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'ZL6B', call: 'ZL6B', lat: -40.9128, lng: 175.0100, locator: 'RE78ir', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'VK6RBP', call: 'VK6RBP', lat: -32.0000, lng: 116.0000, locator: 'OF78aa', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'JA2IGY', call: 'JA2IGY', lat: 34.7732, lng: 137.3436, locator: 'PM84jk', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'RR9O', call: 'RR9O', lat: 55.0000, lng: 73.4000, locator: 'NO14kq', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'VR2B', call: 'VR2B', lat: 22.3000, lng: 114.2000, locator: 'OL72bm', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: '4S7B', call: '4S7B', lat: 6.9271, lng: 79.8612, locator: 'MJ97mc', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'ZS6DN', call: 'ZS6DN', lat: -25.7461, lng: 28.1881, locator: 'KG44dc', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: '5Z4B', call: '5Z4B', lat: -1.2864, lng: 36.8172, locator: 'KI88jm', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: '4X6TU', call: '4X6TU', lat: 32.0853, lng: 34.7818, locator: 'KM72jd', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'OH2B', call: 'OH2B', lat: 60.1695, lng: 24.9354, locator: 'KP20li', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'CS3B', call: 'CS3B', lat: 32.6669, lng: -16.9241, locator: 'IM12px', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'LU4AA', call: 'LU4AA', lat: -34.6037, lng: -58.3816, locator: 'GF05rk', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'OA4B', call: 'OA4B', lat: -12.0464, lng: -77.0428, locator: 'FH17mv', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] },
  { name: 'YV5B', call: 'YV5B', lat: 10.4806, lng: -66.9036, locator: 'FK60br', power: 100, frequencies: [14100, 18110, 21150, 24930, 28200] }
];

export function getActiveBeaconIndex(date = new Date()) {
  const cycleSeconds = 180; // 3 minutes
  const slotSeconds = 10;
  const utcSeconds =
    date.getUTCHours() * 3600 + date.getUTCMinutes() * 60 + date.getUTCSeconds();
  const positionInCycle = utcSeconds % cycleSeconds;
  return Math.floor(positionInCycle / slotSeconds) % NCDXF_BEACONS.length;
}

export function getActiveBeacon(date = new Date()) {
  const idx = getActiveBeaconIndex(date);
  return { index: idx, beacon: NCDXF_BEACONS[idx] };
}
