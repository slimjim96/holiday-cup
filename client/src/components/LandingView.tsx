import { FormEvent, useState } from 'react';
import { GAME_CABINETS, getTheme } from '../themes/themes';
import type { MemberRole, ThemeId } from '../types/protocol';
import { CabinetArtwork } from './CabinetArtwork';
import { ThemePicker } from './ThemePicker';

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
  const [eventName, setEventName] = useState(() => getTheme(previewTheme).defaultEventTitle);
  const [eventNameEdited, setEventNameEdited] = useState(false);
  const [golfHoles, setGolfHoles] = useState<number>(3);

  const [joinName, setJoinName] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [joinRole, setJoinRole] = useState<MemberRole>('player');

  const handleThemePick = (nextTheme: ThemeId) => {
    onPreviewThemeChange(nextTheme);
    if (!eventNameEdited) {
      setEventName(getTheme(nextTheme).defaultEventTitle);
    }
  };

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    onCreateRoom({
      player_name: hostName.trim() || 'Host',
      company_name: companyName.trim() || 'ACME CORP',
      event_name: eventName.trim() || getTheme(previewTheme).defaultEventTitle,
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
        <div className="hero-eyebrow font-display">
          <span>{getTheme(previewTheme).badge} EDITION</span>
          <span aria-hidden="true">•</span>
          <span>6 PLAYABLE GAMES • ARCADE + PARTY LOUNGE</span>
        </div>
        <h1 className="hero-title font-arcade">INSERT COIN FOR TEAM MORALE</h1>
        <p className="hero-subtitle">
          Crisp 80s retro-arcade tournaments for up to 12 coworkers per room (8 for Racing) plus
          unlimited live spectating—styled for any season or team celebration.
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
                placeholder="ARCADE CUP '84"
                value={eventName}
                onChange={(e) => {
                  setEventName(e.target.value);
                  setEventNameEdited(true);
                }}
                maxLength={36}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Seasonal / Event Theme</label>
            <ThemePicker value={previewTheme} onChange={handleThemePick} />
          </div>

          <div className="form-group">
            <label className="form-label">Default Golf Match Length</label>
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
              style={{ letterSpacing: '0.22em', textTransform: 'uppercase', fontSize: 18 }}
              placeholder="e.g. ARC84"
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
                PLAY (MAX 12)
              </button>
              <button
                type="button"
                className={`segmented-btn ${joinRole === 'spectator' ? 'active' : ''}`}
                onClick={() => setJoinRole('spectator')}
              >
                SPECTATE LIVE
              </button>
            </div>
          </div>

          <p
            style={{
              fontSize: 12,
              color: 'var(--text-muted)',
              marginTop: 6,
              marginBottom: 18,
              lineHeight: 1.55,
            }}
          >
            Share your 5-letter room link in Slack or Teams. Coworkers can hop into the roster or
            spectate live with chase cameras and railbird views.
          </p>

          <button type="submit" className="btn btn-secondary" style={{ width: '100%' }}>
            JOIN ROOM AS {joinRole === 'player' ? 'PLAYER' : 'SPECTATOR'}
          </button>
        </form>
      </div>

      {/* Arcade + Party Lounge Lineup Showcase */}
      <section className="arcade-panel">
        <h3 className="panel-title font-display">
          <span>ARCADE CABINETS &amp; PARTY LOUNGE</span>
          <span style={{ fontSize: 10, color: 'var(--accent-green)' }}>
            ALL 6 GAMES ONLINE
          </span>
        </h3>
        <div className="cabinet-grid">
          {GAME_CABINETS.map((cab) => (
            <div key={cab.id} className="cabinet-card showcase-card">
              <div className="cabinet-art-frame">
                <CabinetArtwork game={cab.id} />
                <span className="cabinet-badge ready cabinet-art-badge">
                  {cab.category === 'party' ? 'PARTY' : 'ARCADE'}
                </span>
              </div>
              <div className="font-display" style={{ fontWeight: 800, fontSize: 13 }}>
                {cab.title}
              </div>
              <div style={{ fontSize: 11, color: 'var(--accent-primary)', fontWeight: 600 }}>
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
