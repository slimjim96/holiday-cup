import { useEffect, useRef, useState } from 'react';
import { sound } from '../services/sound';
import type { MemberView, RoomSnapshot } from '../types/protocol';

interface ApplesViewProps {
  room: RoomSnapshot;
  myId: string | null;
  onSubmitCard: (cardId: number) => void;
  onPickWinner: (submissionId: string) => void;
  onAudienceVote: (submissionId: string) => void;
  onAdvance: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

export function ApplesView({
  room,
  myId,
  onSubmitCard,
  onPickWinner,
  onAudienceVote,
  onAdvance,
  onPlayAgain,
  onReturnToLobby,
}: ApplesViewProps) {
  const ap = room.apples;
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const lastPhaseRef = useRef<string>('');

  useEffect(() => {
    if (ap) {
      setClockOffsetMs(ap.server_now_ms - Date.now());
    }
  }, [ap?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!ap) return;
    if (ap.phase !== lastPhaseRef.current) {
      if (ap.phase === 'submitting') sound.play('card_deal');
      else if (ap.phase === 'judging') sound.play('turn_chime');
      else if (ap.phase === 'round_result') sound.play('crowd_cheer');
      else if (ap.phase === 'match_complete') sound.play('podium_fanfare');
      lastPhaseRef.current = ap.phase;
    }
  }, [ap?.phase]);

  if (!ap) return null;

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const isJudge = ap.judge_id === myId;
  const isActivePlayer = ap.standings.some((s) => s.player_id === myId && !s.is_bot);
  const isSpectator = !isActivePlayer;

  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = ap.phase_ends_at_ms
    ? Math.max(0, Math.ceil((ap.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  return (
    <section className="party-stage">
      {/* Top Game-Show Telemetry Bar */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              APPLES TO ARCADE — ROUND {ap.round_number} / {ap.total_rounds}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              JUDGE: <strong style={{ color: 'var(--accent-gold)' }}>👑 {ap.judge_name}</strong> •{' '}
              {ap.phase === 'submitting'
                ? 'PLAY YOUR FUNNIEST RED CARD!'
                : ap.phase === 'judging'
                  ? 'ANONYMOUS STAGE FLIP — JUDGE PICKS WINNER!'
                  : ap.phase === 'round_result'
                    ? `${ap.winner_name ?? 'Winner'} WINS THIS GREEN CARD!`
                    : 'MATCH COMPLETE'}
            </div>
          </div>
        </div>

        <div className="golf-turn-strip">
          {ap.standings.map((s) => (
            <span key={s.player_id} className={`turn-chip ${s.is_judge ? 'active' : ''}`}>
              <span
                style={{ width: 9, height: 9, borderRadius: '50%', background: s.player_color }}
              />
              <span style={{ fontWeight: s.player_id === myId ? 700 : 500 }}>
                {s.is_judge ? '👑 ' : ''}
                {s.player_initials}
              </span>
              <span style={{ fontSize: 11, color: 'var(--accent-green)' }}>
                {ap.phase === 'submitting' && !s.is_judge ? (s.submitted ? '✓' : '…') : s.total_points}
              </span>
            </span>
          ))}

          {secondsLeft !== null && ap.phase !== 'match_complete' && (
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

      {/* Main Game-Show Stage */}
      <div className="page-container" style={{ paddingTop: 18 }}>
        {ap.phase !== 'match_complete' ? (
          <div className="apples-stage-layout">
            {/* Green Prompt Card Spotlight */}
            <aside className="apples-green-col">
              <div className="apples-green-card">
                <div className="apples-card-eyebrow font-display">GREEN PROMPT • ROUND {ap.round_number}</div>
                <div className="apples-green-title font-display">{ap.green_card.title}</div>
                <div className="apples-green-sub">{ap.green_card.subtitle}</div>
                <div className="apples-card-footer font-display">
                  👑 JUDGE: {ap.judge_name.toUpperCase()}
                </div>
              </div>

              {ap.phase === 'round_result' && (isHost || isJudge) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ width: '100%', marginTop: 14 }}
                  onClick={onAdvance}
                >
                  {ap.round_number < ap.total_rounds ? 'DEAL NEXT ROUND →' : 'FINAL STANDINGS →'}
                </button>
              )}
            </aside>

            {/* Right: Hand Selection OR Anonymous Judging Stage OR Round Reveal */}
            <section className="arcade-panel" style={{ minHeight: 360 }}>
              {ap.phase === 'submitting' && (
                <>
                  <h2 className="panel-title font-display">
                    <span>
                      {isJudge
                        ? 'YOU ARE THE JUDGE THIS ROUND!'
                        : isSpectator
                          ? 'PLAYERS ARE CHOOSING THEIR CARDS...'
                          : ap.my_submitted_card_id
                            ? 'CARD PLAYED — WAITING FOR TABLE...'
                            : 'PICK YOUR FUNNIEST RED CARD'}
                    </span>
                    <span style={{ fontSize: 10, color: 'var(--accent-gold)' }}>
                      {ap.standings.filter((s) => !s.is_judge && s.submitted).length}/
                      {Math.max(1, ap.standings.length - 1)} SUBMITTED
                    </span>
                  </h2>

                  {isJudge || isSpectator ? (
                    <div className="apples-wait-grid">
                      {ap.standings
                        .filter((s) => !s.is_judge)
                        .map((s) => (
                          <div key={s.player_id} className={`apples-facedown-card ${s.submitted ? 'ready' : ''}`}>
                            <div className="font-display" style={{ fontSize: 12, fontWeight: 800 }}>
                              {s.submitted ? 'CARD LOCKED IN' : 'THINKING...'}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
                              {s.player_name}
                            </div>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <div className="apples-cards-grid">
                      {ap.my_hand.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          className="apples-red-card playable"
                          disabled={ap.my_submitted_card_id !== null}
                          onClick={() => {
                            sound.play('card_deal');
                            onSubmitCard(card.id);
                          }}
                        >
                          <div className="apples-card-eyebrow font-display">RED CARD</div>
                          <div className="apples-red-title">{card.title}</div>
                          <div className="apples-red-flavor">{card.flavor}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}

              {(ap.phase === 'judging' || ap.phase === 'round_result') && (
                <>
                  <h2 className="panel-title font-display">
                    <span>
                      {ap.phase === 'judging'
                        ? isJudge
                          ? '👑 TAP THE WINNING CARD!'
                          : `WAITING FOR ${ap.judge_name.toUpperCase()} TO JUDGE • CAST AUDIENCE VOTE!`
                        : `🏆 ${ap.winner_name?.toUpperCase()} WINS +150 PTS!`}
                    </span>
                    {ap.phase === 'round_result' && secondsLeft !== null && (
                      <span style={{ fontSize: 10, color: 'var(--accent-gold)' }}>
                        NEXT IN {secondsLeft}s
                      </span>
                    )}
                  </h2>

                  <div className="apples-cards-grid">
                    {ap.submissions.map((sub) => {
                      const isMySubmission =
                        ap.my_submitted_card_id !== null && sub.card.id === ap.my_submitted_card_id;
                      const votedHere = ap.my_audience_vote_id === sub.submission_id;
                      return (
                        <div
                          key={sub.submission_id}
                          className={`apples-red-card stage-card ${sub.is_winner ? 'winner' : ''}`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span className="apples-card-eyebrow font-display">
                              {sub.is_winner ? '🏆 WINNER' : 'SUBMITTED'}
                            </span>
                            {sub.audience_votes > 0 && (
                              <span className="tag tag-host">
                                🔥 {sub.audience_votes}
                              </span>
                            )}
                          </div>

                          <div className="apples-red-title">{sub.card.title}</div>
                          <div className="apples-red-flavor">{sub.card.flavor}</div>

                          {ap.phase === 'judging' && isJudge && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ width: '100%', marginTop: 'auto' }}
                              onClick={() => {
                                sound.play('meter_lock');
                                onPickWinner(sub.submission_id);
                              }}
                            >
                              👑 CROWN WINNER
                            </button>
                          )}

                          {ap.phase === 'judging' && !isJudge && !isMySubmission && (
                            <button
                              type="button"
                              className={`btn btn-sm ${votedHere ? 'btn-secondary' : 'btn-ghost'}`}
                              style={{ width: '100%', marginTop: 'auto' }}
                              onClick={() => {
                                sound.play('click');
                                onAudienceVote(sub.submission_id);
                              }}
                            >
                              {votedHere ? '🔥 VOTED FAVORITE' : '🔥 AUDIENCE VOTE'}
                            </button>
                          )}

                          {ap.phase === 'round_result' && sub.player_name && (
                            <div className="apples-author-row">
                              <span
                                className="member-avatar"
                                style={{
                                  background: sub.player_color ?? '#36e8ff',
                                  width: 24,
                                  height: 24,
                                  fontSize: 9,
                                }}
                              >
                                {sub.player_initials}
                              </span>
                              <span style={{ fontWeight: 700, fontSize: 12 }}>{sub.player_name}</span>
                              {sub.is_audience_favorite && (
                                <span className="tag tag-you" style={{ marginLeft: 'auto' }}>
                                  +25 FAN FAV
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>
          </div>
        ) : (
          <div className="arcade-panel" style={{ maxWidth: 680, margin: '12px auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 18 }}>
              <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                🏆 APPLES TO ARCADE COMPLETE!
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                All {ap.total_rounds} rounds judged — Session Cup points awarded!
              </div>
            </div>

            <table className="score-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>PLAYER</th>
                  <th style={{ textAlign: 'right' }}>GREEN CARDS</th>
                  <th style={{ textAlign: 'right' }}>TOTAL PTS</th>
                </tr>
              </thead>
              <tbody>
                {ap.standings.map((s, idx) => (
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
                    <td className="font-display" style={{ textAlign: 'right', color: 'var(--accent-green)' }}>
                      {s.green_cards_won}
                    </td>
                    <td className="font-display" style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent-primary)' }}>
                      {s.total_points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 18 }}>
              {isHost ? (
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
                  Waiting for host to continue...
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
