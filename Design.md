Build a real-time amateur radio propagation dashboard using Node.js and Express. The frontend must feature a full-screen interactive world map using Leaflet.js, displaying a global heatmap or contour overlay for current HF propagation conditions (10m–160m). The map must include a toggleable layer that displays current beacon locations—specifically, integrate the NCDXF/IARU International Beacon Project schedule to show which beacons are currently transmitting in real-time based on the 3-minute rotational cycle.

Core Interactive Features:

Dual-Pin Selection: Users can click to drop two pins (Source/Destination). The app should draw a Great Circle path between them and calculate the distance in kilometers/miles.

Propagation Analysis: A side panel must display the Maximum Usable Frequency (MUF) and the optimal band for communication between the two pins, utilizing data from VOACAP or a similar propagation engine API.

Callsign Geolocation: Instead of clicking, the user can input a callsign in a search bar. The app should use a lookup API (like Callook.info or QRZ) to geocode the location and automatically place a pin there.

Live Beacon Monitoring: Display markers for active beacons; clicking a beacon marker should show its current transmission frequency, power level, and its location (Maidenhead locator).

Ensure the backend handles API caching to stay within rate limits and use Socket.io if necessary to push live beacon state changes to the client without page refreshes.

Technical Implementation Tip: The Beacon Cycle

Since the IBP beacons transmit on a strict 180-second (3-minute) cycle, you don't actually need a "live" API to see who is transmitting. You can calculate it locally using the current UTC time.

The Math: Each beacon in the 18-station network transmits for 10 seconds on each frequency.

The Logic: If you know the start time of the cycle, you can use a simple Javascript setInterval to update which beacon icon "glows" on your map every 10 seconds.

Recommended Data Sources

Feature	Recommended API / Resource
Map Overlays	PSK Reporter (JSON/XML) or KC2G MUF Maps
Beacon Data	NCDXF IBP CSV/JSON coordinate lists
Callsign Lookup	Callook.info (Free, US Only) or HamQTH (Free International)
Path Math	geolib or spherical-geometry-js (NPM packages)