import { FormEvent, useState } from 'react';
import { GAME_CABINETS, THEMES } from '../themes/themes';
import type { MemberRole, ThemeId } from '../types/protocol';

interface LandingViewProps {
  initialRoomCode: string;
  previewTheme: ThemeId;
  onPreviewThemeChange: (theme: ThemeId) => void;
  onCreateRoom: (payload: {
    player_name: string;
    company_name: string;
    event_name: string;
    theme: ThemeId;
    golf_holes: number;
  }) => void;
  onJoinRoom: (payload: { room_code: string; player_name: string; role: MemberRole }) => void;
}

export function LandingView({
  initialRoomCode,
  previewTheme,
  onPreviewThemeChange,
  onCreateRoom,
  onJoinRoom,
}: LandingViewProps) {
  const [hostName, setHostName] = useState('');
  const [companyName, setCompanyName] = useState('ACME DIGITAL');
  const [eventName, setEventName] = useState("HOLIDAY CUP '84");
  const [golfHoles, setGolfHoles] = useState<number>(3);

  const [joinName, setJoinName] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [joinRole, setJoinRole] = useState<MemberRole>('player');

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    onCreateRoom({
      player_name: hostName.trim() || 'Host',
      company_name: companyName.trim() || 'ACME CORP',
      event_name: eventName.trim() || "HOLIDAY CUP '84",
      theme: previewTheme,
      golf_holes: golfHoles,
    });
  };

  const handleJoin = (e: FormEvent) => {
    e.preventDefault();
    if (!roomCode.trim()) return;
    onJoinRoom({
      room_code: roomCode.trim().toUpperCase(),
      player_name: joinName.trim() || 'Player',
      role: joinRole,
    });
  };

  return (
    <main className="page-container">
      <section className="hero-banner">
        <h1 className="hero-title font-arcade">INSERT COIN FOR TEAM MORALE</h1>
        <p className="hero-subtitle">
          Fast, silky-smooth 80s arcade sessions for up to 12 coworkers per room (8 for Racing)
          plus unlimited live spectating. Create a company room and tee off in seconds.
        </p>
      </section>

      <div className="two-col-grid">
        {/* Create Room */}
        <form className="arcade-panel" onSubmit={handleCreate}>
          <h2 className="panel-title font-display">
            <span>HOST A COMPANY ROOM</span>
            <span className="tag tag-host">NEW SESSION</span>
          </h2>

          <div className="form-group">
            <label className="form-label">Your Display Name</label>
            <input
              className="input"
              placeholder="e.g. Alex M."
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              maxLength={20}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="form-group">
              <label className="form-label">Company / Team</label>
              <input
                className="input"
                placeholder="ACME CORP"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                maxLength={32}
              />
            </div>

            <div className="form-group">
              <label className="form-label">Cup / Event Title</label>
              <input
                className="input"
                placeholder="HOLIDAY CUP '84"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                maxLength={36}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Arcade Theme</label>
            <div className="segmented">
              {(Object.keys(THEMES) as ThemeId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  className={`segmented-btn ${previewTheme === id ? 'active' : ''}`}
                  onClick={() => onPreviewThemeChange(id)}
                >
                  {THEMES[id].label}
                </button>
              ))}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Golf Round Length</label>
            <div className="segmented">
              {[3, 6, 9].map((h) => (
                <button
                  key={h}
                  type="button"
                  className={`segmented-btn ${golfHoles === h ? 'active' : ''}`}
                  onClick={() => setGolfHoles(h)}
                >
                  {h} HOLES
                </button>
              ))}
            </div>
          </div>

          <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 4 }}>
            CREATE ROOM &amp; ENTER LOBBY
          </button>
        </form>

        {/* Join Room */}
        <form className="arcade-panel" onSubmit={handleJoin}>
          <h2 className="panel-title font-display">
            <span>JOIN EXISTING ROOM</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>PLAY OR SPECTATE</span>
          </h2>

          <div className="form-group">
            <label className="form-label">5-Letter Room Code</label>
            <input
              className="input font-display"
              style={{ letterSpacing: '0.2em', textTransform: 'uppercase', fontSize: 18 }}
              placeholder="e.g. XMAS7"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              maxLength={6}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Your Display Name</label>
            <input
              className="input"
              placeholder="e.g. Jordan"
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              maxLength={20}
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Join Mode</label>
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn ${joinRole === 'player' ? 'active' : ''}`}
                onClick={() => setJoinRole('player')}
              >
                🎮 PLAY (MAX 12)
              </button>
              <button
                type="button"
                className={`segmented-btn ${joinRole === 'spectator' ? 'active' : ''}`}
                onClick={() => setJoinRole('spectator')}
              >
                👀 SPECTATE LIVE
              </button>
            </div>
          </div>

          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, marginBottom: 18, lineHeight: 1.5 }}>
            Tip: Open a second browser tab with the same room code to preview live round-robin turns
            and Spectator ball-cam side by side!
          </p>

          <button type="submit" className="btn btn-secondary" style={{ width: '100%' }}>
            JOIN ROOM AS {joinRole === 'player' ? 'PLAYER' : 'SPECTATOR'}
          </button>
        </form>
      </div>

      {/* 4-Game Roadmap Showcase */}
      <section className="arcade-panel">
        <h3 className="panel-title font-display">
          <span>ARCADE CABINET LINEUP</span>
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>PHASE 1: GLOBAL SHELL + GOLF</span>
        </h3>
        <div className="cabinet-grid">
          {GAME_CABINETS.map((cab) => (
            <div
              key={cab.id}
              className={`cabinet-card ${cab.status === 'playable' ? 'selected' : 'locked'}`}
              style={{ cursor: 'default' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 22 }}>{cab.icon}</span>
                <span className={`cabinet-badge ${cab.status === 'playable' ? 'ready' : 'soon'}`}>
                  {cab.status === 'playable' ? 'PLAYABLE NOW' : 'NEXT PHASE'}
                </span>
              </div>
              <div className="font-display" style={{ fontWeight: 800, fontSize: 13 }}>
                {cab.title}
              </div>
              <div style={{ fontSize: 11, color: 'var(--accent-primary)' }}>
                {cab.subtitle} • Max {cab.maxPlayers}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {cab.description}
              </div>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
