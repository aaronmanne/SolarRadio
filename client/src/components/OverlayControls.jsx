import PropTypes from 'prop-types';

const bands = ['160', '80', '60', '40', '30', '20', '17', '15', '12', '10'];

export default function OverlayControls({
  selectedBand,
  onBandChange,
  showGreyline,
  onToggleGreyline,
  showMuf,
  onToggleMuf,
  mufOpacity,
  onMufOpacityChange,
}) {
  return (
    <div className="overlay-card">
      <div className="section-header">
        <span>Propagation overlays</span>
      </div>
      <div className="control-group">
        <div className="control-row">
          <label htmlFor="band-select">Band</label>
          <select
            id="band-select"
            value={selectedBand}
            onChange={(e) => onBandChange(e.target.value)}
          >
            {bands.map((band) => (
              <option key={band} value={band}>
                {band} m
              </option>
            ))}
          </select>
        </div>
        <div className="control-row toggle-row">
          <div>
            <div className="toggle-label">Greyline</div>
            <div className="muted">Day/night terminator</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={showGreyline} onChange={onToggleGreyline} />
            <span className="slider" />
          </label>
        </div>
        <div className="control-row toggle-row">
          <div>
            <div className="toggle-label">KC2G MUF</div>
            <div className="muted">Global MUF density</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={showMuf} onChange={onToggleMuf} />
            <span className="slider" />
          </label>
        </div>
        <div className="control-row">
          <label htmlFor="muf-opacity">MUF opacity</label>
          <input
            id="muf-opacity"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={mufOpacity}
            onChange={(e) => onMufOpacityChange(parseFloat(e.target.value))}
          />
          <span className="pill small">{Math.round(mufOpacity * 100)}%</span>
        </div>
      </div>
    </div>
  );
}

OverlayControls.propTypes = {
  selectedBand: PropTypes.string.isRequired,
  onBandChange: PropTypes.func.isRequired,
  showGreyline: PropTypes.bool.isRequired,
  onToggleGreyline: PropTypes.func.isRequired,
  showMuf: PropTypes.bool.isRequired,
  onToggleMuf: PropTypes.func.isRequired,
  mufOpacity: PropTypes.number.isRequired,
  onMufOpacityChange: PropTypes.func.isRequired,
};
