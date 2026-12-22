import { useEffect, useState } from 'react';
import { BowlingCanvas } from '../games/bowling/BowlingCanvas';
import type { BowlingPlayerSheet, MemberView, RoomSnapshot } from '../types/protocol';
import { useDelayedReveal } from './useDelayedReveal';

const PIN_HOLD_MS = 1700;

interface BowlingHudProps {
  room: RoomSnapshot;
  myId: string | null;
  onSubmitRoll: (laneX: number, power: number, spin: number) => void;
  onAdvance: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

function FrameSheetRow({
  sheet,
  currentFrame,
  highlight,
}: {
  sheet: BowlingPlayerSheet;
  currentFrame: number;
  highlight: boolean;
}) {
  return (
    <div className={`bowl-sheet-row ${highlight ? 'highlight' : ''}`}>
      <div className="bowl-sheet-player">
        <span className="member-avatar" style={{ background: sheet.player_color }}>
          {sheet.player_initials}
        </span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {sheet.player_name}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {sheet.strikes}X • {sheet.spares}/
          </div>
        </div>
      </div>

      <div className="bowl-frames-grid">
        {sheet.frames.map((fr) => {
          const isTenth = fr.frame_number === 10;
          const isCur = fr.frame_number === currentFrame;
          const slots = isTenth ? 3 : 2;
          return (
            <div
              key={fr.frame_number}
              className={`bowl-frame-box ${isTenth ? 'tenth' : ''} ${isCur ? 'current' : ''}`}
            >
              <div className="bowl-frame-rolls">
                {Array.from({ length: slots }).map((_, idx) => {
                  const ch = fr.display_rolls[idx] ?? '';
                  return (
                    <span
                      key={idx}
                      className={`bowl-roll-cell ${
                        ch === 'X' ? 'strike' : ch === '/' ? 'spare' : ''
                      }`}
                    >
                      {ch}
                    </span>
                  );
                })}
              </div>
              <div className="bowl-frame-total font-display">
                {fr.cumulative_score !== null ? fr.cumulative_score : ''}
              </div>
            </div>
          );
        })}
      </div>

      <div className="bowl-sheet-total font-display">{sheet.total_score}</div>
    </div>
  );
}

export function BowlingHud({
  room,
  myId,
  onSubmitRoll,
  onAdvance,
  onPlayAgain,
  onReturnToLobby,
}: BowlingHudProps) {
  const bowling = room.bowling;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  useEffect(() => {
    if (bowling) {
      setClockOffsetMs(bowling.server_now_ms - Date.now());
    }
  }, [bowling?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Leave the pins and the celebration in view before the scoreboard covers them
  const showOverlay = useDelayedReveal(
    bowling?.phase === 'frame_summary' || bowling?.phase === 'match_complete',
    PIN_HOLD_MS,
  );

  if (!bowling) return null;

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const isSpectator = me?.role === 'spectator';
  const isMyTurn = bowling.phase === 'aiming' && bowling.active_player_id === myId;
  const activePlayer = room.members.find((m) => m.id === bowling.active_player_id);

  const activeSheet =
    bowling.sheets.find((s) => s.player_id === bowling.active_player_id) ??
    bowling.sheets.find((s) => s.player_id === bowling.last_roll?.player_id) ??
    bowling.sheets[0];

  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = bowling.phase_ends_at_ms
    ? Math.max(0, Math.ceil((bowling.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  const canAdvance =
    isHost || (bowling.last_roll !== null && bowling.last_roll.player_id === myId);

  return (
    <section className="golf-stage bowling-stage">
      {/* Top Bowling Telemetry + Live Active Bowler 10-Frame Strip */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              TURBO BOWL 1984 — FRAME {bowling.current_frame} / {bowling.total_frames}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              ROLL <strong style={{ color: '#fff' }}>{bowling.roll_in_frame}</strong> • STANDING PINS:{' '}
              <strong style={{ color: 'var(--accent-gold)' }}>{bowling.standing_pins.length}</strong>
            </div>
          </div>
        </div>

        {/* Turn Order & Timer */}
        <div className="golf-turn-strip">
          {bowling.turn_order.map((pid, idx) => {
            const p = room.members.find((m) => m.id === pid);
            const sh = bowling.sheets.find((s) => s.player_id === pid);
            const isActive =
              idx === bowling.current_turn_index &&
              (bowling.phase === 'aiming' ||
                bowling.phase === 'ball_rolling' ||
                bowling.phase === 'roll_pause');
            return (
              <span key={pid} className={`turn-chip ${isActive ? 'active' : ''}`}>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: p?.color ?? '#38f9ff',
                  }}
                />
                <span style={{ fontWeight: isActive ? 700 : 500 }}>{p?.initials ?? 'BWL'}</span>
                <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>
                  {sh?.total_score ?? 0}
                </span>
              </span>
            );
          })}

          {secondsLeft !== null && bowling.phase === 'aiming' && (
            <span
              className="font-display"
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                background: secondsLeft <= 8 ? 'rgba(255,77,109,0.22)' : 'rgba(56,249,255,0.14)',
                color: secondsLeft <= 8 ? '#ff4d6d' : 'var(--accent-primary)',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {secondsLeft}s
            </span>
          )}

          {isHost && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onReturnToLobby}>
              LOBBY
            </button>
          )}
        </div>
      </div>

      {/* Live Compact 10-Frame Bar for Active Bowler */}
      {activeSheet && (
        <div className="bowl-live-strip">
          <FrameSheetRow
            sheet={activeSheet}
            currentFrame={bowling.current_frame}
            highlight={activeSheet.player_id === myId}
          />
        </div>
      )}

      {/* Main 3D Phaser Alley Canvas + Overlays */}
      <div className="golf-canvas-wrap">
        <BowlingCanvas
          bowling={bowling}
          members={room.members}
          myId={myId}
          theme={room.config.theme}
          companyName={room.config.company_name}
          onSubmitRoll={onSubmitRoll}
        />

        {isSpectator && (
          <div className="spectator-banner">
            👀 SPECTATING LIVE • LANE 01 • {activePlayer ? activePlayer.name.toUpperCase() : 'ROUND-ROBIN'}
          </div>
        )}

        {!showOverlay && !isMyTurn && !isSpectator && bowling.phase === 'aiming' && activePlayer && (
          <div className="controls-banner">
            WATCHING <strong style={{ color: activePlayer.color }}>{activePlayer.name}</strong> LINE UP — FRAME{' '}
            {bowling.current_frame}, ROLL {bowling.roll_in_frame}
          </div>
        )}

        {bowling.phase === 'roll_pause' && bowling.last_roll && (
          <div className="controls-banner">
            🎳 <strong style={{ color: bowling.last_roll.player_color }}>{bowling.last_roll.player_name}</strong>{' '}
            KNOCKED {bowling.last_roll.pins_knocked} PIN{bowling.last_roll.pins_knocked === 1 ? '' : 'S'} —{' '}
            {bowling.last_roll.pins_knocked === 0
              ? 'SHAKE IT OFF, ONE MORE TRY'
              : bowling.standing_pins.length === 10
              ? 'FRESH RACK! BONUS BALL UP NEXT'
              : `${bowling.standing_pins.length} PIN${bowling.standing_pins.length === 1 ? '' : 'S'} LEFT FOR SPARE!`}
          </div>
        )}

        {/* Full All-Bowlers 10-Frame Scoreboard at End of Frame / Match */}
        {showOverlay && (
          <div className="shot-overlay-backdrop">
            <div className="shot-overlay-card" style={{ maxWidth: 880 }}>
              {bowling.phase === 'match_complete' ? (
                <div style={{ textAlign: 'center', marginBottom: 16 }}>
                  <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                    🏆 10 FRAMES COMPLETE — FINAL SCORES!
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    Bowling scores have been added to your Session Cup Standings!
                  </div>
                </div>
              ) : bowling.last_roll ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    paddingBottom: 14,
                    marginBottom: 14,
                    borderBottom: '1px solid rgba(255,255,255,0.12)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span
                      className="member-avatar"
                      style={{ width: 40, height: 40, fontSize: 13, background: bowling.last_roll.player_color }}
                    >
                      {bowling.last_roll.player_initials}
                    </span>
                    <div>
                      <div className="font-display" style={{ fontSize: 15, fontWeight: 800 }}>
                        {bowling.last_roll.player_name} — FRAME {bowling.last_roll.frame_number} COMPLETE
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Power {Math.round(bowling.last_roll.power * 100)}% • Spin{' '}
                        {Math.abs(bowling.last_roll.spin) < 0.09
                          ? 'Straight'
                          : bowling.last_roll.spin < 0
                            ? `Left Hook ${Math.abs(Math.round(bowling.last_roll.spin * 100))}%`
                            : `Right Hook ${Math.round(bowling.last_roll.spin * 100)}%`}
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div
                      className="font-display"
                      style={{
                        fontSize: 20,
                        fontWeight: 900,
                        color: bowling.last_roll.is_strike
                          ? 'var(--accent-gold)'
                          : bowling.last_roll.is_spare
                            ? 'var(--accent-green)'
                            : bowling.last_roll.is_gutter
                              ? '#ff4d6d'
                              : 'var(--accent-primary)',
                      }}
                    >
                      {bowling.last_roll.is_strike
                        ? 'STRIKE!! (X)'
                        : bowling.last_roll.is_spare
                          ? 'SPARE! (/)'
                          : bowling.last_roll.is_gutter
                            ? 'GUTTER BALL'
                            : `${bowling.last_roll.pins_knocked} PINS`}
                    </div>
                  </div>
                </div>
              ) : null}

              <h3 className="panel-title font-display" style={{ marginBottom: 10 }}>
                <span>CLASSIC 10-FRAME SCOREBOARD</span>
                {secondsLeft !== null && (
                  <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>
                    NEXT IN {secondsLeft}s
                  </span>
                )}
              </h3>

              <div className="bowl-sheets-stack">
                {bowling.sheets.map((sh) => (
                  <FrameSheetRow
                    key={sh.player_id}
                    sheet={sh}
                    currentFrame={bowling.current_frame}
                    highlight={sh.player_id === bowling.last_roll?.player_id || sh.player_id === myId}
                  />
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
                {bowling.phase === 'match_complete' ? (
                  isHost ? (
                    <>
                      <button type="button" className="btn btn-secondary" onClick={onPlayAgain}>
                        ↻ PLAY AGAIN
                      </button>
                      <button type="button" className="btn btn-primary" onClick={onReturnToLobby}>
                        RETURN TO ROOM LOBBY
                      </button>
                    </>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Waiting for host to return to lobby...
                    </span>
                  )
                ) : (
                  canAdvance && (
                    <button type="button" className="btn btn-primary" onClick={onAdvance}>
                      CONTINUE →
                    </button>
                  )
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
