import { useEffect, useState } from 'react';
import type { MemberView, RoomSnapshot } from '../types/protocol';
import { GolfCanvas } from '../games/golf/GolfCanvas';

const LANDING_HOLD_MS = 2000;

/** Plain-language version of what the wind will do to a well-struck shot. */
function describeWindPush(rightFt: number, longFt: number): string {
  const parts: string[] = [];
  if (Math.abs(rightFt) >= 3) parts.push(`${Math.abs(rightFt)} FT ${rightFt > 0 ? 'RIGHT' : 'LEFT'}`);
  if (Math.abs(longFt) >= 3) parts.push(`${Math.abs(longFt)} FT ${longFt > 0 ? 'LONG' : 'SHORT'}`);
  return parts.length > 0 ? `DRIFTS ${parts.join(' + ')}` : 'NO REAL EFFECT';
}

interface GolfHudProps {
  room: RoomSnapshot;
  myId: string | null;
  onSubmitShot: (power: number, aim: number) => void;
  onAdvance: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

export function GolfHud({
  room,
  myId,
  onSubmitShot,
  onAdvance,
  onPlayAgain,
  onReturnToLobby,
}: GolfHudProps) {
  const golf = room.golf;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  useEffect(() => {
    if (golf) {
      setClockOffsetMs(golf.server_now_ms - Date.now());
    }
  }, [golf?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Let everyone see where the ball finished before the scorecard covers the green
  const [scorecardOpen, setScorecardOpen] = useState(false);
  useEffect(() => {
    setScorecardOpen(false);
    if (golf?.phase !== 'shot_summary') return;
    const id = window.setTimeout(() => setScorecardOpen(true), LANDING_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [golf?.phase, golf?.current_turn_index, golf?.current_hole_index]);

  if (!golf) return null;

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const isSpectator = me?.role === 'spectator';
  const isMyTurn = golf.phase === 'aiming' && golf.active_player_id === myId;
  const activePlayer = room.members.find((m) => m.id === golf.active_player_id);

  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = golf.phase_ends_at_ms
    ? Math.max(0, Math.ceil((golf.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  const pinDistYds = Math.round(Math.hypot(golf.hole.pin_x, golf.hole.pin_y));
  const windMph = Math.round(Math.hypot(golf.hole.wind_x, golf.hole.wind_y));
  // Wind arrow rotation in degrees (0deg = blowing straight UP/+Y)
  const windAngleDeg = Math.round((Math.atan2(golf.hole.wind_x, golf.hole.wind_y) * 180) / Math.PI);

  const showScoreboardOverlay =
    (golf.phase === 'shot_summary' && scorecardOpen) ||
    golf.phase === 'hole_summary' ||
    golf.phase === 'match_complete';

  const canAdvance =
    isHost || (golf.last_shot !== null && golf.last_shot.player_id === myId);

  return (
    <section className="golf-stage">
      {/* Top Golf Telemetry Bar */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              HOLE {golf.hole.hole_number} / {golf.total_holes} — {golf.hole.name}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              PIN: <strong style={{ color: '#fff' }}>{pinDistYds} YDS</strong> • CLUB:{' '}
              <strong style={{ color: 'var(--accent-gold)' }}>{golf.hole.club_name}</strong>
            </div>
          </div>

          {/* Wind Gauge */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '5px 12px',
              borderRadius: 999,
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.14)',
              fontSize: 12,
            }}
          >
            <span
              style={{
                display: 'inline-block',
                transform: `rotate(${windAngleDeg}deg)`,
                fontSize: 15,
                color: 'var(--accent-primary)',
                lineHeight: 1,
              }}
            >
              ↑
            </span>
            <span className="font-display">WIND {windMph} MPH</span>
            <span className="font-display" style={{ color: 'var(--accent-gold)' }}>
              {describeWindPush(golf.hole.wind_push_right_ft, golf.hole.wind_push_long_ft)}
            </span>
          </div>
        </div>

        {/* Round-Robin Turn Order Strip */}
        <div className="golf-turn-strip">
          {golf.turn_order.map((pid, idx) => {
            const p = room.members.find((m) => m.id === pid);
            const shot = golf.current_hole_shots.find((s) => s.player_id === pid);
            const isActive = idx === golf.current_turn_index && (golf.phase === 'aiming' || golf.phase === 'shot_in_flight');
            return (
              <span
                key={pid}
                className={`turn-chip ${isActive ? 'active' : shot ? 'done' : ''}`}
              >
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: p?.color ?? '#38f9ff',
                  }}
                />
                <span style={{ fontWeight: isActive ? 700 : 500 }}>
                  {p?.initials ?? 'PLY'}
                </span>
                {shot && (
                  <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>
                    {shot.hole_in_one ? 'ACE' : shot.in_water ? 'H2O' : `${shot.distance_ft.toFixed(1)}'`}
                  </span>
                )}
              </span>
            );
          })}

          {secondsLeft !== null && golf.phase === 'aiming' && (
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

      {/* Main Phaser Canvas + Contextual Overlays */}
      <div className="golf-canvas-wrap">
        <GolfCanvas
          golf={golf}
          members={room.members}
          myId={myId}
          theme={room.config.theme}
          companyName={room.config.company_name}
          onSubmitShot={onSubmitShot}
        />

        {isSpectator && (
          <div className="spectator-banner">
            👀 SPECTATING LIVE • WATCHING {activePlayer ? activePlayer.name.toUpperCase() : 'ROUND-ROBIN'}
          </div>
        )}

        {!showScoreboardOverlay && !isMyTurn && !isSpectator && golf.phase === 'aiming' && activePlayer && (
          <div className="controls-banner">
            WATCHING <strong style={{ color: activePlayer.color }}>{activePlayer.name}</strong> LINE UP ON HOLE{' '}
            {golf.hole.hole_number}
          </div>
        )}

        {golf.phase === 'shot_in_flight' && golf.last_shot && (
          <div className="controls-banner">
            ⛳ <strong style={{ color: golf.last_shot.player_color }}>{golf.last_shot.player_name}</strong> TEE SHOT IN
            FLIGHT — BALL CAM ACTIVE
          </div>
        )}

        {golf.phase === 'shot_summary' && !scorecardOpen && golf.last_shot && (
          <div className="landing-ribbon font-display">
            <span style={{ color: golf.last_shot.player_color }}>{golf.last_shot.player_name}</span>
            <strong>
              {golf.last_shot.hole_in_one
                ? 'HOLE IN ONE!'
                : golf.last_shot.in_water
                  ? 'SPLASH!'
                  : `${golf.last_shot.distance_ft.toFixed(1)} FT TO PIN`}
            </strong>
            <span style={{ color: 'var(--accent-green)' }}>+{golf.last_shot.points} PTS</span>
          </div>
        )}

        {/* End-of-Shot / Hole / Match Scoreboard Overlay (Shows ALL scores at end of EVERY shot) */}
        {showScoreboardOverlay && (
          <div className="shot-overlay-backdrop">
            <div className="shot-overlay-card">
              {golf.phase === 'match_complete' ? (
                <div style={{ textAlign: 'center', marginBottom: 16 }}>
                  <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                    🏆 GOLF MATCH COMPLETE!
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    All {golf.total_holes} holes finished — Cup points awarded to session standings!
                  </div>
                </div>
              ) : golf.last_shot ? (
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
                      style={{ width: 40, height: 40, fontSize: 13, background: golf.last_shot.player_color }}
                    >
                      {golf.last_shot.player_initials}
                    </span>
                    <div>
                      <div className="font-display" style={{ fontSize: 15, fontWeight: 800 }}>
                        {golf.last_shot.player_name}
                        {golf.last_shot.timed_out ? ' (AUTO SHOT)' : ''}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        Hole {golf.hole.hole_number} • Surface: {golf.last_shot.surface.toUpperCase()} • Power{' '}
                        {Math.round(golf.last_shot.power * 100)}%
                      </div>
                    </div>
                  </div>

                  <div style={{ textAlign: 'right' }}>
                    <div
                      className="font-display"
                      style={{
                        fontSize: 20,
                        fontWeight: 900,
                        color: golf.last_shot.hole_in_one
                          ? 'var(--accent-gold)'
                          : golf.last_shot.in_water
                            ? '#ff4d6d'
                            : 'var(--accent-primary)',
                      }}
                    >
                      {golf.last_shot.hole_in_one
                        ? 'HOLE IN ONE!'
                        : golf.last_shot.in_water
                          ? 'WATER HAZARD'
                          : `${golf.last_shot.distance_ft.toFixed(1)} FT TO PIN`}
                    </div>
                    <div className="font-display" style={{ fontSize: 12, color: 'var(--accent-green)' }}>
                      +{golf.last_shot.points} PTS
                    </div>
                  </div>
                </div>
              ) : null}

              <h3 className="panel-title font-display" style={{ marginBottom: 10 }}>
                <span>
                  {golf.phase === 'hole_summary'
                    ? `HOLE ${golf.hole.hole_number} COMPLETE — FULL SCOREBOARD`
                    : golf.phase === 'match_complete'
                      ? 'FINAL GOLF STANDINGS'
                      : `ALL SCORES — HOLE ${golf.hole.hole_number} OF ${golf.total_holes}`}
                </span>
                {secondsLeft !== null && (
                  <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>
                    NEXT IN {secondsLeft}s
                  </span>
                )}
              </h3>

              <table className="score-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>GOLFER</th>
                    <th style={{ textAlign: 'right' }}>HOLE {golf.hole.hole_number}</th>
                    <th style={{ textAlign: 'right' }}>HOLE PTS</th>
                    <th style={{ textAlign: 'right' }}>TOTAL PTS</th>
                  </tr>
                </thead>
                <tbody>
                  {golf.standings.map((s, idx) => (
                    <tr
                      key={s.player_id}
                      className={
                        s.player_id === golf.last_shot?.player_id || s.player_id === myId
                          ? 'highlight-row'
                          : ''
                      }
                    >
                      <td className="font-display" style={{ color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="member-avatar" style={{ background: s.player_color }}>
                            {s.player_initials}
                          </span>
                          <span style={{ fontWeight: 600 }}>{s.player_name}</span>
                          {s.hole_in_ones > 0 && <span className="tag tag-host">ACE x{s.hole_in_ones}</span>}
                        </div>
                      </td>
                      <td className="font-display" style={{ textAlign: 'right' }}>
                        {s.current_hole_distance_ft === null
                          ? '—'
                          : s.current_hole_hio
                            ? 'ACE (0.0 ft)'
                            : s.current_hole_in_water
                              ? 'WATER'
                              : `${s.current_hole_distance_ft.toFixed(1)} ft`}
                      </td>
                      <td className="font-display" style={{ textAlign: 'right', color: 'var(--accent-green)' }}>
                        {s.current_hole_points === null ? '—' : `+${s.current_hole_points}`}
                      </td>
                      <td className="font-display" style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent-primary)' }}>
                        {s.total_points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: 10,
                  marginTop: 18,
                }}
              >
                {golf.phase === 'match_complete' ? (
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
                      {golf.phase === 'hole_summary' ? 'NEXT HOLE →' : 'CONTINUE →'}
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
