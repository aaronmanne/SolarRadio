import PropTypes from 'prop-types';
import PskOverlayControls from './PskOverlayControls';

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
  psk,
  onTogglePsk,
  pskMode,
  onPskModeChange,
  pskBand,
  onPskBandChange,
  pskWindow,
  onPskWindowChange,
  pskScope,
  onPskScopeChange,
  pskCallsign,
  onPskCallsignChange,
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
      <PskOverlayControls
        enabled={psk}
        onToggle={onTogglePsk}
        mode={pskMode}
        onModeChange={onPskModeChange}
        band={pskBand}
        onBandChange={onPskBandChange}
        windowMinutes={pskWindow}
        onWindowChange={onPskWindowChange}
        scope={pskScope}
        onScopeChange={onPskScopeChange}
        callsign={pskCallsign}
        onCallsignChange={onPskCallsignChange}
      />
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
  psk: PropTypes.bool.isRequired,
  onTogglePsk: PropTypes.func.isRequired,
  pskMode: PropTypes.string.isRequired,
  onPskModeChange: PropTypes.func.isRequired,
  pskBand: PropTypes.string.isRequired,
  onPskBandChange: PropTypes.func.isRequired,
  pskWindow: PropTypes.number.isRequired,
  onPskWindowChange: PropTypes.func.isRequired,
  pskScope: PropTypes.string.isRequired,
  onPskScopeChange: PropTypes.func.isRequired,
  pskCallsign: PropTypes.string.isRequired,
  onPskCallsignChange: PropTypes.func.isRequired,
};
