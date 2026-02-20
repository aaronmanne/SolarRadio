import { getActiveBeacon } from './data/beacons.js';

export function initSocket(io) {
  const emitActive = () => {
    const active = getActiveBeacon();
    io.emit('beacon:active', active);
  };
  emitActive();
  const interval = setInterval(emitActive, 10000);
  io.on('connection', (socket) => {
    socket.emit('beacon:active', getActiveBeacon());
  });
  io.on('close', () => clearInterval(interval));
}
