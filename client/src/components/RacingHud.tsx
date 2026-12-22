import { useEffect, useRef, useState } from 'react';
import { RacingCanvas, type VirtualRaceControls } from '../games/racing/RacingCanvas';
import type { RacingTelemetryPayload } from '../games/racing/RacingScene';
import type { MemberView, RoomSnapshot } from '../types/protocol';
import { useDelayedReveal } from './useDelayedReveal';

const FINISH_HOLD_MS = 2400;

/** Anything without a mouse needs on-screen pedals. */
const needsTouchPads = () =>
  !window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1025px)').matches;

interface RacingHudProps {
  room: RoomSnapshot;
  myId: string | null;
  onTelemetry: (payload: RacingTelemetryPayload) => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

function formatRaceTime(ms: number | null): string {
  if (ms === null) return 'DNF';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = (totalSec % 60).toFixed(2).padStart(5, '0');
  return mins > 0 ? `${mins}:${secs}` : `${secs}s`;
}

export function RacingHud({
  room,
  myId,
  onTelemetry,
  onPlayAgain,
  onReturnToLobby,
}: RacingHudProps) {
  const racing = room.racing;
  const [spectateTargetId, setSpectateTargetId] = useState<string | null>(null);
  const [touchOnly] = useState(needsTouchPads);
  const [showTouchPad, setShowTouchPad] = useState(false);
  const touchPads = touchOnly || showTouchPad;
  // Let the finish play out before the results cover it
  const resultsOpen = useDelayedReveal(racing?.phase === 'race_complete', FINISH_HOLD_MS);
  const [virtualControls, setVirtualControls] = useState<VirtualRaceControls>({
    left: false,
    right: false,
    gas: false,
    brake: false,
  });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);

  const setControl = (key: keyof VirtualRaceControls, pressed: boolean) => {
    setVirtualControls((prev) => (prev[key] === pressed ? prev : { ...prev, [key]: pressed }));
  };

  useEffect(() => {
    if (racing) {
      setClockOffsetMs(racing.server_now_ms - Date.now());
    }
  }, [racing?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // On small screens the header can push the pedals off the bottom, so bring the playfield into view
  const playfieldRef = useRef<HTMLDivElement | null>(null);
  const startedAt = racing?.started_at_ms;
  useEffect(() => {
    if (touchPads) playfieldRef.current?.scrollIntoView({ block: 'end' });
  }, [touchPads, startedAt]);

  if (!racing) return null;

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const myRacer = racing.racers.find((r) => r.player_id === myId);
  const isSpectating = !myRacer;
  const myRankIdx = racing.racers.findIndex((r) => r.player_id === myId);

  const focusedRacer =
    myRacer ??
    racing.racers.find((r) => r.player_id === spectateTargetId) ??
    racing.racers[0];

  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = racing.phase_ends_at_ms
    ? Math.max(0, Math.ceil((racing.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  return (
    <section className="golf-stage">
      {/* Top Racing Telemetry Bar */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              {racing.track.name} — LAP {focusedRacer?.lap ?? 1} / {racing.track.total_laps}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {myRacer ? (
                <>
                  POSITION:{' '}
                  <strong style={{ color: 'var(--accent-gold)' }}>
                    P{myRankIdx + 1} / {racing.racers.length}
                  </strong>
                  {!touchPads && (
                    <>
                      {' '}
                      • CONTROLS: <strong style={{ color: '#fff' }}>↑/W GAS • ←/→ STEER • ↓/S BRAKE</strong>
                    </>
                  )}
                </>
              ) : (
                <>
                  SPECTATOR CHASE CAM • CLICK ANY RACER CHIP TO SWITCH CARS
                </>
              )}
            </div>
          </div>
        </div>

        {/* Live Racer Standings Strip (also clickable for Spectators to switch cars!) */}
        <div className="golf-turn-strip racing-strip">
          {racing.racers.map((r, idx) => {
            const isSelectedCam = isSpectating && focusedRacer?.player_id === r.player_id;
            const isMe = r.player_id === myId;
            return (
              <button
                key={r.player_id}
                type="button"
                className={`turn-chip ${isMe || isSelectedCam ? 'active' : ''}`}
                style={{
                  cursor: isSpectating ? 'pointer' : 'default',
                  color: 'var(--text-main)',
                  fontFamily: 'inherit',
                }}
                onClick={() => {
                  if (isSpectating) setSpectateTargetId(r.player_id);
                }}
                title={isSpectating ? `Watch ${r.player_name}'s chase cam` : `${r.player_name}`}
              >
                <span className="font-display" style={{ fontSize: 10, color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                  P{idx + 1}
                </span>
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: '50%',
                    background: r.player_color,
                  }}
                />
                <span style={{ fontWeight: isMe ? 700 : 500 }}>{r.player_initials}</span>
                {r.finished && (
                  <span style={{ fontSize: 10, color: 'var(--accent-green)' }}>🏁</span>
                )}
              </button>
            );
          })}

          {secondsLeft !== null && racing.phase === 'racing' && (
            <span
              className="font-display racing-strip-pinned"
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                background: secondsLeft <= 12 ? 'rgba(255,77,109,0.22)' : 'rgba(56,249,255,0.14)',
                color: secondsLeft <= 12 ? '#ff4d6d' : 'var(--accent-primary)',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {secondsLeft}s
            </span>
          )}

          {!isSpectating && !touchOnly && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowTouchPad((v) => !v)}
              title="Toggle on-screen touch pedals"
            >
              TOUCH: {showTouchPad ? 'ON' : 'OFF'}
            </button>
          )}

          {isHost && (
            <button type="button" className="btn btn-ghost btn-sm racing-strip-pinned" onClick={onReturnToLobby}>
              LOBBY
            </button>
          )}
        </div>
      </div>

      {/* Main Pseudo-3D Pole Position Canvas */}
      <div ref={playfieldRef} className="golf-canvas-wrap racing-canvas-wrap">
        <RacingCanvas
          racing={racing}
          myId={myId}
          spectateTargetId={spectateTargetId}
          theme={room.config.theme}
          companyName={room.config.company_name}
          virtualControls={virtualControls}
          touchPads={touchPads && !isSpectating}
          onTelemetry={onTelemetry}
        />

        {touchPads && !isSpectating && racing.phase !== 'race_complete' && !myRacer?.finished && (
          <div className="racing-touch-controls">
            <div className="racing-touch-group">
              <button
                type="button"
                className="racing-touch-btn"
                onPointerDown={() => setControl('left', true)}
                onPointerUp={() => setControl('left', false)}
                onPointerLeave={() => setControl('left', false)}
                onPointerCancel={() => setControl('left', false)}
                aria-label="Steer Left"
              >
                ◀
              </button>
              <button
                type="button"
                className="racing-touch-btn"
                onPointerDown={() => setControl('right', true)}
                onPointerUp={() => setControl('right', false)}
                onPointerLeave={() => setControl('right', false)}
                onPointerCancel={() => setControl('right', false)}
                aria-label="Steer Right"
              >
                ▶
              </button>
            </div>
            <div className="racing-touch-group">
              <button
                type="button"
                className="racing-touch-btn brake"
                onPointerDown={() => setControl('brake', true)}
                onPointerUp={() => setControl('brake', false)}
                onPointerLeave={() => setControl('brake', false)}
                onPointerCancel={() => setControl('brake', false)}
              >
                BRK
              </button>
              <button
                type="button"
                className="racing-touch-btn gas"
                onPointerDown={() => setControl('gas', true)}
                onPointerUp={() => setControl('gas', false)}
                onPointerLeave={() => setControl('gas', false)}
                onPointerCancel={() => setControl('gas', false)}
              >
                GAS
              </button>
            </div>
          </div>
        )}

        {isSpectating && focusedRacer && (
          <div className="spectator-banner">
            👀 SPECTATING • CHASE CAM: {focusedRacer.player_name.toUpperCase()} ({Math.round(focusedRacer.speed)} MPH)
          </div>
        )}

        {myRacer?.finished && racing.phase === 'racing' && (
          <div className="controls-banner">
            🏁 CHECKERED FLAG! YOU FINISHED IN {formatRaceTime(myRacer.finish_time_ms)} — WAITING FOR OTHER RACERS...
          </div>
        )}

        {/* Final Race Podium Overlay */}
        {resultsOpen && (
          <div className="shot-overlay-backdrop">
            <div className="shot-overlay-card">
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                  🏁 CHECKERED FLAG!
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  {racing.track.name} • Cup points awarded to session standings!
                </div>
              </div>

              <table className="score-table racing-results">
                <thead>
                  <tr>
                    <th>POS</th>
                    <th>DRIVER</th>
                    <th style={{ textAlign: 'right' }}>TIME</th>
                    <th style={{ textAlign: 'right' }}>CUP PTS</th>
                  </tr>
                </thead>
                <tbody>
                  {racing.racers.map((r, idx) => (
                    <tr key={r.player_id} className={r.player_id === myId ? 'highlight-row' : ''}>
                      <td
                        className="font-display"
                        style={{ color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)', fontWeight: 800 }}
                      >
                        P{idx + 1}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2px 8px' }}>
                          <span className="member-avatar" style={{ background: r.player_color }}>
                            {r.player_initials}
                          </span>
                          <span style={{ fontWeight: 600 }}>{r.player_name}</span>
                          {r.is_bot && <span className="tag tag-spec">CPU</span>}
                          {idx === 0 && <span className="tag tag-host">WINNER</span>}
                        </div>
                      </td>
                      <td className="font-display" style={{ textAlign: 'right' }}>
                        {formatRaceTime(r.finish_time_ms)}
                      </td>
                      <td
                        className="font-display"
                        style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent-green)' }}
                      >
                        {r.is_bot ? '–' : `+${r.cup_points_awarded}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
                {isHost ? (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={onPlayAgain}>
                      ↻ RACE AGAIN
                    </button>
                    <button type="button" className="btn btn-primary" onClick={onReturnToLobby}>
                      RETURN TO ROOM LOBBY
                    </button>
                  </>
                ) : (
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Waiting for host to return to lobby...
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
