import type Phaser from 'phaser';
import type { GlowPool } from '../shared/arcadeFx';
import { blendColor } from '../shared/arcadeHud';
import { CAR_LENGTH, CAR_WIDTH, CORNER_PUSH, MAX_NORMAL_SPEED, STEER_RATE } from './racingPhysics';
import { SEG_LEN } from './roadView';

/** Where the car's rear bumper meets the road on screen, and how the view recedes from there. */
export interface CarView {
  x: number;
  y: number;
  /** Tyre to tyre, in pixels. */
  width: number;
  /** Track units from the camera to the rear bumper. */
  depth: number;
  vanishX: number;
  vanishY: number;
}

export interface CarPose {
  /** Radians, positive when the nose points right. */
  yaw: number;
  /** Body lean, positive when the right side drops. */
  roll: number;
  /** Positive when the nose drops. */
  pitch: number;
  /** Suspension travel, in car widths. */
  heave: number;
  /** Front wheel angle relative to the body. */
  wheelTurn: number;
  /** Rolling phase of the tyres; whole numbers are full tread steps. */
  tread: number;
  braking: boolean;
  boosting: boolean;
}

export const LEVEL_POSE: CarPose = {
  yaw: 0,
  roll: 0,
  pitch: 0,
  heave: 0,
  wheelTurn: 0,
  tread: 0,
  braking: false,
  boosting: false,
};

type Paint = 'body' | 'trim' | 'tyre' | 'floor' | 'glass' | 'white';
type Span = readonly [number, number];
type Vec3 = readonly [number, number, number];

/** A box that may narrow or drop toward the nose. All sizes are in car widths. */
interface Part {
  rearX: Span;
  frontX: Span;
  y: Span;
  rearZ: Span;
  frontZ: Span;
  paint: Paint;
  wheel?: 'front' | 'rear';
  /** Left out when the car is small on screen. */
  detail?: boolean;
}

/** The model is 2.2 widths long, which has to cover the length the game uses for contact. */
const UNITS_PER_WIDTH = CAR_LENGTH / 2.2;
/** Turns a road direction from `traceRoad` into the angle of a car following it. */
export const headingToYaw = (heading: number) => Math.atan((heading / SEG_LEN) * (UNITS_PER_WIDTH / CAR_WIDTH));
const PIVOT_Y = 1.0;
const DETAIL_WIDTH = 34;
const HELMET: Vec3 = [0, 0.98, 0.38];

const box = (x: Span, y: Span, z: Span, paint: Paint, extra: Partial<Part> = {}): Part => ({
  rearX: x,
  frontX: x,
  y,
  rearZ: z,
  frontZ: z,
  paint,
  ...extra,
});
const pair = (x: Span, y: Span, z: Span, paint: Paint, extra: Partial<Part> = {}): Part[] => [
  box([-x[1], -x[0]], y, z, paint, extra),
  box(x, y, z, paint, extra),
];

const FORMULA_CAR: Part[] = [
  box([-0.35, 0.35], [0.12, 1.5], [0.03, 0.1], 'floor'),
  box([-0.46, 0.46], [2.02, 2.18], [0.04, 0.09], 'body'),
  ...pair([0.43, 0.46], [1.96, 2.2], [0.04, 0.17], 'trim', { detail: true }),
  ...pair([0.34, 0.48], [1.5, 1.8], [0, 0.26], 'tyre', { wheel: 'front' }),
  box([-0.36, 0.36], [1.62, 1.68], [0.12, 0.15], 'trim', { detail: true }),
  box([-0.14, 0.14], [1.24, 2.1], [0.06, 0.27], 'body', { frontX: [-0.06, 0.06], frontZ: [0.05, 0.13] }),
  box([-0.15, 0.15], [0.88, 1.26], [0.07, 0.29], 'glass'),
  ...pair([0.13, 0.34], [0.36, 1.12], [0.06, 0.25], 'body', { frontZ: [0.06, 0.2] }),
  box([-0.07, 0.07], [0.62, 0.84], [0.28, 0.5], 'body', { frontZ: [0.28, 0.46] }),
  box([-0.13, 0.13], [0.14, 0.88], [0.06, 0.28], 'body', { frontX: [-0.16, 0.16], frontZ: [0.06, 0.36] }),
  box([-0.03, 0.03], [0.14, 0.62], [0.28, 0.285], 'white', { frontZ: [0.335, 0.34], detail: true }),
  ...pair([0.33, 0.5], [0.04, 0.38], [0, 0.31], 'tyre', { wheel: 'rear' }),
  ...pair([0.39, 0.42], [-0.04, 0.18], [0.22, 0.56], 'trim'),
  box([-0.39, 0.39], [-0.02, 0.13], [0.45, 0.5], 'white'),
  box([-0.39, 0.39], [-0.04, -0.02], [0.45, 0.53], 'body', { detail: true }),
];

const SEDAN: Part[] = [
  ...pair([0.3, 0.46], [1.4, 1.75], [0, 0.22], 'tyre', { wheel: 'front' }),
  ...pair([0.3, 0.46], [0.25, 0.6], [0, 0.22], 'tyre', { wheel: 'rear' }),
  box([-0.46, 0.46], [0, 2.1], [0.1, 0.36], 'body', { frontZ: [0.1, 0.32] }),
  box([-0.38, 0.38], [0.42, 1.32], [0.36, 0.6], 'glass'),
  box([-0.36, 0.36], [0.5, 1.24], [0.6, 0.64], 'body'),
  box([-0.48, 0.48], [-0.03, 0.03], [0.09, 0.15], 'trim', { detail: true }),
];

/** Corner order: rear then front, each bottom-left, bottom-right, top-right, top-left. */
const FACES: ReadonlyArray<{ corners: readonly [number, number, number, number]; shade: number }> = [
  { corners: [6, 7, 4, 5], shade: -0.42 },
  { corners: [7, 3, 0, 4], shade: -0.34 },
  { corners: [2, 6, 5, 1], shade: -0.34 },
  { corners: [7, 6, 2, 3], shade: 0.2 },
  { corners: [3, 2, 1, 0], shade: -0.12 },
];

/**
 * Draws a car as a small solid model, so it can turn into a bend, lean, dive under braking or spin
 * right round and always show the correct sides.
 */
export function drawCar(
  g: Phaser.GameObjects.Graphics,
  glow: GlowPool,
  kind: 'formula' | 'sedan',
  view: CarView,
  color: number,
  pose: CarPose,
  time: number,
): void {
  const { width } = view;
  const detailed = width >= DETAIL_WIDTH;
  const cos = Math.cos(pose.yaw);
  const sin = Math.sin(pose.yaw);
  const nearest = 1.5 - view.depth;

  /** Turns a point on the car to face the way the car faces: right, forward and up from its rear. */
  const orient = (x: number, y: number, z: number, sprung: boolean): Vec3 => {
    const bx = sprung ? x + z * pose.roll : x;
    const bz = sprung ? z - x * pose.roll - (y - PIVOT_Y) * pose.pitch + pose.heave : z;
    const fy = y - PIVOT_Y;
    return [bx * cos + fy * sin, PIVOT_Y - bx * sin + fy * cos, bz];
  };
  const project = ([x, y, z]: Vec3) => {
    const scale = view.depth / (view.depth + Math.max(nearest, y * UNITS_PER_WIDTH));
    return {
      x: view.vanishX + (view.x + x * width - view.vanishX) * scale,
      y: view.vanishY + (view.y - view.vanishY) * scale - z * width * scale,
      scale,
    };
  };
  type Dot = ReturnType<typeof project>;
  const quad = (a: Dot, b: Dot, c: Dot, d: Dot, fill: number, alpha = 1) => {
    g.fillStyle(fill, alpha);
    g.fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
    g.fillTriangle(a.x, a.y, c.x, c.y, d.x, d.y);
  };
  const spot = (x: number, y: number, z: number, sprung = true) => project(orient(x, y, z, sprung));

  const paints: Record<Paint, number> = {
    body: color,
    trim: 0x2a3552,
    tyre: 0x171c2b,
    floor: 0x0d1322,
    glass: 0x16264e,
    white: 0xf1f5fb,
  };

  quad(
    spot(-0.58, 2.24, 0, false),
    spot(0.58, 2.24, 0, false),
    spot(0.58, -0.1, 0, false),
    spot(-0.58, -0.1, 0, false),
    0x040712,
    0.45,
  );

  const drawPart = (part: Part) => {
    const sprung = !part.wheel;
    const midX = (part.rearX[0] + part.rearX[1]) / 2;
    const midY = (part.y[0] + part.y[1]) / 2;
    const turn = part.wheel === 'front' ? pose.wheelTurn : 0;
    const corner = (x: number, y: number, z: number) => {
      if (!turn) return spot(x, y, z, sprung);
      const [dx, dy] = [x - midX, y - midY];
      return spot(midX + dx * Math.cos(turn) + dy * Math.sin(turn), midY - dx * Math.sin(turn) + dy * Math.cos(turn), z, sprung);
    };
    const [y0, y1] = part.y;
    const c = [
      corner(part.rearX[0], y0, part.rearZ[0]),
      corner(part.rearX[1], y0, part.rearZ[0]),
      corner(part.rearX[1], y0, part.rearZ[1]),
      corner(part.rearX[0], y0, part.rearZ[1]),
      corner(part.frontX[0], y1, part.frontZ[0]),
      corner(part.frontX[1], y1, part.frontZ[0]),
      corner(part.frontX[1], y1, part.frontZ[1]),
      corner(part.frontX[0], y1, part.frontZ[1]),
    ];
    const base = paints[part.paint];
    for (const { corners, shade } of FACES) {
      const [p, q, r, s] = corners.map((i) => c[i]);
      const facing = (r.x - p.x) * (s.y - q.y) - (r.y - p.y) * (s.x - q.x);
      if (facing <= 0) continue;
      quad(p, q, r, s, blendColor(base, shade > 0 ? 0xffffff : 0x000000, Math.abs(shade)));
    }
    if (!part.wheel || !detailed || cos < 0.3) return;
    // Tread rolling up the back of the tyre
    const [z0, z1] = part.rearZ;
    for (let i = 0; i < 3; i++) {
      const t = (((pose.tread + i / 3) % 1) + 1) % 1;
      const z = z0 + (z1 - z0) * t;
      const h = (z1 - z0) * 0.09 * Math.sin(Math.PI * t);
      const [l, r] = [part.rearX[0] + 0.015, part.rearX[1] - 0.015];
      quad(corner(l, y0, z + h), corner(r, y0, z + h), corner(r, y0, z - h), corner(l, y0, z - h), 0x39435e, 0.9);
    }
  };

  // Farthest first, with the floor under everything
  const queue = (kind === 'formula' ? FORMULA_CAR : SEDAN)
    .filter((part) => detailed || !part.detail)
    .map((part) => {
      const midY = (part.y[0] + part.y[1]) / 2;
      const midZ = (part.rearZ[0] + part.rearZ[1]) / 2;
      const at = orient((part.rearX[0] + part.rearX[1]) / 2, midY, midZ, false);
      return { far: part.paint === 'floor' ? 99 : at[1] - midZ * 0.6, draw: () => drawPart(part) };
    });
  if (kind === 'formula') {
    const at = orient(...HELMET, false);
    queue.push({
      far: at[1] - HELMET[2] * 0.6,
      draw: () => {
        const head = spot(...HELMET);
        const r = Math.max(1.2, width * 0.085 * head.scale);
        g.fillStyle(0xffd93d, 1);
        g.fillCircle(head.x, head.y, r);
        if (!detailed) return;
        g.fillStyle(0xffffff, 0.7);
        g.fillCircle(head.x - r * 0.35, head.y - r * 0.35, r * 0.3);
        g.fillStyle(0x060b18, 1);
        g.fillRect(head.x - r * 0.8 + sin * r, head.y - r * 0.2, r * 1.6, r * 0.5);
      },
    });
  }
  queue.sort((a, b) => b.far - a.far);
  for (const item of queue) item.draw();

  if (cos < 0.2) return;
  const lamps = kind === 'formula' ? { x: [0.15, 0.31], z: [0.12, 0.2], y: 0.34 } : { x: [0.26, 0.42], z: [0.2, 0.28], y: -0.01 };
  for (const side of [-1, 1]) {
    const [a, b] = side < 0 ? [-lamps.x[1], -lamps.x[0]] : lamps.x;
    const corners = [spot(a, lamps.y, lamps.z[1]), spot(b, lamps.y, lamps.z[1]), spot(b, lamps.y, lamps.z[0]), spot(a, lamps.y, lamps.z[0])] as const;
    quad(...corners, pose.braking ? 0xff5a78 : 0xff2e55, pose.braking ? 1 : 0.85);
    const mid = spot((a + b) / 2, lamps.y, (lamps.z[0] + lamps.z[1]) / 2);
    glow.add(mid.x, mid.y, width * (pose.braking ? 0.4 : 0.22), 0xff2e55, pose.braking ? 0.85 : 0.45);
  }
  if (!pose.boosting) return;
  const flame = 0.3 + Math.sin(time * 45) * 0.08;
  for (const x of [-0.07, 0.07]) {
    const l = spot(x - 0.045, 0.1, 0.17);
    const r = spot(x + 0.045, 0.1, 0.17);
    const tip = spot(x, 0.1 - flame, 0.13);
    g.fillStyle(0x38f9ff, 0.95);
    g.fillTriangle(l.x, l.y, r.x, r.y, tip.x, tip.y + width * flame * 0.5);
    g.fillStyle(0xff2e88, 0.9);
    g.fillTriangle((l.x * 3 + r.x) / 4, l.y, (l.x + r.x * 3) / 4, r.y, tip.x, tip.y + width * flame * 0.26);
  }
  const tail = spot(0, 0, 0.12);
  glow.add(tail.x, tail.y, width * 0.6, 0x38f9ff, 0.7, 0.7);
}

export interface CarFrame {
  speed: number;
  laneX: number;
  /** Curve of the road under the car. */
  curve: number;
  /** Steering input, or null to work it out from how the car moves across the road. */
  steer: number | null;
  braking: boolean;
  boosting: boolean;
  spinning: boolean;
  sliding: boolean;
  offRoad: boolean;
}

const SPIN_SECONDS = 0.95;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Turns what a car is doing into how it sits on the road, eased so nothing snaps. */
export class CarAnimator {
  public readonly pose: CarPose = { ...LEVEL_POSE };
  private time = Math.random() * 10;
  private lastSpeed: number | null = null;
  private lastLane = 0;
  private steer = 0;
  private slide = 0;
  private turnIn = 0;
  private spinAge = SPIN_SECONDS;
  private spinSide = 1;
  private wasSpinning = false;

  public update(car: CarFrame, dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    const { pose } = this;
    const ratio = car.speed / MAX_NORMAL_SPEED;
    const accel = this.lastSpeed === null ? 0 : (car.speed - this.lastSpeed) / dt;
    const drift = this.lastSpeed === null ? 0 : (car.laneX - this.lastLane) / dt;
    this.lastSpeed = car.speed;
    this.lastLane = car.laneX;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

    const steer = car.steer ?? clamp((drift + car.curve * ratio * ratio * CORNER_PUSH) / STEER_RATE, -1, 1);
    this.steer = ease(this.steer, steer, car.steer === null ? 7 : 16);
    this.slide = ease(this.slide, car.sliding ? 1 : 0, 6);
    this.turnIn = ease(this.turnIn, this.steer * Math.min(1, ratio * 4) * (0.13 + 0.17 * this.slide), 11);

    if (car.spinning && !this.wasSpinning) {
      this.spinAge = 0;
      this.spinSide = this.steer < 0 ? -1 : 1;
    }
    this.wasSpinning = car.spinning;
    this.spinAge = Math.min(SPIN_SECONDS, this.spinAge + dt);
    const spin = 1 - (1 - this.spinAge / SPIN_SECONDS) ** 2;
    pose.yaw = this.turnIn + (spin < 1 ? this.spinSide * spin * Math.PI * 2 : 0);

    pose.wheelTurn = this.steer * 0.4;
    pose.roll = ease(pose.roll, -this.steer * Math.min(1.2, ratio) * 0.075, 8);
    pose.pitch = ease(pose.pitch, (-clamp(accel, -240, 240) / 240) * 0.05, 9);
    const buzz = (Math.sin(this.time * 19) + Math.sin(this.time * 31)) * 0.0022 * Math.min(1, ratio);
    const ruts = car.offRoad ? Math.sin(this.time * 44) * 0.018 * Math.min(1, ratio * 3) : 0;
    pose.heave = buzz + ruts;
    pose.tread = (pose.tread + car.speed * dt * 0.022) % 1;
    pose.braking = car.braking;
    pose.boosting = car.boosting;
  }
}
