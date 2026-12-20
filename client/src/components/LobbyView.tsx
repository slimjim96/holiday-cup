import { GAME_CABINETS, THEMES } from '../themes/themes';
import type { GameKind, MemberRole, RoomSnapshot, ThemeId } from '../types/protocol';
import { CupLeaderboard } from './CupLeaderboard';

interface LobbyViewProps {
  room: RoomSnapshot;
  myId: string | null;
  onUpdateConfig: (patch: {
    theme?: ThemeId;
    selected_game?: GameKind;
    golf_holes?: number;
  }) => void;
  onUpdateAppearance: (patch: {
    color?: string;
    hat_style?: string;
    skin_tone?: string;
  }) => void;
  onToggleRole: (role: MemberRole) => void;
  onStartGame: () => void;
}

const COLOR_SWATCHES = [
  '#38f9ff',
  '#ff3da6',
  '#ffd93d',
  '#4dff88',
  '#ff7b3d',
  '#b86bff',
  '#ff4d6d',
  '#66b3ff',
];
const HAT_OPTIONS = [
  { id: 'cap', label: 'CAP' },
  { id: 'visor', label: 'VISOR' },
  { id: 'beanie', label: 'BEANIE' },
  { id: 'none', label: 'NONE' },
];
const SKIN_SWATCHES = ['#f6d1b8', '#e5b28f', '#c78c62', '#8d5a3b'];

export function LobbyView({
  room,
  myId,
  onUpdateConfig,
  onUpdateAppearance,
  onToggleRole,
  onStartGame,
}: LobbyViewProps) {
  const me = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const players = room.members.filter((m) => m.role === 'player');
  const spectators = room.members.filter((m) => m.role === 'spectator');
  const selectedCabinet = GAME_CABINETS.find((g) => g.id === room.config.selected_game);
  const canStart = isHost && selectedCabinet?.status === 'playable' && players.length >= 1;

  return (
    <main className="page-container">
      <div className="lobby-grid">
        {/* Left: Game & Session Configuration */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="arcade-panel">
            <h2 className="panel-title font-display">
              <span>SELECT ARCADE CABINET</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                {isHost ? 'HOST CONTROLS' : 'HOST SELECTS GAME'}
              </span>
            </h2>

            <div className="cabinet-grid">
              {GAME_CABINETS.map((cab) => {
                const isSelected = room.config.selected_game === cab.id;
                return (
                  <button
                    key={cab.id}
                    type="button"
                    className={`cabinet-card ${isSelected ? 'selected' : ''} ${
                      cab.status !== 'playable' ? 'locked' : ''
                    }`}
                    onClick={() => {
                      if (isHost) onUpdateConfig({ selected_game: cab.id });
                    }}
                    disabled={!isHost}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 22 }}>{cab.icon}</span>
                      <span className={`cabinet-badge ${cab.status === 'playable' ? 'ready' : 'soon'}`}>
                        {cab.status === 'playable' ? 'READY' : 'COMING SOON'}
                      </span>
                    </div>
                    <div className="font-display" style={{ fontWeight: 800, fontSize: 13 }}>
                      {cab.title}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--accent-primary)' }}>
                      Max {cab.maxPlayers} Players + Spectate
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {cab.description}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Game-specific options + Global Theme */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 16,
                marginTop: 18,
                paddingTop: 16,
                borderTop: '1px solid rgba(255,255,255,0.1)',
              }}
            >
              <div>
                <div className="form-label" style={{ marginBottom: 6 }}>
                  {room.config.selected_game === 'golf'
                    ? 'Golf Match Length (Round-Robin)'
                    : room.config.selected_game === 'bowling'
                      ? 'Bowling Format (Round-Robin)'
                      : room.config.selected_game === 'racing'
                        ? 'Racing Format (Live Simultaneous)'
                        : "Miami Hold'em Format (Sit-and-Go)"}
                </div>
                {room.config.selected_game === 'golf' ? (
                  <div className="segmented">
                    {[3, 6, 9].map((holes) => (
                      <button
                        key={holes}
                        type="button"
                        className={`segmented-btn ${room.config.golf_holes === holes ? 'active' : ''}`}
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ golf_holes: holes })}
                      >
                        {holes} HOLES
                      </button>
                    ))}
                  </div>
                ) : room.config.selected_game === 'bowling' ? (
                  <div className="segmented">
                    <button type="button" className="segmented-btn active" disabled>
                      CLASSIC 10 FRAMES • TIMING SWEEP + SPIN
                    </button>
                  </div>
                ) : room.config.selected_game === 'racing' ? (
                  <div className="segmented">
                    <button type="button" className="segmented-btn active" disabled>
                      2-LAP SPRINT • MAX 8 RACERS + SPECTATE CAM
                    </button>
                  </div>
                ) : (
                  <div className="segmented">
                    <button type="button" className="segmented-btn active" disabled>
                      10 HANDS • $1,000 STACK • AUTO BOTS IN SOLO
                    </button>
                  </div>
                )}
              </div>

              <div>
                <div className="form-label" style={{ marginBottom: 6 }}>
                  Live Room Theme
                </div>
                <div className="segmented">
                  {(Object.keys(THEMES) as ThemeId[]).map((tid) => (
                    <button
                      key={tid}
                      type="button"
                      className={`segmented-btn ${room.config.theme === tid ? 'active' : ''}`}
                      disabled={!isHost}
                      onClick={() => onUpdateConfig({ theme: tid })}
                    >
                      {THEMES[tid].badge}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 12,
                marginTop: 20,
              }}
            >
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                {isHost
                  ? selectedCabinet?.status === 'playable'
                    ? room.config.selected_game === 'golf'
                      ? `Ready to launch ${selectedCabinet.title} (${room.config.golf_holes} holes) with ${players.length} player${players.length === 1 ? '' : 's'}.`
                      : room.config.selected_game === 'bowling'
                        ? `Ready to launch ${selectedCabinet.title} (10 frames) with ${players.length} player${players.length === 1 ? '' : 's'}.`
                        : room.config.selected_game === 'racing'
                          ? `Ready to launch ${selectedCabinet.title} (2 laps) with ${Math.min(8, players.length)} racer${players.length === 1 ? '' : 's'}${players.length > 8 ? ` (+${players.length - 8} spectating)` : ''}.`
                          : `Ready to deal ${selectedCabinet.title} (10 hands) with ${players.length} player${players.length === 1 ? ' + 3 retro bots' : 's'}.`
                    : 'Select any arcade cabinet above to start!'
                  : 'Waiting for the room host to start the next round...'}
              </div>

              {isHost && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canStart}
                  onClick={onStartGame}
                >
                  ▶ START {selectedCabinet?.title ?? 'GAME'}
                </button>
              )}
            </div>
          </section>

          <CupLeaderboard members={room.members} myId={myId} />
        </div>

        {/* Right: Simple Player Customizer + Active Players + Spectators */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {me && (
            <section className="arcade-panel">
              <h3 className="panel-title font-display">
                <span>YOUR GOLFER / PLAYER STYLE</span>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>LIVE SYNC</span>
              </h3>

              <div className="form-group" style={{ marginBottom: 10 }}>
                <div className="form-label">Jersey / Neon Color</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onUpdateAppearance({ color: c })}
                      title={c}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 6,
                        background: c,
                        border: me.color === c ? '2px solid #fff' : '1px solid rgba(255,255,255,0.2)',
                        boxShadow: me.color === c ? `0 0 10px ${c}` : 'none',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 10 }}>
                <div className="form-label">Hat Style</div>
                <div className="segmented">
                  {HAT_OPTIONS.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      className={`segmented-btn ${me.hat_style === h.id ? 'active' : ''}`}
                      onClick={() => onUpdateAppearance({ hat_style: h.id })}
                    >
                      {h.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <div className="form-label">Skin Tone</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {SKIN_SWATCHES.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => onUpdateAppearance({ skin_tone: s })}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: '50%',
                        background: s,
                        border: me.skin_tone === s ? '2px solid var(--accent-primary)' : '1px solid rgba(255,255,255,0.25)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>
            </section>
          )}

          <section className="arcade-panel">
            <h3 className="panel-title font-display">
              <span>
                PLAYERS ({players.length}/{room.max_players})
              </span>
              {me && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    onToggleRole(me.role === 'player' ? 'spectator' : 'player')
                  }
                >
                  {me.role === 'player' ? 'SWITCH TO SPECTATE' : 'JOIN ROSTER'}
                </button>
              )}
            </h3>

            <div className="member-list">
              {players.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                  No active players yet. Click “Join Roster” to play!
                </p>
              ) : (
                players.map((p) => (
                  <div key={p.id} className="member-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="member-avatar" style={{ background: p.color }}>
                        {p.initials}
                      </span>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {p.cup_points} Cup pts
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {p.is_host && <span className="tag tag-host">HOST</span>}
                      {p.id === myId && <span className="tag tag-you">YOU</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="arcade-panel">
            <h3 className="panel-title font-display">
              <span>SPECTATORS ({spectators.length})</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>LIVE RAILBIRD CAM</span>
            </h3>

            <div className="member-list">
              {spectators.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                  Coworkers can join as spectators anytime to watch every shot live without
                  affecting room performance.
                </p>
              ) : (
                spectators.map((s) => (
                  <div key={s.id} className="member-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="member-avatar" style={{ background: s.color }}>
                        {s.initials}
                      </span>
                      <span style={{ fontWeight: 500, fontSize: 14 }}>{s.name}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <span className="tag tag-spec">SPECTATOR</span>
                      {s.is_host && <span className="tag tag-host">HOST</span>}
                      {s.id === myId && <span className="tag tag-you">YOU</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
