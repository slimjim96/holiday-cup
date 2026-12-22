/**
 * How the ball travels to the pins. Mirrors the lane half of `simulate_roll` in
 * server/src/games/bowling.rs so the aim line shows the path the ball will really take.
 */
export const LANE_X_FEET = 1.48;
const LANE_HALF_W = 1.75;
const BALL_RADIUS = 0.35;
const STEP = 0.012;

export interface LanePoint {
  x: number;
  y: number;
}

export function ballPath(laneX: number, power: number, spin: number, bumpers: boolean, endY: number): LanePoint[] {
  let x = laneX * LANE_X_FEET;
  let y = 0;
  let vx = spin * 0.22;
  let vy = 20.5 + power * 13.5;
  let hookLeft = 1;
  const rail = LANE_HALF_W - BALL_RADIUS;
  const points: LanePoint[] = [{ x, y }];
  while (y < endY) {
    const grip = Math.min(28, Math.max(16, 36 - vy * 0.45)) / 22;
    const hook = y < 30 ? spin * 0.35 * grip : spin * 3.1 * grip;
    vx += hook * hookLeft * STEP;
    vy = Math.max(12, vy - 0.55 * STEP);
    x += vx * STEP;
    y += vy * STEP;
    if (bumpers && Math.abs(x) > rail && x * vx > 0) {
      x = rail * Math.sign(x);
      vx *= -0.8;
      hookLeft *= 0.25;
    } else if (Math.abs(x) > LANE_HALF_W) {
      break; // into the gutter
    }
    points.push({ x, y });
  }
  return points;
}
