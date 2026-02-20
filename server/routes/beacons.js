import { Router } from 'express';
import { NCDXF_BEACONS, getActiveBeacon } from '../data/beacons.js';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ beacons: NCDXF_BEACONS });
});

router.get('/active', (req, res) => {
  const active = getActiveBeacon();
  if (req.io) {
    req.io.emit('beacon:active', active);
  }
  res.json({ active });
});

export default router;
