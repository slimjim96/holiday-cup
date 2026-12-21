import { useEffect, useState } from 'react';
import { sound } from '../services/sound';
import type { RoomSnapshot } from '../types/protocol';
import { AvatarPreview } from './AvatarPreview';

interface CupPodiumViewProps {
  room: RoomSnapshot;
  myId: string | null;
  onReturnToLobby: () => void;
}

const CONFETTI_PIECES = Array.from({ length: 28 }, (_, i) => ({
  id: i,
  left: `${(i * 37) % 100}%`,
  delay: `${((i * 19) % 24) * 0.14}s`,
  duration: `${3.2 + (i % 5) * 0.45}s`,
  color:
    i % 4 === 0
      ? 'var(--accent-gold)'
      : i % 4 === 1
        ? 'var(--accent-primary)'
        : i % 4 === 2
          ? 'var(--accent-secondary)'
          : 'var(--accent-green)',
}));

export function CupPodiumView({ room, myId, onReturnToLobby }: CupPodiumViewProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    sound.play('podium_fanfare');
  }, []);

  const me = room.members.find((m) => m.id === myId);
  const isHost = Boolean(me?.is_host);

  const ranked = [...room.members]
    .filter((m) => m.role === 'player' || m.cup_points > 0)
    .sort((a, b) => b.cup_points - a.cup_points || a.name.localeCompare(b.name));

  const first = ranked[0] ?? null;
  const second = ranked[1] ?? null;
  const third = ranked[2] ?? null;

  const handleCopyRecap = async () => {
    const medals = ['🥇', '🥈', '🥉'];
    const lines = [
      `🏆 ${room.config.event_name} — ${room.config.company_name} Final Standings`,
      ...ranked.map((m, idx) => {
        const prefix = medals[idx] ?? `#${idx + 1}`;
        return `${prefix} ${m.name} — ${m.cup_points} pts`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      sound.play('click');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <main className="page-container podium-page">
      <div className="podium-confetti-layer" aria-hidden="true">
        {CONFETTI_PIECES.map((c) => (
          <span
            key={c.id}
            className="confetti-bit"
            style={{
              left: c.left,
              backgroundColor: c.color,
              animationDelay: c.delay,
              animationDuration: c.duration,
            }}
          />
        ))}
      </div>

      <section className="hero-banner" style={{ marginBottom: 22 }}>
        <div className="hero-eyebrow font-display">
          <span>{room.config.company_name}</span>
          <span aria-hidden="true">•</span>
          <span>OFFICIAL AWARDS CEREMONY</span>
        </div>
        <h1 className="hero-title font-arcade">🏆 {room.config.event_name} CHAMPIONS</h1>
        <p className="hero-subtitle">
          {first
            ? `${first.name} takes the crown with ${first.cup_points} Session Cup points!`
            : 'Session Cup awards ceremony'}
        </p>
      </section>

      {/* Classic 2nd - 1st - 3rd Olympic Arcade Podium */}
      <section className="podium-stage">
        {second && (
          <div className="podium-slot second">
            <AvatarPreview
              color={second.color}
              hatStyle={second.hat_style}
              skinTone={second.skin_tone}
              initials={second.initials}
            />
            <div className="podium-name font-display">{second.name}</div>
            <div className="podium-pts font-display">{second.cup_points} PTS</div>
            <div className="podium-pedestal silver font-arcade">2ND</div>
          </div>
        )}

        {first && (
          <div className="podium-slot first">
            <div className="podium-crown" aria-hidden="true">
              👑
            </div>
            <AvatarPreview
              color={first.color}
              hatStyle={first.hat_style}
              skinTone={first.skin_tone}
              initials={first.initials}
            />
            <div className="podium-name font-display" style={{ color: 'var(--accent-gold)' }}>
              {first.name}
            </div>
            <div className="podium-pts font-display" style={{ color: 'var(--accent-gold)' }}>
              {first.cup_points} PTS
            </div>
            <div className="podium-pedestal gold font-arcade">1ST</div>
          </div>
        )}

        {third && (
          <div className="podium-slot third">
            <AvatarPreview
              color={third.color}
              hatStyle={third.hat_style}
              skinTone={third.skin_tone}
              initials={third.initials}
            />
            <div className="podium-name font-display">{third.name}</div>
            <div className="podium-pts font-display">{third.cup_points} PTS</div>
            <div className="podium-pedestal bronze font-arcade">3RD</div>
          </div>
        )}
      </section>

      {/* Full Leaderboard + Slack/Teams Recap Share */}
      <section className="arcade-panel" style={{ maxWidth: 740, margin: '0 auto' }}>
        <div className="panel-title font-display">
          <span>FINAL SESSION CUP STANDINGS</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyRecap}>
              {copied ? 'RECAP COPIED!' : 'COPY SLACK / TEAMS RECAP'}
            </button>
            {isHost && (
              <button type="button" className="btn btn-primary btn-sm" onClick={onReturnToLobby}>
                BACK TO LOBBY
              </button>
            )}
          </div>
        </div>

        <table className="score-table">
          <thead>
            <tr>
              <th>#</th>
              <th>PLAYER</th>
              <th style={{ textAlign: 'right' }}>CUP PTS</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((m, idx) => (
              <tr key={m.id} className={m.id === myId ? 'highlight-row' : ''}>
                <td
                  className="font-display"
                  style={{
                    width: 44,
                    color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)',
                    fontWeight: 800,
                  }}
                >
                  {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="member-avatar" style={{ background: m.color }}>
                      {m.initials}
                    </span>
                    <span style={{ fontWeight: 600 }}>{m.name}</span>
                    {m.id === myId && <span className="tag tag-you">YOU</span>}
                  </div>
                </td>
                <td
                  className="font-display"
                  style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent-primary)' }}
                >
                  {m.cup_points}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
