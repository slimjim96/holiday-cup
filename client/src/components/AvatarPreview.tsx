interface AvatarPreviewProps {
  color: string;
  hatStyle: string;
  skinTone: string;
  initials: string;
}

/** Crisp live retro-arcade character preview for the Lobby Player Customizer. */
export function AvatarPreview({ color, hatStyle, skinTone, initials }: AvatarPreviewProps) {
  return (
    <div className="avatar-preview-box" aria-label="Live player avatar preview">
      <svg viewBox="0 0 88 92" width="82" height="86" aria-hidden="true">
        <defs>
          <radialGradient id="avGlow" cx="50%" cy="45%" r="50%">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </radialGradient>
        </defs>
        {/* Subtle neon floor spotlight */}
        <circle cx="44" cy="46" r="40" fill="url(#avGlow)" />
        <ellipse cx="44" cy="83" rx="22" ry="5" fill="#030712" opacity="0.65" />

        {/* Retro jersey torso */}
        <path
          d="M24 80 L28 54 Q44 48 60 54 L64 80 Z"
          fill={color}
          stroke="#060c1c"
          strokeWidth="1.6"
        />
        {/* Racing chest stripe & collar */}
        <rect x="41" y="52" width="6" height="27" fill="#ffffff" opacity="0.88" />
        <path d="M35 51 L44 58 L53 51" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />

        {/* Neck & Head */}
        <rect x="39.5" y="42" width="9" height="10" rx="3" fill={skinTone} />
        <circle cx="44" cy="34" r="13.5" fill={skinTone} stroke="#060c1c" strokeWidth="1.4" />

        {/* Crisp 80s shades */}
        <rect x="34" y="31" width="8.5" height="4.8" rx="1.5" fill="#0b132b" />
        <rect x="45.5" y="31" width="8.5" height="4.8" rx="1.5" fill="#0b132b" />
        <line x1="42.5" y1="33" x2="45.5" y2="33" stroke="#0b132b" strokeWidth="1.6" />
        <line x1="35.5" y1="32.4" x2="39" y2="32.4" stroke="#ffffff" strokeWidth="1" opacity="0.55" />

        {/* Hat Style */}
        {hatStyle === 'cap' && (
          <g>
            <path d="M29 29 C30 16, 58 16, 59 29 Z" fill={color} stroke="#060c1c" strokeWidth="1.4" />
            <rect x="31" y="26.5" width="32" height="4.2" rx="2" fill="#f8fbff" stroke="#060c1c" strokeWidth="1.1" />
          </g>
        )}
        {hatStyle === 'visor' && (
          <g>
            <path d="M30 29 C31 18, 57 18, 58 29 Z" fill="#1e192b" />
            <rect x="29" y="25.5" width="33" height="5" rx="2.2" fill={color} stroke="#060c1c" strokeWidth="1.2" />
          </g>
        )}
        {hatStyle === 'beanie' && (
          <g>
            <circle cx="44" cy="14" r="4.2" fill="#f8fbff" stroke="#060c1c" strokeWidth="1.1" />
            <path d="M29 29 C30 14, 58 14, 59 29 Z" fill={color} stroke="#060c1c" strokeWidth="1.4" />
            <rect x="29" y="25" width="30" height="5" rx="2" fill="#f8fbff" opacity="0.92" />
          </g>
        )}
        {hatStyle === 'none' && (
          <path d="M30 30 C30 17, 58 17, 58 30 C52 24, 36 24, 30 30 Z" fill="#231c2e" />
        )}

        {/* Monogram badge */}
        <rect x="33" y="64" width="22" height="11" rx="3" fill="rgba(5,10,24,0.78)" />
        <text
          x="44"
          y="72"
          textAnchor="middle"
          fontSize="7"
          fontWeight="800"
          fill="#ffffff"
          fontFamily="Orbitron, sans-serif"
        >
          {initials}
        </text>
      </svg>
    </div>
  );
}
