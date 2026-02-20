import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { useEffect, useState } from 'react';

export default function MapControls({ defaultCenter = [20, 0], defaultZoom = 2 }) {
  const map = useMap();
  const [scrollEnabled, setScrollEnabled] = useState(false);

  useEffect(() => {
    map.scrollWheelZoom.disable();
    setScrollEnabled(map.scrollWheelZoom.enabled());
  }, [map]);

  const toggleScroll = () => {
    if (map.scrollWheelZoom.enabled()) {
      map.scrollWheelZoom.disable();
    } else {
      map.scrollWheelZoom.enable();
    }
    setScrollEnabled(map.scrollWheelZoom.enabled());
  };

  const resetView = () => {
    map.setView(defaultCenter, defaultZoom);
  };

  return (
    <div className="map-controls">
      <button type="button" onClick={() => map.zoomIn()} aria-label="Zoom in">+</button>
      <button type="button" onClick={() => map.zoomOut()} aria-label="Zoom out">−</button>
      <button type="button" onClick={resetView} aria-label="Reset view">Reset</button>
      <button type="button" onClick={toggleScroll} aria-label="Toggle scroll zoom" className={!scrollEnabled ? 'disabled' : ''}>
        Scroll {scrollEnabled ? 'on' : 'off'}
      </button>
    </div>
  );
}

MapControls.propTypes = {
  defaultCenter: PropTypes.arrayOf(PropTypes.number),
  defaultZoom: PropTypes.number,
};

MapControls.defaultProps = {
  defaultCenter: [20, 0],
  defaultZoom: 2,
};
