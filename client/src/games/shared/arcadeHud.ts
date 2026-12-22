import Phaser from 'phaser';
import type { PhaserThemePalette } from '../../themes/themes';

export function hexToNum(hex: string | undefined, fallback = 0x36e8ff): number {
  if (!hex || typeof hex !== 'string') return fallback;
  try {
    return Phaser.Display.Color.HexStringToColor(hex).color;
  } catch {
    return fallback;
  }
}

/** Linearly blend two 24-bit RGB colors (t = 0 -> a, t = 1 -> b). Used for atmospheric distance fog & shading. */
export function blendColor(a: number, b: number, t: number): number {
  const f = Phaser.Math.Clamp(t, 0, 1);
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * f);
  const g = Math.round(ag + (bg - ag) * f);
  const bl = Math.round(ab + (bb - ab) * f);
  return (r << 16) | (g << 8) | bl;
}

/** Draws a tactile arcade glass/bezel HUD panel with outer glow, top specular rim, and subtle depth shadow. */
export function drawArcadeBezel(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
  w: number,
  h: number,
  borderColor: number,
  palette: PhaserThemePalette,
  radius = 12,
  activeGlow = true,
): void {
  // Soft drop shadow
  g.fillStyle(0x02040a, 0.52);
  g.fillRoundedRect(x + 2, y + 4, w, h, radius);

  // Subtle ambient outer neon halo when active
  if (activeGlow) {
    g.lineStyle(5, borderColor, 0.14);
    g.strokeRoundedRect(x - 1, y - 1, w + 2, h + 2, radius + 1);
  }

  // Deep smoked-glass body
  g.fillStyle(palette.panelBg, 0.92);
  g.fillRoundedRect(x, y, w, h, radius);

  // Top glossy bevel highlight strip
  g.fillStyle(0xffffff, 0.055);
  g.fillRoundedRect(x + 2, y + 2, w - 4, Math.min(26, h * 0.28), {
    tl: Math.max(2, radius - 2),
    tr: Math.max(2, radius - 2),
    bl: 2,
    br: 2,
  });

  // Crisp inner hairline & colored bezel stroke
  g.lineStyle(1, 0xffffff, 0.08);
  g.strokeRoundedRect(x + 1.5, y + 1.5, w - 3, h - 3, Math.max(2, radius - 1));
  g.lineStyle(1.8, borderColor, activeGlow ? 0.9 : 0.55);
  g.strokeRoundedRect(x, y, w, h, radius);
}

export interface SegmentedMeterOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  value: number; // 0..1
  segments?: number;
  active: boolean;
  locked: boolean;
  palette: PhaserThemePalette;
  sweetSpot?: { start: number; end: number };
  targetTick?: number; // 0..1
  fillColor?: number;
}

/**
 * Draws a precision segmented LED-style horizontal meter (used for Golf Strength & Bowling Speed)
 * with recessed track, optional green sweet-spot zone, golden target tick, and bright cursor needle.
 */
export function drawSegmentedMeter(
  g: Phaser.GameObjects.Graphics,
  opts: SegmentedMeterOptions,
): void {
  const {
    x,
    y,
    w,
    h,
    value,
    segments = 24,
    active,
    locked,
    palette,
    sweetSpot,
    targetTick,
  } = opts;
  const clamped = Phaser.Math.Clamp(value, 0, 1);

  // Recessed dark track + subtle inner border
  g.fillStyle(0x050914, 0.92);
  g.fillRoundedRect(x, y, w, h, 5);
  g.lineStyle(1, active ? palette.primary : 0xffffff, active ? 0.35 : 0.1);
  g.strokeRoundedRect(x, y, w, h, 5);

  const innerX = x + 3;
  const innerY = y + 3;
  const innerW = w - 6;
  const innerH = h - 6;

  // Optional sweet-spot background band
  if (sweetSpot) {
    const sx = innerX + innerW * sweetSpot.start;
    const sw = innerW * (sweetSpot.end - sweetSpot.start);
    g.fillStyle(palette.green, active ? 0.18 : 0.08);
    g.fillRoundedRect(sx, innerY, sw, innerH, 3);
  }

  // Segmented LED cells
  const gap = 2;
  const segW = (innerW - gap * (segments - 1)) / segments;
  const litAlpha = active ? 0.95 : locked ? 0.68 : 0.22;

  for (let i = 0; i < segments; i++) {
    const frac = (i + 0.5) / segments;
    const cellX = innerX + i * (segW + gap);
    const isLit = frac <= clamped;

    let cellColor = opts.fillColor ?? palette.primary;
    if (!opts.fillColor) {
      if (frac > 0.9) cellColor = palette.danger;
      else if (sweetSpot && frac >= sweetSpot.start && frac <= sweetSpot.end) {
        cellColor = palette.green;
      } else if (frac > 0.72) {
        cellColor = palette.gold;
      }
    }

    if (isLit) {
      g.fillStyle(cellColor, litAlpha);
      g.fillRoundedRect(cellX, innerY, segW, innerH, 1.5);
      // Top micro-highlight on lit LEDs
      if (active) {
        g.fillStyle(0xffffff, 0.25);
        g.fillRect(cellX, innerY, segW, Math.max(1.5, innerH * 0.28));
      }
    } else {
      g.fillStyle(palette.trackBg, active ? 0.55 : 0.32);
      g.fillRoundedRect(cellX, innerY, segW, innerH, 1.5);
    }
  }

  // Calibration tick marks at 25%, 50%, 75%
  g.lineStyle(1, 0xffffff, 0.16);
  for (const frac of [0.25, 0.5, 0.75]) {
    const tx = innerX + innerW * frac;
    g.lineBetween(tx, y + h + 1, tx, y + h + 4);
  }

  // Golden target tick (e.g., 80% PIN distance)
  if (targetTick !== undefined) {
    const tx = innerX + innerW * targetTick;
    g.lineStyle(2.2, palette.gold, active ? 1 : 0.7);
    g.lineBetween(tx, y - 4, tx, y + h + 4);
    g.fillStyle(palette.gold, active ? 1 : 0.7);
    g.fillTriangle(tx, y - 2, tx - 4, y - 7, tx + 4, y - 7);
  }

  // Crisp cursor needle
  if (active || locked) {
    const nx = innerX + innerW * clamped;
    if (active) {
      g.fillStyle(0xffffff, 0.28);
      g.fillRoundedRect(nx - 4.5, y - 4, 9, h + 8, 3);
    }
    g.fillStyle(active ? 0xffffff : palette.gold, active ? 1 : 0.9);
    g.fillRoundedRect(nx - 2, y - 3, 4, h + 6, 2);
  }
}

export interface CenterZeroMeterOptions {
  x: number;
  y: number;
  w: number;
  h: number;
  value: number; // -1..+1
  active: boolean;
  locked: boolean;
  palette: PhaserThemePalette;
  needleColor?: number;
  centerZoneFrac?: number; // half-width of sweet-spot around center (e.g. 0.12)
  ticks?: number; // optional reference ticks across bar (e.g. 7 bowling arrows)
}

/**
 * Draws a centered bidirectional gauge (-1..+1) used for Golf Aim, Bowling Lane Position,
 * and Bowling Spin/Hook, with clear center alignment, glowing active trail, and precision needle.
 */
export function drawCenterZeroMeter(
  g: Phaser.GameObjects.Graphics,
  opts: CenterZeroMeterOptions,
): void {
  const {
    x,
    y,
    w,
    h,
    value,
    active,
    locked,
    palette,
    needleColor = palette.secondary,
    centerZoneFrac = 0.12,
    ticks = 0,
  } = opts;
  const clamped = Phaser.Math.Clamp(value, -1, 1);
  const cx = x + w * 0.5;
  const innerX = x + 3;
  const innerY = y + 3;
  const innerW = w - 6;
  const innerH = h - 6;

  // Recessed track
  g.fillStyle(0x050914, 0.92);
  g.fillRoundedRect(x, y, w, h, 5);
  g.lineStyle(1, active ? needleColor : 0xffffff, active ? 0.42 : 0.1);
  g.strokeRoundedRect(x, y, w, h, 5);

  // Subtle background rails
  g.fillStyle(palette.trackBg, active ? 0.5 : 0.28);
  g.fillRoundedRect(innerX, innerY, innerW, innerH, 3);

  // Center sweet-spot highlight zone
  if (centerZoneFrac > 0) {
    const zw = innerW * centerZoneFrac * 2;
    g.fillStyle(palette.green, active ? 0.26 : 0.12);
    g.fillRoundedRect(cx - zw / 2, innerY, zw, innerH, 2);
  }

  // Optional evenly-spaced reference ticks (e.g., 7 lane boards/arrows)
  if (ticks > 1) {
    for (let i = 0; i < ticks; i++) {
      const frac = i / (ticks - 1);
      const tx = innerX + 8 + (innerW - 16) * frac;
      const isCenter = Math.abs(frac - 0.5) < 0.01;
      g.lineStyle(isCenter ? 1.8 : 1, isCenter ? palette.gold : 0xffffff, isCenter ? 0.7 : 0.22);
      g.lineBetween(tx, innerY + 1, tx, innerY + innerH - 1);
    }
  }

  // Center zero line
  g.lineStyle(1.8, palette.gold, active ? 0.95 : 0.55);
  g.lineBetween(cx, y - 3, cx, y + h + 3);

  // Active deflection fill from center to needle
  const needleX = cx + clamped * (innerW * 0.5 - 4);
  if ((active || locked) && Math.abs(needleX - cx) > 2) {
    const fillX = Math.min(cx, needleX);
    const fillW = Math.abs(needleX - cx);
    g.fillStyle(needleColor, active ? 0.52 : 0.3);
    g.fillRect(fillX, innerY + 1, fillW, innerH - 2);
  }

  // Needle
  if (active || locked) {
    if (active) {
      g.fillStyle(needleColor, 0.3);
      g.fillRoundedRect(needleX - 5, y - 4, 10, h + 8, 3);
    }
    g.fillStyle(active ? 0xffffff : needleColor, active ? 1 : 0.85);
    g.fillRoundedRect(needleX - 2.5, y - 3, 5, h + 6, 2);
    g.lineStyle(1.2, needleColor, 0.95);
    g.strokeRoundedRect(needleX - 2.5, y - 3, 5, h + 6, 2);
  }
}
