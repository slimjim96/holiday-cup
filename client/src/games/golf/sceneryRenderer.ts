import Phaser from 'phaser';
import { getTheme, type GolfSceneryKind } from '../../themes/themes';
import type { GolfHole, ThemeId } from '../../types/protocol';

export type SceneryKind = GolfSceneryKind;

export interface SceneryMeta {
  kind: SceneryKind;
  label: string;
  fogColor: number;
}

const SCENERY_LIST: SceneryMeta[] = [
  { kind: 'alpine_peaks', label: 'ALPINE PEAKS', fogColor: 0x1d4d6d },
  { kind: 'synthwave_canyon', label: 'SUNSET CANYON', fogColor: 0x5c2658 },
  { kind: 'miami_coast', label: 'PALM COAST', fogColor: 0x1d526e },
  { kind: 'neon_skyline', label: 'NEON SKYLINE', fogColor: 0x26295c },
];

export function pickSceneryForHole(hole: GolfHole, theme: ThemeId): SceneryMeta {
  // Deterministic per hole so every player & spectator sees the exact same vista,
  // starting Hole 1 on the active seasonal theme's signature scenery.
  const preferred = getTheme(theme).phaser.preferredGolfScenery;
  const baseOffset = Math.max(
    0,
    SCENERY_LIST.findIndex((s) => s.kind === preferred),
  );
  const idx = (baseOffset + Math.max(0, hole.hole_number - 1)) % SCENERY_LIST.length;
  return SCENERY_LIST[idx];
}

interface Star {
  nx: number;
  ny: number;
  phase: number;
  size: number;
}

interface WindStreak {
  x: number; // 0..1 normalized screen x
  y: number; // 0..1 normalized screen y
  len: number;
  speedMul: number;
  alpha: number;
}

export class SceneryRenderer {
  private stars: Star[] = [];
  private windStreaks: WindStreak[] = [];
  /** Sun or moon drawn this frame, so the scene can add its halo. */
  public skyLight: { x: number; y: number; radius: number; color: number } | null = null;

  constructor() {
    for (let i = 0; i < 48; i++) {
      const s = ((i + 1) * 2654435761) >>> 0;
      this.stars.push({
        nx: (s & 0xffff) / 65535,
        ny: (((s >>> 16) & 0xffff) / 65535) * 0.36,
        phase: (i * 0.65) % (Math.PI * 2),
        size: i % 5 === 0 ? 2 : 1.2,
      });
    }

    for (let i = 0; i < 34; i++) {
      const s = ((i + 17) * 1597334677) >>> 0;
      this.windStreaks.push({
        x: (s & 0xffff) / 65535,
        y: ((s >>> 16) & 0xffff) / 65535,
        len: 14 + (i % 4) * 9,
        speedMul: 0.7 + ((i * 37) % 100) / 140,
        alpha: 0.14 + ((i * 19) % 100) / 360,
      });
    }
  }

  public drawBackdrop(
    g: Phaser.GameObjects.Graphics,
    scenery: SceneryKind,
    w: number,
    h: number,
    hy: number,
    camYaw: number,
    animTime: number,
  ): void {
    g.clear();
    this.skyLight = null;

    switch (scenery) {
      case 'alpine_peaks':
        this.drawAlpinePeaks(g, w, h, hy, camYaw, animTime);
        break;
      case 'synthwave_canyon':
        this.drawSynthwaveCanyon(g, w, h, hy, camYaw, animTime);
        break;
      case 'miami_coast':
        this.drawMiamiCoast(g, w, h, hy, camYaw, animTime);
        break;
      case 'neon_skyline':
        this.drawNeonSkyline(g, w, h, hy, camYaw, animTime);
        break;
    }
  }

  /**
   * Updates and draws drifting wind streaks/flakes across the 3D scene matching
   * the hole's actual relative wind vector so players visually feel wind speed & direction.
   */
  public drawWindParticles(
    g: Phaser.GameObjects.Graphics,
    scenery: SceneryKind,
    w: number,
    h: number,
    hy: number,
    relWindRight: number,
    relWindTail: number,
    dt: number,
  ): void {
    const speed = Math.hypot(relWindRight, relWindTail);
    if (speed < 0.8) return;

    // Screen-space drift: crosswind moves left/right, headwind/tailwind subtly tilts down/up
    const vxNorm = (relWindRight / 14) * 0.24;
    const vyNorm = (-relWindTail / 14) * 0.08 + (scenery === 'alpine_peaks' ? 0.045 : 0.01);

    const streakColor =
      scenery === 'alpine_peaks' ? 0xd8f8ff : speed >= 9 ? 0xff9ef5 : 0x8ef9ff;

    for (const p of this.windStreaks) {
      p.x = (p.x + vxNorm * p.speedMul * dt + 2) % 1;
      p.y = (p.y + vyNorm * p.speedMul * dt + 2) % 1;

      const sx = p.x * w;
      const sy = 18 + p.y * (h - 40);
      const intensity = Phaser.Math.Clamp(speed / 12, 0.25, 1);

      if (scenery === 'alpine_peaks' && sy < hy + 180) {
        // Blowing crisp snowflakes in the alpine breeze
        g.fillStyle(0xffffff, p.alpha * 1.45 * intensity);
        g.fillCircle(sx, sy, 1.8);
      }

      // Sleek directional breeze streak
      const dx = (relWindRight / Math.max(1, speed)) * p.len * intensity;
      const dy = (-relWindTail / Math.max(1, speed)) * (p.len * 0.35) * intensity;
      g.lineStyle(1.4, streakColor, p.alpha * intensity);
      g.lineBetween(sx, sy, sx + dx, sy + dy);
    }
  }

  private drawSkyGradient(
    g: Phaser.GameObjects.Graphics,
    w: number,
    hy: number,
    stops: Array<{ stop: number; color: number }>,
  ): void {
    for (let i = 0; i < stops.length - 1; i++) {
      const y0 = Math.floor(hy * stops[i].stop);
      const y1 = Math.ceil(hy * stops[i + 1].stop) + 1;
      // Set fillStyle first as a Canvas2D fallback before WebGL fillGradientStyle
      g.fillStyle(stops[i].color, 1);
      g.fillGradientStyle(
        stops[i].color,
        stops[i].color,
        stops[i + 1].color,
        stops[i + 1].color,
        1,
      );
      g.fillRect(0, y0, w, Math.max(1, y1 - y0));
    }
  }

  private drawStars(
    g: Phaser.GameObjects.Graphics,
    w: number,
    hy: number,
    camYaw: number,
    animTime: number,
    tint = 0xe8f7ff,
  ): void {
    for (const st of this.stars) {
      const sx = (st.nx * w - camYaw * 150 + w * 4) % w;
      const sy = st.ny * hy * 2.1;
      if (sy > hy - 22) continue;
      const alpha = 0.3 + 0.6 * ((Math.sin(animTime * 2.2 + st.phase) + 1) / 2);
      g.fillStyle(tint, alpha);
      g.fillCircle(sx, sy, st.size);
    }
  }

  private drawRetroSun(
    g: Phaser.GameObjects.Graphics,
    sunX: number,
    sunY: number,
    radius: number,
    topColor: number,
    glowColor: number,
    cutoutColor: number,
  ): void {
    this.skyLight = { x: sunX, y: sunY, radius: radius * 2.8, color: glowColor };
    // Main disc
    g.fillStyle(topColor, 0.96);
    g.fillCircle(sunX, sunY, radius);
    g.fillStyle(glowColor, 0.42);
    g.fillCircle(sunX, sunY + radius * 0.16, radius * 0.94);
    // Classic 80s horizontal scan cutouts
    g.fillStyle(cutoutColor, 0.88);
    for (let i = 0; i < 5; i++) {
      const bandY = sunY + radius * (0.1 + i * 0.16);
      const bandH = 2 + i * 1.35;
      g.fillRect(sunX - radius - 4, bandY, radius * 2 + 8, bandH);
    }
  }

  // --------------------------------------------------------------------------
  // 1. ALPINE SNOW PEAKS (Holiday Cup signature snowy twilight mountain vista)
  // --------------------------------------------------------------------------
  private drawAlpinePeaks(
    g: Phaser.GameObjects.Graphics,
    w: number,
    h: number,
    hy: number,
    camYaw: number,
    animTime: number,
  ): void {
    this.drawSkyGradient(g, w, hy, [
      { stop: 0.0, color: 0x050c21 },
      { stop: 0.35, color: 0x0d2147 },
      { stop: 0.72, color: 0x1a4673 },
      { stop: 1.0, color: 0x4bc8e8 },
    ]);
    this.drawStars(g, w, hy, camYaw, animTime, 0xdff9ff);

    // Subtle northern-lights aurora ribbon
    const waveOffset = Math.sin(animTime * 0.7) * 14;
    g.lineStyle(18, 0x38f9ff, 0.09);
    g.beginPath();
    for (let x = 0; x <= w; x += 48) {
      const ay = hy * 0.34 + Math.sin(x * 0.008 + animTime * 0.6) * 16 + waveOffset;
      if (x === 0) g.moveTo(x, ay);
      else g.lineTo(x, ay);
    }
    g.strokePath();

    // Glowing winter moon
    const moonX = w * 0.24 - camYaw * 180;
    const moonY = hy * 0.38;
    const moonR = Math.min(w, h) * 0.055;
    this.skyLight = { x: moonX, y: moonY, radius: moonR * 4.2, color: 0x8fdcff };
    g.fillStyle(0xf2fbff, 1);
    g.fillCircle(moonX, moonY, moonR);
    g.fillStyle(0xcfe4f2, 0.6);
    g.fillCircle(moonX - moonR * 0.3, moonY - moonR * 0.2, moonR * 0.2);
    g.fillCircle(moonX + moonR * 0.34, moonY + moonR * 0.26, moonR * 0.26);
    g.fillCircle(moonX - moonR * 0.12, moonY + moonR * 0.5, moonR * 0.13);

    // Far jagged snow-capped mountain range
    this.drawSnowMountains(g, w, hy, camYaw * 200, 12, 92, 0x182b4d, 0xd8f3ff);
    // Closer dark pine ridge foothills
    this.drawMountainSilhouette(g, w, hy, camYaw * 320, 18, 38, 0x0d2438);

    // Frosty horizon atmospheric bloom + emerald turf
    g.fillStyle(0x5be4ff, 0.14);
    g.fillRect(0, hy - 14, w, 16);
    g.lineStyle(1.8, 0x7ef9ff, 0.52);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(0x0a2e25, 1);
    g.fillGradientStyle(0x164a52, 0x164a52, 0x07231d, 0x07231d, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  private drawSnowMountains(
    g: Phaser.GameObjects.Graphics,
    w: number,
    hy: number,
    parallax: number,
    count: number,
    maxHeight: number,
    bodyColor: number,
    snowColor: number,
  ): void {
    const step = (w + 240) / count;
    const shift = ((parallax % step) + step) % step;
    const baseIdx = Math.floor(parallax / step);

    for (let i = -1; i <= count + 1; i++) {
      const idx = i + baseIdx;
      const peakX = i * step - shift + 40;
      const peakH =
        maxHeight * (0.48 + 0.52 * Math.abs(Math.sin(idx * 1.63 + 0.4)));
      const halfW = step * (0.78 + 0.35 * Math.abs(Math.cos(idx * 0.91)));
      const peakY = hy - peakH;

      // Mountain body
      g.fillStyle(bodyColor, 1);
      g.fillTriangle(peakX - halfW, hy + 2, peakX + halfW, hy + 2, peakX, peakY);

      // Lit right slope accent
      g.fillStyle(0x284778, 0.65);
      g.fillTriangle(peakX, peakY, peakX + halfW, hy + 2, peakX + halfW * 0.15, hy + 2);

      // Snow cap on upper 38% of peak
      const capH = peakH * 0.38;
      const capW = halfW * 0.38;
      g.fillStyle(snowColor, 0.92);
      g.beginPath();
      g.moveTo(peakX, peakY);
      g.lineTo(peakX - capW, peakY + capH);
      g.lineTo(peakX - capW * 0.35, peakY + capH * 0.8);
      g.lineTo(peakX + capW * 0.15, peakY + capH * 1.06);
      g.lineTo(peakX + capW, peakY + capH);
      g.closePath();
      g.fillPath();
    }
  }

  // --------------------------------------------------------------------------
  // 2. SYNTHWAVE SUNSET CANYON (Outrun sun + dramatic layered purple mountains)
  // --------------------------------------------------------------------------
  private drawSynthwaveCanyon(
    g: Phaser.GameObjects.Graphics,
    w: number,
    h: number,
    hy: number,
    camYaw: number,
    animTime: number,
  ): void {
    this.drawSkyGradient(g, w, hy, [
      { stop: 0.0, color: 0x09051f },
      { stop: 0.3, color: 0x220f48 },
      { stop: 0.62, color: 0x621a66 },
      { stop: 0.86, color: 0xc22f74 },
      { stop: 1.0, color: 0xff7b54 },
    ]);
    this.drawStars(g, w, hy, camYaw, animTime, 0xffe8ff);

    const sunX = w * 0.5 - camYaw * 220;
    const sunR = Math.min(w, h) * 0.12;
    this.drawRetroSun(g, sunX, hy - sunR * 0.3, sunR, 0xffd93d, 0xff4d88, 0x621a66);

    // Distant purple jagged mountain range + closer canyon mesas
    this.drawMountainSilhouette(g, w, hy, camYaw * 210, 14, 78, 0x201342);
    this.drawMountainSilhouette(g, w, hy, camYaw * 330, 18, 42, 0x120d2e);

    g.fillStyle(0xff6b8b, 0.14);
    g.fillRect(0, hy - 14, w, 16);
    g.lineStyle(1.8, 0xff4fd8, 0.58);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(0x0b2d22, 1);
    g.fillGradientStyle(0x2d2444, 0x2d2444, 0x07211a, 0x07211a, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  // --------------------------------------------------------------------------
  // 3. MIAMI PALM COAST (Ocean horizon, sunset reflection, island cliffs & palms)
  // --------------------------------------------------------------------------
  private drawMiamiCoast(
    g: Phaser.GameObjects.Graphics,
    w: number,
    h: number,
    hy: number,
    camYaw: number,
    animTime: number,
  ): void {
    const seaBandH = 26;
    const skyBottom = Math.max(30, hy - seaBandH);

    this.drawSkyGradient(g, w, skyBottom, [
      { stop: 0.0, color: 0x0b1538 },
      { stop: 0.4, color: 0x262969 },
      { stop: 0.75, color: 0x9b3b85 },
      { stop: 1.0, color: 0xff8d6b },
    ]);
    this.drawStars(g, w, skyBottom, camYaw, animTime, 0xfff4d9);

    const sunX = w * 0.52 - camYaw * 210;
    const sunR = Math.min(w, h) * 0.105;
    this.drawRetroSun(g, sunX, skyBottom - sunR * 0.18, sunR, 0xffe066, 0xff6b8b, 0x9b3b85);

    // Distant ocean strip right above the golf cliff horizon
    g.fillStyle(0x0f5684, 1);
    g.fillGradientStyle(0x133c6e, 0x133c6e, 0x0b729c, 0x0b729c, 1);
    g.fillRect(0, skyBottom, w, seaBandH + 2);

    // Shimmering sunset reflection bars on the ocean
    for (let i = 0; i < 6; i++) {
      const ry = skyBottom + 3 + i * 4;
      const rw = sunR * (1.2 - i * 0.14) + Math.sin(animTime * 3 + i) * 6;
      g.fillStyle(0xffd93d, 0.55 - i * 0.06);
      g.fillRect(sunX - rw / 2, ry, rw, 2);
    }

    // Distant volcanic island silhouette on left/right
    this.drawMountainSilhouette(g, w, skyBottom + 3, camYaw * 180, 10, 46, 0x1b234d);

    // Horizon palm silhouettes along shoreline
    const palmStep = 140;
    const shift = ((camYaw * 310) % palmStep + palmStep) % palmStep;
    for (let i = -1; i <= Math.ceil(w / palmStep) + 1; i++) {
      const idx = i + Math.floor((camYaw * 310) / palmStep);
      if (Math.abs(idx) % 2 === 1) continue;
      const px = i * palmStep - shift + 30;
      const ph = 28 + (Math.abs(idx * 17) % 16);
      const lean = idx % 4 === 0 ? 7 : -7;
      g.lineStyle(3, 0x0b162c, 0.92);
      g.lineBetween(px, hy, px + lean, hy - ph);
      // Palm fronds
      const tx = px + lean;
      const ty = hy - ph;
      g.lineStyle(2, 0x0b162c, 0.92);
      for (const [fx, fy] of [
        [-14, 3],
        [-11, -5],
        [0, -9],
        [12, -5],
        [15, 3],
      ]) {
        g.lineBetween(tx, ty, tx + fx, ty + fy);
      }
    }

    g.lineStyle(2, 0x38f9ff, 0.65);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(0x0c3328, 1);
    g.fillGradientStyle(0x0f3f31, 0x0f3f31, 0x08261e, 0x08261e, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  // --------------------------------------------------------------------------
  // 4. NEON SKYLINE VALLEY (Retro 80s city towers + rolling foothills)
  // --------------------------------------------------------------------------
  private drawNeonSkyline(
    g: Phaser.GameObjects.Graphics,
    w: number,
    h: number,
    hy: number,
    camYaw: number,
    animTime: number,
  ): void {
    this.drawSkyGradient(g, w, hy, [
      { stop: 0.0, color: 0x06081a },
      { stop: 0.45, color: 0x14153d },
      { stop: 0.8, color: 0x2d1f66 },
      { stop: 1.0, color: 0x454699 },
    ]);
    this.drawStars(g, w, hy, camYaw, animTime, 0xdde8ff);

    // Distant foothills behind the skyline
    this.drawMountainSilhouette(g, w, hy, camYaw * 170, 12, 52, 0x15193d);

    // 80s retro skyline buildings with glowing neon window bands
    const bStep = 44;
    const shift = ((camYaw * 270) % bStep + bStep) % bStep;
    const baseIdx = Math.floor((camYaw * 270) / bStep);
    for (let i = -1; i <= Math.ceil(w / bStep) + 1; i++) {
      const idx = i + baseIdx;
      const hash = Math.abs(Math.sin(idx * 12.9898) * 43758.5453) % 1;
      if (hash < 0.22) continue; // natural valley gaps between clusters
      const bx = i * bStep - shift;
      const bw = 24 + Math.floor(hash * 18);
      const bh = 22 + Math.floor(((hash * 7.3) % 1) * 58);

      g.fillStyle(0x0d1229, 0.96);
      g.fillRect(bx, hy - bh, bw, bh + 2);
      g.lineStyle(1, idx % 2 === 0 ? 0x38f9ff : 0xff2e88, 0.55);
      g.strokeRect(bx, hy - bh, bw, bh);

      // Lit neon windows
      const winColor = idx % 3 === 0 ? 0xffd93d : idx % 2 === 0 ? 0x38f9ff : 0xff4fd8;
      g.fillStyle(winColor, 0.65);
      for (let wy = hy - bh + 6; wy < hy - 6; wy += 9) {
        g.fillRect(bx + 4, wy, bw - 8, 2.5);
      }
    }

    g.lineStyle(2, 0x38f9ff, 0.72);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(0x082a22, 1);
    g.fillGradientStyle(0x0a342a, 0x0a342a, 0x06201a, 0x06201a, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  private drawMountainSilhouette(
    g: Phaser.GameObjects.Graphics,
    w: number,
    hy: number,
    parallax: number,
    peaks: number,
    maxH: number,
    color: number,
  ): void {
    const step = (w + 180) / peaks;
    const shift = ((parallax % step) + step) % step;
    const baseIdx = Math.floor(parallax / step);

    g.fillStyle(color, 1);
    g.beginPath();
    g.moveTo(-40, hy + 2);
    for (let i = -1; i <= peaks + 1; i++) {
      const idx = i + baseIdx;
      const px = i * step - shift;
      const ridgeH =
        16 +
        Math.abs(Math.sin(idx * 1.37)) * (maxH * 0.65) +
        Math.abs(Math.cos(idx * 0.71)) * (maxH * 0.35);
      g.lineTo(px, hy - ridgeH);
    }
    g.lineTo(w + 40, hy + 2);
    g.closePath();
    g.fillPath();
  }
}
