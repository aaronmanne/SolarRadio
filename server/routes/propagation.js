import { Router } from 'express';

const router = Router();

function estimateMUF(srcLat, srcLng, dstLat, dstLng) {
  const distanceKm = haversineDistance(srcLat, srcLng, dstLat, dstLng);
  // Simple heuristic: MUF decreases with distance modestly, base 28 MHz
  const baseMuf = 28;
  const attenuation = Math.min(distanceKm / 4000, 1) * 12; // up to -12 MHz
  const muf = Math.max(7, baseMuf - attenuation);
  const bands = [28, 24, 21, 18, 14, 10, 7];
  let bestBand = bands.find((b) => muf >= b) || 7;
  let confidence = 0.5 + Math.max(0, (muf - bestBand) / 14);
  confidence = Math.min(0.95, confidence);
  return { distanceKm, muf: Number(muf.toFixed(1)), bestBand, confidence: Number(confidence.toFixed(2)) };
}

function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // km
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

router.get('/', (req, res) => {
  const { srcLat, srcLng, dstLat, dstLng } = req.query;
  const nums = [srcLat, srcLng, dstLat, dstLng].map(Number);
  if (nums.some((n) => Number.isNaN(n))) {
    return res.status(400).json({ error: 'Invalid coordinates' });
  }
  const result = estimateMUF(...nums);
  res.json(result);
});

export default router;
