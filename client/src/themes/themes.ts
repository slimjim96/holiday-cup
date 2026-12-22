import type { GameKind, ThemeId } from '../types/protocol';

export type GolfSceneryKind =
  | 'alpine_peaks'
  | 'synthwave_canyon'
  | 'miami_coast'
  | 'neon_skyline';

export type SeasonalMotif =
  | 'arcade'
  | 'snowflakes'
  | 'shamrock'
  | 'palm'
  | 'maple'
  | 'spooky'
  | 'holiday_lights'
  | 'confetti';

export interface PhaserThemePalette {
  primary: number;
  primaryCss: string;
  secondary: number;
  secondaryCss: string;
  gold: number;
  goldCss: string;
  green: number;
  greenCss: string;
  danger: number;
  dangerCss: string;
  bgDeep: number;
  bgSurface: number;
  panelBg: number;
  panelInner: number;
  trackBg: number;
  textMainCss: string;
  textMutedCss: string;
  horizonGlow: number;
  skyStops: [number, number, number, number];
  mountainColor: number;
  grassA: number;
  grassB: number;
  curbA: number;
  alleyBg: number;
  alleyFloor: number;
  alleyWall: number;
  laneWoodLight: number;
  laneWoodDark: number;
  feltOuter: number;
  feltMid: number;
  feltInner: number;
  feltSpot: number;
  railDark: number;
  railLight: number;
  golfFairwayA: number;
  golfFairwayB: number;
  golfRough: number;
  golfRoughHigh: number;
  golfTreeLit: number;
  golfTreeDark: number;
  golfTreeTip: number;
  golfWater: number;
  golfWaterDeep: number;
  motif: SeasonalMotif;
  preferredGolfScenery: GolfSceneryKind;
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  shortLabel: string;
  defaultEventTitle: string;
  tagline: string;
  badge: string;
  category: 'evergreen' | 'seasonal';
  accentPrimary: string;
  accentSecondary: string;
  accentGold: string;
  accentGreen: string;
  accentDanger: string;
  bgDeep: string;
  bgSurface: string;
  bgPanel: string;
  borderGlow: string;
  textMain: string;
  textMuted: string;
  gridColor: string;
  phaser: PhaserThemePalette;
}

export const THEME_ORDER: ThemeId[] = [
  'synthwave',
  'winter',
  'st_patricks',
  'summer',
  'autumn',
  'halloween',
  'holiday84',
  'farewell',
];

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  synthwave: {
    id: 'synthwave',
    label: 'CLASSIC ARCADE',
    shortLabel: 'Arcade',
    defaultEventTitle: "ARCADE CUP '84",
    tagline: 'Outrun Sunset & Laser Grid',
    badge: 'EVERGREEN',
    category: 'evergreen',
    accentPrimary: '#36e8ff',
    accentSecondary: '#ff4fd8',
    accentGold: '#ffc940',
    accentGreen: '#4df5a5',
    accentDanger: '#ff4d6d',
    bgDeep: '#0a0719',
    bgSurface: '#150d2e',
    bgPanel: 'rgba(18, 12, 42, 0.88)',
    borderGlow: 'rgba(54, 232, 255, 0.34)',
    textMain: '#f5f4ff',
    textMuted: '#a69ec9',
    gridColor: 'rgba(255, 79, 216, 0.12)',
    phaser: {
      primary: 0x36e8ff,
      primaryCss: '#36e8ff',
      secondary: 0xff4fd8,
      secondaryCss: '#ff4fd8',
      gold: 0xffc940,
      goldCss: '#ffc940',
      green: 0x4df5a5,
      greenCss: '#4df5a5',
      danger: 0xff4d6d,
      dangerCss: '#ff4d6d',
      bgDeep: 0x0a0719,
      bgSurface: 0x150d2e,
      panelBg: 0x0b0a20,
      panelInner: 0x161238,
      trackBg: 0x1d1a44,
      textMainCss: '#f5f4ff',
      textMutedCss: '#a69ec9',
      horizonGlow: 0xff4fd8,
      skyStops: [0x09041c, 0x260d4f, 0x8f1f6d, 0xff6e54],
      mountainColor: 0x171138,
      grassA: 0x140f33,
      grassB: 0x1d1647,
      curbA: 0xff4fd8,
      alleyBg: 0x0a071a,
      alleyFloor: 0x120d2b,
      alleyWall: 0x1c1340,
      laneWoodLight: 0xe6b473,
      laneWoodDark: 0xc98a4a,
      feltOuter: 0x0a4438,
      feltMid: 0x0f5d4d,
      feltInner: 0x157864,
      feltSpot: 0x209980,
      railDark: 0x130e2b,
      railLight: 0x221a45,
      golfFairwayA: 0x166348,
      golfFairwayB: 0x1c7857,
      golfRough: 0x0b332b,
      golfRoughHigh: 0x11473b,
      golfTreeLit: 0x229168,
      golfTreeDark: 0x0d4734,
      golfTreeTip: 0x36c792,
      golfWater: 0x0e7cb8,
      golfWaterDeep: 0x094c7a,
      motif: 'arcade',
      preferredGolfScenery: 'synthwave_canyon',
    },
  },
  winter: {
    id: 'winter',
    label: 'WINTER FROST',
    shortLabel: 'Winter',
    defaultEventTitle: "WINTER CUP '84",
    tagline: 'Glacier Cyan & Aurora Skies',
    badge: 'WINTER',
    category: 'seasonal',
    accentPrimary: '#63e6ff',
    accentSecondary: '#8e7dff',
    accentGold: '#ffe066',
    accentGreen: '#52f2c8',
    accentDanger: '#ff5c7c',
    bgDeep: '#060d1c',
    bgSurface: '#0d1b34',
    bgPanel: 'rgba(12, 24, 48, 0.88)',
    borderGlow: 'rgba(99, 230, 255, 0.34)',
    textMain: '#f0f8ff',
    textMuted: '#92acc9',
    gridColor: 'rgba(99, 230, 255, 0.11)',
    phaser: {
      primary: 0x63e6ff,
      primaryCss: '#63e6ff',
      secondary: 0x8e7dff,
      secondaryCss: '#8e7dff',
      gold: 0xffe066,
      goldCss: '#ffe066',
      green: 0x52f2c8,
      greenCss: '#52f2c8',
      danger: 0xff5c7c,
      dangerCss: '#ff5c7c',
      bgDeep: 0x060d1c,
      bgSurface: 0x0d1b34,
      panelBg: 0x081326,
      panelInner: 0x102140,
      trackBg: 0x162b4f,
      textMainCss: '#f0f8ff',
      textMutedCss: '#92acc9',
      horizonGlow: 0x63e6ff,
      skyStops: [0x050b1f, 0x0f254f, 0x224a82, 0x5bc8eb],
      mountainColor: 0x122244,
      grassA: 0x7d9cc4,
      grassB: 0x8fb0d6,
      curbA: 0x63e6ff,
      alleyBg: 0x060d1e,
      alleyFloor: 0x0c1730,
      alleyWall: 0x13264a,
      laneWoodLight: 0xdcc09b,
      laneWoodDark: 0xb8966e,
      feltOuter: 0x0a3d47,
      feltMid: 0x0f5462,
      feltInner: 0x166d7e,
      feltSpot: 0x238ca0,
      railDark: 0x0d172e,
      railLight: 0x19294a,
      golfFairwayA: 0x1c6b66,
      golfFairwayB: 0x24827a,
      golfRough: 0x123845,
      golfRoughHigh: 0x225669,
      golfTreeLit: 0x3b8f9c,
      golfTreeDark: 0x184759,
      golfTreeTip: 0xdbf4ff,
      golfWater: 0x1b8ec7,
      golfWaterDeep: 0x0f5685,
      motif: 'snowflakes',
      preferredGolfScenery: 'alpine_peaks',
    },
  },
  st_patricks: {
    id: 'st_patricks',
    label: 'EMERALD CUP',
    shortLabel: "St. Pat's",
    defaultEventTitle: "SHAMROCK CUP '84",
    tagline: 'Emerald Fairways & Lucky Gold',
    badge: 'MARCH',
    category: 'seasonal',
    accentPrimary: '#36eb8c',
    accentSecondary: '#ffd23f',
    accentGold: '#ffd23f',
    accentGreen: '#6effb0',
    accentDanger: '#ff5c6c',
    bgDeep: '#06140f',
    bgSurface: '#0d261d',
    bgPanel: 'rgba(11, 32, 24, 0.9)',
    borderGlow: 'rgba(54, 235, 140, 0.34)',
    textMain: '#f2fff8',
    textMuted: '#8ebaa3',
    gridColor: 'rgba(54, 235, 140, 0.11)',
    phaser: {
      primary: 0x36eb8c,
      primaryCss: '#36eb8c',
      secondary: 0xffd23f,
      secondaryCss: '#ffd23f',
      gold: 0xffd23f,
      goldCss: '#ffd23f',
      green: 0x6effb0,
      greenCss: '#6effb0',
      danger: 0xff5c6c,
      dangerCss: '#ff5c6c',
      bgDeep: 0x06140f,
      bgSurface: 0x0d261d,
      panelBg: 0x071a13,
      panelInner: 0x0f2e22,
      trackBg: 0x163d2d,
      textMainCss: '#f2fff8',
      textMutedCss: '#8ebaa3',
      horizonGlow: 0x36eb8c,
      skyStops: [0x04120d, 0x0a2b20, 0x14543d, 0x3bb87e],
      mountainColor: 0x0a261c,
      grassA: 0x0c3824,
      grassB: 0x124a30,
      curbA: 0xffd23f,
      alleyBg: 0x06140f,
      alleyFloor: 0x0b2119,
      alleyWall: 0x123629,
      laneWoodLight: 0xe3b974,
      laneWoodDark: 0xc2924d,
      feltOuter: 0x0b4a2e,
      feltMid: 0x10663f,
      feltInner: 0x178251,
      feltSpot: 0x24a369,
      railDark: 0x0b1f17,
      railLight: 0x173628,
      golfFairwayA: 0x14753d,
      golfFairwayB: 0x1c914d,
      golfRough: 0x0a3d20,
      golfRoughHigh: 0x11572f,
      golfTreeLit: 0x22a655,
      golfTreeDark: 0x0c5429,
      golfTreeTip: 0x4de083,
      golfWater: 0x0d87a8,
      golfWaterDeep: 0x08546e,
      motif: 'shamrock',
      preferredGolfScenery: 'alpine_peaks',
    },
  },
  summer: {
    id: 'summer',
    label: 'SUMMER VIBES',
    shortLabel: 'Summer',
    defaultEventTitle: "SUMMER CUP '84",
    tagline: 'Palm Coast & Sunset Lagoon',
    badge: 'SUMMER',
    category: 'seasonal',
    accentPrimary: '#2de8e2',
    accentSecondary: '#ff6b6b',
    accentGold: '#ffd447',
    accentGreen: '#5ef29d',
    accentDanger: '#ff4d6d',
    bgDeep: '#081421',
    bgSurface: '#10253a',
    bgPanel: 'rgba(13, 30, 48, 0.88)',
    borderGlow: 'rgba(45, 232, 226, 0.34)',
    textMain: '#f5fcff',
    textMuted: '#92b4cc',
    gridColor: 'rgba(45, 232, 226, 0.11)',
    phaser: {
      primary: 0x2de8e2,
      primaryCss: '#2de8e2',
      secondary: 0xff6b6b,
      secondaryCss: '#ff6b6b',
      gold: 0xffd447,
      goldCss: '#ffd447',
      green: 0x5ef29d,
      greenCss: '#5ef29d',
      danger: 0xff4d6d,
      dangerCss: '#ff4d6d',
      bgDeep: 0x081421,
      bgSurface: 0x10253a,
      panelBg: 0x091826,
      panelInner: 0x122a40,
      trackBg: 0x193852,
      textMainCss: '#f5fcff',
      textMutedCss: '#92b4cc',
      horizonGlow: 0xff8d6b,
      skyStops: [0x0b1838, 0x24306e, 0x9b3e82, 0xff8d6b],
      mountainColor: 0x18254d,
      grassA: 0x0e3d36,
      grassB: 0x145047,
      curbA: 0xff6b6b,
      alleyBg: 0x081421,
      alleyFloor: 0x0e2033,
      alleyWall: 0x16324d,
      laneWoodLight: 0xebc281,
      laneWoodDark: 0xcf9b55,
      feltOuter: 0x0a4a44,
      feltMid: 0x0f635c,
      feltInner: 0x168077,
      feltSpot: 0x22a196,
      railDark: 0x0f1f30,
      railLight: 0x1c344d,
      golfFairwayA: 0x1b7d4c,
      golfFairwayB: 0x24995e,
      golfRough: 0x0e4730,
      golfRoughHigh: 0x165e3f,
      golfTreeLit: 0x2db56d,
      golfTreeDark: 0x14633b,
      golfTreeTip: 0x62e38d,
      golfWater: 0x12a4cc,
      golfWaterDeep: 0x0b6b94,
      motif: 'palm',
      preferredGolfScenery: 'miami_coast',
    },
  },
  autumn: {
    id: 'autumn',
    label: 'AUTUMN CLASSIC',
    shortLabel: 'Autumn',
    defaultEventTitle: "AUTUMN CUP '84",
    tagline: 'Harvest Amber & Maple Dusk',
    badge: 'FALL',
    category: 'seasonal',
    accentPrimary: '#ffa33c',
    accentSecondary: '#e84855',
    accentGold: '#ffd166',
    accentGreen: '#55d996',
    accentDanger: '#ff4d6d',
    bgDeep: '#140c09',
    bgSurface: '#24150f',
    bgPanel: 'rgba(30, 18, 13, 0.9)',
    borderGlow: 'rgba(255, 163, 60, 0.36)',
    textMain: '#fff8f2',
    textMuted: '#c7a48e',
    gridColor: 'rgba(255, 163, 60, 0.11)',
    phaser: {
      primary: 0xffa33c,
      primaryCss: '#ffa33c',
      secondary: 0xe84855,
      secondaryCss: '#e84855',
      gold: 0xffd166,
      goldCss: '#ffd166',
      green: 0x55d996,
      greenCss: '#55d996',
      danger: 0xff4d6d,
      dangerCss: '#ff4d6d',
      bgDeep: 0x140c09,
      bgSurface: 0x24150f,
      panelBg: 0x170e0a,
      panelInner: 0x291812,
      trackBg: 0x382219,
      textMainCss: '#fff8f2',
      textMutedCss: '#c7a48e',
      horizonGlow: 0xffa33c,
      skyStops: [0x140a0d, 0x3b1721, 0x8a3128, 0xe8833a],
      mountainColor: 0x291314,
      grassA: 0x292412,
      grassB: 0x383018,
      curbA: 0xe84855,
      alleyBg: 0x140c09,
      alleyFloor: 0x21140e,
      alleyWall: 0x331f16,
      laneWoodLight: 0xe3ad66,
      laneWoodDark: 0xbf803d,
      feltOuter: 0x174534,
      feltMid: 0x1f5c46,
      feltInner: 0x287559,
      feltSpot: 0x369472,
      railDark: 0x24130d,
      railLight: 0x3d2218,
      golfFairwayA: 0x3d6629,
      golfFairwayB: 0x4d7a32,
      golfRough: 0x2b3b18,
      golfRoughHigh: 0x454f20,
      golfTreeLit: 0xd96b27,
      golfTreeDark: 0x7d2c19,
      golfTreeTip: 0xffb347,
      golfWater: 0x1c6c94,
      golfWaterDeep: 0x114463,
      motif: 'maple',
      preferredGolfScenery: 'synthwave_canyon',
    },
  },
  halloween: {
    id: 'halloween',
    label: 'SPOOKY ARCADE',
    shortLabel: 'Halloween',
    defaultEventTitle: "SPOOKY CUP '84",
    tagline: 'Pumpkin Ember & Haunted Neon',
    badge: 'OCT',
    category: 'seasonal',
    accentPrimary: '#ff7a29',
    accentSecondary: '#b86bff',
    accentGold: '#ffd93d',
    accentGreen: '#4dff88',
    accentDanger: '#ff3b5c',
    bgDeep: '#0d0717',
    bgSurface: '#1a0e2e',
    bgPanel: 'rgba(22, 12, 40, 0.9)',
    borderGlow: 'rgba(255, 122, 41, 0.36)',
    textMain: '#fcf6ff',
    textMuted: '#b59ec9',
    gridColor: 'rgba(184, 107, 255, 0.13)',
    phaser: {
      primary: 0xff7a29,
      primaryCss: '#ff7a29',
      secondary: 0xb86bff,
      secondaryCss: '#b86bff',
      gold: 0xffd93d,
      goldCss: '#ffd93d',
      green: 0x4dff88,
      greenCss: '#4dff88',
      danger: 0xff3b5c,
      dangerCss: '#ff3b5c',
      bgDeep: 0x0d0717,
      bgSurface: 0x1a0e2e,
      panelBg: 0x110920,
      panelInner: 0x201138,
      trackBg: 0x2c194a,
      textMainCss: '#fcf6ff',
      textMutedCss: '#b59ec9',
      horizonGlow: 0xff7a29,
      skyStops: [0x090414, 0x1f0d3b, 0x4f1c59, 0xd95f26],
      mountainColor: 0x170b2b,
      grassA: 0x161029,
      grassB: 0x21183b,
      curbA: 0xff7a29,
      alleyBg: 0x0d0717,
      alleyFloor: 0x170d29,
      alleyWall: 0x261542,
      laneWoodLight: 0xd4a46a,
      laneWoodDark: 0xb07c45,
      feltOuter: 0x1a382c,
      feltMid: 0x234d3d,
      feltInner: 0x2c634e,
      feltSpot: 0x3b8066,
      railDark: 0x1a0d2e,
      railLight: 0x2e184f,
      golfFairwayA: 0x1f4f3c,
      golfFairwayB: 0x27634c,
      golfRough: 0x172433,
      golfRoughHigh: 0x262847,
      golfTreeLit: 0x7a42b8,
      golfTreeDark: 0x371c5c,
      golfTreeTip: 0xff8c42,
      golfWater: 0x1f5f8f,
      golfWaterDeep: 0x13355c,
      motif: 'spooky',
      preferredGolfScenery: 'neon_skyline',
    },
  },
  holiday84: {
    id: 'holiday84',
    label: "HOLIDAY CUP '84",
    shortLabel: 'Holiday',
    defaultEventTitle: "HOLIDAY CUP '84",
    tagline: 'Candlelight, Snowfall & Festive Glory',
    badge: 'HOLIDAY',
    category: 'seasonal',
    accentPrimary: '#ffc857',
    accentSecondary: '#ff4757',
    accentGold: '#ffe08a',
    accentGreen: '#4fe39a',
    accentDanger: '#ff6b6b',
    bgDeep: '#13080f',
    bgSurface: '#2c1020',
    bgPanel: 'rgba(38, 14, 28, 0.88)',
    borderGlow: 'rgba(255, 200, 87, 0.34)',
    textMain: '#fff6ec',
    textMuted: '#d0afb9',
    gridColor: 'rgba(255, 120, 110, 0.09)',
    phaser: {
      primary: 0xffc857,
      primaryCss: '#ffc857',
      secondary: 0xff4757,
      secondaryCss: '#ff4757',
      gold: 0xffe08a,
      goldCss: '#ffe08a',
      green: 0x4fe39a,
      greenCss: '#4fe39a',
      danger: 0xff6b6b,
      dangerCss: '#ff6b6b',
      bgDeep: 0x13080f,
      bgSurface: 0x2c1020,
      panelBg: 0x1c0a16,
      panelInner: 0x35142a,
      trackBg: 0x4a1f38,
      textMainCss: '#fff6ec',
      textMutedCss: '#d0afb9',
      horizonGlow: 0xffb27a,
      skyStops: [0x0b0b28, 0x2b1b52, 0x7a3562, 0xffa56e],
      mountainColor: 0x2c1f4a,
      grassA: 0x8c94c6,
      grassB: 0x9ca5d4,
      curbA: 0xe8354a,
      alleyBg: 0x140812,
      alleyFloor: 0x230e1e,
      alleyWall: 0x3d1830,
      laneWoodLight: 0xe5b470,
      laneWoodDark: 0xc48a48,
      feltOuter: 0x094637,
      feltMid: 0x0e614c,
      feltInner: 0x147d62,
      feltSpot: 0x1d9e7d,
      railDark: 0x2a0d18,
      railLight: 0x561a2c,
      golfFairwayA: 0x166345,
      golfFairwayB: 0x1c7853,
      golfRough: 0x0b362b,
      golfRoughHigh: 0x144d3e,
      golfTreeLit: 0x229164,
      golfTreeDark: 0x0a3d2b,
      golfTreeTip: 0xd8f5ff,
      golfWater: 0x0c7ab3,
      golfWaterDeep: 0x094e7d,
      motif: 'holiday_lights',
      preferredGolfScenery: 'alpine_peaks',
    },
  },
  farewell: {
    id: 'farewell',
    label: 'CELEBRATION',
    shortLabel: 'Party',
    defaultEventTitle: 'CELEBRATION CUP',
    tagline: 'Champagne Gold & Send-Off Cup',
    badge: 'EVENT',
    category: 'evergreen',
    accentPrimary: '#ffd166',
    accentSecondary: '#23e5b3',
    accentGold: '#ffd166',
    accentGreen: '#4df5b4',
    accentDanger: '#ff5c7c',
    bgDeep: '#0a111f',
    bgSurface: '#132036',
    bgPanel: 'rgba(18, 30, 50, 0.9)',
    borderGlow: 'rgba(255, 209, 102, 0.34)',
    textMain: '#f8fafc',
    textMuted: '#9db1cc',
    gridColor: 'rgba(255, 209, 102, 0.1)',
    phaser: {
      primary: 0xffd166,
      primaryCss: '#ffd166',
      secondary: 0x23e5b3,
      secondaryCss: '#23e5b3',
      gold: 0xffd166,
      goldCss: '#ffd166',
      green: 0x4df5b4,
      greenCss: '#4df5b4',
      danger: 0xff5c7c,
      dangerCss: '#ff5c7c',
      bgDeep: 0x0a111f,
      bgSurface: 0x132036,
      panelBg: 0x0b1424,
      panelInner: 0x15243d,
      trackBg: 0x1d3152,
      textMainCss: '#f8fafc',
      textMutedCss: '#9db1cc',
      horizonGlow: 0xffd166,
      skyStops: [0x091024, 0x1b264f, 0x3b3d75, 0xc28f57],
      mountainColor: 0x151e3b,
      grassA: 0x112d36,
      grassB: 0x173c47,
      curbA: 0xffd166,
      alleyBg: 0x0a111f,
      alleyFloor: 0x111d33,
      alleyWall: 0x1b2d4d,
      laneWoodLight: 0xebd19c,
      laneWoodDark: 0xc9a86b,
      feltOuter: 0x0b453c,
      feltMid: 0x105e52,
      feltInner: 0x177869,
      feltSpot: 0x229986,
      railDark: 0x131d30,
      railLight: 0x23334f,
      golfFairwayA: 0x186b4c,
      golfFairwayB: 0x20855f,
      golfRough: 0x0d382c,
      golfRoughHigh: 0x154f3f,
      golfTreeLit: 0x259c6f,
      golfTreeDark: 0x0f4d36,
      golfTreeTip: 0xffdf7a,
      golfWater: 0x1182b8,
      golfWaterDeep: 0x0b527a,
      motif: 'confetti',
      preferredGolfScenery: 'neon_skyline',
    },
  },
};

export function getTheme(id: ThemeId | string | undefined): ThemeDefinition {
  if (id && id in THEMES) {
    return THEMES[id as ThemeId];
  }
  return THEMES.synthwave;
}

/**
 * Applies the active theme's full CSS token set to `:root` so adding any future
 * seasonal skin only requires registering it in `THEMES` above.
 */
export function applyThemeToDocument(id: ThemeId): void {
  const theme = getTheme(id);
  const root = document.documentElement;
  root.setAttribute('data-theme', theme.id);
  root.style.setProperty('--accent-primary', theme.accentPrimary);
  root.style.setProperty('--accent-secondary', theme.accentSecondary);
  root.style.setProperty('--accent-gold', theme.accentGold);
  root.style.setProperty('--accent-green', theme.accentGreen);
  root.style.setProperty('--accent-danger', theme.accentDanger);
  root.style.setProperty('--bg-deep', theme.bgDeep);
  root.style.setProperty('--bg-surface', theme.bgSurface);
  root.style.setProperty('--bg-panel', theme.bgPanel);
  root.style.setProperty('--border-glow', theme.borderGlow);
  root.style.setProperty('--text-main', theme.textMain);
  root.style.setProperty('--text-muted', theme.textMuted);
  root.style.setProperty('--grid-color', theme.gridColor);
}

/** Auto-pick a sensible default seasonal theme based on the calendar month. */
export function getSeasonalDefaultTheme(date = new Date()): ThemeId {
  const month = date.getMonth() + 1; // 1..12
  if (month === 12) return 'holiday84';
  if (month === 1 || month === 2) return 'winter';
  if (month === 3) return 'st_patricks';
  if (month >= 6 && month <= 8) return 'summer';
  if (month === 9) return 'autumn';
  if (month === 10) return 'halloween';
  if (month === 11) return 'autumn';
  return 'synthwave';
}

export interface GameCabinetInfo {
  id: GameKind;
  category: 'arcade' | 'party';
  title: string;
  subtitle: string;
  maxPlayers: number;
  status: 'playable' | 'coming_soon';
  accent: string;
  description: string;
}

export const GAME_CABINETS: GameCabinetInfo[] = [
  {
    id: 'golf',
    category: 'arcade',
    title: 'NEON LINKS GOLF',
    subtitle: 'Closest-to-the-Pin • 3 / 6 / 9 Holes',
    maxPlayers: 12,
    status: 'playable',
    accent: '#4df5a5',
    description:
      'Dual-meter Strength & Aim arcade golf with directional-lit hills, live wind physics, hazards, and ball-cam replay.',
  },
  {
    id: 'bowling',
    category: 'arcade',
    title: 'TURBO BOWL 1984',
    subtitle: 'Classic 10-Frame Neon Lanes',
    maxPlayers: 12,
    status: 'playable',
    accent: '#36e8ff',
    description:
      '3-step Position, Strength & Spin timing challenge on oiled maple lanes with deterministic 3D pin-crash physics.',
  },
  {
    id: 'racing',
    category: 'arcade',
    title: 'POLE POSITION GP',
    subtitle: '2-Lap Pseudo-3D Turbo Sprint',
    maxPlayers: 8,
    status: 'playable',
    accent: '#ff4fd8',
    description:
      'Up to 8 simultaneous racers weaving past hazards and hitting turbo pads with live spectator chase cameras.',
  },
  {
    id: 'texas_holdem',
    category: 'arcade',
    title: "MIAMI HOLD'EM",
    subtitle: '10-Hand No-Limit Sit-and-Go',
    maxPlayers: 12,
    status: 'playable',
    accent: '#ffc940',
    description:
      'Server-authoritative Texas Hold’em ($1,000 stacks, escalating blinds, side pots, railbird view & solo retro bots).',
  },
  {
    id: 'scattergories',
    category: 'party',
    title: "SCATTERBLITZ '84",
    subtitle: '3-Round Word Sprint • Seasonal Packs',
    maxPlayers: 12,
    status: 'playable',
    accent: '#ff7a29',
    description:
      'Spin the neon letter wheel, race 60s across 6 witty seasonal & office categories, cancel duplicates & vote on OBJECTIONS!',
  },
  {
    id: 'apples_to_apples',
    category: 'party',
    title: 'APPLES TO ARCADE',
    subtitle: '6-Round Party Card Showdown',
    maxPlayers: 12,
    status: 'playable',
    accent: '#4df5a5',
    description:
      'Flip a green prompt card, play your funniest red card from a private hand, let spectators vote Audience Favorite & crown the judge’s pick!',
  },
];
