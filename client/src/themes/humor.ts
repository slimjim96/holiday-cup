import type { ThemeId } from '../types/protocol';

export interface SeasonalHumorPack {
  golfBlimp: string[];
  bowlingTicker: string[];
  racingBillboards: string[];
}

const UNIVERSAL_GOLF_QUIPS = [
  'THIS MEETING COULD HAVE BEEN A PAR 3',
  'Q4 KPI: STAY OUT OF THE POND',
  'PER MY LAST SWING, THAT WAS A MULLIGAN',
  'SYNERGY STATUS: DEEP IN THE ROUGH',
  'OOO — OUT ON FAIRWAY',
  'CIRCLING BACK TO THE SAND BUNKER',
  'LOW-HANGING FRUIT: HIT THE GREEN',
];

const UNIVERSAL_BOWLING_QUIPS = [
  'PER MY LAST FRAME, THAT WAS A STRIKE',
  'ACTION ITEM: STOP FINDING THE GUTTER',
  'TEAM ALIGNMENT: 7-10 SPLIT DETECTED',
  'BLAMING THE LANE OIL SINCE 1984',
  'QUARTERLY REVIEW: NEEDS MORE HOOK',
  'HR REMINDER: RENTED SHOES ARE MANDATORY',
  'SYNERGY FORECAST: 100% CHANCE OF SPARES',
];

const UNIVERSAL_RACING_QUIPS = [
  'MEETING IN 2 MIN — FLOOR IT',
  'NO REPLY-ALL ZONE',
  'MERGE CONFLICT AHEAD',
  'DEADLINE APPROACHING',
  'SPRINT VELOCITY +200%',
  'FAST-TRACK APPROVED',
];

const SEASONAL_GOLF_QUIPS: Record<ThemeId, string[]> = {
  synthwave: [
    'RETRO FORECAST: 88% LASER WIND',
    'INSERT QUARTER TO IMPROVE SHORT GAME',
  ],
  winter: [
    'WINTER ADVISORY: FROSTBITE IS NOT PTO',
    'GREENS FASTER THAN A FROZEN PARKING LOT',
  ],
  st_patricks: [
    'LUCK IS NOT A VALID Q1 STRATEGY',
    'CHASING GREEN — ON AND OFF THE COURSE',
  ],
  summer: [
    'SUMMER FRIDAYS START AT HOLE 1',
    'SUNSCREEN APPLIED • EXPECTATIONS LOW',
  ],
  autumn: [
    'FALL FORECAST: 100% LOST IN LEAVES',
    'PUMPKIN SPICE WON’T FIX THAT SLICE',
  ],
  halloween: [
    'HAUNTED BY THAT LAST WATER BALL',
    'BOO! (IT’S ANOTHER MANDATORY SYNC)',
  ],
  holiday84: [
    'HOLIDAY BONUS: ONE FREE MULLIGAN (DENIED)',
    'NICE LIST REQUIRES UNDER 15 FEET',
  ],
  farewell: [
    'GOOD LUCK ON THE NEXT CHAPTER — HIT IT STRAIGHT',
    'LEGENDARY COWORKER • QUESTIONABLE BACKSWING',
  ],
};

const SEASONAL_BOWLING_QUIPS: Record<ThemeId, string[]> = {
  synthwave: [
    'NEON LANES CALIBRATED TO 1984 SPECS',
    'HIGH SCORE EARNS RESPECT, NOT A RAISE',
  ],
  winter: [
    'ICE ADVISORY: BOARD 17 IS SLIPPERY',
    'CHILL VIBES • FROSTY PIN CARRY',
  ],
  st_patricks: [
    'FOUR-LEAF CLOVER REQUIRED FOR THIS SPLIT',
    'FEELING LUCKY? AIM FOR THE POCKET',
  ],
  summer: [
    'A/C AT 68° • EXCUSES AT 100%',
    'SUMMER LEAGUE: HYDRATE BETWEEN FRAMES',
  ],
  autumn: [
    'FALLING PINS LIKE AUTUMN LEAVES (HOPEFULLY)',
    'COZY SWEATER • AGGRESSIVE HOOK',
  ],
  halloween: [
    'SPOOKY SIGHTING: A CLEAN SPARE CONVERSION',
    'GHOSTS DON’T BOWL GUTTERS — JUST YOU',
  ],
  holiday84: [
    'DECK THE LANES WITH STRIKES AND SPARES',
    'ALL I WANT FOR THE HOLIDAYS IS A TURKEY',
  ],
  farewell: [
    'ROLLING OUT IN STYLE — ONE LAST GAME',
    'NO ONE LEAVES UNTIL THEY HIT A STRIKE',
  ],
};

const SEASONAL_RACING_QUIPS: Record<ThemeId, string[]> = {
  synthwave: ['TURBO MODE: 1984', 'SYNTH GP'],
  winter: ['WATCH FOR BLACK ICE', 'WINTER SPRINT'],
  st_patricks: ['LUCKY LAP AHEAD', 'EMERALD GP'],
  summer: ['SUMMER FRIDAY SPEED', 'COASTAL GP'],
  autumn: ['FALL SPRINT', 'LEAVES ON TRACK'],
  halloween: ['HAUNTED HIGHWAY', 'SPOOKY TURBO'],
  holiday84: ['SLEIGH EXPRESS', 'HOLIDAY GP'],
  farewell: ['VICTORY LAP!', 'SEND-OFF GP'],
};

export function getHumorPack(theme: ThemeId, companyName?: string): SeasonalHumorPack {
  const cleanCo = companyName?.trim().toUpperCase();
  const golfBlimp = [
    ...(cleanCo ? [`${cleanCo} OPEN • LIVE BLIMP CAM`] : []),
    ...SEASONAL_GOLF_QUIPS[theme],
    ...UNIVERSAL_GOLF_QUIPS,
  ];
  const bowlingTicker = [
    ...(cleanCo ? [`WELCOME ${cleanCo} TO COSMIC LANES`] : []),
    ...SEASONAL_BOWLING_QUIPS[theme],
    ...UNIVERSAL_BOWLING_QUIPS,
  ];
  const racingBillboards = [
    ...(cleanCo ? [cleanCo] : []),
    ...SEASONAL_RACING_QUIPS[theme],
    ...UNIVERSAL_RACING_QUIPS,
  ];
  return { golfBlimp, bowlingTicker, racingBillboards };
}
