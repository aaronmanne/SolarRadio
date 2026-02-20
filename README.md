# SolarRadio

> Real-time amateur radio propagation dashboard with an interactive world map, beacon tracking, and HF band analysis.

## Overview

SolarRadio is a web application that visualizes global HF radio propagation conditions on a full-screen interactive map. It integrates live beacon data from the NCDXF/IARU International Beacon Project, supports dual-pin great-circle path analysis, and recommends optimal frequencies for point-to-point communication.

For the full design specification, see **[Design.md](./Design.md)**.

## Planned Features

- **Global Propagation Heatmap** — Leaflet.js map with toggleable HF propagation overlays (10 m – 160 m) sourced from PSK Reporter / KC2G MUF maps.
- **Live Beacon Monitoring** — Real-time visualization of the 18-station NCDXF/IARU beacon cycle (180-second rotation) calculated from UTC time.
- **Dual-Pin Path Analysis** — Drop source and destination pins, draw a great-circle path, and compute distance (km/mi).
- **MUF & Band Recommendation** — Side panel displaying Maximum Usable Frequency and optimal band via VOACAP or equivalent engine.
- **Callsign Geolocation** — Search by amateur radio callsign (Callook.info / HamQTH) to auto-place map pins.
- **Real-Time Updates** — Socket.io push for live beacon state changes without page refreshes, with backend API caching for rate-limit compliance.

## Tech Stack (Planned)

| Layer       | Technology                                    |
|-------------|-----------------------------------------------|
| Backend     | Node.js, Express                              |
| Frontend    | Leaflet.js (full-screen interactive map)      |
| Real-Time   | Socket.io                                     |
| Path Math   | geolib / spherical-geometry-js                |
| Data Sources| PSK Reporter, KC2G, NCDXF IBP, Callook.info  |

## Prerequisites

- [Node.js](https://nodejs.org/) (v18+ recommended)
- npm, yarn, or pnpm

## Getting Started

```bash
# Install dependencies (root + client)
npm install

# Copy env template and fill HamQTH credentials
cp .env.example .env

# Start both servers (Express 3001, Vite 5173)
npm run dev
```

### Scripts

- `npm run dev` – run Express (nodemon) and Vite concurrently
- `npm run dev:server` – backend only (port 3001)
- `npm run dev:client` – frontend only (port 5173, proxies /api to 3001)
- `npm run build` – build client
- `npm run preview` – preview built client

### Environment

- `PORT` – backend port (default 3001)
- `HAMQTH_USER` / `HAMQTH_PASS` – HamQTH credentials for callsign lookup
- `VITE_SOCKET_URL` – socket endpoint for client (default http://localhost:3001)

### Tech Stack

- Backend: Node.js, Express, Socket.io, LRU cache
- Frontend: React, Vite, Leaflet, Socket.io-client

## Project Structure (Planned)

```
SolarRadio/
├── Design.md          # Full design specification
├── README.md          # This file
├── .gitignore         # Node/React ignore rules
├── server/            # Express backend (planned)
│   ├── index.js
│   ├── routes/
│   └── services/
├── client/            # Frontend (planned)
│   ├── index.html
│   ├── js/
│   └── css/
└── package.json       # (planned)
```

## Data Sources & APIs

| Feature            | Source                                         |
|--------------------|------------------------------------------------|
| Map Overlays       | PSK Reporter (JSON/XML), KC2G MUF Maps         |
| Beacon Data        | NCDXF IBP CSV/JSON coordinate lists             |
| Callsign Lookup    | Callook.info (US), HamQTH (International)       |
| Path Calculations  | geolib or spherical-geometry-js (NPM)            |

## Contributing

Contributions are welcome once the project reaches an implementable state. Please open an issue to discuss proposed changes before submitting a pull request.

## License

TBD — License information will be added in a future commit.

## Troubleshooting

| Issue                        | Resolution                                          |
|------------------------------|-----------------------------------------------------|
| Map tiles not loading        | Verify network connectivity and tile server URL     |
| Beacon cycle out of sync     | Ensure system clock is synced to NTP (UTC accuracy) |
| Callsign lookup returns 404  | US-only callsigns require Callook.info; use HamQTH for international |
| Socket.io connection drops   | Check CORS configuration and server firewall rules  |

---

*This project is in early development. See [Design.md](./Design.md) for the full specification.*
