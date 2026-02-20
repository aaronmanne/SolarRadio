import PropTypes from 'prop-types';
import { useEffect, useState } from 'react';

const modes = ['ALL', 'FT8', 'FT4', 'WSPR', 'JT65', 'JT9', 'PSK31', 'JS8CALL'];
const windows = [15, 30, 60, 120];

export default function PskOverlayControls({
  enabled,
  onToggle,
  mode,
  onModeChange,
  band,
  onBandChange,
  windowMinutes,
  onWindowChange,
  scope,
  onScopeChange,
  callsign,
  onCallsignChange,
}) {
  const [localCall, setLocalCall] = useState(callsign);

  useEffect(() => {
    setLocalCall(callsign);
  }, [callsign]);

  return (
    <div className="overlay-card">
      <div className="section-header">
        <span>PSKReporter</span>
        <label className="switch">
          <input type="checkbox" checked={enabled} onChange={onToggle} />
          <span className="slider" />
        </label>
      </div>
      <div className="control-group">
        <div className="control-row">
          <label>Scope</label>
          <div className="pill small" style={{ cursor: 'pointer' }}>
            <select value={scope} onChange={(e) => onScopeChange(e.target.value)}>
              <option value="global">Global activity</option>
              <option value="reception">Reception of callsign</option>
            </select>
          </div>
        </div>
        <div className="control-row">
          <label>Band</label>
          <select value={band} onChange={(e) => onBandChange(e.target.value)}>
            {['160m','80m','60m','40m','30m','20m','17m','15m','12m','10m','6m','2m','70cm'].map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </div>
        <div className="control-row">
          <label>Mode</label>
          <select value={mode} onChange={(e) => onModeChange(e.target.value)}>
            {modes.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="control-row">
          <label>Window</label>
          <select value={windowMinutes} onChange={(e) => onWindowChange(Number(e.target.value))}>
            {windows.map((w) => (
              <option key={w} value={w}>{w} min</option>
            ))}
          </select>
        </div>
        {scope === 'reception' && (
          <div className="control-row">
            <label htmlFor="psk-callsign">Callsign</label>
            <input
              id="psk-callsign"
              type="text"
              placeholder="N0CALL"
              value={localCall}
              onChange={(e) => {
                setLocalCall(e.target.value.toUpperCase());
                onCallsignChange(e.target.value.toUpperCase());
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

PskOverlayControls.propTypes = {
  enabled: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  mode: PropTypes.string.isRequired,
  onModeChange: PropTypes.func.isRequired,
  band: PropTypes.string.isRequired,
  onBandChange: PropTypes.func.isRequired,
  windowMinutes: PropTypes.number.isRequired,
  onWindowChange: PropTypes.func.isRequired,
  scope: PropTypes.string.isRequired,
  onScopeChange: PropTypes.func.isRequired,
  callsign: PropTypes.string.isRequired,
  onCallsignChange: PropTypes.func.isRequired,
};
