import { GAME_CABINETS } from '../themes/themes';
import type { GameKind, MemberRole, RoomSnapshot, ThemeId } from '../types/protocol';
import { AvatarPreview } from './AvatarPreview';
import { CabinetArtwork } from './CabinetArtwork';
import { CupLeaderboard } from './CupLeaderboard';
import { ThemePicker } from './ThemePicker';

interface LobbyViewProps {
  room: RoomSnapshot;
  myId: string | null;
  onUpdateConfig: (patch: {
    theme?: ThemeId;
    selected_game?: GameKind;
    golf_holes?: number;
    bowling_bumpers?: boolean;
  }) => void;
  onUpdateAppearance: (patch: {
    color?: string;
    hat_style?: string;
    skin_tone?: string;
  }) => void;
  onToggleRole: (role: MemberRole) => void;
  onStartGame: () => void;
  onShowPodium: () => void;
}

const COLOR_SWATCHES = [
  '#36e8ff',
  '#ff4fd8',
  '#ffc940',
  '#4df5a5',
  '#ff7a29',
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

function describeLaunch(room: RoomSnapshot, playerCount: number): string {
  const people = `${playerCount} player${playerCount === 1 ? '' : 's'}`;
  switch (room.config.selected_game) {
    case 'golf':
      return `Ready: ${room.config.golf_holes} holes with ${people}.`;
    case 'bowling':
      return `Ready: 10 frames with ${people}${room.config.bowling_bumpers ? ', bumpers up' : ''}.`;
    case 'racing':
      return playerCount > 8
        ? `Ready: 2 laps with 8 racers, ${playerCount - 8} spectating.`
        : `Ready: 2 laps with ${people}${playerCount < 6 ? ` and ${6 - playerCount} CPU rival${playerCount === 5 ? '' : 's'}` : ''}.`;
    case 'texas_holdem':
      return `Ready: 10 hands with ${people}${playerCount === 1 ? ' and 3 retro bots' : ''}.`;
    case 'scattergories':
      return `Ready: 3 rounds with ${people}${playerCount === 1 ? ' and Blitz Bot' : ''}.`;
    default: {
      const bots = Math.max(0, 4 - playerCount);
      return `Ready: 6 rounds with ${people}${bots ? ` and ${bots} party bot${bots === 1 ? '' : 's'}` : ''}.`;
    }
  }
}

export function LobbyView({
  room,
  myId,
  onUpdateConfig,
  onUpdateAppearance,
  onToggleRole,
  onStartGame,
  onShowPodium,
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
              <span>PICK A GAME</span>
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
                    className={`cabinet-card ${isSelected ? 'selected' : ''}`}
                    aria-pressed={isSelected}
                    onClick={() => {
                      if (isHost) onUpdateConfig({ selected_game: cab.id });
                    }}
                    disabled={!isHost}
                  >
                    <div className="cabinet-art-frame">
                      <CabinetArtwork game={cab.id} />
                      <span className={`cabinet-badge cabinet-art-badge ${isSelected ? 'active' : 'ready'}`}>
                        {isSelected ? 'SELECTED' : cab.category === 'party' ? 'PARTY' : 'ARCADE'}
                      </span>
                    </div>
                    <div className="cabinet-card-title font-display">{cab.title}</div>
                    <div className="cabinet-card-sub">{cab.subtitle}</div>
                  </button>
                );
              })}
            </div>

            <div className="launch-bar">
              <div className="launch-bar-copy">
                <div className="launch-bar-title font-display">{selectedCabinet?.title}</div>
                <p>{selectedCabinet?.description}</p>
                <p className="launch-bar-status">
                  {isHost ? describeLaunch(room, players.length) : 'Waiting for the host to start the next round…'}
                </p>
              </div>
              {isHost && (
                <div className="launch-bar-actions">
                  <button type="button" className="btn btn-primary btn-lg" disabled={!canStart} onClick={onStartGame}>
                    ▶ START GAME
                  </button>
                  {room.members.some((m) => m.cup_points > 0) && (
                    <button type="button" className="btn btn-secondary" onClick={onShowPodium}>
                      🏆 CROWN CUP CHAMPION
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Game-specific options + Seasonal Theme Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))',
                gap: 18,
                marginTop: 18,
                paddingTop: 16,
                borderTop: '1px solid rgba(255,255,255,0.09)',
              }}
            >
              <div>
                <div className="form-label" style={{ marginBottom: 8 }}>
                  {room.config.selected_game === 'golf'
                    ? 'Golf Match Length (Round-Robin)'
                    : room.config.selected_game === 'bowling'
                      ? 'Bowling Format (Round-Robin)'
                      : room.config.selected_game === 'racing'
                        ? 'Racing Format (Live Simultaneous)'
                        : room.config.selected_game === 'texas_holdem'
                          ? "Miami Hold'em Format (Sit-and-Go)"
                          : room.config.selected_game === 'scattergories'
                            ? "Scatterblitz '84 Format (Party Lounge)"
                            : 'Apples to Arcade Format (Party Lounge)'}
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
                    {[true, false].map((bumpers) => (
                      <button
                        key={String(bumpers)}
                        type="button"
                        className={`segmented-btn ${room.config.bowling_bumpers === bumpers ? 'active' : ''}`}
                        disabled={!isHost}
                        onClick={() => onUpdateConfig({ bowling_bumpers: bumpers })}
                      >
                        {bumpers ? 'BUMPERS UP' : 'OPEN GUTTERS'}
                      </button>
                    ))}
                  </div>
                ) : room.config.selected_game === 'racing' ? (
                  <div className="format-pill font-display">
                    2-LAP SPRINT • CPU RIVALS FILL A 6-CAR GRID
                  </div>
                ) : room.config.selected_game === 'texas_holdem' ? (
                  <div className="format-pill font-display">
                    10 HANDS • $1,000 STACK • AUTO BOTS IN SOLO
                  </div>
                ) : room.config.selected_game === 'scattergories' ? (
                  <div className="format-pill font-display">
                    3 ROUNDS • 6 SEASONAL CATEGORIES • LIVE OBJECTIONS
                  </div>
                ) : (
                  <div className="format-pill font-display">
                    6 ROUNDS • PRIVATE 6-CARD HAND • AUDIENCE VOTING
                  </div>
                )}
              </div>

              <div>
                <div className="form-label" style={{ marginBottom: 8 }}>
                  Live Room Theme (All Players Sync)
                </div>
                <ThemePicker
                  value={room.config.theme}
                  disabled={!isHost}
                  compact
                  onChange={(theme) => onUpdateConfig({ theme })}
                />
              </div>
            </div>
          </section>

          <CupLeaderboard members={room.members} myId={myId} />
        </div>

        {/* Right: Player Customizer + Active Players + Spectators */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {me && (
            <section className="arcade-panel">
              <h3 className="panel-title font-display">
                <span>PLAYER / AVATAR STYLE</span>
                <span style={{ fontSize: 10, color: 'var(--accent-green)' }}>LIVE SYNC</span>
              </h3>

              <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 12 }}>
                <AvatarPreview
                  color={me.color}
                  hatStyle={me.hat_style}
                  skinTone={me.skin_tone}
                  initials={me.initials}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="form-group" style={{ marginBottom: 10 }}>
                    <div className="form-label">Jersey / Accent Color</div>
                    <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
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
                            border:
                              me.color === c
                                ? '2px solid #fff'
                                : '1px solid rgba(255,255,255,0.22)',
                            boxShadow: me.color === c ? `0 0 12px ${c}` : 'none',
                            cursor: 'pointer',
                            transition: 'transform 0.12s ease',
                          }}
                        />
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
                            border:
                              me.skin_tone === s
                                ? '2px solid var(--accent-primary)'
                                : '1px solid rgba(255,255,255,0.25)',
                            cursor: 'pointer',
                          }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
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
                  {me.role === 'player' ? 'SPECTATE' : 'JOIN ROSTER'}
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
                  Coworkers can join as spectators anytime to watch every round live.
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
