# SolarRadio

> Real-time amateur radio propagation dashboard with an interactive world map, beacon tracking, and HF band analysis.

## Overview

SolarRadio is a web application that visualizes global HF radio propagation conditions on a full-screen interactive map. It integrates live beacon data from the NCDXF/IARU International Beacon Project, supports dual-pin great-circle path analysis, and recommends optimal frequencies for point-to-point communication.

For the full design specification, see **[Design.md](./Design.md)**.

## Features

### Implemented

- **Live Beacon Monitoring** — Real-time visualization of the 18-station NCDXF/IARU beacon cycle (five bands, 10-second slots, 900-second full rotation) calculated from UTC time. Active beacon and band are highlighted on the map and in the side panel.
- **Dual-Pin Path Analysis** — Click the map to drop source and destination pins, draw a great-circle path, and view distance in km and mi.
- **MUF Heuristic & Band Recommendation** — Side panel displays estimated Maximum Usable Frequency and best-band recommendation derived from a distance-based heuristic (via `/api/propagation`).
- **Callsign Geolocation** — Search by amateur radio callsign (HamQTH XML API) to auto-place a map pin. Results are cached with LRU for rate-limit compliance.
- **Socket.io Real-Time Updates** — Backend pushes `beacon:active` events every 10 seconds so the frontend reflects beacon state changes without polling or page refreshes.
- **Greyline Overlay** — Day/night terminator polygon computed from a simplified solar-position model (NOAA/SPA). Updates every 60 seconds. Togglable via the overlay controls.
- **KC2G MUF Overlay** — Global MUF density image from `prop.kc2g.com` rendered as a full-world `ImageOverlay`. Opacity is adjustable with a slider (0–100 %).
- **PSKReporter Overlay** — Aggregated reception heatmap sourced from the PSK Reporter retrieve API. Supports two scopes (global activity and per-callsign reception), band/mode/time-window filters, and auto-refresh every 3 minutes.

### Planned / In Progress

- **VOACAP Integration** — Replace the distance-based MUF heuristic with a full VOACAP propagation engine for higher-accuracy predictions.
- **Per-Band KC2G Overlays** — Switch the MUF image per selected band instead of the single global render.
- **Callook.info Fallback** — Add US-specific callsign lookup via Callook.info alongside HamQTH.
- **Historical Playback** — Replay propagation conditions over time using cached snapshots.
- **Mobile / Responsive Layout** — Optimize the side-panel and map layout for narrow viewports.

## Tech Stack

| Layer       | Technology                                    |
|-------------|-----------------------------------------------|
| Backend     | Node.js 18+, Express 4, Socket.io 4          |
| Frontend    | React 19, Vite 7, Leaflet 1.9, react-leaflet 5, Socket.io-client |
| Caching     | lru-cache 10 (in-process LRU)                |
| Path Math   | Custom haversine / great-circle utilities     |
| XML Parsing | xml2js (PSKReporter XML responses)            |
| Data Sources| PSK Reporter, KC2G, NCDXF IBP, HamQTH        |

## Prerequisites

- [Node.js](https://nodejs.org/) v18 or later
- npm (ships with Node)

## Getting Started

```bash
# Clone the repository
git clone <repo-url> && cd SolarRadio

# Install root dependencies (Express, Socket.io, etc.)
npm install

# Install client dependencies (React, Leaflet, etc.)
npm --prefix client install

# Copy the env template and fill in your HamQTH credentials
cp .env.example .env
#   Edit .env → set HAMQTH_USER and HAMQTH_PASS

# Start both servers concurrently (Express on 3001, Vite on 5173)
npm run dev
```

Open **http://localhost:5173** in your browser. The Vite dev server proxies `/api` requests to Express on port 3001.

### Scripts

| Command                | Description                                          |
|------------------------|------------------------------------------------------|
| `npm run dev`          | Run Express (nodemon) and Vite concurrently          |
| `npm run dev:server`   | Backend only (port 3001)                             |
| `npm run dev:client`   | Frontend only (port 5173, proxies `/api` → 3001)     |
| `npm run build`        | Production build of the client                       |
| `npm run preview`      | Preview the production build                         |
| `npm run lint`         | ESLint on the client source                          |

### Environment Variables

| Variable           | Default                   | Description                              |
|--------------------|---------------------------|------------------------------------------|
| `PORT`             | `3001`                    | Express backend listen port              |
| `HAMQTH_USER`      | *(required)*              | HamQTH username for callsign lookup      |
| `HAMQTH_PASS`      | *(required)*              | HamQTH password for callsign lookup      |
| `VITE_SOCKET_URL`  | `http://localhost:3001`   | Socket.io endpoint used by the client    |

> **Note:** `.env` is git-ignored. Never commit credentials. Use `.env.example` as a template.

## Project Structure

```
SolarRadio/
├── Design.md                            # Full design specification
├── README.md                            # This file
├── .env.example                         # Environment template (no secrets)
├── .gitignore                           # Node/React ignore rules
├── package.json                         # Root: Express, Socket.io, concurrently
├── mise.toml                            # Toolchain versions (mise)
│
├── server/
│   ├── index.js                         # Express app, HTTP server, Socket.io init
│   ├── socket.js                        # Socket.io beacon:active emitter (10 s interval)
│   ├── data/
│   │   └── beacons.js                   # NCDXF beacon list + cycle timing logic
│   ├── routes/
│   │   ├── beacons.js                   # GET /api/beacons, /api/beacons/active
│   │   ├── callsign.js                  # GET /api/callsign/:call (HamQTH)
│   │   ├── propagation.js               # GET /api/propagation (MUF heuristic)
│   │   └── pskreporter.js               # GET /api/pskreporter/heatmap & /reception
│   └── utils/
│       ├── cache.js                     # LRU cache wrapper
│       └── maidenhead.js                # Maidenhead locator → lat/lon conversion
│
└── client/
    ├── index.html
    ├── package.json                     # React, Leaflet, react-leaflet, socket.io-client
    ├── vite.config.js                   # Vite config with /api proxy
    └── src/
        ├── main.jsx                     # React entry point
        ├── App.jsx                      # Root component: map, panels, state management
        ├── socket.js                    # Socket.io-client singleton
        ├── index.css                    # Global styles
        ├── utils/
        │   └── geo.js                   # haversine, greatCircle helpers
        └── components/
            ├── OverlayControls.jsx      # Band selector + greyline/MUF/PSK toggles
            ├── PskOverlayControls.jsx   # PSKReporter filter controls
            ├── PskOverlay.jsx           # CircleMarker heatmap layer
            ├── MufOverlay.jsx           # KC2G MUF ImageOverlay
            └── GreylineLayer.jsx        # Day/night terminator polygon
```

## Backend API Reference

### `GET /api/beacons`

Returns the full list of 18 NCDXF/IARU beacons with coordinates, locator, power, and frequencies.

### `GET /api/beacons/active`

Returns the currently active beacon, band, frequency, slot timing, and seconds remaining. Also emits `beacon:active` over Socket.io.

### `GET /api/callsign/:call`

Looks up a callsign via HamQTH and returns `{ call, lat, lon, name }`. Cached for 1 hour.

### `GET /api/propagation`

Query params: `srcLat`, `srcLng`, `dstLat`, `dstLng`.

Returns `{ distanceKm, muf, bestBand, confidence }` using the distance-based MUF heuristic.

### `GET /api/pskreporter/heatmap`

Aggregated global PSKReporter activity as a grid of points.

| Param    | Default   | Description                                              |
|----------|-----------|----------------------------------------------------------|
| `band`   | `20m`     | HF band filter (e.g. `40m`, `10m`, `2m`)                |
| `mode`   | `ALL`     | Digital mode filter (`FT8`, `FT4`, `WSPR`, `ALL`, etc.) |
| `window` | `30`      | Time window in minutes (15, 30, 60, 120)                 |
| `scope`  | `global`  | Currently only `global` is meaningful here               |
| `grid`   | `2`       | Aggregation grid size in degrees                         |

Returns `{ source, points: [{ lat, lon, count, intensity, latest }], total }`.

### `GET /api/pskreporter/reception`

Per-callsign reception reports aggregated to a grid.

| Param      | Default | Description                                |
|------------|---------|--------------------------------------------|
| `callsign` | —       | **(required)** Target callsign             |
| `band`     | `20m`   | HF band filter                             |
| `mode`     | `ALL`   | Digital mode filter                        |
| `window`   | `30`    | Time window in minutes                     |

Returns `{ source, points: [{ lat, lon, count, intensity, latest }], total }`.

### `GET /health`

Simple health check. Returns `{ status: "ok" }`.

### Socket.io Events

| Event            | Direction       | Payload                                           |
|------------------|-----------------|---------------------------------------------------|
| `beacon:active`  | server → client | `{ index, beacon, band, frequencyKHz, ... }`      |

Emitted every 10 seconds and on new client connections.

## Using the Overlay Controls

The right-hand side panel exposes all overlay settings under the **Propagation overlays** header.

### Band Selector

A dropdown (`10 m` – `160 m`) that sets the reference band for the dashboard context. This value is separate from the PSKReporter band filter (see below).

### Greyline Toggle

Enables or disables the **day/night terminator** polygon on the map. The shaded region represents the current nighttime area and updates every 60 seconds.

### KC2G MUF Toggle & Opacity

- **Toggle** — Show or hide the KC2G global MUF density image overlay.
- **Opacity slider** — Adjust transparency from 0 % (invisible) to 100 % (fully opaque). Default is 55 %.

### PSKReporter Controls

The PSKReporter section has its own toggle and a set of filter controls:

| Control       | Options                                                       | Description                                                                                      |
|---------------|---------------------------------------------------------------|--------------------------------------------------------------------------------------------------|
| **Toggle**    | On / Off                                                      | Enable the PSKReporter heatmap overlay on the map.                                               |
| **Scope**     | *Global activity* · *Reception of callsign*                   | `global` fetches `/api/pskreporter/heatmap`; `reception` fetches `/api/pskreporter/reception`.   |
| **Band**      | `160m` through `70cm`                                         | Filters PSKReporter spots by HF/VHF/UHF band.                                                   |
| **Mode**      | `ALL`, `FT8`, `FT4`, `WSPR`, `JT65`, `JT9`, `PSK31`, `JS8CALL` | Filters by digital mode. `ALL` returns all modes.                                             |
| **Window**    | 15 min · 30 min · 60 min · 120 min                           | How far back in time to include spots.                                                           |
| **Callsign**  | Free-text input (shown only in *reception* scope)             | The target callsign whose reception reports are displayed.                                       |

When the overlay is active the side panel also shows a live summary: scope, band, mode, window, point count, and a low-to-high colour legend.

Data is fetched on activation and auto-refreshed every 3 minutes. Responses are cached server-side for 3 minutes with LRU, and the backend applies a per-IP rate limit of 30 requests/minute to the PSK Reporter retrieve API.

## Data Sources & APIs

| Feature            | Source                                         |
|--------------------|------------------------------------------------|
| Map Tiles          | OpenStreetMap                                  |
| Beacon Data        | NCDXF IBP (built-in station list + UTC cycle)  |
| Callsign Lookup    | HamQTH (XML API, session-based auth)           |
| MUF Overlay        | KC2G (prop.kc2g.com SVG renders)               |
| PSKReporter        | PSK Reporter retrieve API (XML → aggregated JSON) |
| Path Calculations  | Custom haversine & great-circle (client-side)  |
| Greyline           | Computed from NOAA/SPA solar declination model |

## Troubleshooting

| Issue                              | Resolution                                                                  |
|------------------------------------|-----------------------------------------------------------------------------|
| Map tiles not loading              | Verify network connectivity and that OSM tile servers are reachable.        |
| Beacon cycle out of sync           | Ensure system clock is synced to NTP (UTC accuracy required).               |
| Callsign lookup returns 404        | Verify `HAMQTH_USER` / `HAMQTH_PASS` are set in `.env`. HamQTH requires valid credentials. |
| Socket.io connection drops         | Check CORS configuration and that `VITE_SOCKET_URL` points to the backend. |
| PSKReporter overlay shows no data  | The retrieve API may be temporarily unavailable or rate-limited. Wait a few minutes and retry. Check the browser console for 429 errors. |
| KC2G MUF overlay blank             | The KC2G SVG render may be temporarily offline. Toggle the overlay off and on. |
| `npm run dev` fails                | Run `npm install` at the root **and** `npm --prefix client install` to ensure both dependency trees are present. |

## Contributing

Contributions are welcome! Please open an issue to discuss proposed changes before submitting a pull request.

1. Fork the repository.
2. Create a feature branch (`git checkout -b feat/your-feature`).
3. Commit with clear messages (`git commit -m "feat: add widget"`).
4. Push and open a PR against `main`.

## License

TBD — License information will be added in a future commit.

---

*SolarRadio is under active development. See [Design.md](./Design.md) for the full specification.*
