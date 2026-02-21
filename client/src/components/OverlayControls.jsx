import PropTypes from 'prop-types';
import { PROPAGATION_BAND_COLORS } from '../constants/propagation';

export default function OverlayControls({
  showGreyline,
  onToggleGreyline,
  showMuf,
  onToggleMuf,
  overlayOpacity,
  onOverlayOpacityChange,
  psk,
  onTogglePsk,
}) {
  return (
    <div className="overlay-card">
      <div className="section-header">
        <span>Propagation</span>
      </div>
      <div className="control-group">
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
          <label htmlFor="overlay-opacity">Opacity</label>
          <input
            id="overlay-opacity"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={overlayOpacity}
            onChange={(e) => onOverlayOpacityChange(parseFloat(e.target.value))}
          />
          <span className="pill small">{Math.round(overlayOpacity * 100)}%</span>
        </div>
        <div className="control-row toggle-row">
          <div>
            <div className="toggle-label">PSKReporter</div>
            <div className="muted">Live digital mode spots</div>
          </div>
          <label className="switch">
            <input type="checkbox" checked={psk} onChange={onTogglePsk} />
            <span className="slider" />
          </label>
        </div>
      </div>
    </div>
  );
}

OverlayControls.propTypes = {
  showGreyline: PropTypes.bool.isRequired,
  onToggleGreyline: PropTypes.func.isRequired,
  showMuf: PropTypes.bool.isRequired,
  onToggleMuf: PropTypes.func.isRequired,
  overlayOpacity: PropTypes.number.isRequired,
  onOverlayOpacityChange: PropTypes.func.isRequired,
  psk: PropTypes.bool.isRequired,
  onTogglePsk: PropTypes.func.isRequired,
};
