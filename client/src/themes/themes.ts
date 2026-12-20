import type { GameKind, ThemeId } from '../types/protocol';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  tagline: string;
  badge: string;
  accentPrimary: string;
  accentSecondary: string;
  accentGold: string;
  bgDeep: string;
  bgPanel: string;
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  holiday84: {
    id: 'holiday84',
    label: "HOLIDAY CUP '84",
    tagline: 'Frosty Neon & Office Glory',
    badge: 'SEASONAL',
    accentPrimary: '#38f9ff',
    accentSecondary: '#ff2e88',
    accentGold: '#ffd93d',
    bgDeep: '#091124',
    bgPanel: '#111d3a',
  },
  synthwave: {
    id: 'synthwave',
    label: 'SYNTHWAVE ARCADE',
    tagline: 'Outrun Sunset & Laser Grid',
    badge: 'CLASSIC 80s',
    accentPrimary: '#ff4fd8',
    accentSecondary: '#2de2e6',
    accentGold: '#ff9f1c',
    bgDeep: '#120724',
    bgPanel: '#1e1038',
  },
  farewell: {
    id: 'farewell',
    label: 'FAREWELL BASH',
    tagline: 'Champagne Gold & Send-Off Cup',
    badge: 'CELEBRATION',
    accentPrimary: '#ffd166',
    accentSecondary: '#06d6a0',
    accentGold: '#ff6b6b',
    bgDeep: '#0d1522',
    bgPanel: '#172336',
  },
};

export interface GameCabinetInfo {
  id: GameKind;
  title: string;
  subtitle: string;
  maxPlayers: number;
  status: 'playable' | 'coming_soon';
  icon: string;
  description: string;
}

export const GAME_CABINETS: GameCabinetInfo[] = [
  {
    id: 'golf',
    title: 'NEON LINKS GOLF',
    subtitle: 'Closest-to-the-Pin • 3 / 6 / 9 Holes',
    maxPlayers: 12,
    status: 'playable',
    icon: '⛳',
    description:
      'Dual-meter Strength & Aim arcade golf. Round-robin turns with wind, water, bunkers, and live ball-cam replay.',
  },
  {
    id: 'bowling',
    title: 'TURBO BOWL 1984',
    subtitle: 'Classic 10-Frame Neon Lanes',
    maxPlayers: 12,
    status: 'playable',
    icon: '🎳',
    description:
      'Position on the approach, lock Strength & Spin/Hook, and watch deterministic 3D pin-crash physics across 10 classic frames.',
  },
  {
    id: 'racing',
    title: 'POLE POSITION GP',
    subtitle: '2-Lap Pseudo-3D Turbo Sprint',
    maxPlayers: 8,
    status: 'playable',
    icon: '🏎️',
    description:
      'Up to 8 simultaneous racers weaving past oil slicks, barriers, and traffic while hitting neon turbo speed-up pads. Spectators ride live chase cam!',
  },
  {
    id: 'texas_holdem',
    title: "MIAMI HOLD'EM",
    subtitle: '10-Hand No-Limit Sit-and-Go',
    maxPlayers: 12,
    status: 'playable',
    icon: '🃏',
    description:
      'Server-authoritative Texas Hold’em (1,000 chips, escalating blinds, side pots, live railbird spectating, and retro bots for solo play).',
  },
];
