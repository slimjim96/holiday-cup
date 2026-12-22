import type { RacingTrack, TrackObjectDef } from '../../types/protocol';

// Shared with server/src/games/racing.rs, where the CPU rivals obey the same limits.
export const MAX_NORMAL_SPEED = 174; // MPH display & units/sec scaling
export const MAX_TURBO_SPEED = 236;
export const SPEED_TO_UNITS = 0.62; // 174 MPH -> ~108 track units/sec (~45s for 2 laps)
export const STEER_RATE = 1.5;
export const CORNER_PUSH = 3.2;
const CURVE_BLEND = 22;
const TRAFFIC_SPEED_UNITS = 38;

const MAX_DRAFT_SPEED = 194;
/** The verge must cost more than braking does, or running wide becomes the fast way round. */
const OFF_ROAD_SPEED = 60;
const OFF_ROAD_GRIP = 0.6;
const BRAKING = 240;
export const CAR_LENGTH = 5;
export const CAR_WIDTH = 0.24;

export interface CarMotion {
  progress: number;
  laneX: number;
  speed: number;
  /** Smoothed steering, -1 (left) to 1 (right). */
  steer: number;
  boostTimer: number;
  spinTimer: number;
  /** Slipstream strength, 0 to 1. */
  draft: number;
}

export interface CarInput {
  steer: number;
  gas: boolean;
  brake: boolean;
}

export interface OtherCar {
  progress: number;
  laneX: number;
  speed: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (t: number) => t * t * (3 - 2 * t);

/** Track curvature and gradient at a point, eased across segment joins so bends build up. */
export function sampleTrack(track: RacingTrack, worldZ: number): { curve: number; hill: number } {
  const z = ((worldZ % track.lap_length) + track.lap_length) % track.lap_length;
  const segs = track.segments;
  let i = segs.findIndex((s) => z < s.end_z);
  if (i < 0) i = segs.length - 1;
  const here = segs[i];
  const into = z - here.start_z;
  const left = here.end_z - z;
  let from = here;
  let to = here;
  let t = 0;
  if (into < CURVE_BLEND) {
    from = segs[(i + segs.length - 1) % segs.length];
    t = ease(0.5 + (0.5 * into) / CURVE_BLEND);
  } else if (left < CURVE_BLEND) {
    to = segs[(i + 1) % segs.length];
    t = ease(0.5 - (0.5 * left) / CURVE_BLEND);
  }
  return {
    curve: from.curve + (to.curve - from.curve) * t,
    hill: from.hill + (to.hill - from.hill) * t,
  };
}

/** Fastest speed at which full steering lock still holds the lane. */
export function cornerSpeed(curve: number): number {
  return MAX_NORMAL_SPEED * Math.sqrt(STEER_RATE / (CORNER_PUSH * Math.max(0.05, Math.abs(curve))));
}

export function objectLapZ(obj: TrackObjectDef, lapLength: number, raceSeconds: number): number {
  return obj.kind === 'traffic_car' ? (obj.z + raceSeconds * TRAFFIC_SPEED_UNITS) % lapLength : obj.z;
}

/** Advances the car in place and reports how it is holding the road. */
export function stepCar(
  car: CarMotion,
  input: CarInput,
  track: RacingTrack,
  dt: number,
  spinPhase = 0,
): { sliding: boolean; offRoad: boolean } {
  car.spinTimer = Math.max(0, car.spinTimer - dt);
  const offRoad = Math.abs(car.laneX) > 1.03;
  // Braking drops out of turbo, which saves a boost that runs into a corner; so does the verge
  car.boostTimer = input.brake || offRoad ? 0 : Math.max(0, car.boostTimer - dt);

  const drafting = car.draft > 0.35 && !offRoad;
  const topSpeed = offRoad ? OFF_ROAD_SPEED : drafting ? MAX_DRAFT_SPEED : MAX_NORMAL_SPEED;

  if (input.brake) {
    car.speed = Math.max(0, car.speed - BRAKING * dt);
  } else if (car.boostTimer > 0) {
    car.speed = Math.min(MAX_TURBO_SPEED, car.speed + 190 * dt);
  } else if (input.gas && car.speed <= topSpeed) {
    const pull = (offRoad ? 60 : car.speed < 90 ? 115 : 72) + (drafting ? 34 : 0);
    car.speed = Math.min(topSpeed, car.speed + pull * dt);
  } else {
    // Coasting, or bleeding off speed carried over from a turbo or slipstream
    car.speed = Math.max(0, car.speed - (car.speed > topSpeed ? 52 : 36) * dt);
  }
  if (offRoad && car.speed > OFF_ROAD_SPEED) {
    const scrape = Math.abs(car.laneX) > 1.28 ? 120 : 0;
    car.speed = Math.max(OFF_ROAD_SPEED, car.speed - (210 + scrape) * dt);
  }

  car.steer += (input.steer - car.steer) * Math.min(1, dt * 12);
  const ratio = car.speed / MAX_NORMAL_SPEED;
  const grip = car.spinTimer > 0 ? 0.35 : STEER_RATE * clamp(ratio * 1.4, 0.1, 1) * (offRoad ? OFF_ROAD_GRIP : 1);
  const { curve } = sampleTrack(track, car.progress);
  const push = -curve * ratio * ratio * CORNER_PUSH;
  const wobble = car.spinTimer > 0 ? Math.sin(spinPhase * 28) * 1.45 : 0;
  car.laneX = clamp(car.laneX + (car.steer * grip + push + wobble) * dt, -1.32, 1.32);

  car.progress = Math.min(
    track.lap_length * track.total_laps,
    car.progress + car.speed * SPEED_TO_UNITS * dt,
  );
  return { sliding: car.speed > cornerSpeed(curve) * 0.97 && Math.abs(car.steer) > 0.6, offRoad };
}

/** Builds up while tucked in behind another car and fades quickly once you pull out. */
export function updateDraft(car: CarMotion, others: Iterable<OtherCar>, dt: number): void {
  let tucked = false;
  for (const other of others) {
    const gap = other.progress - car.progress;
    if (gap > CAR_LENGTH && gap < 46 && Math.abs(other.laneX - car.laneX) < 0.2 && other.speed > 90) {
      tucked = true;
    }
  }
  car.draft = clamp(car.draft + (tucked ? dt / 0.7 : -dt / 0.9), 0, 1);
}

export type Contact = 'rear' | 'shunted' | 'side';

/** Resolves contact between our car and another. Each client moves only its own car. */
export function bumpCar(car: CarMotion, other: OtherCar, dt: number): Contact | null {
  const gap = other.progress - car.progress;
  const dx = other.laneX - car.laneX;
  if (Math.abs(gap) >= CAR_LENGTH || Math.abs(dx) >= CAR_WIDTH) return null;

  const away = dx === 0 ? 1 : -Math.sign(dx);
  if (Math.abs(dx) < CAR_WIDTH * 0.62 && Math.abs(gap) > CAR_LENGTH * 0.35) {
    if (gap > 0) {
      if (car.speed <= other.speed) return null;
      car.speed = Math.max(0, other.speed - 9);
      car.progress = Math.min(car.progress, other.progress - CAR_LENGTH);
      car.boostTimer = 0;
      return 'rear';
    }
    if (other.speed <= car.speed) return null;
    car.speed += Math.min(18, (other.speed - car.speed) * 0.5);
    return 'shunted';
  }
  car.laneX = clamp(car.laneX + away * (CAR_WIDTH - Math.abs(dx)) * Math.min(0.6, dt * 12), -1.32, 1.32);
  car.speed *= 1 - 0.25 * dt;
  return 'side';
}
