import { useEffect, useRef, useState } from 'react';
import { sound } from '../services/sound';
import type { MemberView, RoomSnapshot } from '../types/protocol';

interface ScattergoriesViewProps {
  room: RoomSnapshot;
  myId: string | null;
  onSubmitAnswers: (answers: string[]) => void;
  onToggleObjection: (categoryIndex: number, targetPlayerId: string) => void;
  onAdvance: () => void;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
}

function previewAnswerValidity(raw: string, letter: string): 'empty' | 'valid' | 'allit' | 'wrong' {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  const stripped = trimmed
    .toLowerCase()
    .replace(/^(the|an|a)\s+/i, '')
    .trim();
  const words = stripped
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/gi, ''))
    .filter(Boolean);
  if (words.length === 0) return 'empty';
  const target = letter.toLowerCase();
  if (!words[0].startsWith(target)) return 'wrong';
  const allit = words.filter((w) => w.length >= 2 && w.startsWith(target)).length >= 2;
  return allit ? 'allit' : 'valid';
}

export function ScattergoriesView({
  room,
  myId,
  onSubmitAnswers,
  onToggleObjection,
  onAdvance,
  onPlayAgain,
  onReturnToLobby,
}: ScattergoriesViewProps) {
  const sc = room.scattergories;
  const [drafts, setDrafts] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [clockOffsetMs, setClockOffsetMs] = useState<number>(0);
  const autoSubmittedRoundRef = useRef<number>(0);
  const lastPhaseRef = useRef<string>('');

  useEffect(() => {
    if (sc) {
      setClockOffsetMs(sc.server_now_ms - Date.now());
    }
  }, [sc?.server_now_ms]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Reset local answer inputs whenever a new round starts
  useEffect(() => {
    if (!sc) return;
    if (sc.phase === 'answering' && !sc.my_submitted) {
      setDrafts(sc.categories.map((_, idx) => sc.my_answers[idx] ?? ''));
      autoSubmittedRoundRef.current = 0;
    }
  }, [sc?.round_number, sc?.phase]);

  // Crisp sound cues on phase transitions
  useEffect(() => {
    if (!sc) return;
    if (sc.phase !== lastPhaseRef.current) {
      if (sc.phase === 'answering') sound.play('turn_chime');
      else if (sc.phase === 'review') sound.play('fanfare');
      else if (sc.phase === 'match_complete') sound.play('crowd_cheer');
      lastPhaseRef.current = sc.phase;
    }
  }, [sc?.phase]);

  const me: MemberView | undefined = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);
  const isActivePlayer = Boolean(sc?.standings.some((s) => s.player_id === myId && !s.is_bot));

  const serverNowEst = nowMs + clockOffsetMs;
  const secondsLeft = sc?.phase_ends_at_ms
    ? Math.max(0, Math.ceil((sc.phase_ends_at_ms - serverNowEst) / 1000))
    : null;

  // Auto-submit whatever the player typed right before the 60s buzzer so nothing is lost!
  useEffect(() => {
    if (
      sc &&
      sc.phase === 'answering' &&
      isActivePlayer &&
      !sc.my_submitted &&
      secondsLeft !== null &&
      secondsLeft <= 1 &&
      autoSubmittedRoundRef.current !== sc.round_number
    ) {
      autoSubmittedRoundRef.current = sc.round_number;
      onSubmitAnswers(drafts);
    }
  }, [sc, isActivePlayer, secondsLeft, drafts, onSubmitAnswers]);

  if (!sc) return null;

  const handleSubmit = () => {
    sound.play('meter_lock');
    onSubmitAnswers(drafts);
  };

  return (
    <section className="party-stage">
      {/* Top Game-Show Telemetry Bar */}
      <div className="golf-hud-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div className="party-letter-pill font-arcade">{sc.letter}</div>
          <div>
            <div className="font-display" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent-primary)' }}>
              SCATTERBLITZ &apos;84 — ROUND {sc.round_number} / {sc.total_rounds}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              LETTER: <strong style={{ color: 'var(--accent-gold)' }}>{sc.letter}</strong> •{' '}
              {sc.phase === 'answering'
                ? 'RACE THE CLOCK! UNIQUE = +100 • ALLITERATION = +150'
                : sc.phase === 'review'
                  ? 'LIVE REVIEW — CLICK OBJECTION ON STRETCH ANSWERS!'
                  : 'MATCH COMPLETE'}
            </div>
          </div>
        </div>

        <div className="golf-turn-strip">
          {sc.standings.map((s) => (
            <span
              key={s.player_id}
              className={`turn-chip ${s.submitted_current_round && sc.phase === 'answering' ? 'active' : ''}`}
            >
              <span
                style={{ width: 9, height: 9, borderRadius: '50%', background: s.player_color }}
              />
              <span style={{ fontWeight: s.player_id === myId ? 700 : 500 }}>{s.player_initials}</span>
              <span style={{ fontSize: 11, color: 'var(--accent-gold)' }}>
                {sc.phase === 'answering' ? (s.submitted_current_round ? '✓' : '…') : s.total_points}
              </span>
            </span>
          ))}

          {secondsLeft !== null && sc.phase !== 'match_complete' && (
            <span
              className="font-display"
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                background: secondsLeft <= 10 ? 'rgba(255,77,109,0.22)' : 'rgba(56,249,255,0.14)',
                color: secondsLeft <= 10 ? '#ff4d6d' : 'var(--accent-primary)',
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

      {/* Main Party Stage Content */}
      <div className="page-container" style={{ paddingTop: 18 }}>
        {sc.phase === 'answering' && (
          <div className="scatter-layout">
            {/* Left: Giant Spinning Letter Wheel */}
            <aside className="arcade-panel scatter-wheel-panel">
              <div className="form-label">TARGET LETTER</div>
              <div key={sc.round_number} className="scatter-letter-wheel font-arcade">
                {sc.letter}
              </div>
              <div className="font-display" style={{ fontSize: 13, color: 'var(--accent-gold)', marginTop: 10 }}>
                ROUND {sc.round_number} OF {sc.total_rounds}
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5, margin: '8px 0 0' }}>
                Start every answer with <strong style={{ color: '#fff' }}>{sc.letter}</strong> (leading
                &ldquo;A / An / The&rdquo; ignored). Duplicates cancel out. Use{' '}
                <strong style={{ color: 'var(--accent-green)' }}>2+ {sc.letter}-words</strong> for a{' '}
                <strong style={{ color: 'var(--accent-gold)' }}>+150 Alliteration Bonus!</strong>
              </p>
              {isHost && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ marginTop: 14, width: '100%' }}
                  onClick={onAdvance}
                >
                  END TIMER &amp; REVIEW →
                </button>
              )}
            </aside>

            {/* Right: 6-Category Answer Sheet */}
            <section className="arcade-panel">
              <h2 className="panel-title font-display">
                <span>6 CATEGORIES — START WITH &ldquo;{sc.letter}&rdquo;</span>
                <span style={{ fontSize: 10, color: sc.my_submitted ? 'var(--accent-green)' : 'var(--accent-gold)' }}>
                  {!isActivePlayer
                    ? 'SPECTATING LIVE'
                    : sc.my_submitted
                      ? 'LOCKED IN ✓'
                      : `${secondsLeft ?? 0}s LEFT`}
                </span>
              </h2>

              <div className="scatter-form-grid">
                {sc.categories.map((cat, idx) => {
                  const val = drafts[idx] ?? '';
                  const status = previewAnswerValidity(val, sc.letter);
                  return (
                    <div key={idx} className="scatter-input-row">
                      <div className="scatter-cat-header">
                        <span className="scatter-cat-num font-display">{idx + 1}</span>
                        <span className="scatter-cat-title">{cat}</span>
                        {isActivePlayer && status !== 'empty' && (
                          <span className={`scatter-validity-tag ${status}`}>
                            {status === 'allit'
                              ? '★ +150 ALLIT'
                              : status === 'valid'
                                ? '✓ VALID'
                                : `USE "${sc.letter}"`}
                          </span>
                        )}
                      </div>
                      {isActivePlayer ? (
                        <input
                          className="input"
                          disabled={sc.my_submitted}
                          placeholder={`${sc.letter}...`}
                          value={val}
                          maxLength={48}
                          onChange={(e) => {
                            const next = [...drafts];
                            next[idx] = e.target.value;
                            setDrafts(next);
                          }}
                        />
                      ) : (
                        <div className="scatter-spec-placeholder">
                          Players are frantically typing &ldquo;{sc.letter}&rdquo; answers...
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {isActivePlayer && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={sc.my_submitted}
                    onClick={handleSubmit}
                  >
                    {sc.my_submitted ? 'LOCKED IN — WAITING ON COWORKERS...' : '✓ LOCK IN MY ANSWERS'}
                  </button>
                </div>
              )}
            </section>
          </div>
        )}

        {sc.phase === 'review' && (
          <div>
            <div className="party-review-banner arcade-panel" style={{ marginBottom: 18 }}>
              <div>
                <div className="font-display" style={{ fontSize: 15, fontWeight: 800, color: 'var(--accent-gold)' }}>
                  ROUND {sc.round_number} REVEAL — LETTER &ldquo;{sc.letter}&rdquo;
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Duplicates auto-canceled. Spot a bogus answer? Hit <strong>OBJECTION!</strong> to vote it out!
                </div>
              </div>
              {isHost && (
                <button type="button" className="btn btn-primary" onClick={onAdvance}>
                  {sc.round_number < sc.total_rounds ? 'NEXT ROUND →' : 'FINAL SCORES →'}
                </button>
              )}
            </div>

            <div className="scatter-review-grid">
              {sc.review.map((cat) => (
                <div key={cat.category_index} className="arcade-panel scatter-review-card">
                  <div className="panel-title font-display" style={{ marginBottom: 10 }}>
                    <span>
                      {cat.category_index + 1}. {cat.category}
                    </span>
                  </div>

                  <div className="member-list">
                    {cat.answers.map((ans) => {
                      const canObject =
                        ans.player_id !== myId && ans.valid_letter && !ans.is_duplicate && ans.text.length > 0;
                      const struck = ans.is_duplicate || ans.overruled || (!ans.valid_letter && ans.text.length > 0);
                      return (
                        <div key={ans.player_id} className={`scatter-answer-item ${struck ? 'struck' : ''}`}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                            <span className="member-avatar" style={{ background: ans.player_color, width: 26, height: 26 }}>
                              {ans.player_initials}
                            </span>
                            <div style={{ minWidth: 0 }}>
                              <div className={`scatter-answer-text ${struck ? 'crossed' : ''}`}>
                                {ans.text || <em style={{ opacity: 0.45 }}>— blank —</em>}
                              </div>
                              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                                {ans.player_name}
                                {ans.is_duplicate && ' • DUPLICATE'}
                                {ans.overruled && ' • OVERRULED'}
                                {ans.is_alliteration && !struck && ' • ★ ALLITERATION'}
                                {!ans.valid_letter && ans.text && ` • NOT "${sc.letter}"`}
                              </div>
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                            {canObject && (
                              <button
                                type="button"
                                className={`btn btn-sm ${ans.my_objected ? 'btn-secondary' : 'btn-ghost'}`}
                                onClick={() => {
                                  sound.play('click');
                                  onToggleObjection(cat.category_index, ans.player_id);
                                }}
                                title="Vote to overrule a questionable answer"
                              >
                                OBJECTION{ans.objection_count > 0 ? ` (${ans.objection_count}/${ans.objection_threshold})` : ''}
                              </button>
                            )}
                            <span
                              className="font-display"
                              style={{
                                fontSize: 12,
                                fontWeight: 800,
                                minWidth: 42,
                                textAlign: 'right',
                                color:
                                  ans.points >= 150
                                    ? 'var(--accent-gold)'
                                    : ans.points > 0
                                      ? 'var(--accent-green)'
                                      : 'var(--text-muted)',
                              }}
                            >
                              +{ans.points}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {sc.phase === 'match_complete' && (
          <div className="arcade-panel" style={{ maxWidth: 680, margin: '12px auto' }}>
            <div style={{ textAlign: 'center', marginBottom: 18 }}>
              <div className="font-arcade" style={{ fontSize: 16, color: 'var(--accent-gold)', marginBottom: 6 }}>
                🏆 SCATTERBLITZ &apos;84 COMPLETE!
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                All {sc.total_rounds} rounds finished — Session Cup points awarded!
              </div>
            </div>

            <table className="score-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>PLAYER</th>
                  <th style={{ textAlign: 'right' }}>TOTAL PTS</th>
                </tr>
              </thead>
              <tbody>
                {sc.standings.map((s, idx) => (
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
                        {idx === 0 && <span className="tag tag-host">WINNER</span>}
                      </div>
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
