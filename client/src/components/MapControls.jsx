import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import { useEffect, useState } from 'react';

export default function MapControls({ defaultCenter = [20, 0], defaultZoom = 2, mapCenter }) {
  const map = useMap();
  const [scrollEnabled, setScrollEnabled] = useState(true);

  useEffect(() => {
    if (mapCenter && mapCenter.length === 2 && Number.isFinite(mapCenter[0]) && Number.isFinite(mapCenter[1])) {
      map.setView(mapCenter, map.getZoom());
    }
  }, [map, mapCenter]);

  useEffect(() => {
    map.scrollWheelZoom.enable();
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
  mapCenter: PropTypes.arrayOf(PropTypes.number),
};

MapControls.defaultProps = {
  defaultCenter: [20, 0],
  defaultZoom: 2,
  mapCenter: null,
};
