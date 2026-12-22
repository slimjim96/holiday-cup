import { useEffect, useRef } from 'react';
import { MOTIF_WEATHER, paintMotifShape, prefersReducedMotion } from '../themes/motifs';
import { getTheme } from '../themes/themes';
import type { ThemeId } from '../types/protocol';

interface SeasonalBackdropProps {
  themeId: ThemeId;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Drifting seasonal particles behind the page, plus string lights for the Holiday theme. */
export function SeasonalBackdrop({ themeId }: SeasonalBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { motif } = getTheme(themeId).phaser;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const weather = MOTIF_WEATHER[motif];
    const calm = prefersReducedMotion();
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = performance.now();

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();

    const area = Math.min(1.4, Math.max(0.35, (width * height) / (1440 * 900)));
    const bits = Array.from({ length: Math.round(weather.count * area) }, (_, i) => {
      const near = Math.random() ** 2;
      return {
        x: Math.random(),
        y: Math.random(),
        near,
        shape: weather.shapes[i % weather.shapes.length],
        color: weather.colors[i % weather.colors.length],
        size: lerp(weather.size[0], weather.size[1], near),
        alpha: lerp(weather.alpha[0], weather.alpha[1], Math.random()),
        phase: Math.random() * Math.PI * 2,
      };
    });

    const paint = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, width, height);
      for (const b of bits) {
        b.y += weather.fall * (0.5 + b.near) * dt;
        if (b.y > 1.04) b.y = -0.04;
        if (b.y < -0.04) b.y = 1.04;
        const t = now / 1000;
        ctx.save();
        ctx.translate(b.x * width + Math.sin(t * 0.5 + b.phase) * weather.sway, b.y * height);
        ctx.rotate(b.phase + t * weather.spin * (b.phase > Math.PI ? 1 : -1));
        ctx.globalAlpha = b.alpha;
        ctx.fillStyle = ctx.strokeStyle = b.color;
        paintMotifShape(ctx, b.shape, b.size);
        ctx.restore();
      }
      if (!calm) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);

    const onResize = () => {
      fit();
      if (calm) requestAnimationFrame(paint);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
    };
  }, [motif]);

  return (
    <>
      <canvas ref={canvasRef} className="seasonal-backdrop" aria-hidden="true" />
      {motif === 'holiday_lights' && <StringLights />}
    </>
  );
}

const SWAG_WIDTH = 240;
const BULBS_PER_SWAG = 7;
const BULB_COLORS = ['#ff4757', '#ffc857', '#4fe39a', '#6bb8ff'];

function StringLights() {
  const swags = Math.ceil(Math.max(window.innerWidth, 1440) / SWAG_WIDTH) + 1;
  const wire = Array.from(
    { length: swags },
    (_, i) => `${i === 0 ? 'M0 0' : ''} Q ${(i + 0.5) * SWAG_WIDTH} 30 ${(i + 1) * SWAG_WIDTH} 0`,
  ).join('');
  return (
    <svg className="string-lights" width={swags * SWAG_WIDTH} height="36" aria-hidden="true">
      <path d={wire} fill="none" stroke="rgba(10, 24, 18, 0.9)" strokeWidth="2" />
      {Array.from({ length: swags * BULBS_PER_SWAG }, (_, i) => {
        const t = ((i % BULBS_PER_SWAG) + 0.5) / BULBS_PER_SWAG;
        const x = (Math.floor(i / BULBS_PER_SWAG) + t) * SWAG_WIDTH;
        const y = 60 * t * (1 - t);
        const color = BULB_COLORS[i % BULB_COLORS.length];
        return (
          <g key={i} className="string-bulb" style={{ color, animationDelay: `${(i % 5) * -0.7}s` }}>
            <circle cx={x} cy={y + 7} r="9" fill="currentColor" opacity="0.22" />
            <ellipse cx={x} cy={y + 7} rx="3.4" ry="5" fill="currentColor" />
            <rect x={x - 2} y={y} width="4" height="3.4" fill="#0d1a14" />
          </g>
        );
      })}
    </svg>
  );
}
