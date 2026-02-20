import { getActiveBeaconState } from './data/beacons.js';

export function initSocket(io) {
  const emitActive = () => {
    const active = getActiveBeaconState();
    io.emit('beacon:active', active);
  };
  emitActive();
  const interval = setInterval(emitActive, 10000);
  io.on('connection', (socket) => {
    socket.emit('beacon:active', getActiveBeaconState());
  });
  io.on('close', () => clearInterval(interval));
}
