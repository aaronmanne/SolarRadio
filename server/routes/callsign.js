import { Router } from 'express';
import lookupHamqthCallsign from '../utils/hamqth.js';

const router = Router();

router.get('/:call', async (req, res) => {
  const { call } = req.params;
  try {
    const result = await lookupHamqthCallsign(call);
    res.json(result);
  } catch (err) {
    console.error(err.message || err);
    if (err.message === 'Callsign location not found') {
      return res.status(404).json({ error: err.message });
    }
    res.status(500).json({ error: 'Callsign lookup failed' });
  }
});

export default router;
