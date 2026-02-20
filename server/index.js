import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import beaconsRouter from './routes/beacons.js';
import callsignRouter from './routes/callsign.js';
import propagationRouter from './routes/propagation.js';
import pskReporterRouter from './routes/pskreporter.js';
import kc2gRouter from './routes/kc2g.js';
import rbnRouter from './routes/rbn.js';
import { initSocket } from './socket.js';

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
app.use('/api/kc2g', kc2gRouter);
app.use('/api/rbn', rbnRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});

export default app;
