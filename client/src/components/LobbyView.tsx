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
              <span>SELECT ARCADE CABINET</span>
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                {isHost ? 'HOST CONTROLS' : 'HOST SELECTS GAME'}
              </span>
            </h2>

            <div className="cabinet-section-label font-display">ARCADE CABINETS</div>
            <div className="cabinet-grid" style={{ marginBottom: 16 }}>
              {GAME_CABINETS.filter((c) => c.category === 'arcade').map((cab) => {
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
                    <div className="cabinet-art-frame">
                      <CabinetArtwork game={cab.id} />
                      <span className={`cabinet-badge cabinet-art-badge ${isSelected ? 'active' : 'ready'}`}>
                        {isSelected ? 'SELECTED' : 'READY'}
                      </span>
                    </div>
                    <div className="font-display" style={{ fontWeight: 800, fontSize: 13 }}>
                      {cab.title}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--accent-primary)', fontWeight: 600 }}>
                      Max {cab.maxPlayers} Players + Spectate
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {cab.description}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="cabinet-section-label font-display">
              PARTY LOUNGE <span style={{ color: 'var(--accent-gold)', marginLeft: 6 }}>• JACKBOX-STYLE</span>
            </div>
            <div className="cabinet-grid">
              {GAME_CABINETS.filter((c) => c.category === 'party').map((cab) => {
                const isSelected = room.config.selected_game === cab.id;
                return (
                  <button
                    key={cab.id}
                    type="button"
                    className={`cabinet-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => {
                      if (isHost) onUpdateConfig({ selected_game: cab.id });
                    }}
                    disabled={!isHost}
                  >
                    <div className="cabinet-art-frame">
                      <CabinetArtwork game={cab.id} />
                      <span className={`cabinet-badge cabinet-art-badge ${isSelected ? 'active' : 'ready'}`}>
                        {isSelected ? 'SELECTED' : 'PARTY'}
                      </span>
                    </div>
                    <div className="font-display" style={{ fontWeight: 800, fontSize: 13 }}>
                      {cab.title}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--accent-gold)', fontWeight: 600 }}>
                      {cab.subtitle}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>
                      {cab.description}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Game-specific options + Seasonal Theme Switcher */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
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
                  <div className="format-pill font-display">
                    CLASSIC 10 FRAMES • POSITION, POWER &amp; SPIN
                  </div>
                ) : room.config.selected_game === 'racing' ? (
                  <div className="format-pill font-display">
                    2-LAP SPRINT • MAX 8 RACERS + CHASE CAM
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
                          : room.config.selected_game === 'texas_holdem'
                            ? `Ready to deal ${selectedCabinet.title} (10 hands) with ${players.length} player${players.length === 1 ? ' + 3 retro bots' : 's'}.`
                            : room.config.selected_game === 'scattergories'
                              ? `Ready to spin ${selectedCabinet.title} (3 rounds) with ${players.length} player${players.length === 1 ? ' + Blitz Bot' : 's'}.`
                              : `Ready to deal ${selectedCabinet.title} (6 rounds) with ${players.length} player${players.length < 4 ? ` + ${4 - players.length} party bot${4 - players.length === 1 ? '' : 's'}` : 's'}.`
                    : 'Select any arcade cabinet above to start!'
                  : 'Waiting for the room host to start the next round...'}
              </div>

              {isHost && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {room.members.some((m) => m.cup_points > 0) && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={onShowPodium}
                    >
                      🏆 CROWN CUP CHAMPION
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!canStart}
                    onClick={onStartGame}
                  >
                    ▶ START {selectedCabinet?.title ?? 'GAME'}
                  </button>
                </div>
              )}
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
