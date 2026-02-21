import PropTypes from 'prop-types';
import { CircleMarker, LayerGroup, Tooltip } from 'react-leaflet';

const COLORS = ['#20304d', '#2f5f98', '#3b82f6', '#60a5fa', '#93c5fd', '#c7d2fe'];

function colorForIntensity(intensity = 0) {
  const idx = Math.min(COLORS.length - 1, Math.floor(intensity * COLORS.length));
  return COLORS[idx];
}

export default function PskOverlay({ data, isReception }) {
  if (!data || !data.length) return null;
  return (
    <LayerGroup pane="overlay-pane">
      {data.map((p) => (
        <CircleMarker
          key={`${p.lat},${p.lon}`}
          center={[p.lat, p.lon]}
          radius={Math.max(4, Math.min(12, 4 + (p.intensity || 0) * 12))}
          pathOptions={{
            color: colorForIntensity(p.intensity),
            fillColor: colorForIntensity(p.intensity),
            fillOpacity: 0.55 + (p.intensity || 0) * 0.35,
            weight: 1,
          }}
        >
          <Tooltip direction="top" offset={[0, -4]} opacity={0.95}>
            <div style={{ minWidth: 140 }}>
              <strong>{isReception ? 'Receiver' : 'Activity'}</strong>
              <div>Count: {p.count}</div>
              {p.latest ? <div>Last: {new Date((p.latest || 0) * 1000).toUTCString()}</div> : null}
            </div>
          </Tooltip>
        </CircleMarker>
      ))}
    </LayerGroup>
  );
}

PskOverlay.propTypes = {
  data: PropTypes.arrayOf(
    PropTypes.shape({
      lat: PropTypes.number.isRequired,
      lon: PropTypes.number.isRequired,
      count: PropTypes.number,
      intensity: PropTypes.number,
      latest: PropTypes.number,
    })
  ),
  isReception: PropTypes.bool,
};

PskOverlay.defaultProps = {
  data: [],
  isReception: false,
};
