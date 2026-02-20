import PropTypes from 'prop-types';
import { ImageOverlay } from 'react-leaflet';

// KC2G MUF overlay; uses global svg render. Bounds are world lat/lon.
// For extensibility, accepts url prop (per-band future).
const WORLD_BOUNDS = [
  [-90, -180],
  [90, 180],
];

export default function MufOverlay({ url, opacity }) {
  return (
    <ImageOverlay
      url={url}
      bounds={WORLD_BOUNDS}
      opacity={opacity}
      className="muf-overlay"
      interactive={false}
    />
  );
}

MufOverlay.propTypes = {
  url: PropTypes.string.isRequired,
  opacity: PropTypes.number,
};

MufOverlay.defaultProps = {
  opacity: 0.6,
};
