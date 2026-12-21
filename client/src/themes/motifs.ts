import type { SeasonalMotif } from './themes';

export type MotifShape = 'dot' | 'flake' | 'shamrock' | 'leaf' | 'bat' | 'paper';

export interface MotifWeather {
  shapes: MotifShape[];
  colors: string[];
  /** Vertical drift as a share of screen height per second; negative values rise. */
  fall: number;
  sway: number;
  spin: number;
  /** Typical particle radius in CSS pixels. */
  size: [number, number];
  alpha: [number, number];
  /** Roughly how many particles fill a 1440x900 page. */
  count: number;
}

/** What drifts through the air in each seasonal theme, on the page and out on the race track. */
export const MOTIF_WEATHER: Record<SeasonalMotif, MotifWeather> = {
  arcade: {
    shapes: ['dot'], colors: ['#36e8ff', '#ff4fd8', '#ffc940'],
    fall: -0.018, sway: 12, spin: 0, size: [1.2, 3], alpha: [0.2, 0.55], count: 36,
  },
  snowflakes: {
    shapes: ['dot', 'dot', 'flake'], colors: ['#ffffff', '#d9f4ff'],
    fall: 0.045, sway: 26, spin: 0.4, size: [1.6, 6], alpha: [0.25, 0.75], count: 70,
  },
  shamrock: {
    shapes: ['shamrock', 'dot'], colors: ['#36eb8c', '#1fae66', '#ffd23f'],
    fall: 0.028, sway: 30, spin: 0.7, size: [3, 8], alpha: [0.18, 0.5], count: 34,
  },
  palm: {
    shapes: ['dot'], colors: ['#ffb36b', '#ff6b6b', '#2de8e2'],
    fall: -0.014, sway: 22, spin: 0, size: [2, 7], alpha: [0.1, 0.32], count: 34,
  },
  maple: {
    shapes: ['leaf'], colors: ['#ffa33c', '#e84855', '#c9702a'],
    fall: 0.05, sway: 46, spin: 1.2, size: [5, 10], alpha: [0.3, 0.7], count: 30,
  },
  spooky: {
    shapes: ['dot', 'dot', 'dot', 'bat'], colors: ['#ff7a29', '#ffb347', '#b86bff'],
    fall: -0.026, sway: 30, spin: 0.15, size: [1.6, 8], alpha: [0.25, 0.65], count: 38,
  },
  holiday_lights: {
    shapes: ['dot', 'dot', 'dot', 'flake'], colors: ['#ffffff', '#fff1da', '#ffdfe2'],
    fall: 0.042, sway: 24, spin: 0.35, size: [1.6, 6], alpha: [0.25, 0.8], count: 76,
  },
  confetti: {
    shapes: ['paper'], colors: ['#ffd166', '#23e5b3', '#ff6b8b', '#6bb8ff'],
    fall: 0.05, sway: 34, spin: 2.4, size: [3, 5.5], alpha: [0.35, 0.8], count: 40,
  },
};

/** Draws one shape centred on the origin, filling roughly a circle of radius `r`. */
export function paintMotifShape(ctx: CanvasRenderingContext2D, shape: MotifShape, r: number): void {
  ctx.beginPath();
  switch (shape) {
    case 'dot':
      ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
      ctx.fill();
      return;
    case 'flake':
      ctx.lineWidth = r * 0.16;
      ctx.lineCap = 'round';
      for (let arm = 0; arm < 6; arm++) {
        const a = (arm / 6) * Math.PI * 2;
        const [cx, sy] = [Math.cos(a), Math.sin(a)];
        ctx.moveTo(0, 0);
        ctx.lineTo(cx * r, sy * r);
        for (const side of [-1, 1]) {
          const b = a + side * 0.8;
          ctx.moveTo(cx * r * 0.55, sy * r * 0.55);
          ctx.lineTo(cx * r * 0.55 + Math.cos(b) * r * 0.32, sy * r * 0.55 + Math.sin(b) * r * 0.32);
        }
      }
      ctx.stroke();
      return;
    case 'shamrock':
      for (const a of [-Math.PI / 2, Math.PI / 6, (Math.PI * 5) / 6]) {
        ctx.moveTo(0, 0);
        ctx.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.42, 0, Math.PI * 2);
      }
      ctx.rect(-r * 0.07, 0, r * 0.14, r * 0.95);
      ctx.fill();
      return;
    case 'leaf':
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.24, -r * 0.45);
      ctx.lineTo(r * 0.72, -r * 0.55);
      ctx.lineTo(r * 0.52, -r * 0.08);
      ctx.lineTo(r * 0.92, r * 0.16);
      ctx.lineTo(r * 0.3, r * 0.42);
      ctx.lineTo(r * 0.07, r * 0.45);
      ctx.lineTo(r * 0.07, r);
      ctx.lineTo(-r * 0.07, r);
      ctx.lineTo(-r * 0.07, r * 0.45);
      ctx.lineTo(-r * 0.3, r * 0.42);
      ctx.lineTo(-r * 0.92, r * 0.16);
      ctx.lineTo(-r * 0.52, -r * 0.08);
      ctx.lineTo(-r * 0.72, -r * 0.55);
      ctx.lineTo(-r * 0.24, -r * 0.45);
      ctx.closePath();
      ctx.fill();
      return;
    case 'bat':
      ctx.moveTo(0, r * 0.3);
      ctx.quadraticCurveTo(-r * 0.3, -r * 0.05, -r * 0.5, r * 0.22);
      ctx.quadraticCurveTo(-r * 0.7, -r * 0.08, -r, r * 0.1);
      ctx.quadraticCurveTo(-r * 0.72, -r * 0.5, -r * 0.2, -r * 0.22);
      ctx.lineTo(-r * 0.12, -r * 0.42);
      ctx.lineTo(0, -r * 0.26);
      ctx.lineTo(r * 0.12, -r * 0.42);
      ctx.lineTo(r * 0.2, -r * 0.22);
      ctx.quadraticCurveTo(r * 0.72, -r * 0.5, r, r * 0.1);
      ctx.quadraticCurveTo(r * 0.7, -r * 0.08, r * 0.5, r * 0.22);
      ctx.quadraticCurveTo(r * 0.3, -r * 0.05, 0, r * 0.3);
      ctx.fill();
      return;
    case 'paper':
      ctx.rect(-r * 0.55, -r * 0.9, r * 1.1, r * 1.8);
      ctx.fill();
  }
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
