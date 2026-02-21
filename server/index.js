import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import beaconsRouter from './routes/beacons.js';
import callsignRouter from './routes/callsign.js';
import propagationRouter from './routes/propagation.js';
import pskReporterRouter, { warmDefault as warmPskReporter } from './routes/pskreporter.js';
import propagationMapRouter, { warmDefault as warmPropagationMap } from './routes/propagationMap.js';
import kc2gRouter from './routes/kc2g.js';
import rbnRouter from './routes/rbn.js';
import { initSocket } from './socket.js';
import ensureMigrations from './db/migrations.js';
import { runIngestionCycle, runRetention } from './db/ingestion.js';
import { getLatestNoaaFromDb } from './db/queries.js';
import cache from './utils/cache.js';

dotenv.config();

const app = express();
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

initSocket(io);

app.use(cors());
app.use(express.json());

// Attach io to request for routes that need to emit
app.use((req, _res, next) => {
  req.io = io;
  next();
});

app.use('/api/beacons', beaconsRouter);
app.use('/api/callsign', callsignRouter);
app.use('/api/propagation', propagationRouter);
app.use('/api/pskreporter', pskReporterRouter);
app.use('/api/propagation-map', propagationMapRouter);
app.use('/api/kc2g', kc2gRouter);
app.use('/api/rbn', rbnRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

async function warmCaches() {
  try {
    const latest = await getLatestNoaaFromDb();
    if (latest?.kp) cache.set('noaa:kp', { kp: latest.kp.value, raw: latest.kp.raw }, { ttl: 1000 * 60 * 10 });
    if (latest?.f107) cache.set('noaa:f107', { f107: latest.f107.value, raw: latest.f107.raw }, { ttl: 1000 * 60 * 60 });
    if (latest?.xray) cache.set('noaa:xray', { latest: latest.xray.raw }, { ttl: 1000 * 60 * 10 });
  } catch (err) {
    console.warn('[warm] NOAA cache warm failed', err?.message || err);
  }

  // Warm PSK defaults (heatmap global ALL/ALL/30 grid2)
  try {
    await warmPskReporter?.();
  } catch (err) {
    console.warn('[warm] PSK warm failed', err?.message || err);
  }

  // Warm propagation map default bbox = world gridDeg 10 bands 20m window 30
  try {
    await warmPropagationMap?.();
  } catch (err) {
    console.warn('[warm] propagation-map warm failed', err?.message || err);
  }
}

async function bootstrapData() {
  try {
    const migrated = await ensureMigrations();
    if (migrated) {
      console.log('[db] migrations ensured');
    } else {
      console.log('[db] migrations skipped (no DB configured)');
    }
  } catch (err) {
    console.error('[db] migrations failed', err?.message || err);
  }

  try {
    const res = await runIngestionCycle({ windowMinutes: 30 });
    if (res?.enabled) console.log('[ingest] initial cycle complete', res.results);
  } catch (err) {
    console.error('[ingest] initial cycle failed', err?.message || err);
  }

  await warmCaches();
}

bootstrapData();

// Periodic ingestion every ~10 minutes
const TEN_MIN = 10 * 60 * 1000;
setInterval(() => {
  runIngestionCycle({ windowMinutes: 60 }).catch((err) => console.error('[ingest] periodic failed', err?.message || err));
}, TEN_MIN);

// Daily retention cleanup
const DAY = 24 * 60 * 60 * 1000;
setInterval(() => {
  runRetention().catch((err) => console.error('[retention] failed', err?.message || err));
}, DAY);

export default app;
