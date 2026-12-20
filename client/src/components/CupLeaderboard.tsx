import type { MemberView } from '../types/protocol';

interface CupLeaderboardProps {
  members: MemberView[];
  myId: string | null;
}

export function CupLeaderboard({ members, myId }: CupLeaderboardProps) {
  const ranked = [...members]
    .filter((m) => m.role === 'player' || m.cup_points > 0)
    .sort((a, b) => b.cup_points - a.cup_points || a.name.localeCompare(b.name));

  return (
    <div className="arcade-panel">
      <h3 className="panel-title font-display">
        <span>SESSION CUP STANDINGS</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>LIVE POINTS</span>
      </h3>

      {ranked.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
          Scores appear here as players finish arcade rounds.
        </p>
      ) : (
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
                <td className="font-display" style={{ width: 34, color: idx === 0 ? 'var(--accent-gold)' : 'var(--text-muted)' }}>
                  {idx + 1}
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
                <td className="font-display" style={{ textAlign: 'right', fontWeight: 700, color: 'var(--accent-primary)' }}>
                  {m.cup_points}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
