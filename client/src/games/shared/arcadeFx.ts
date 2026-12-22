import Phaser from 'phaser';
import {
  MOTIF_WEATHER,
  paintMotifShape,
  prefersReducedMotion,
  type MotifShape,
} from '../../themes/motifs';
import type { SeasonalMotif } from '../../themes/themes';
import { hexToNum } from './arcadeHud';

const GLOW = 'fx-glow';
const BEAM = 'fx-beam';
const GLOW_RADIUS = 64;
const SHAPE_RADIUS = 24;
const SHAPES: MotifShape[] = ['dot', 'flake', 'shamrock', 'leaf', 'bat', 'paper'];

function ensureFxTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists(GLOW)) return;
  const paint = (key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) => {
    const tex = scene.textures.createCanvas(key, w, h);
    if (!tex) return;
    draw(tex.getContext());
    tex.refresh();
  };
  // Squared falloff: a bright core with a long soft tail, like light in haze
  const stops = Array.from({ length: 9 }, (_, i) => [i / 8, Math.pow(1 - i / 8, 2.2)] as const);
  paint(GLOW, GLOW_RADIUS * 2, GLOW_RADIUS * 2, (ctx) => {
    const fill = ctx.createRadialGradient(GLOW_RADIUS, GLOW_RADIUS, 0, GLOW_RADIUS, GLOW_RADIUS, GLOW_RADIUS);
    for (const [at, a] of stops) fill.addColorStop(at, `rgba(255,255,255,${a})`);
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, GLOW_RADIUS * 2, GLOW_RADIUS * 2);
  });
  paint(BEAM, 8, 64, (ctx) => {
    const fill = ctx.createLinearGradient(0, 0, 0, 64);
    for (const [at, a] of stops) {
      fill.addColorStop(0.5 + at / 2, `rgba(255,255,255,${a})`);
      fill.addColorStop(0.5 - at / 2, `rgba(255,255,255,${a})`);
    }
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 8, 64);
  });
  for (const shape of SHAPES) {
    paint(`fx-${shape}`, SHAPE_RADIUS * 2 + 4, SHAPE_RADIUS * 2 + 4, (ctx) => {
      ctx.translate(SHAPE_RADIUS + 2, SHAPE_RADIUS + 2);
      ctx.fillStyle = ctx.strokeStyle = '#ffffff';
      paintMotifShape(ctx, shape, SHAPE_RADIUS);
    });
  }
}

/**
 * Soft additive light, redrawn every frame like the Graphics layers: call `begin`, place glows,
 * then `end`. Sprites are pooled and share a texture, so dozens cost a single draw call.
 */
export class GlowPool {
  public enabled = true;
  /** Scales every glow placed from here on, for things fading in or out. */
  public strength = 1;
  private readonly layer: Phaser.GameObjects.Layer;
  private readonly sprites: Phaser.GameObjects.Image[] = [];
  private used = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    ensureFxTextures(scene);
    this.layer = scene.add.layer().setDepth(depth);
  }

  public begin(): void {
    this.used = 0;
    this.strength = 1;
  }

  /** `squash` flattens the glow vertically (light pools on the ground) or stretches it above 1. */
  public add(x: number, y: number, radius: number, color: number, alpha: number, squash = 1): void {
    if (!this.enabled || alpha <= 0.004 || radius < 1) return;
    const scale = radius / GLOW_RADIUS;
    this.next(GLOW).setPosition(x, y).setRotation(0).setScale(scale, scale * squash).setTint(color).setAlpha(alpha * this.strength);
  }

  /** A soft-edged line of light, for neon tubes and reflections. */
  public beam(x0: number, y0: number, x1: number, y1: number, width: number, color: number, alpha: number): void {
    const length = Math.hypot(x1 - x0, y1 - y0);
    if (!this.enabled || alpha <= 0.004 || length < 1) return;
    this.next(BEAM)
      .setPosition((x0 + x1) / 2, (y0 + y1) / 2)
      .setRotation(Math.atan2(y1 - y0, x1 - x0))
      .setScale(length / 8, width / 64)
      .setTint(color)
      .setAlpha(alpha * this.strength);
  }

  public end(): void {
    for (let i = this.used; i < this.sprites.length; i++) this.sprites[i].setVisible(false);
  }

  private next(texture: string): Phaser.GameObjects.Image {
    let img = this.sprites[this.used];
    if (!img) {
      img = this.scene.make.image({ key: texture }, false).setBlendMode(Phaser.BlendModes.ADD);
      this.layer.add(img);
      this.sprites.push(img);
    }
    this.used += 1;
    return img.setTexture(texture).setVisible(true);
  }
}

interface ConfettiBit {
  img: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  spin: number;
  flutter: number;
  age: number;
  life: number;
}

/** Paper confetti for the big moments. Skipped entirely when the player prefers reduced motion. */
export class ConfettiCannon {
  private readonly layer: Phaser.GameObjects.Layer;
  private readonly bits: ConfettiBit[] = [];
  private readonly spare: Phaser.GameObjects.Image[] = [];
  private readonly calm = prefersReducedMotion();

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    ensureFxTextures(scene);
    this.layer = scene.add.layer().setDepth(depth);
  }

  /** Fires `count` pieces from a point; `angle` is the aim in radians (-PI/2 is straight up). */
  public fire(x: number, y: number, count: number, colors: number[], angle = -Math.PI / 2, power = 640): void {
    if (this.calm) return;
    for (let i = 0; i < count && this.bits.length < 260; i++) {
      const img = this.spare.pop() ?? this.scene.make.image({ key: 'fx-paper' }, false);
      if (!img.displayList) this.layer.add(img);
      const dir = angle + (Math.random() - 0.5) * 1.1;
      const speed = power * (0.35 + Math.random() * 0.75);
      img
        .setPosition(x, y)
        .setTint(colors[i % colors.length])
        .setRotation(Math.random() * Math.PI)
        .setAlpha(1)
        .setVisible(true);
      this.bits.push({
        img,
        vx: Math.cos(dir) * speed,
        vy: Math.sin(dir) * speed,
        spin: (Math.random() - 0.5) * 7,
        flutter: 6 + Math.random() * 9,
        age: 0,
        life: 2 + Math.random() * 1.4,
      });
    }
  }

  /** Two cannons from the bottom corners, aimed at the middle of the view. */
  public celebrate(w: number, h: number, colors: number[], count = 120): void {
    this.fire(w * 0.06, h * 0.96, count / 2, colors, -Math.PI * 0.36, h * 1.35);
    this.fire(w * 0.94, h * 0.96, count / 2, colors, -Math.PI * 0.64, h * 1.35);
  }

  public update(dt: number): void {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i];
      b.age += dt;
      if (b.age >= b.life) {
        b.img.setVisible(false);
        this.spare.push(b.img);
        this.bits.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-dt * 1.9);
      b.vx = b.vx * drag + Math.sin(b.age * b.flutter * 0.6) * 60 * dt;
      b.vy = b.vy * drag + 520 * dt;
      b.img.x += b.vx * dt;
      b.img.y += b.vy * dt;
      b.img.rotation += b.spin * dt;
      b.img.setScale(0.3 * Math.cos(b.age * b.flutter), 0.26);
      b.img.setAlpha(Math.min(1, (b.life - b.age) * 2));
    }
  }
}

interface RoadFlake {
  img: Phaser.GameObjects.Image;
  x: number;
  y: number;
  z: number;
  size: number;
  alpha: number;
}

/** Seasonal weather that rushes past the camera as the car picks up speed. */
export class RoadWeather {
  public enabled = !prefersReducedMotion();
  private readonly layer: Phaser.GameObjects.Layer;
  private flakes: RoadFlake[] = [];
  private motif: SeasonalMotif | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    ensureFxTextures(scene);
    this.layer = scene.add.layer().setDepth(depth);
  }

  public update(dt: number, motif: SeasonalMotif, speedRatio: number, drift: number, w: number, horizonY: number): void {
    this.layer.setVisible(this.enabled);
    if (!this.enabled) return;
    if (motif !== this.motif) this.rebuild(motif);
    const weather = MOTIF_WEATHER[motif];
    for (const f of this.flakes) {
      f.z -= (0.1 + speedRatio * 1.05) * dt;
      f.y += weather.fall * 2.2 * dt;
      f.x -= drift * dt * 0.5;
      if (f.z <= 0.1 || f.y > 1 || f.y < -1 || Math.abs(f.x) > 1.3) {
        f.z = 0.55 + Math.random() * 0.45;
        f.x = (Math.random() - 0.5) * 2.4;
        f.y = -1 + Math.random() * 1.5;
      }
      const near = 0.1 / f.z;
      f.img
        .setPosition(w / 2 + f.x * w * 2.6 * near, horizonY + f.y * horizonY * 4.2 * near)
        .setScale((f.size * (0.4 + 3.4 * near)) / SHAPE_RADIUS)
        .setAlpha(f.alpha * Math.min(1, (1 - f.z) * 3, (f.z - 0.1) * 14));
      f.img.rotation += weather.spin * dt;
    }
  }

  private rebuild(motif: SeasonalMotif): void {
    this.motif = motif;
    this.flakes.forEach((f) => f.img.destroy());
    const weather = MOTIF_WEATHER[motif];
    this.flakes = Array.from({ length: Math.round(weather.count * 1.3) }, (_, i) => {
      const img = this.scene.make
        .image({ key: `fx-${weather.shapes[i % weather.shapes.length]}` }, false)
        .setTint(hexToNum(weather.colors[i % weather.colors.length]))
        .setRotation(Math.random() * Math.PI * 2);
      this.layer.add(img);
      return {
        img,
        x: (Math.random() - 0.5) * 2.4,
        y: -1 + Math.random() * 1.6,
        z: 0.1 + Math.random() * 0.9,
        size: Phaser.Math.Linear(weather.size[0], weather.size[1], Math.random() * Math.random()),
        alpha: Phaser.Math.Linear(weather.alpha[0], weather.alpha[1], Math.random()) + 0.15,
      };
    });
  }
}
