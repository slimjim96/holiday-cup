import { useEffect, useState } from 'react';
import { PokerCanvas } from '../games/poker/PokerCanvas';
import { sound } from '../services/sound';
import type { MemberView, PokerActionPayload, RoomSnapshot } from '../types/protocol';

interface PokerHudProps {
  room: RoomSnapshot;
  myId: string | null;
  onAction: (action: PokerActionPayload) => void;
  onNextHand: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

export function PokerHud({
  room,
  myId,
  onAction,
  onNextHand,
  onPlayAgain,
  onReturnToLobby,
}: PokerHudProps) {
  const poker = room.poker;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const [raiseAmount, setRaiseAmount] = useState<number>(40);

  useEffect(() => {
    if (poker) {
      setClockOffsetMs(poker.server_now_ms - Date.now());
    }
  }, [poker?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const mySeat = poker?.seats.find((s) => s.player_id === myId) ?? null;
  const maxBetTotal = mySeat ? mySeat.current_bet + mySeat.chips : 0;
  const minRaiseTotal = poker
    ? Math.min(maxBetTotal, Math.max(poker.big_blind, poker.current_bet + poker.min_raise))
    : 20;

  useEffect(() => {
    setRaiseAmount(minRaiseTotal);
  }, [minRaiseTotal, poker?.hand_number, poker?.phase]);

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const isSpectator = !mySeat;
  const isMyTurn =
    Boolean(poker) &&
    mySeat !== null &&
    poker!.active_player_id === myId &&
    poker!.phase !== 'showdown' &&
    poker!.phase !== 'match_complete';

  const toCall = poker && mySeat ? Math.max(0, poker.current_bet - mySeat.current_bet) : 0;
  const canRaise = Boolean(poker) && isMyTurn && maxBetTotal > (poker?.current_bet ?? 0);

  const dispatchAction = (payload: PokerActionPayload) => {
    if (payload.action === 'fold') sound.play('fold_whoosh');
    else if (payload.action === 'check') sound.play('check_tap');
    else sound.play('chip_bet');
    onAction(payload);
  };

  // Tactile arcade keyboard shortcuts during your turn: [F] Fold, [C] Check/Call, [R] Raise
  useEffect(() => {
    if (!isMyTurn) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const k = e.key.toLowerCase();
      if (k === 'f') {
        dispatchAction({ action: 'fold' });
      } else if (k === 'c') {
        dispatchAction(toCall === 0 ? { action: 'check' } : { action: 'call' });
      } else if (k === 'r' && canRaise) {
        dispatchAction({
          action: 'raise',
          total_bet: Math.min(maxBetTotal, Math.max(minRaiseTotal, raiseAmount)),
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMyTurn, toCall, canRaise, maxBetTotal, minRaiseTotal, raiseAmount]);

  if (!poker) return null;

  const activeSeat = poker.seats.find((s) => s.is_active);
  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = poker.phase_ends_at_ms
    ? Math.max(0, Math.ceil((poker.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  const rankedSeats = [...poker.seats].sort((a, b) => b.chips - a.chips);

  return (
    <section className="golf-stage poker-stage">
      {/* Top Poker Telemetry Bar */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              MIAMI HOLD&apos;EM — HAND {poker.hand_number} / {poker.max_hands}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              BLINDS: <strong style={{ color: '#fff' }}>${poker.small_blind} / ${poker.big_blind}</strong> • POT:{' '}
              <strong style={{ color: 'var(--accent-gold)' }}>${poker.pot}</strong>
              {poker.my_best_hand && (
                <>
                  {' '}
                  • HAND: <strong style={{ color: 'var(--accent-green)' }}>{poker.my_best_hand}</strong>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Chip Stack Chips & Turn Clock */}
        <div className="golf-turn-strip">
          {rankedSeats.slice(0, 6).map((s) => (
            <span key={s.player_id} className={`turn-chip ${s.is_active ? 'active' : s.folded ? 'done' : ''}`}>
              <span
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: s.player_color,
                }}
              />
              <span style={{ fontWeight: s.is_active ? 700 : 500 }}>{s.player_initials}</span>
              <span style={{ fontSize: 11, color: 'var(--accent-green)' }}>${s.chips}</span>
            </span>
          ))}

          {secondsLeft !== null && poker.phase !== 'match_complete' && (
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

      {/* Main 16:9 Neon Poker Table Canvas */}
      <div className="golf-canvas-wrap">
        <PokerCanvas poker={poker} myId={myId} theme={room.config.theme} />

        {isSpectator && (
          <div className="spectator-banner">
            👀 RAILBIRD SPECTATING • PRIVATE CARDS HIDDEN UNTIL SHOWDOWN
          </div>
        )}

        {/* Showdown Winner Banner */}
        {poker.phase === 'showdown' && poker.winners.length > 0 && (
          <div className="poker-showdown-bar">
            <div>
              <div className="font-display" style={{ fontSize: 14, fontWeight: 900, color: 'var(--accent-gold)' }}>
                🏆 {poker.winners.map((w) => `${w.player_name} (+$${w.amount_won})`).join(' • ')}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-main)' }}>
                {poker.winners[0].hand_label}
                {secondsLeft !== null ? ` • Next hand in ${secondsLeft}s` : ''}
              </div>
            </div>
            {isHost && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onNextHand}>
                DEAL NEXT HAND →
              </button>
            )}
          </div>
        )}

        {/* Match Complete Final Chip Standings Overlay */}
        {poker.phase === 'match_complete' && (
          <div className="shot-overlay-backdrop">
            <div className="shot-overlay-card">
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                  🏆 MIAMI HOLD&apos;EM COMPLETE!
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                  Final chip leaders awarded Session Cup points!
                </div>
              </div>

              <table className="score-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>PLAYER</th>
                    <th style={{ textAlign: 'right' }}>FINAL CHIPS</th>
                  </tr>
                </thead>
                <tbody>
                  {rankedSeats.map((s, idx) => (
                    <tr key={s.player_id} className={s.player_id === myId ? 'highlight-row' : ''}>
                      <td className="font-display" style={{ color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="member-avatar" style={{ background: s.player_color }}>
                            {s.player_initials}
                          </span>
                          <span style={{ fontWeight: 600 }}>{s.player_name}</span>
                          {s.is_bot && <span className="tag tag-spec">BOT</span>}
                          {idx === 0 && <span className="tag tag-host">CHAMPION</span>}
                        </div>
                      </td>
                      <td className="font-display" style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent-green)' }}>
                        ${s.chips}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
                {isHost ? (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={onPlayAgain}>
                      ↻ DEAL NEW TABLE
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

      {/* Tactile Betting Action Dock */}
      <div className="poker-action-dock">
        {isMyTurn ? (
          <>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ borderColor: 'rgba(255,77,109,0.6)', color: '#ff8da1' }}
              onClick={() => dispatchAction({ action: 'fold' })}
              title="Shortcut: F"
            >
              FOLD [F]
            </button>

            {toCall === 0 ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => dispatchAction({ action: 'check' })}
                title="Shortcut: C"
              >
                CHECK [C]
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => dispatchAction({ action: 'call' })}
                title="Shortcut: C"
              >
                {toCall >= (mySeat?.chips ?? 0) ? `CALL ALL-IN ($${mySeat?.chips ?? 0})` : `CALL $${toCall} [C]`}
              </button>
            )}

            {canRaise && (
              <div className="poker-raise-group">
                <input
                  type="range"
                  min={minRaiseTotal}
                  max={maxBetTotal}
                  step={10}
                  value={Math.min(maxBetTotal, Math.max(minRaiseTotal, raiseAmount))}
                  onChange={(e) => setRaiseAmount(Number(e.target.value))}
                  style={{ width: 130, accentColor: 'var(--accent-secondary)' }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() =>
                    dispatchAction({
                      action: 'raise',
                      total_bet: Math.min(maxBetTotal, Math.max(minRaiseTotal, raiseAmount)),
                    })
                  }
                >
                  {poker.current_bet === 0 ? 'BET' : 'RAISE TO'} $
                  {Math.min(maxBetTotal, Math.max(minRaiseTotal, raiseAmount))}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setRaiseAmount(
                      Math.min(maxBetTotal, Math.max(minRaiseTotal, poker.current_bet + Math.max(poker.big_blind, Math.round(poker.pot * 0.5)))),
                    )
                  }
                >
                  ½ POT
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setRaiseAmount(Math.min(maxBetTotal, Math.max(minRaiseTotal, poker.current_bet + Math.max(poker.big_blind, poker.pot))))
                  }
                >
                  POT
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ borderColor: 'rgba(255,217,61,0.55)', color: 'var(--accent-gold)' }}
                  onClick={() => dispatchAction({ action: 'all_in' })}
                >
                  ALL-IN (${maxBetTotal})
                </button>
              </div>
            )}
          </>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
            {poker.phase === 'showdown'
              ? 'Showdown! Preparing next hand...'
              : poker.phase === 'match_complete'
                ? 'Table complete.'
                : activeSeat
                  ? `Waiting on ${activeSeat.player_name} to act...`
                  : 'Dealing cards...'}
          </div>
        )}
      </div>
    </section>
  );
}
