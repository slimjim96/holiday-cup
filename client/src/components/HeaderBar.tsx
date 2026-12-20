import { useState } from 'react';
import { THEMES } from '../themes/themes';
import type { RoomSnapshot, ThemeId } from '../types/protocol';

interface HeaderBarProps {
  room: RoomSnapshot | null;
  themeId: ThemeId;
  wsStatus: 'connecting' | 'open' | 'closed';
  muted: boolean;
  crtEnabled: boolean;
  onToggleMute: () => void;
  onToggleCrt: () => void;
  onLeaveRoom: () => void;
}

export function HeaderBar({
  room,
  themeId,
  wsStatus,
  muted,
  crtEnabled,
  onToggleMute,
  onToggleCrt,
  onLeaveRoom,
}: HeaderBarProps) {
  const [copied, setCopied] = useState(false);
  const theme = THEMES[themeId];

  const handleCopyInvite = async () => {
    if (!room) return;
    const url = `${window.location.origin}/?room=${room.room_code}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <header className="header-bar">
      <div className="header-brand">
        <span className="logo-badge font-arcade">{theme.label}</span>
        <div className="header-event-info">
          <span className="header-event-title font-display">
            {room ? room.config.event_name : 'CORPORATE RETRO ARCADE'}
          </span>
          <span className="header-company-sub">
            {room ? `${room.config.company_name} • SESSION CUP` : theme.tagline}
          </span>
        </div>
      </div>

      <div className="header-actions">
        <span
          title={`WebSocket: ${wsStatus}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 11,
            color: 'var(--text-muted)',
            marginRight: 4,
          }}
        >
          <span className={`status-dot ${wsStatus}`} />
          {wsStatus === 'open' ? 'LIVE' : wsStatus.toUpperCase()}
        </span>

        {room && (
          <button
            type="button"
            className="room-pill font-display"
            onClick={handleCopyInvite}
            title="Copy invite link for coworkers"
          >
            <span>ROOM {room.room_code}</span>
            <span style={{ fontSize: 10, opacity: 0.85 }}>
              {copied ? 'COPIED!' : 'COPY LINK'}
            </span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onToggleCrt}
          title="Toggle 80s CRT scanlines"
        >
          CRT: {crtEnabled ? 'ON' : 'OFF'}
        </button>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onToggleMute}
          title="Toggle sound effects"
        >
          SFX: {muted ? 'MUTE' : 'ON'}
        </button>

        {room && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeaveRoom}>
            LEAVE
          </button>
        )}
      </div>
    </header>
  );
}
