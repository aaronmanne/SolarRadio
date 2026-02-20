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
- **KC2G MUF Overlay** — Global MUF density image from `prop.kc2g.com` rendered as a full-world `ImageOverlay`. Opacity is adjustable with a slider (0-100 %). See [MUF Overlay & Proxy Architecture](#kc2g-muf-overlay--proxy-architecture) for details.
- **PSKReporter Overlay** — Aggregated reception heatmap sourced from the PSK Reporter retrieve API. Supports two scopes (global activity and per-callsign reception), band/mode/time-window filters, and auto-refresh every 3 minutes.
- **Custom Map Controls** — Scroll-wheel zoom is disabled by default to prevent accidental zooming while browsing; the native Leaflet zoom control box is hidden in favour of the clean UI layout. See [Map Controls & Scroll-Wheel Behaviour](#map-controls--scroll-wheel-behaviour) for the full breakdown.

### Planned / In Progress

- **Reverse Beacon Network (RBN) Integration** — Ingest RBN CW/RTTY/FT8 spot data for a live CW-skimmer overlay. This will require new `RBN_*` environment variables (host, port, callsign filter). See [RBN Configuration (Planned)](#rbn-configuration-planned) for the preliminary env-var specification.
- **VOACAP Integration** — Replace the distance-based MUF heuristic with a full VOACAP propagation engine for higher-accuracy predictions.
- **Server-Side MUF Proxy** — Route KC2G MUF image requests through the Express backend to avoid mixed-content issues and enable server-side caching. See [MUF Overlay & Proxy Architecture](#kc2g-muf-overlay--proxy-architecture).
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
#   Edit .env -> set HAMQTH_USER and HAMQTH_PASS

# Start both servers concurrently (Express on 3001, Vite on 5173)
npm run dev
```

Open **http://localhost:5173** in your browser. The Vite dev server proxies `/api` requests to Express on port 3001.

### Scripts

| Command                | Description                                          |
|------------------------|------------------------------------------------------|
| `npm run dev`          | Run Express (nodemon) and Vite concurrently          |
| `npm run dev:server`   | Backend only (port 3001)                             |
| `npm run dev:client`   | Frontend only (port 5173, proxies `/api` -> 3001)    |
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
| `RBN_CALLSIGN`     | *(optional)*              | Your callsign for Reverse Beacon login (enables reporter lines) |

> **Note:** `.env` is git-ignored. Never commit credentials. Use `.env.example` as a template.

#### RBN Configuration (Planned)

The following environment variables are reserved for the upcoming Reverse Beacon Network integration. They are **not yet consumed** by the codebase but are documented here to establish the contract for future development.

| Variable           | Planned Default            | Description                                                    |
|--------------------|----------------------------|----------------------------------------------------------------|
| `RBN_HOST`         | `telnet.reversebeacon.net` | RBN telnet server hostname                                     |
| `RBN_PORT`         | `7000`                     | RBN telnet server port                                         |
| `RBN_CALLSIGN`     | *(required when enabled)*  | Your callsign, sent as the RBN login identifier                |
| `RBN_ENABLED`      | `false`                    | Set to `true` to activate the RBN spot ingestion worker        |
| `RBN_FILTER_BANDS` | *(none)*                   | Optional comma-separated band filter (e.g. `20m,15m,10m`)     |
| `RBN_FILTER_MODE`  | *(none)*                   | Optional mode filter (`CW`, `RTTY`, `FT8`, etc.)              |

> When the RBN feature lands, add these values to your `.env` file. The `RBN_CALLSIGN` is transmitted to the RBN telnet gateway during login and should be a valid amateur radio callsign you hold. No password is required by RBN.

## Map Controls & Scroll-Wheel Behaviour

SolarRadio intentionally overrides several default Leaflet map interactions to provide a cleaner, more predictable experience for the propagation dashboard use case.

### Scroll-Wheel Zoom — Disabled

Scroll-wheel zoom is **disabled** (`scrollWheelZoom={false}` on `<MapContainer>`). This prevents accidental zooming when the user scrolls the page or the side panel. Users can still zoom with:

- **Pinch-to-zoom** on touch devices.
- **Double-click** to zoom in.
- **Shift + drag** to zoom to a box selection.
- The **`+` / `-`** keyboard shortcuts while the map is focused.

> **Design rationale:** The full-screen map sits alongside a scrollable side panel. Without this guard, any scroll event that drifts over the map area would hijack navigation and change the zoom level unexpectedly.

### Native Zoom Control — Hidden

The default Leaflet zoom control box (the `+` / `-` widget at top-left) is hidden (`zoomControl={false}`). This keeps the map chrome minimal and avoids overlap with the side-panel UI. All zoom actions listed above remain functional.

### World-Copy Jump

`worldCopyJump={true}` is enabled so that when the user pans past the +/-180-degree meridian the map seamlessly wraps, keeping markers and overlays positioned correctly.

### Minimum Zoom Level

`minZoom={2}` prevents zooming out so far that the map becomes unusably small or tiles become sparse. At zoom level 2 the full world is visible with reasonable tile density.

### Click-to-Pin Interaction

Clicking anywhere on the map drops a pin. The first click places the **Source** pin; the second click places the **Destination** pin and triggers the great-circle path calculation plus the MUF heuristic API call. Clicking again resets the cycle (new Source, clears Destination).

## KC2G MUF Overlay & Proxy Architecture

### Current Behaviour (Client-Side Fetch)

The KC2G MUF overlay renders an `<ImageOverlay>` with the SVG image sourced **directly** from the KC2G server:

```
https://prop.kc2g.com/renders/current/mufd-normal-now.svg
```

The URL is constructed client-side in `App.jsx` and passed to the `<MufOverlay>` component. Because this is a direct cross-origin image request from the browser:

- It relies on KC2G's CORS headers being permissive enough for your origin.
- In development, Vite's dev server only proxies `/api` routes, so the SVG request goes directly to `prop.kc2g.com`.
- If KC2G tightens CORS or your deployment enforces strict Content-Security-Policy headers, the image may fail to load.

### Planned: Server-Side Proxy Endpoint

A future `/api/muf/image` endpoint on the Express backend will proxy the KC2G SVG request, adding:

1. **Server-side LRU caching** — The SVG updates roughly every 15 minutes; caching avoids hammering KC2G on every client refresh.
2. **Consistent CORS** — The image is served from the same origin as the API, eliminating cross-origin issues.
3. **CSP compliance** — No `img-src` exception needed for external domains.
4. **Per-band routing** — The proxy can accept a `band` query parameter and map it to the appropriate KC2G render URL (e.g. `mufd-normal-now.svg` for global, or per-band variants when available).

When implemented, the client will simply call `/api/muf/image?band=20m` and the overlay URL will be a local path instead of an external one.

> **No environment variables are required** for the current KC2G integration. The upstream URL is hard-coded. A future `KC2G_BASE_URL` env var may be introduced when the proxy lands.

## Project Structure

```
SolarRadio/
+-- Design.md                            # Full design specification
+-- README.md                            # This file
+-- .env.example                         # Environment template (no secrets)
+-- .gitignore                           # Node/React ignore rules
+-- package.json                         # Root: Express, Socket.io, concurrently
+-- mise.toml                            # Toolchain versions (mise)
|
+-- server/
|   +-- index.js                         # Express app, HTTP server, Socket.io init
|   +-- socket.js                        # Socket.io beacon:active emitter (10 s interval)
|   +-- data/
|   |   +-- beacons.js                   # NCDXF beacon list + cycle timing logic
|   +-- routes/
|   |   +-- beacons.js                   # GET /api/beacons, /api/beacons/active
|   |   +-- callsign.js                  # GET /api/callsign/:call (HamQTH)
|   |   +-- propagation.js              # GET /api/propagation (MUF heuristic)
|   |   +-- pskreporter.js              # GET /api/pskreporter/heatmap & /reception
|   +-- utils/
|       +-- cache.js                     # LRU cache wrapper (max 500, 5 min TTL)
|       +-- maidenhead.js               # Maidenhead locator -> lat/lon conversion
|
+-- client/
    +-- index.html
    +-- package.json                     # React, Leaflet, react-leaflet, socket.io-client
    +-- vite.config.js                   # Vite config with /api proxy to :3001
    +-- src/
        +-- main.jsx                     # React entry point
        +-- App.jsx                      # Root component: map, panels, state management
        +-- socket.js                    # Socket.io-client singleton
        +-- index.css                    # Global styles + responsive breakpoints
        +-- utils/
        |   +-- geo.js                   # haversine, greatCircle, normalizeLon helpers
        +-- components/
            +-- OverlayControls.jsx      # Band selector + greyline/MUF/PSK toggles
            +-- PskOverlayControls.jsx   # PSKReporter filter controls
            +-- PskOverlay.jsx           # CircleMarker heatmap layer
            +-- MufOverlay.jsx           # KC2G MUF ImageOverlay
            +-- GreylineLayer.jsx        # Day/night terminator polygon
```

## Backend API Reference

### `GET /api/beacons`

Returns the full list of 18 NCDXF/IARU beacons with coordinates, locator, power, and frequencies.

**Response:**

```json
{
  "beacons": [
    {
      "name": "4U1UN",
      "call": "4U1UN",
      "lat": 40.7484,
      "lng": -73.9857,
      "locator": "FN30as",
      "power": 100,
      "frequencies": [14100, 18110, 21150, 24930, 28200]
    }
  ]
}
```

### `GET /api/beacons/active`

Returns the currently active beacon, band, frequency, slot timing, and seconds remaining. Also emits `beacon:active` over Socket.io.

**Response:**

```json
{
  "active": {
    "index": 3,
    "beacon": { "call": "KH6RS", "lat": 21.3, "lng": -157.8167, "..." : "..." },
    "bandIndex": 1,
    "band": "17m",
    "bandName": "17m",
    "frequencyKHz": 18110,
    "secondsIntoSlot": 4,
    "secondsRemainingInSlot": 6,
    "nextChangeUtc": "2026-02-20T12:00:06.000Z"
  }
}
```

### `GET /api/callsign/:call`

Looks up a callsign via HamQTH and returns `{ call, lat, lon, name }`. Cached for 1 hour.

**Example:** `GET /api/callsign/W1AW`

**Response:**

```json
{
  "source": "live",
  "call": "W1AW",
  "lat": 41.714775,
  "lon": -72.727260,
  "name": "ARRL HQ"
}
```

### `GET /api/propagation`

Query params: `srcLat`, `srcLng`, `dstLat`, `dstLng`.

Returns `{ distanceKm, muf, bestBand, confidence }` using the distance-based MUF heuristic.

**Example:** `GET /api/propagation?srcLat=40.75&srcLng=-73.99&dstLat=51.51&dstLng=-0.13`

**Response:**

```json
{
  "distanceKm": 5570.2,
  "muf": 21.3,
  "bestBand": 21,
  "confidence": 0.52
}
```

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
| `callsign` | --      | **(required)** Target callsign             |
| `band`     | `20m`   | HF band filter                             |
| `mode`     | `ALL`   | Digital mode filter                        |
| `window`   | `30`    | Time window in minutes                     |

Returns `{ source, points: [{ lat, lon, count, intensity, latest }], total }`.

### `GET /health`

Simple health check. Returns `{ status: "ok" }`.

### Socket.io Events

| Event            | Direction       | Payload                                                                        |
|------------------|-----------------|--------------------------------------------------------------------------------|
| `beacon:active`  | server -> client | `{ index, beacon, band, bandName, frequencyKHz, secondsIntoSlot, ... }`       |

Emitted every 10 seconds and on new client connections.

## NCDXF Beacon Configuration

The 18-station NCDXF/IARU International Beacon Project network is defined in `server/data/beacons.js`. The beacon cycle is computed **entirely from UTC time** -- no external API call is needed.

### Cycle Timing

| Parameter                | Value    |
|--------------------------|----------|
| Slot duration            | 10 s     |
| Bands per beacon         | 5        |
| Beacon transmission time | 50 s     |
| Total cycle              | 900 s (15 min) |
| Bands (in order)         | 20 m, 17 m, 15 m, 12 m, 10 m |

The `getActiveBeaconState()` function divides the current UTC seconds-of-day by the 900-second cycle to determine which of the 18 beacons is active and which of the 5 bands is currently being transmitted.

### Beacon List

| #  | Call    | Locator | Location                  |
|----|---------|---------|---------------------------|
| 1  | 4U1UN   | FN30as  | New York, USA             |
| 2  | VE8AT   | DP22tw  | Yellowknife, Canada       |
| 3  | W6WX    | CM97bd  | San Jose, USA             |
| 4  | KH6RS   | BL11cg  | Honolulu, USA             |
| 5  | ZL6B    | RE78ir  | Masterton, New Zealand    |
| 6  | VK6RBP  | OF78aa  | Perth, Australia          |
| 7  | JA2IGY  | PM84jk  | Mt. Asama, Japan          |
| 8  | RR9O    | NO14kq  | Omsk, Russia              |
| 9  | VR2B    | OL72bm  | Hong Kong                 |
| 10 | 4S7B    | MJ97mc  | Colombo, Sri Lanka        |
| 11 | ZS6DN   | KG44dc  | Pretoria, South Africa    |
| 12 | 5Z4B    | KI88jm  | Nairobi, Kenya            |
| 13 | 4X6TU   | KM72jd  | Tel Aviv, Israel          |
| 14 | OH2B    | KP20li  | Helsinki, Finland         |
| 15 | CS3B    | IM12px  | Madeira, Portugal         |
| 16 | LU4AA   | GF05rk  | Buenos Aires, Argentina   |
| 17 | OA4B    | FH17mv  | Lima, Peru                |
| 18 | YV5B    | FK60br  | Caracas, Venezuela        |

All beacons transmit at **100 W** on five frequencies: 14 100, 18 110, 21 150, 24 930, and 28 200 kHz.

## Using the Overlay Controls

The right-hand side panel exposes all overlay settings under the **Propagation overlays** header.

### Band Selector

A dropdown (`10 m` -- `160 m`) that sets the reference band for the dashboard context. This value is separate from the PSKReporter band filter (see below).

### Greyline Toggle

Enables or disables the **day/night terminator** polygon on the map. The shaded region represents the current nighttime area and updates every 60 seconds.

### KC2G MUF Toggle & Opacity

- **Toggle** -- Show or hide the KC2G global MUF density image overlay.
- **Opacity slider** -- Adjust transparency from 0 % (invisible) to 100 % (fully opaque). Default is 45 %.

### PSKReporter Controls

The PSKReporter section has its own toggle and a set of filter controls:

| Control       | Options                                                       | Description                                                                                      |
|---------------|---------------------------------------------------------------|--------------------------------------------------------------------------------------------------|
| **Toggle**    | On / Off                                                      | Enable the PSKReporter heatmap overlay on the map.                                               |
| **Scope**     | *Global activity* / *Reception of callsign*                   | `global` fetches `/api/pskreporter/heatmap`; `reception` fetches `/api/pskreporter/reception`.   |
| **Band**      | `160m` through `70cm`                                         | Filters PSKReporter spots by HF/VHF/UHF band.                                                   |
| **Mode**      | `ALL`, `FT8`, `FT4`, `WSPR`, `JT65`, `JT9`, `PSK31`, `JS8CALL` | Filters by digital mode. `ALL` returns all modes.                                             |
| **Window**    | 15 min / 30 min / 60 min / 120 min                           | How far back in time to include spots.                                                           |
| **Callsign**  | Free-text input (shown only in *reception* scope)             | The target callsign whose reception reports are displayed.                                       |

When the overlay is active the side panel also shows a live summary: scope, band, mode, window, point count, and a low-to-high colour legend.

Data is fetched on activation and auto-refreshed every 3 minutes. Responses are cached server-side for 3 minutes with LRU, and the backend applies a per-IP rate limit of 30 requests/minute to the PSK Reporter retrieve API.

## Data Sources & APIs

| Feature            | Source                                         |
|--------------------|------------------------------------------------|
| Map Tiles          | OpenStreetMap                                  |
| Beacon Data        | NCDXF IBP (built-in station list + UTC cycle)  |
| Callsign Lookup    | HamQTH (XML API, session-based auth)           |
| MUF Overlay        | KC2G (prop.kc2g.com SVG renders, client-side)  |
| PSKReporter        | PSK Reporter retrieve API (XML -> aggregated JSON) |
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
| KC2G MUF overlay blank             | The KC2G SVG render may be temporarily offline or blocked by CORS/CSP. Toggle the overlay off and on. Check the browser console for cross-origin errors. |
| Scroll wheel does nothing on map   | This is intentional. Scroll-wheel zoom is disabled to prevent accidental zoom changes. Use pinch, double-click, Shift+drag, or keyboard `+`/`-` to zoom. |
| `npm run dev` fails                | Run `npm install` at the root **and** `npm --prefix client install` to ensure both dependency trees are present. |
| Map pins not responding to clicks  | Ensure no overlay (MUF, greyline) is intercepting clicks. All overlays set `interactive={false}`. If the issue persists, check that the `whenCreated` callback is wiring the click handler. |

## Contributing

Contributions are welcome! Please open an issue to discuss proposed changes before submitting a pull request.

1. Fork the repository.
2. Create a feature branch (`git checkout -b feat/your-feature`).
3. Commit with clear messages (`git commit -m "feat: add widget"`).
4. Push and open a PR against `main`.

## License

TBD -- License information will be added in a future commit.

---

*SolarRadio is under active development. See [Design.md](./Design.md) for the full specification.*
