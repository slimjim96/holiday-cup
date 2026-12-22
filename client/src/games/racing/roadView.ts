import type { RacingTrack } from '../../types/protocol';
import { sampleTrack } from './racingPhysics';

export const SEG_LEN = 4;
const DRAW_SEGS = 92;
/** The camera trails the car, so things reach the bumper on screen exactly when they hit it. */
export const CHASE_GAP = 12;
/** How hard a bend or gradient of 1 swings the view: half-roads, and camera heights, per segment². */
const BEND = 0.00988;
const CLIMB = 0.00153;
const NEAREST = 0.6;

export interface RoadPoint {
  segIndex: number;
  worldZ: number;
  /** Distance in front of the camera. */
  relZ: number;
  /** Sideways offset of the centre line from the car's heading, in half-road widths. */
  x: number;
  /** Height above the road under the car, in camera heights. */
  y: number;
  /** Direction of the road relative to the car's, in half-road widths per segment. */
  heading: number;
}

/**
 * The road as seen from a car, nearest point first. Bends and gradients belong to fixed stretches
 * of track and are integrated outward from the car's exact position, so the picture changes
 * continuously as the car moves instead of snapping each time it crosses into a new segment.
 */
export function traceRoad(track: RacingTrack, carProgress: number): RoadPoint[] {
  const base = Math.floor(carProgress / SEG_LEN);
  const into = carProgress / SEG_LEN - base;
  const camera = carProgress - CHASE_GAP;
  const pull = (seg: number) => {
    const { curve, hill } = sampleTrack(track, (seg + 0.5) * SEG_LEN);
    return { bend: curve * BEND, climb: hill * CLIMB };
  };
  const point = (segIndex: number, x: number, y: number, heading: number): RoadPoint => {
    const worldZ = segIndex * SEG_LEN;
    return { segIndex, worldZ, relZ: worldZ - camera, x, y, heading };
  };

  const here = pull(base);
  const points: RoadPoint[] = [];

  // Back from the car to just in front of the camera
  let heading = -here.bend * into;
  let slope = -here.climb * into;
  let x = (here.bend * into * into) / 2;
  let y = (here.climb * into * into) / 2;
  for (let seg = base; seg * SEG_LEN - camera > NEAREST; seg--) {
    points.unshift(point(seg, x, y, heading));
    const before = pull(seg - 1);
    x += before.bend / 2 - heading;
    y += before.climb / 2 - slope;
    heading -= before.bend;
    slope -= before.climb;
  }

  // On from the car to the horizon
  const ahead = 1 - into;
  heading = here.bend * ahead;
  slope = here.climb * ahead;
  x = (here.bend * ahead * ahead) / 2;
  y = (here.climb * ahead * ahead) / 2;
  for (let seg = base + 1; points.length < DRAW_SEGS; seg++) {
    points.push(point(seg, x, y, heading));
    const next = pull(seg);
    x += heading + next.bend / 2;
    y += slope + next.climb / 2;
    heading += next.bend;
    slope += next.climb;
  }
  return points;
}
