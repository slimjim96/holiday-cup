import type { GameKind } from '../types/protocol';

interface CabinetArtworkProps {
  game: GameKind;
}

/** Lightweight bespoke retro-vector cabinet thumbnails (zero external assets). */
export function CabinetArtwork({ game }: CabinetArtworkProps) {
  switch (game) {
    case 'golf':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <defs>
            <linearGradient id="cabGolfSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0a1638" />
              <stop offset="100%" stopColor="#1d5f80" />
            </linearGradient>
            <linearGradient id="cabGolfTurf" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1b8255" />
              <stop offset="100%" stopColor="#0b3b28" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="6" fill="url(#cabGolfSky)" />
          <circle cx="88" cy="18" r="10" fill="#ffd93d" opacity="0.92" />
          <path d="M0 30 L26 16 L48 26 L74 12 L102 27 L120 20 L120 34 L0 34 Z" fill="#13264d" />
          <rect y="30" width="120" height="22" fill="url(#cabGolfTurf)" />
          <ellipse cx="64" cy="40" rx="26" ry="7" fill="#35c47c" stroke="#6effb0" strokeWidth="0.9" />
          <line x1="68" y1="40" x2="68" y2="18" stroke="#f8fafc" strokeWidth="1.6" />
          <polygon points="68,18 81,22 68,26" fill="#ff3b6b" />
          <path d="M22 46 Q46 14 66 38" fill="none" stroke="#38f9ff" strokeWidth="1.5" strokeDasharray="3 2" />
          <circle cx="22" cy="46" r="2.6" fill="#ffffff" />
        </svg>
      );

    case 'bowling':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <defs>
            <linearGradient id="cabBowlLane" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#9c6935" />
              <stop offset="100%" stopColor="#e5b16c" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="6" fill="#090d22" />
          <polygon points="44,12 76,12 104,52 16,52" fill="url(#cabBowlLane)" />
          <line x1="44" y1="12" x2="16" y2="52" stroke="#36e8ff" strokeWidth="1.8" />
          <line x1="76" y1="12" x2="104" y2="52" stroke="#36e8ff" strokeWidth="1.8" />
          <line x1="25" y1="39" x2="95" y2="39" stroke="#ff4fd8" strokeWidth="1.2" opacity="0.8" />
          {[54, 60, 66].map((x) => (
            <g key={x}>
              <rect x={x - 1.7} y="10" width="3.4" height="10" rx="1.6" fill="#f8fbff" />
              <rect x={x - 1.7} y="13" width="3.4" height="1.4" fill="#ff3b6b" />
            </g>
          ))}
          <circle cx="52" cy="42" r="7.5" fill="#36e8ff" stroke="#081226" strokeWidth="1.2" />
          <circle cx="49" cy="39" r="2.1" fill="#ffffff" opacity="0.6" />
          <circle cx="51.2" cy="40.5" r="1.05" fill="#081226" />
          <circle cx="54.2" cy="40.5" r="1.05" fill="#081226" />
          <circle cx="52.7" cy="43.5" r="1.25" fill="#081226" />
        </svg>
      );

    case 'racing':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <defs>
            <linearGradient id="cabRaceSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#140830" />
              <stop offset="100%" stopColor="#b0286e" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="6" fill="url(#cabRaceSky)" />
          <circle cx="60" cy="23" r="11" fill="#ffc940" />
          <rect x="46" y="23" width="28" height="2" fill="#b0286e" />
          <rect x="46" y="27" width="28" height="2" fill="#b0286e" />
          <rect y="27" width="120" height="25" fill="#13102e" />
          <polygon points="50,27 70,27 104,52 16,52" fill="#232940" />
          <line x1="50" y1="27" x2="16" y2="52" stroke="#ff4fd8" strokeWidth="2.2" strokeDasharray="4 3" />
          <line x1="70" y1="27" x2="104" y2="52" stroke="#ff4fd8" strokeWidth="2.2" strokeDasharray="4 3" />
          <line x1="60" y1="29" x2="60" y2="52" stroke="#eef6ff" strokeWidth="1.2" strokeDasharray="3 3" />
          <polygon points="46,46 74,46 70,37 50,37" fill="#36e8ff" />
          <rect x="47" y="34" width="26" height="3" rx="1" fill="#f8fafc" />
          <rect x="49" y="42" width="5" height="2.4" fill="#ff3b6b" />
          <rect x="66" y="42" width="5" height="2.4" fill="#ff3b6b" />
        </svg>
      );

    case 'texas_holdem':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <rect width="120" height="52" rx="6" fill="#091021" />
          <rect x="10" y="7" width="100" height="38" rx="19" fill="#0d5b48" stroke="#ffc940" strokeWidth="1.8" />
          <rect x="16" y="12" width="88" height="28" rx="14" fill="none" stroke="#ffd93d" strokeWidth="0.8" opacity="0.45" />
          <g transform="rotate(-8 48 26)">
            <rect x="38" y="13" width="18" height="26" rx="3" fill="#f8fafc" stroke="#36e8ff" strokeWidth="1" />
            <text x="41" y="22" fontSize="8" fontWeight="bold" fill="#e11d48" fontFamily="Orbitron, sans-serif">A</text>
            <text x="47" y="34" fontSize="11" textAnchor="middle" fill="#e11d48">♥</text>
          </g>
          <g transform="rotate(8 68 26)">
            <rect x="58" y="13" width="18" height="26" rx="3" fill="#f8fafc" stroke="#36e8ff" strokeWidth="1" />
            <text x="61" y="22" fontSize="8" fontWeight="bold" fill="#0f172a" fontFamily="Orbitron, sans-serif">K</text>
            <text x="67" y="34" fontSize="11" textAnchor="middle" fill="#0f172a">♠</text>
          </g>
          <ellipse cx="90" cy="34" rx="7" ry="3.5" fill="#ffc940" stroke="#081226" strokeWidth="0.9" />
          <ellipse cx="90" cy="31" rx="7" ry="3.5" fill="#ff4fd8" stroke="#081226" strokeWidth="0.9" />
          <ellipse cx="90" cy="28" rx="7" ry="3.5" fill="#36e8ff" stroke="#081226" strokeWidth="0.9" />
        </svg>
      );

    case 'scattergories':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <defs>
            <linearGradient id="cabScatBg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1a0b2e" />
              <stop offset="100%" stopColor="#091630" />
            </linearGradient>
          </defs>
          <rect width="120" height="52" rx="6" fill="url(#cabScatBg)" />
          {/* Glowing retro letter wheel */}
          <circle cx="31" cy="26" r="18" fill="#0d1633" stroke="#ff7a29" strokeWidth="2" />
          <circle cx="31" cy="26" r="14" fill="none" stroke="#ffc940" strokeWidth="0.8" strokeDasharray="3 2" />
          <text
            x="31"
            y="32"
            textAnchor="middle"
            fontSize="18"
            fontWeight="900"
            fill="#ffc940"
            fontFamily="Orbitron, sans-serif"
          >
            S
          </text>
          {/* Neon category clipboard */}
          <rect x="57" y="9" width="54" height="34" rx="5" fill="#081124" stroke="#36e8ff" strokeWidth="1.2" />
          <rect x="63" y="15" width="32" height="3" rx="1.5" fill="#36e8ff" opacity="0.85" />
          <rect x="63" y="22" width="40" height="3" rx="1.5" fill="#4df5a5" opacity="0.9" />
          <rect x="63" y="29" width="26" height="3" rx="1.5" fill="#ff4fd8" opacity="0.85" />
          <rect x="63" y="36" width="36" height="3" rx="1.5" fill="#ffc940" opacity="0.85" />
        </svg>
      );

    case 'apples_to_apples':
      return (
        <svg viewBox="0 0 120 52" className="cabinet-art-svg" aria-hidden="true">
          <rect width="120" height="52" rx="6" fill="#0b1124" />
          {/* Glowing Green Prompt Card */}
          <g transform="rotate(-7 38 26)">
            <rect x="20" y="9" width="32" height="34" rx="4" fill="#13824c" stroke="#4df5a5" strokeWidth="1.4" />
            <rect x="24" y="15" width="24" height="3" rx="1" fill="#ffffff" opacity="0.9" />
            <rect x="24" y="21" width="18" height="2.4" rx="1" fill="#d1fae5" opacity="0.7" />
            <circle cx="36" cy="34" r="4.5" fill="#4df5a5" opacity="0.9" />
          </g>
          {/* Fanned Red Answer Cards */}
          <g transform="rotate(4 72 26)">
            <rect x="56" y="10" width="30" height="33" rx="4" fill="#b81d46" stroke="#ff6b8b" strokeWidth="1.3" />
            <rect x="60" y="16" width="22" height="2.6" rx="1" fill="#ffffff" opacity="0.85" />
            <rect x="60" y="22" width="16" height="2.2" rx="1" fill="#ffd6de" opacity="0.65" />
          </g>
          <g transform="rotate(14 88 28)">
            <rect x="74" y="11" width="30" height="33" rx="4" fill="#e11d48" stroke="#ffc940" strokeWidth="1.5" />
            <rect x="78" y="17" width="22" height="2.8" rx="1" fill="#ffffff" opacity="0.95" />
            <rect x="78" y="23" width="17" height="2.2" rx="1" fill="#ffe4e6" opacity="0.75" />
            <text x="89" y="38" textAnchor="middle" fontSize="9" fill="#ffc940">★</text>
          </g>
        </svg>
      );
  }
}
