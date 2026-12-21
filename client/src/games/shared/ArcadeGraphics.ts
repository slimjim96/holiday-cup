import Phaser from 'phaser';

const MIN_SEGMENTS = 3;
const MAX_SEGMENTS = 72;

/**
 * Phaser draws every arc with about 100 points whatever its size, so a small rounded rectangle is
 * a 400-point polygon that gets triangulated again each frame. This uses as many points as the
 * radius needs to look round, which all the circle and rounded rectangle helpers inherit.
 */
export class ArcadeGraphics extends Phaser.GameObjects.Graphics {
  public override arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    anticlockwise = false,
    overshoot = 0,
  ): this {
    const full = Math.PI * 2;
    let sweep = endAngle - startAngle;
    if (anticlockwise) {
      if (sweep < -full) sweep = -full;
      else if (sweep > 0) sweep = -full + (sweep % full);
    } else if (sweep > full) {
      sweep = full;
    } else if (sweep < 0) {
      sweep = full + (sweep % full);
    }
    sweep *= 1 + overshoot;

    const physicalRadius = Math.abs(radius) * (this.scene.cameras.main?.zoom ?? 1);
    const segments = Phaser.Math.Clamp(
      Math.ceil((Math.abs(sweep) * Math.sqrt(physicalRadius)) / 1.1),
      MIN_SEGMENTS,
      MAX_SEGMENTS,
    );
    for (let i = 0; i <= segments; i++) {
      const angle = startAngle + (sweep * i) / segments;
      this.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
    }
    return this;
  }
}
