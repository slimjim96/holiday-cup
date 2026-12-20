import Phaser from 'phaser';

export type GolferHatStyle = 'cap' | 'visor' | 'beanie' | 'none';

export interface GolferAppearance {
  shirtColor: string;
  pantsColor: string;
  hatStyle: GolferHatStyle;
  hatColor: string;
  skinTone: string;
}

const SKIN_TONES = ['#f6d1b8', '#e5b28f', '#c78c62', '#8d5a3b'];
const PANTS_COLORS = ['#182848', '#24355a', '#dce5f2', '#2b1e4a'];
const HAT_STYLES: GolferHatStyle[] = ['cap', 'visor', 'beanie', 'none'];

export function defaultGolferAppearance(
  playerId: string,
  accentColor: string,
  hatOverride?: string,
  skinOverride?: string,
): GolferAppearance {
  let hash = 0;
  for (let i = 0; i < playerId.length; i++) {
    hash = (hash * 31 + playerId.charCodeAt(i)) >>> 0;
  }
  const validHat =
    hatOverride && (HAT_STYLES as string[]).includes(hatOverride)
      ? (hatOverride as GolferHatStyle)
      : (HAT_STYLES[(hash >>> 3) % HAT_STYLES.length] ?? 'cap');

  return {
    shirtColor: accentColor || '#38f9ff',
    pantsColor: PANTS_COLORS[hash % PANTS_COLORS.length] ?? '#182848',
    hatStyle: validHat,
    hatColor: accentColor || '#ff2e88',
    skinTone: skinOverride || SKIN_TONES[(hash >>> 6) % SKIN_TONES.length] || '#e5b28f',
  };
}

export interface GolferPose {
  /** -1.0 = full coiled backswing, 0.0 = impact/address at ball, +1.0 = high balanced follow-through */
  swingAngle: number;
  /** Subtle idle breathing offset */
  breathe: number;
  /** 0..1 intensity of neon swing plane swoosh arc during downswing/impact */
  swooshAlpha: number;
  /** Whether golfer has turned head downrange to watch ball flight */
  watchingFlight: boolean;
}

function hexToNum(hex: string | undefined, fallback = 0x38f9ff): number {
  if (!hex || typeof hex !== 'string') return fallback;
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

/** Darkens or lightens a 24-bit RGB color by factor (<1 darker, >1 lighter) for 3D directional shading. */
export function shadeColor(color: number, factor: number): number {
  const r = Phaser.Math.Clamp(Math.round(((color >> 16) & 0xff) * factor), 0, 255);
  const g = Phaser.Math.Clamp(Math.round(((color >> 8) & 0xff) * factor), 0, 255);
  const b = Phaser.Math.Clamp(Math.round((color & 0xff) * factor), 0, 255);
  return (r << 16) | (g << 8) | b;
}

/**
 * Renders a stylized 80s 3D-shaded golfer in a true SIDEWAYS (3/4 profile) stance
 * standing to the left of the tee ball facing RIGHT (+X) across the target line:
 * - Address (swing = 0): athletic forward spine tilt, arms hanging straight down to club behind ball.
 * - Backswing (swing -> -1): torso coils left/away, trail knee braces, club swings smoothly up behind shoulder.
 * - Downswing/Impact (swing -> 0): whip-like clubhead acceleration through ball with glowing swing plane arc.
 * - Follow-Through (swing -> +1): weight transfers onto lead foot, back heel lifts, arms finish high over front shoulder, head tracks shot downrange!
 */
export function drawGolfer3D(
  g: Phaser.GameObjects.Graphics,
  feetX: number,
  feetY: number,
  heightPx: number,
  appearance: GolferAppearance,
  pose: GolferPose,
): void {
  if (heightPx < 10) return;
  const u = heightPx / 100;

  const shirtBase = hexToNum(appearance.shirtColor, 0x38f9ff);
  const shirtLight = shadeColor(shirtBase, 1.24);
  const shirtShadow = shadeColor(shirtBase, 0.68);

  const pantsBase = hexToNum(appearance.pantsColor, 0x1e3054);
  const pantsShadow = shadeColor(pantsBase, 0.65);

  const hatBase = hexToNum(appearance.hatColor, 0xff2e88);
  const hatShadow = shadeColor(hatBase, 0.68);

  const skinBase = hexToNum(appearance.skinTone, 0xe5b28f);
  const skinShadow = shadeColor(skinBase, 0.78);

  const s = Phaser.Math.Clamp(pose.swingAngle, -1, 1);
  const breatheY = pose.breathe * 1.1 * u;

  // Weight shift: slightly back on backswing, strongly onto lead foot (up/forward) on follow-through
  const weightShift = s > 0 ? s * 6 * u : s * 3.5 * u;
  const backHeelLift = s > 0.2 ? (s - 0.2) * 8 * u : 0;

  // 1. Directional Ground Cast Shadow (elliptical + stretched slightly left-back from horizon light)
  g.fillStyle(0x030a12, 0.5);
  g.fillEllipse(feetX - 6 * u, feetY + 2 * u, 50 * u, 13 * u);

  // 2. Sideways Stance Feet & Legs
  // Lead (front / downrange) foot is slightly higher in perspective (farther away),
  // Trail (rear / closer to camera) foot is slightly lower & left.
  const leadFootX = feetX + 3 * u;
  const leadFootY = feetY - 5 * u;
  const trailFootX = feetX - 7 * u;
  const trailFootY = feetY + 2 * u;

  const hipX = feetX - 4 * u + weightShift * 0.45;
  const hipY = feetY - 38 * u + breatheY;

  // Knees flex forward (to the right, toward the ball!) for a true side-profile athletic golf posture
  const leadKneeX = leadFootX + 7 * u + weightShift * 0.2;
  const leadKneeY = (leadFootY + hipY) * 0.52;
  const trailKneeX = trailFootX + 8 * u + (s > 0 ? s * 5 * u : 0);
  const trailKneeY = (trailFootY + hipY) * 0.52;

  // Lead (farther) leg in deeper shadow
  g.lineStyle(8.5 * u, pantsShadow, 1);
  g.lineBetween(leadFootX, leadFootY - 2 * u, leadKneeX, leadKneeY);
  g.lineBetween(leadKneeX, leadKneeY, hipX + 3 * u, hipY);

  // Lead shoe (pointing right toward ball)
  g.fillStyle(0xd8e4f5, 1);
  g.fillRoundedRect(leadFootX - 4 * u, leadFootY - 5 * u, 16 * u, 6 * u, 2.5 * u);
  g.fillStyle(shirtShadow, 1);
  g.fillRect(leadFootX - 1 * u, leadFootY - 2.5 * u, 10 * u, 2 * u);

  // Trail (nearer) leg with highlight edge
  g.lineStyle(9.2 * u, pantsBase, 1);
  g.lineBetween(trailFootX, trailFootY - 2 * u - backHeelLift * 0.4, trailKneeX, trailKneeY);
  g.lineBetween(trailKneeX, trailKneeY, hipX - 2 * u, hipY);
  // Trousers front sunlit crease highlight
  g.lineStyle(2.2 * u, shadeColor(pantsBase, 1.32), 0.55);
  g.lineBetween(trailFootX + 2 * u, trailFootY - 4 * u, trailKneeX + 2.5 * u, trailKneeY);

  // Trail shoe (lifts onto toe on follow-through!)
  g.fillStyle(0xf8fbff, 1);
  g.fillRoundedRect(
    trailFootX - 4 * u + backHeelLift * 0.35,
    trailFootY - 5 * u - backHeelLift * 0.35,
    16 * u,
    6 * u,
    2.5 * u,
  );
  g.fillStyle(shirtBase, 1);
  g.fillRect(trailFootX - 1 * u + backHeelLift * 0.35, trailFootY - 2.5 * u - backHeelLift * 0.35, 10 * u, 2 * u);

  // Belt (angled sideways)
  g.fillStyle(0x0b1224, 1);
  g.fillRoundedRect(hipX - 9 * u, hipY - 3 * u, 18 * u, 4.5 * u, 2 * u);
  g.fillStyle(0xffd93d, 1);
  g.fillRect(hipX + 4 * u, hipY - 2.8 * u, 3.8 * u, 3.8 * u);

  // 3. Side-Profile Athletic Torso (leaning forward toward ball at address, rising & twisting open on follow-through)
  const forwardTilt = s > 0 ? Phaser.Math.Linear(14, 4, s) : Phaser.Math.Linear(14, 11, -s);
  const shoulderX = hipX + forwardTilt * u;
  const shoulderY = hipY - 29 * u - (s > 0 ? s * 3 * u : 0);

  // Back shadow half of polo torso
  g.fillStyle(shirtShadow, 1);
  g.beginPath();
  g.moveTo(hipX - 10 * u, hipY);
  g.lineTo(hipX + 2 * u, hipY);
  g.lineTo(shoulderX + 3 * u, shoulderY);
  g.lineTo(shoulderX - 12 * u, shoulderY + 3 * u);
  g.closePath();
  g.fillPath();

  // Sunlit front chest/side of polo torso
  g.fillStyle(shirtBase, 1);
  g.beginPath();
  g.moveTo(hipX - 2 * u, hipY);
  g.lineTo(hipX + 9 * u, hipY);
  g.lineTo(shoulderX + 11 * u, shoulderY + 2 * u);
  g.lineTo(shoulderX - 3 * u, shoulderY - 1 * u);
  g.closePath();
  g.fillPath();

  // Specular shoulder ridge highlight
  g.lineStyle(2.6 * u, shirtLight, 0.85);
  g.lineBetween(shoulderX - 4 * u, shoulderY + 1 * u, shoulderX + 9 * u, shoulderY + 2 * u);

  // Crisp 80s angled collar & racing trim
  g.fillStyle(0xffffff, 0.92);
  g.fillRoundedRect(shoulderX - 5 * u, shoulderY - 3 * u, 13 * u, 4.5 * u, 2 * u);

  // 4. Side-Profile Head & Hat (looking right down at ball; turns toward horizon on follow-through)
  const headX = shoulderX + (pose.watchingFlight ? 2 * u : 6 * u);
  const headY = shoulderY - 10.5 * u;

  // Neck
  g.fillStyle(skinShadow, 1);
  g.fillRect(shoulderX - 1 * u, shoulderY - 6 * u, 6 * u, 7 * u);

  // Head silhouette with directional face shading
  g.fillStyle(skinShadow, 1);
  g.fillCircle(headX - 1.5 * u, headY, 8.8 * u);
  g.fillStyle(skinBase, 1);
  g.fillCircle(headX + 0.8 * u, headY, 8.2 * u);

  // Hat / Visor / Beanie in true side profile (brim points RIGHT toward the ball!)
  const brimDir = pose.watchingFlight ? 0.35 : 1.0;
  if (appearance.hatStyle === 'cap') {
    g.fillStyle(hatShadow, 1);
    g.fillEllipse(headX - 1.5 * u, headY - 4 * u, 18 * u, 11 * u);
    g.fillStyle(hatBase, 1);
    g.fillEllipse(headX + 0.5 * u, headY - 4.5 * u, 15 * u, 9.5 * u);
    // Side-profile cap brim projecting right
    g.fillStyle(0xf8fbff, 0.95);
    g.fillRoundedRect(headX + 3 * u, headY - 4.2 * u, 11 * u * brimDir + 3 * u, 3.2 * u, 1.5 * u);
  } else if (appearance.hatStyle === 'visor') {
    g.fillStyle(0x281c16, 1);
    g.fillEllipse(headX - 1 * u, headY - 5 * u, 17 * u, 10 * u);
    g.fillStyle(hatBase, 1);
    g.fillRoundedRect(headX - 6 * u, headY - 4.2 * u, 20 * u * brimDir + 4 * u, 3.8 * u, 1.5 * u);
  } else if (appearance.hatStyle === 'beanie') {
    g.fillStyle(hatShadow, 1);
    g.fillEllipse(headX - 1 * u, headY - 5 * u, 19 * u, 13 * u);
    g.fillStyle(hatBase, 1);
    g.fillEllipse(headX + 0.5 * u, headY - 5.5 * u, 16 * u, 11 * u);
    g.fillStyle(0xffffff, 0.95);
    g.fillCircle(headX - 3 * u, headY - 12.5 * u, 3.6 * u);
    g.fillRect(headX - 9 * u, headY - 3 * u, 18 * u, 3.4 * u);
  } else {
    g.fillStyle(0x2d1e17, 1);
    g.fillEllipse(headX - 1.5 * u, headY - 4.5 * u, 18 * u, 11 * u);
  }

  // 5. Realistic Sideways Swing Plane: Arms, Hands, Club & Impact Swoosh!
  // At address (s = 0): hands hang directly below chin/shoulders out in front (+X) of body,
  // club extends down-right directly to the golf ball!
  // On backswing (s = -1): hands sweep UP & LEFT behind the trail shoulder, club cocks horizontally behind head!
  // On follow-through (s = +1): hands sweep OUT RIGHT then HIGH UP over the lead shoulder, club wraps cleanly over back!
  let handRelX: number;
  let handRelY: number;
  let clubAngleRad: number; // angle from vertical-down: +right, -left

  if (s <= 0) {
    const t = -s; // 0 (address) -> 1 (top of backswing)
    const ease = Math.sin(t * Math.PI * 0.5);
    handRelX = Phaser.Math.Linear(13, -15, ease);
    handRelY = Phaser.Math.Linear(24, -14, ease);
    // Club starts pointing down-right (+0.62 rad) to ball, rotates smoothly through backswing plane to behind head (-2.35 rad)
    clubAngleRad = Phaser.Math.Linear(0.62, -2.35, t);
  } else {
    const t = s; // 0 (impact) -> 1 (full balanced finish)
    const ease = 1 - Math.pow(1 - t, 2.2);
    // Sweep wide out toward target right (+26) mid-swing, then finish high above lead shoulder (+4, -22)
    handRelX = 13 + Math.sin(t * Math.PI) * 14 - ease * 11;
    handRelY = Phaser.Math.Linear(24, -22, ease);
    clubAngleRad = Phaser.Math.Linear(0.62, 3.35, ease);
  }

  const handsX = shoulderX + handRelX * u;
  const handsY = shoulderY + handRelY * u;

  // Club shaft & polished iron head
  const clubLen = 45 * u;
  const clubHeadX = handsX + Math.sin(clubAngleRad) * clubLen;
  const clubHeadY = handsY + Math.cos(clubAngleRad) * clubLen;

  // Glowing 3D Sideways Swing Plane Arc during impact/downswing
  if (pose.swooshAlpha > 0.02) {
    const arcCx = shoulderX + 6 * u;
    const arcCy = shoulderY + 12 * u;
    const arcR = 54 * u;
    g.lineStyle(6 * u, 0x38f9ff, pose.swooshAlpha * 0.72);
    g.beginPath();
    g.arc(arcCx, arcCy, arcR, -0.65, 1.45, false);
    g.strokePath();
    g.lineStyle(2.5 * u, 0xffd93d, pose.swooshAlpha * 0.92);
    g.beginPath();
    g.arc(arcCx, arcCy, arcR * 0.93, -0.5, 1.35, false);
    g.strokePath();
  }

  // Farther (lead) arm in shadow
  const leadElbowX = Phaser.Math.Linear(shoulderX + 6 * u, handsX, 0.52);
  const leadElbowY = Phaser.Math.Linear(shoulderY + 5 * u, handsY, 0.52) + 3 * u;
  g.lineStyle(5 * u, shirtShadow, 1);
  g.lineBetween(shoulderX + 6 * u, shoulderY + 4 * u, leadElbowX, leadElbowY);
  g.lineStyle(4 * u, skinShadow, 1);
  g.lineBetween(leadElbowX, leadElbowY, handsX, handsY);

  // Nearer (trail) arm sunlit
  const trailElbowX = Phaser.Math.Linear(shoulderX - 4 * u, handsX, 0.5) - 3 * u;
  const trailElbowY = Phaser.Math.Linear(shoulderY + 6 * u, handsY, 0.5) + 4 * u;
  g.lineStyle(5.6 * u, shirtBase, 1);
  g.lineBetween(shoulderX - 4 * u, shoulderY + 5 * u, trailElbowX, trailElbowY);
  g.lineStyle(4.4 * u, skinBase, 1);
  g.lineBetween(trailElbowX, trailElbowY, handsX, handsY);

  // Golf glove
  g.fillStyle(0xffffff, 1);
  g.fillCircle(handsX, handsY, 3.6 * u);
  g.lineStyle(1 * u, 0x0c1428, 0.6);
  g.strokeCircle(handsX, handsY, 3.6 * u);

  // Golf club grip, metallic steel shaft & shaded iron head
  g.lineStyle(3.2 * u, 0x111827, 1);
  g.lineBetween(handsX, handsY, handsX + Math.sin(clubAngleRad) * 10 * u, handsY + Math.cos(clubAngleRad) * 10 * u);
  g.lineStyle(2.2 * u, 0xe2ecff, 1);
  g.lineBetween(handsX + Math.sin(clubAngleRad) * 9 * u, handsY + Math.cos(clubAngleRad) * 9 * u, clubHeadX, clubHeadY);

  // Clubhead iron blade
  const headPerpX = Math.cos(clubAngleRad) * 4.5 * u;
  const headPerpY = -Math.sin(clubAngleRad) * 4.5 * u;
  g.fillStyle(0xcbd5e1, 1);
  g.fillTriangle(
    clubHeadX - headPerpX * 0.4,
    clubHeadY - headPerpY * 0.4,
    clubHeadX + headPerpX * 1.35,
    clubHeadY + headPerpY * 1.35,
    clubHeadX + Math.sin(clubAngleRad) * 4 * u + headPerpX * 0.6,
    clubHeadY + Math.cos(clubAngleRad) * 4 * u + headPerpY * 0.6,
  );
  g.lineStyle(1.2 * u, 0x050a18, 0.9);
  g.strokeCircle(clubHeadX, clubHeadY, 2.8 * u);
}
