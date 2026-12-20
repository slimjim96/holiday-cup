import Phaser from 'phaser';
import { sound } from '../../services/sound';
import type {
  RacingStateSnapshot,
  RacingTrack,
  ThemeId,
  TrackObjectDef,
} from '../../types/protocol';

export interface RacingTelemetryPayload {
  progress: number;
  lane_x: number;
  speed: number;
  boosting: boolean;
  spinning: boolean;
}

export interface RacingSceneCallbacks {
  onTelemetry: (payload: RacingTelemetryPayload) => void;
}

interface ProjectedSegment {
  z: number;
  screenX: number;
  screenY: number;
  roadW: number;
  scale: number;
  clipY: number;
  segIndex: number;
  worldLapZ: number;
  hill: number;
}

interface InterpolatedRival {
  progress: number;
  laneX: number;
  speed: number;
  boosting: boolean;
  spinning: boolean;
  targetProgress: number;
  targetLaneX: number;
  targetSpeed: number;
}

const SEG_LEN = 4.0;
const DRAW_SEGS = 92;
const MAX_NORMAL_SPEED = 174; // MPH display & units/sec scaling
const MAX_TURBO_SPEED = 236;
const SPEED_TO_UNITS = 0.62; // 174 MPH -> ~108 track units/sec (~45s for 2 laps)

function hexToNum(hex: string | undefined, fallback = 0x38f9ff): number {
  if (!hex || typeof hex !== 'string') return fallback;
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

export class RacingScene extends Phaser.Scene {
  private callbacks: RacingSceneCallbacks | null = null;
  private latestState: RacingStateSnapshot | null = null;
  private myId: string | null = null;
  private spectateTargetId: string | null = null;
  private themeId: ThemeId = 'holiday84';

  // Graphics layers
  private skyGfx!: Phaser.GameObjects.Graphics;
  private roadGfx!: Phaser.GameObjects.Graphics;
  private carGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;

  // Text HUD
  private speedText!: Phaser.GameObjects.Text;
  private gearText!: Phaser.GameObjects.Text;
  private centerBanner!: Phaser.GameObjects.Text;
  private rivalLabels: Phaser.GameObjects.Text[] = [];

  // Keyboard inputs
  private keyLeft?: Phaser.Input.Keyboard.Key;
  private keyRight?: Phaser.Input.Keyboard.Key;
  private keyUp?: Phaser.Input.Keyboard.Key;
  private keyDown?: Phaser.Input.Keyboard.Key;
  private keyA?: Phaser.Input.Keyboard.Key;
  private keyD?: Phaser.Input.Keyboard.Key;
  private keyW?: Phaser.Input.Keyboard.Key;
  private keyS?: Phaser.Input.Keyboard.Key;

  // Local car physics (for active racer)
  private initializedLocal = false;
  private localProgress = 0;
  private localLaneX = 0;
  private localSpeed = 0;
  private localLap = 1;
  private steerInput = 0;
  private braking = false;
  private boostTimer = 0;
  private spinTimer = 0;
  private shakeTimer = 0;
  private hitCooldowns = new Map<number, number>();
  private lastTelemetryAt = 0;
  private lastCountdownNum = 4;
  private goSoundPlayed = false;

  // Background horizon parallax
  private skyOffset = 0;
  private animTime = 0;
  private raceElapsed = 0;

  // Smoothly interpolated rivals & spectate camera
  private rivals = new Map<string, InterpolatedRival>();

  constructor() {
    super('RacingScene');
  }

  public setBridge(
    myId: string | null,
    spectateTargetId: string | null,
    theme: ThemeId,
    callbacks: RacingSceneCallbacks,
  ): void {
    this.myId = myId;
    this.spectateTargetId = spectateTargetId;
    this.themeId = theme;
    this.callbacks = callbacks;
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#09051d');

    this.skyGfx = this.add.graphics().setDepth(1);
    this.roadGfx = this.add.graphics().setDepth(2);
    this.carGfx = this.add.graphics().setDepth(5);
    this.hudGfx = this.add.graphics().setDepth(20);

    this.speedText = this.add
      .text(0, 0, '0 MPH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '26px',
        fontStyle: 'bold',
        color: '#38f9ff',
        stroke: '#050a18',
        strokeThickness: 5,
      })
      .setOrigin(1, 1)
      .setDepth(22);

    this.gearText = this.add
      .text(0, 0, 'READY', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(1, 1)
      .setDepth(22);

    this.centerBanner = this.add
      .text(0, 0, '', {
        fontFamily: '"Press Start 2P", monospace',
        fontSize: '34px',
        color: '#ffd93d',
        stroke: '#050a18',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(30)
      .setVisible(false);

    const kb = this.input.keyboard;
    if (kb) {
      this.keyLeft = kb.addKey(Phaser.Input.Keyboard.KeyCodes.LEFT);
      this.keyRight = kb.addKey(Phaser.Input.Keyboard.KeyCodes.RIGHT);
      this.keyUp = kb.addKey(Phaser.Input.Keyboard.KeyCodes.UP);
      this.keyDown = kb.addKey(Phaser.Input.Keyboard.KeyCodes.DOWN);
      this.keyA = kb.addKey(Phaser.Input.Keyboard.KeyCodes.A);
      this.keyD = kb.addKey(Phaser.Input.Keyboard.KeyCodes.D);
      this.keyW = kb.addKey(Phaser.Input.Keyboard.KeyCodes.W);
      this.keyS = kb.addKey(Phaser.Input.Keyboard.KeyCodes.S);
    }

    this.scale.on('resize', () => this.layoutHud());
    this.layoutHud();

    if (this.latestState) {
      this.syncState(this.latestState);
    }
  }

  private layoutHud(): void {
    const w = this.scale.width;
    const h = this.scale.height;
    this.speedText?.setPosition(w - 22, h - 22);
    this.gearText?.setPosition(w - 22, h - 54);
    this.centerBanner?.setPosition(w * 0.5, h * 0.34);
  }

  public syncState(state: RacingStateSnapshot): void {
    this.latestState = state;

    const myRacer = state.racers.find((r) => r.player_id === this.myId);
    if (myRacer && !this.initializedLocal) {
      this.initializedLocal = true;
      this.localProgress = myRacer.progress;
      this.localLaneX = myRacer.lane_x;
      this.localSpeed = myRacer.speed;
      this.localLap = myRacer.lap;
    }

    // Update rival interpolation targets
    for (const r of state.racers) {
      const existing = this.rivals.get(r.player_id);
      if (!existing) {
        this.rivals.set(r.player_id, {
          progress: r.progress,
          laneX: r.lane_x,
          speed: r.speed,
          boosting: r.boosting,
          spinning: r.spinning,
          targetProgress: r.progress,
          targetLaneX: r.lane_x,
          targetSpeed: r.speed,
        });
      } else {
        existing.targetProgress = r.progress;
        existing.targetLaneX = r.lane_x;
        existing.targetSpeed = r.speed;
        existing.boosting = r.boosting;
        existing.spinning = r.spinning;
      }
    }
  }

  public update(time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.animTime += dt;
    const state = this.latestState;
    if (!state) return;

    if (state.phase === 'racing') {
      this.raceElapsed += dt;
    }

    // Smoothly interpolate all server-tracked racers
    for (const rv of this.rivals.values()) {
      const lerp = Math.min(1, dt * 11);
      rv.progress = Phaser.Math.Linear(rv.progress, rv.targetProgress, lerp);
      rv.laneX = Phaser.Math.Linear(rv.laneX, rv.targetLaneX, lerp);
      rv.speed = Phaser.Math.Linear(rv.speed, rv.targetSpeed, lerp);
    }

    const myRacer = state.racers.find((r) => r.player_id === this.myId);
    const amDriving = Boolean(myRacer && !myRacer.finished);

    // Handle Countdown audio & banner
    this.updateCountdownBanner(state);

    // Update local player physics when racing
    if (amDriving && state.phase === 'racing') {
      this.stepLocalCarPhysics(dt, time, state.track);
    } else if (myRacer && myRacer.finished) {
      // Gently coast past finish line
      this.localSpeed = Math.max(40, this.localSpeed - dt * 65);
      this.localProgress += this.localSpeed * SPEED_TO_UNITS * dt * 0.4;
      this.boostTimer = 0;
      this.spinTimer = 0;
    }

    // Determine whose chase cam we are rendering (my car if racing, or chosen spectate target / race leader)
    let camProgress = this.localProgress;
    let camLaneX = this.localLaneX;
    let camSpeed = this.localSpeed;
    let camBoosting = this.boostTimer > 0;
    let camSpinning = this.spinTimer > 0;
    let camCarColor = myRacer?.player_color ?? '#38f9ff';
    let camRacerId = myRacer?.player_id ?? null;

    if (!myRacer) {
      // Spectator cam: follow chosen racer or Race Leader (racers[0])
      const target =
        state.racers.find((r) => r.player_id === this.spectateTargetId) ?? state.racers[0];
      if (target) {
        const interp = this.rivals.get(target.player_id);
        camProgress = interp ? interp.progress : target.progress;
        camLaneX = interp ? interp.laneX : target.lane_x;
        camSpeed = interp ? interp.speed : target.speed;
        camBoosting = target.boosting;
        camSpinning = target.spinning;
        camCarColor = target.player_color;
        camRacerId = target.player_id;
      }
    }

    // Update horizon curve parallax
    const curSeg = this.sampleTrackAt(state.track, camProgress);
    this.skyOffset += curSeg.curve * camSpeed * dt * 0.0045;

    // Render full Pole Position pseudo-3D frame!
    this.renderPolePositionFrame(
      state,
      camProgress,
      camLaneX,
      camSpeed,
      camBoosting,
      camSpinning,
      camCarColor,
      camRacerId,
    );
  }

  private updateCountdownBanner(state: RacingStateSnapshot): void {
    if (state.phase === 'countdown' && state.phase_ends_at_ms) {
      const msLeft = Math.max(0, state.phase_ends_at_ms - state.server_now_ms);
      const sec = Math.ceil(msLeft / 1000);
      if (sec >= 1 && sec <= 3) {
        if (sec < this.lastCountdownNum) {
          this.lastCountdownNum = sec;
          sound.play('race_beep');
        }
        this.centerBanner
          .setText(`${sec}`)
          .setColor(sec === 1 ? '#4dff88' : sec === 2 ? '#ffd93d' : '#ff4d6d')
          .setVisible(true);
      }
    } else if (state.phase === 'racing') {
      if (!this.goSoundPlayed) {
        this.goSoundPlayed = true;
        sound.play('race_go');
      }
      if (this.raceElapsed < 0.9) {
        this.centerBanner.setText('GO!!').setColor('#4dff88').setVisible(true);
      } else if (this.boostTimer > 1.35) {
        this.centerBanner.setText('TURBO BOOST!').setColor('#38f9ff').setVisible(true);
      } else if (this.spinTimer > 0.25) {
        this.centerBanner.setText('OIL SPIN!').setColor('#ff4fd8').setVisible(true);
      } else {
        this.centerBanner.setVisible(false);
      }
    } else {
      this.centerBanner.setVisible(false);
    }
  }

  private stepLocalCarPhysics(dt: number, nowTimeMs: number, track: RacingTrack): void {
    const accelPressed = Boolean(this.keyUp?.isDown || this.keyW?.isDown);
    const brakePressed = Boolean(this.keyDown?.isDown || this.keyS?.isDown);
    const leftPressed = Boolean(this.keyLeft?.isDown || this.keyA?.isDown);
    const rightPressed = Boolean(this.keyRight?.isDown || this.keyD?.isDown);

    this.braking = brakePressed;
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.spinTimer = Math.max(0, this.spinTimer - dt);
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);

    // Decrement object hit cooldowns
    for (const [id, rem] of this.hitCooldowns.entries()) {
      if (rem - dt <= 0) this.hitCooldowns.delete(id);
      else this.hitCooldowns.set(id, rem - dt);
    }

    const offRoad = Math.abs(this.localLaneX) > 1.03;
    const targetMax = this.boostTimer > 0 ? MAX_TURBO_SPEED : offRoad ? 92 : MAX_NORMAL_SPEED;

    if (this.boostTimer > 0) {
      this.localSpeed = Math.min(MAX_TURBO_SPEED, this.localSpeed + 190 * dt);
    } else if (accelPressed) {
      const accel = this.localSpeed < 90 ? 115 : 72;
      this.localSpeed = Math.min(targetMax, this.localSpeed + accel * dt);
    } else if (brakePressed) {
      this.localSpeed = Math.max(0, this.localSpeed - 170 * dt);
    } else {
      // Gentle arcade coasting (easy to keep momentum if player briefly taps gas)
      this.localSpeed = Math.max(0, this.localSpeed - 36 * dt);
    }

    if (offRoad && this.localSpeed > 95 && this.boostTimer <= 0) {
      this.localSpeed = Math.max(92, this.localSpeed - 110 * dt);
    }

    // Steering + centrifugal road curve push
    const rawSteer = (rightPressed ? 1 : 0) - (leftPressed ? 1 : 0);
    this.steerInput = Phaser.Math.Linear(this.steerInput, rawSteer, Math.min(1, dt * 12));

    const speedRatio = Phaser.Math.Clamp(this.localSpeed / MAX_NORMAL_SPEED, 0.15, 1.25);
    const seg = this.sampleTrackAt(track, this.localProgress);
    const centrifugal = -seg.curve * speedRatio * speedRatio * 0.72;
    const spinWobble = this.spinTimer > 0 ? Math.sin(this.animTime * 28) * 1.45 : 0;
    const steerControl = this.spinTimer > 0 ? 0.35 : 1.55;

    this.localLaneX = Phaser.Math.Clamp(
      this.localLaneX + (this.steerInput * steerControl * speedRatio + centrifugal + spinWobble) * dt,
      -1.32,
      1.32,
    );

    // Advance track progress
    const totalDist = track.lap_length * track.total_laps;
    this.localProgress = Math.min(
      totalDist,
      this.localProgress + this.localSpeed * SPEED_TO_UNITS * dt,
    );

    // Check lap crossing chime
    const newLap = Math.min(
      track.total_laps,
      Math.floor(Math.max(0, this.localProgress) / track.lap_length) + 1,
    );
    if (newLap > this.localLap) {
      this.localLap = newLap;
      sound.play('lap_chime');
    }

    // Check collisions with deterministic track objects (Turbo Pads, Oil Slicks, Barriers, Traffic)
    const lapZ = ((this.localProgress % track.lap_length) + track.lap_length) % track.lap_length;
    for (const obj of track.objects) {
      if (this.hitCooldowns.has(obj.id)) continue;
      const objZ = this.effectiveObjectLapZ(obj, track.lap_length);
      let dz = Math.abs(objZ - lapZ);
      if (dz > track.lap_length * 0.5) dz = track.lap_length - dz;
      const dx = Math.abs(obj.lane_x - this.localLaneX);

      const hitZ = obj.kind === 'turbo_pad' ? 6.5 : 4.5;
      const hitX = obj.kind === 'turbo_pad' ? 0.34 : 0.27;

      if (dz < hitZ && dx < hitX) {
        this.hitCooldowns.set(obj.id, 1.3);
        if (obj.kind === 'turbo_pad') {
          this.boostTimer = 1.95;
          this.localSpeed = Math.max(this.localSpeed + 55, 205);
          sound.play('turbo_boost');
        } else if (obj.kind === 'oil_slick') {
          this.spinTimer = 0.95;
          this.localSpeed *= 0.62;
          sound.play('oil_spin');
        } else {
          // Barrier or Traffic Car crash!
          this.localSpeed *= 0.32;
          this.boostTimer = 0;
          this.shakeTimer = 0.32;
          sound.play('crash');
        }
      }
    }

    // Broadcast telemetry to Rust server every ~75ms (or immediately on finish)
    if (nowTimeMs - this.lastTelemetryAt >= 75 || this.localProgress >= totalDist) {
      this.lastTelemetryAt = nowTimeMs;
      this.callbacks?.onTelemetry({
        progress: this.localProgress,
        lane_x: this.localLaneX,
        speed: this.localSpeed,
        boosting: this.boostTimer > 0,
        spinning: this.spinTimer > 0,
      });
    }
  }

  private effectiveObjectLapZ(obj: TrackObjectDef, lapLength: number): number {
    if (obj.kind === 'traffic_car') {
      // Traffic cars cruise forward smoothly along the circuit
      return (obj.z + this.raceElapsed * 38) % lapLength;
    }
    return obj.z;
  }

  private sampleTrackAt(track: RacingTrack, worldZ: number): { curve: number; hill: number } {
    const lapZ = ((worldZ % track.lap_length) + track.lap_length) % track.lap_length;
    for (const seg of track.segments) {
      if (lapZ >= seg.start_z && lapZ < seg.end_z) {
        return { curve: seg.curve, hill: seg.hill };
      }
    }
    return { curve: 0, hill: 0 };
  }

  // ============================================================================
  // 80s Pseudo-3D Pole Position / OutRun Raster Renderer
  // ============================================================================

  private renderPolePositionFrame(
    state: RacingStateSnapshot,
    camProgress: number,
    camLaneX: number,
    camSpeed: number,
    camBoosting: boolean,
    camSpinning: boolean,
    camCarColor: string,
    camRacerId: string | null,
  ): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const horizonY = h * 0.44;
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.animTime * 60) * 7 : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.animTime * 52) * 5 : 0;

    // 1. 80s Sunset / Alpine Horizon Backdrop
    this.drawRacingSky(w, h, horizonY + shakeY);

    // 2. Project Road Segments Forward from Camera with smooth sub-segment interpolation
    const track = state.track;
    const baseSegIndex = Math.floor(camProgress / SEG_LEN);
    const segOffset = camProgress - baseSegIndex * SEG_LEN;
    const segPercent = segOffset / SEG_LEN;
    const camDepth = 1.05;
    const camHeight = 1.65;
    const roadHalfW = 1.15;

    // Seed curve & hill derivatives with fractional progress through current segment
    // so curves and hills glide smoothly with zero segment-boundary shudder!
    const baseSample = this.sampleTrackAt(track, baseSegIndex * SEG_LEN);
    let dxAccum = -(baseSample.curve * 0.042 * segPercent);
    let xAccum = 0;
    let dyAccum = -(baseSample.hill * 0.018 * segPercent);
    let yAccum = 0;
    let clipY = h + 10;

    const projected: ProjectedSegment[] = [];

    for (let i = 1; i <= DRAW_SEGS; i++) {
      const worldZ = (baseSegIndex + i) * SEG_LEN;
      const relZ = i * SEG_LEN - segOffset;
      if (relZ <= 0.6) continue;

      const sample = this.sampleTrackAt(track, worldZ);
      xAccum += dxAccum;
      dxAccum += sample.curve * 0.042;
      yAccum += dyAccum;
      dyAccum += sample.hill * 0.018;

      const scale = camDepth / (relZ * 0.075);
      const screenX = w * 0.5 + shakeX + (xAccum * 0.35 - camLaneX * roadHalfW) * scale * w * 0.34;
      const screenY = horizonY + shakeY + (camHeight - yAccum * 0.14) * scale * h * 0.24;
      const roadW = roadHalfW * scale * w * 0.44;

      const clampedClip = clipY;
      if (screenY < clipY) {
        clipY = screenY;
      }

      const lapZ = ((worldZ % track.lap_length) + track.lap_length) % track.lap_length;
      projected.push({
        z: relZ,
        screenX,
        screenY,
        roadW,
        scale,
        clipY: clampedClip,
        segIndex: baseSegIndex + i,
        worldLapZ: lapZ,
        hill: sample.hill,
      });
    }

    // 3. Draw Road Segments Back-to-Front (Far -> Near)
    const rg = this.roadGfx;
    rg.clear();

    const grassA = this.themeId === 'holiday84' ? 0x0e3838 : 0x160f33;
    const grassB = this.themeId === 'holiday84' ? 0x124745 : 0x1f1447;
    const curbA = this.themeId === 'farewell' ? 0xffd166 : 0xff2e88;
    const curbB = 0xf4f8ff;

    // Collect sprites (track objects + rival cars) bucketed by segment index for accurate painter's sorting!
    const spritesBySeg = new Map<number, Array<() => void>>();
    const pushSprite = (projIdx: number, drawFn: () => void) => {
      if (projIdx < 0 || projIdx >= projected.length) return;
      const arr = spritesBySeg.get(projIdx) ?? [];
      arr.push(drawFn);
      spritesBySeg.set(projIdx, arr);
    };

    // Hide pooled rival labels before placing visible ones
    this.rivalLabels.forEach((l) => l.setVisible(false));
    let rivalLabelIdx = 0;

    // Place Track Objects (Turbo Pads, Oil Slicks, Barriers, Traffic Cars)
    const camLapZ = ((camProgress % track.lap_length) + track.lap_length) % track.lap_length;
    for (const obj of track.objects) {
      const objLapZ = this.effectiveObjectLapZ(obj, track.lap_length);
      let relZ = objLapZ - camLapZ;
      if (relZ < -track.lap_length * 0.5) relZ += track.lap_length;
      if (relZ <= 2 || relZ >= DRAW_SEGS * SEG_LEN - 8) continue;

      const projIdx = Math.floor(relZ / SEG_LEN);
      const p = projected[projIdx];
      if (!p || p.screenY >= p.clipY) continue;
      const sx = p.screenX + obj.lane_x * p.roadW;
      const sy = p.screenY;
      const wScale = p.roadW * 0.24;

      pushSprite(projIdx, () => this.drawTrackObject(rg, obj.kind, sx, sy, wScale));
    }

    // Place Live Coworker Rival Cars
    for (const r of state.racers) {
      if (r.player_id === camRacerId) continue;
      const rv = this.rivals.get(r.player_id);
      const rProg = rv ? rv.progress : r.progress;
      const rLaneX = rv ? rv.laneX : r.lane_x;
      const relZ = rProg - camProgress;
      if (relZ <= 2.5 || relZ >= DRAW_SEGS * SEG_LEN - 8) continue;

      const projIdx = Math.floor(relZ / SEG_LEN);
      const p = projected[projIdx];
      if (!p || p.screenY >= p.clipY) continue;
      const sx = p.screenX + rLaneX * p.roadW;
      const sy = p.screenY;
      const carW = Math.max(10, p.roadW * 0.34);
      const colorNum = hexToNum(r.player_color, 0x38f9ff);

      const lblIdx = rivalLabelIdx++;
      if (lblIdx >= this.rivalLabels.length) {
        this.rivalLabels.push(
          this.add
            .text(0, 0, '', {
              fontFamily: '"Orbitron", sans-serif',
              fontSize: '10px',
              fontStyle: 'bold',
              color: '#ffffff',
              backgroundColor: 'rgba(5,10,24,0.78)',
              padding: { x: 4, y: 1 },
            })
            .setOrigin(0.5, 1)
            .setDepth(12),
        );
      }
      const lbl = this.rivalLabels[lblIdx];

      pushSprite(projIdx, () => {
        this.drawRivalCar(rg, sx, sy, carW, colorNum, r.boosting);
        if (carW > 16) {
          lbl.setText(r.player_initials).setPosition(sx, sy - carW * 0.62).setVisible(true);
        }
      });
    }

    // Draw road segments back-to-front + roadside props + bucketed sprites
    for (let i = projected.length - 1; i >= 1; i--) {
      const far = projected[i];
      const near = projected[i - 1];
      if (far.screenY >= far.clipY) continue;
      const drawFarY = far.screenY;
      const drawNearY = Math.min(near.screenY, far.clipY);
      if (drawNearY <= drawFarY) continue;

      const alt = (((Math.floor(far.segIndex / 2) % 2) + 2) % 2) === 0;
      const isStartLine = far.worldLapZ < 14;

      // 3A. Grass shoulder band
      rg.fillStyle(alt ? grassA : grassB, 1);
      rg.fillRect(0, drawFarY, w, drawNearY - drawFarY + 1);

      // 3B. Rumble curbs
      this.fillTrapezoid(
        rg,
        far.screenX,
        drawFarY,
        far.roadW * 1.16,
        near.screenX,
        drawNearY,
        near.roadW * 1.16,
        alt ? curbA : curbB,
      );

      // 3C. Hill-Shaded Road Asphalt (uphill crests catch sunlit sheen, valleys deepen!)
      const hillLit = far.hill > 0.2 ? 0x262d47 : far.hill < -0.2 ? 0x151929 : 0x1e2438;
      const asphaltCol = isStartLine ? 0xffffff : alt ? hillLit : (far.hill > 0.2 ? 0x2c3452 : 0x22283d);
      this.fillTrapezoid(
        rg,
        far.screenX,
        drawFarY,
        far.roadW,
        near.screenX,
        drawNearY,
        near.roadW,
        asphaltCol,
      );

      if (isStartLine) {
        // Checkered black squares along the finish strip
        for (let sq = -3; sq <= 2; sq += 2) {
          const offsetFrac = (sq + 0.5) * 0.33;
          this.fillTrapezoid(
            rg,
            far.screenX + far.roadW * offsetFrac,
            drawFarY,
            far.roadW * 0.16,
            near.screenX + near.roadW * offsetFrac,
            drawNearY,
            near.roadW * 0.16,
            0x090d1a,
          );
        }
      } else if (alt) {
        // Dashed lane dividers separating Left / Center / Right lanes
        for (const laneDiv of [-0.33, 0.33]) {
          this.fillTrapezoid(
            rg,
            far.screenX + far.roadW * laneDiv,
            drawFarY,
            Math.max(1, far.roadW * 0.025),
            near.screenX + near.roadW * laneDiv,
            drawNearY,
            Math.max(1.5, near.roadW * 0.025),
            0xeef6ff,
            0.65,
          );
        }
      }

      // 3D. Start/Finish Gantry Arch & Roadside 80s Props
      const posMod = (n: number, m: number) => ((n % m) + m) % m;
      if (posMod(far.segIndex, 600) === 0 || (far.worldLapZ >= 0 && far.worldLapZ < SEG_LEN)) {
        this.drawStartGantry(rg, far.screenX, drawFarY, far.roadW);
      } else if (posMod(far.segIndex, 7) === 0) {
        const side = posMod(far.segIndex, 14) === 0 ? -1 : 1;
        const propX = far.screenX + side * far.roadW * 1.48;
        const propSize = far.roadW * 0.36;
        if (posMod(far.segIndex, 21) === 0) {
          this.drawBillboard(rg, propX, drawFarY, propSize);
        } else {
          this.drawRoadsideTree(rg, propX, drawFarY, propSize);
        }
      }

      // 3E. Objects & Rival Cars at this depth
      const bucket = spritesBySeg.get(i);
      if (bucket) {
        for (const drawFn of bucket) drawFn();
      }
    }

    // 4. Foreground Chase-Cam Player Car + Turbo Speed Lines
    this.drawPlayerCar(w, h, camCarColor, camSpeed, camBoosting, camSpinning, shakeX, shakeY);

    // 5. Retro Speedometer & Mini Lap Progress Bar
    this.drawRacingHud(state, w, h, camSpeed, camBoosting);
  }

  private fillTrapezoid(
    g: Phaser.GameObjects.Graphics,
    x1: number,
    y1: number,
    w1: number,
    x2: number,
    y2: number,
    w2: number,
    color: number,
    alpha = 1,
  ): void {
    g.fillStyle(color, alpha);
    g.beginPath();
    g.moveTo(x1 - w1, y1);
    g.lineTo(x1 + w1, y1);
    g.lineTo(x2 + w2, y2);
    g.lineTo(x2 - w2, y2);
    g.closePath();
    g.fillPath();
  }

  private drawRacingSky(w: number, h: number, hy: number): void {
    const g = this.skyGfx;
    g.clear();

    const stops =
      this.themeId === 'holiday84'
        ? [
            { stop: 0, col: 0x050b21 },
            { stop: 0.45, col: 0x112554 },
            { stop: 0.8, col: 0x2c3e80 },
            { stop: 1, col: 0x45c4e8 },
          ]
        : [
            { stop: 0, col: 0x09041c },
            { stop: 0.4, col: 0x260d4f },
            { stop: 0.78, col: 0x8f1f6d },
            { stop: 1, col: 0xff6e54 },
          ];

    for (let i = 0; i < stops.length - 1; i++) {
      const y0 = Math.floor(hy * stops[i].stop);
      const y1 = Math.ceil(hy * stops[i + 1].stop) + 1;
      g.fillStyle(stops[i].col, 1);
      g.fillGradientStyle(stops[i].col, stops[i].col, stops[i + 1].col, stops[i + 1].col, 1);
      g.fillRect(0, y0, w, Math.max(1, y1 - y0));
    }

    // Retro striped sun / moon
    const sunX = w * 0.5 - ((this.skyOffset * 140) % (w * 0.8));
    const sunR = Math.min(w, h) * 0.11;
    const sunY = hy - sunR * 0.25;
    g.fillStyle(0xffd93d, 0.94);
    g.fillCircle(sunX, sunY, sunR);
    g.fillStyle(stops[2].col, 0.82);
    for (let i = 0; i < 4; i++) {
      g.fillRect(sunX - sunR - 2, sunY + sunR * (0.14 + i * 0.18), sunR * 2 + 4, 2 + i * 1.4);
    }

    // Scrolling parallax mountain silhouettes
    const step = (w + 200) / 14;
    const shift = ((this.skyOffset * 260) % step + step) % step;
    const base = Math.floor((this.skyOffset * 260) / step);
    g.fillStyle(0x131636, 1);
    g.beginPath();
    g.moveTo(-40, hy + 2);
    for (let i = -1; i <= 15; i++) {
      const idx = i + base;
      const px = i * step - shift;
      const peakH = 20 + Math.abs(Math.sin(idx * 1.43)) * 52 + Math.abs(Math.cos(idx * 0.82)) * 22;
      g.lineTo(px, hy - peakH);
    }
    g.lineTo(w + 40, hy + 2);
    g.closePath();
    g.fillPath();

    // Horizon glow line + fallback lower fill
    g.lineStyle(2, 0x38f9ff, 0.6);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(0x0c2c30, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  private drawStartGantry(g: Phaser.GameObjects.Graphics, cx: number, y: number, roadW: number): void {
    const postW = Math.max(3, roadW * 0.08);
    const archH = Math.max(18, roadW * 0.72);
    g.fillStyle(0xdbeafe, 1);
    g.fillRect(cx - roadW * 1.15 - postW, y - archH, postW, archH);
    g.fillRect(cx + roadW * 1.15, y - archH, postW, archH);
    // Overhead banner bar
    const barH = Math.max(8, archH * 0.24);
    g.fillStyle(0x091229, 0.96);
    g.fillRect(cx - roadW * 1.18, y - archH, roadW * 2.36, barH);
    g.lineStyle(2, 0x38f9ff, 0.95);
    g.strokeRect(cx - roadW * 1.18, y - archH, roadW * 2.36, barH);
  }

  private drawRoadsideTree(g: Phaser.GameObjects.Graphics, x: number, y: number, size: number): void {
    if (size < 5) return;
    g.fillStyle(0x051412, 0.42);
    g.fillEllipse(x + size * 0.16, y + 1, size * 0.9, size * 0.22);
    g.fillStyle(0x4a2f1d, 1);
    g.fillRect(x - size * 0.1, y - size * 0.35, size * 0.2, size * 0.35);
    // 3D split sunlit-left / shadowed-right pine canopy
    g.fillStyle(0x0a3d2b, 1);
    g.fillTriangle(x, y - size * 0.3, x + size * 0.55, y - size * 0.3, x, y - size * 1.3);
    g.fillStyle(0x167852, 1);
    g.fillTriangle(x - size * 0.55, y - size * 0.3, x, y - size * 0.3, x, y - size * 1.3);
    g.fillStyle(0x125e42, 1);
    g.fillTriangle(x, y - size * 0.65, x + size * 0.42, y - size * 0.65, x, y - size * 1.52);
    g.fillStyle(0x28b377, 1);
    g.fillTriangle(x - size * 0.42, y - size * 0.65, x, y - size * 0.65, x, y - size * 1.52);
  }

  private drawBillboard(g: Phaser.GameObjects.Graphics, x: number, y: number, size: number): void {
    if (size < 7) return;
    const bw = size * 1.35;
    const bh = size * 0.65;
    g.fillStyle(0x93a9d1, 1);
    g.fillRect(x - bw * 0.3, y - size * 0.6, Math.max(2, size * 0.08), size * 0.6);
    g.fillRect(x + bw * 0.22, y - size * 0.6, Math.max(2, size * 0.08), size * 0.6);
    g.fillStyle(0x0b1636, 0.96);
    g.fillRect(x - bw * 0.5, y - size * 0.6 - bh, bw, bh);
    g.lineStyle(2, 0xff2e88, 0.95);
    g.strokeRect(x - bw * 0.5, y - size * 0.6 - bh, bw, bh);
    g.fillStyle(0x38f9ff, 0.85);
    g.fillRect(x - bw * 0.36, y - size * 0.6 - bh * 0.62, bw * 0.72, Math.max(2, bh * 0.24));
  }

  private drawTrackObject(
    g: Phaser.GameObjects.Graphics,
    kind: TrackObjectDef['kind'],
    sx: number,
    sy: number,
    size: number,
  ): void {
    if (size < 4) return;
    if (kind === 'turbo_pad') {
      // Glowing neon chevron speed-up pad on the road!
      const pulse = 0.75 + 0.25 * Math.sin(this.animTime * 10);
      g.fillStyle(0x38f9ff, 0.42 * pulse);
      g.fillRoundedRect(sx - size * 0.8, sy - size * 0.28, size * 1.6, size * 0.44, 4);
      g.lineStyle(Math.max(2, size * 0.12), 0xffd93d, 0.98);
      for (const dy of [-0.14, 0.04]) {
        g.lineBetween(sx - size * 0.55, sy + size * (dy + 0.12), sx, sy + size * dy);
        g.lineBetween(sx, sy + size * dy, sx + size * 0.55, sy + size * (dy + 0.12));
      }
    } else if (kind === 'oil_slick') {
      g.fillStyle(0x1a0933, 0.92);
      g.fillEllipse(sx, sy, size * 1.5, size * 0.46);
      g.lineStyle(1.5, 0xb86bff, 0.7);
      g.strokeEllipse(sx, sy, size * 1.45, size * 0.44);
    } else if (kind === 'barrier') {
      const bw = size * 1.45;
      const bh = size * 0.65;
      g.fillStyle(0xff6b2b, 1);
      g.fillRect(sx - bw * 0.5, sy - bh, bw, bh);
      g.fillStyle(0xffffff, 0.92);
      g.fillRect(sx - bw * 0.3, sy - bh, bw * 0.2, bh);
      g.fillRect(sx + bw * 0.1, sy - bh, bw * 0.2, bh);
      // Flashing top warning light
      const blink = Math.sin(this.animTime * 12) > 0;
      g.fillStyle(blink ? 0xffd93d : 0xff2e55, 1);
      g.fillCircle(sx, sy - bh - Math.max(2, size * 0.12), Math.max(2, size * 0.14));
    } else {
      // Traffic Pace Car (yellow retro sedan)
      this.drawRivalCar(g, sx, sy, size * 1.3, 0xfbbf24, false);
    }
  }

  private drawRivalCar(
    g: Phaser.GameObjects.Graphics,
    sx: number,
    sy: number,
    w: number,
    color: number,
    boosting: boolean,
  ): void {
    const h = w * 0.52;
    // Shadow
    g.fillStyle(0x040712, 0.5);
    g.fillEllipse(sx, sy + 2, w * 1.15, h * 0.35);
    // Rear tires
    g.fillStyle(0x0b0f1c, 1);
    g.fillRect(sx - w * 0.54, sy - h * 0.55, w * 0.2, h * 0.55);
    g.fillRect(sx + w * 0.34, sy - h * 0.55, w * 0.2, h * 0.55);
    // Lower wedge chassis
    g.fillStyle(color, 1);
    g.fillRoundedRect(sx - w * 0.45, sy - h * 0.72, w * 0.9, h * 0.54, 4);
    // Cockpit canopy
    g.fillStyle(0x0f1a36, 1);
    g.fillRoundedRect(sx - w * 0.24, sy - h * 1.05, w * 0.48, h * 0.42, 4);
    // Rear wing spoiler
    g.fillStyle(0xffffff, 0.92);
    g.fillRect(sx - w * 0.48, sy - h * 0.88, w * 0.96, Math.max(2, h * 0.14));
    // Glowing tail lights
    g.fillStyle(0xff2e55, 1);
    g.fillRect(sx - w * 0.38, sy - h * 0.48, w * 0.16, Math.max(2, h * 0.14));
    g.fillRect(sx + w * 0.22, sy - h * 0.48, w * 0.16, Math.max(2, h * 0.14));
    if (boosting) {
      g.fillStyle(0x38f9ff, 0.9);
      g.fillTriangle(sx - w * 0.12, sy - h * 0.2, sx + w * 0.12, sy - h * 0.2, sx, sy + h * 0.25);
    }
  }

  private drawPlayerCar(
    w: number,
    h: number,
    colorHex: string,
    speed: number,
    boosting: boolean,
    spinning: boolean,
    shakeX: number,
    shakeY: number,
  ): void {
    const g = this.carGfx;
    g.clear();

    const cx = w * 0.5 + shakeX + this.steerInput * 22;
    const bounce = speed > 15 ? Math.sin(this.animTime * 22) * 0.9 : 0;
    const cy = h - 76 + shakeY + bounce;
    const carColor = hexToNum(colorHex, 0x38f9ff);
    const lean = spinning ? Math.sin(this.animTime * 26) * 26 : this.steerInput * 10;

    // Turbo screen edge speed lines!
    if (boosting) {
      g.lineStyle(2.5, 0x38f9ff, 0.45);
      for (let i = 0; i < 10; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const yOff = ((i * 73 + this.animTime * 700) % (h * 0.7)) + h * 0.15;
        const xStart = side < 0 ? 10 : w - 10;
        const xEnd = side < 0 ? 85 : w - 85;
        g.lineBetween(xStart, yOff, xEnd, yOff + 24);
      }
    }

    // Ground shadow
    g.fillStyle(0x040712, 0.55);
    g.fillEllipse(cx, cy + 32, 168, 28);

    // Wide Formula-style rear tires with animated tread bars
    const treadShift = (this.animTime * speed * 0.28) % 10;
    for (const tx of [cx - 64, cx + 38]) {
      g.fillStyle(0x0b0f1c, 1);
      g.fillRoundedRect(tx, cy - 6, 28, 40, 5);
      g.fillStyle(0x28324a, 0.9);
      g.fillRect(tx + 3, cy - 2 + treadShift, 22, 3);
      g.fillRect(tx + 3, cy + 14 + treadShift, 22, 3);
    }

    // Sculpted 3D-Shaded 80s Formula / Wedge body (dark diffuser + sunlit upper cowling!)
    const rCh = (carColor >> 16) & 0xff;
    const gCh = (carColor >> 8) & 0xff;
    const bCh = carColor & 0xff;
    const darkCar =
      ((Math.round(rCh * 0.62) & 0xff) << 16) |
      ((Math.round(gCh * 0.62) & 0xff) << 8) |
      (Math.round(bCh * 0.62) & 0xff);
    const lightCar =
      ((Math.min(255, Math.round(rCh * 1.25)) & 0xff) << 16) |
      ((Math.min(255, Math.round(gCh * 1.25)) & 0xff) << 8) |
      (Math.min(255, Math.round(bCh * 1.25)) & 0xff);

    // Lower shadowed diffuser
    g.fillStyle(darkCar, 1);
    g.beginPath();
    g.moveTo(cx - 58, cy + 25);
    g.lineTo(cx + 58, cy + 25);
    g.lineTo(cx + 50 + lean * 0.3, cy + 2);
    g.lineTo(cx - 50 + lean * 0.3, cy + 2);
    g.closePath();
    g.fillPath();

    // Main sunlit wedge chassis
    g.fillStyle(carColor, 1);
    g.beginPath();
    g.moveTo(cx - 54, cy + 16);
    g.lineTo(cx + 54, cy + 16);
    g.lineTo(cx + 44 + lean * 0.4, cy - 20);
    g.lineTo(cx - 44 + lean * 0.4, cy - 20);
    g.closePath();
    g.fillPath();

    // Metallic top cowling highlight edge
    g.lineStyle(2.5, lightCar, 0.85);
    g.lineBetween(cx - 42 + lean * 0.4, cy - 19, cx + 42 + lean * 0.4, cy - 19);

    // Center racing stripe
    g.fillStyle(0xffffff, 0.88);
    g.fillRect(cx - 7 + lean * 0.2, cy - 19, 14, 42);

    // Cockpit, glass glint & driver helmet
    g.fillStyle(0x0e1834, 1);
    g.fillRoundedRect(cx - 24 + lean * 0.5, cy - 42, 48, 26, 8);
    g.lineStyle(1.5, 0x7ef9ff, 0.45);
    g.strokeRoundedRect(cx - 23 + lean * 0.5, cy - 41, 46, 24, 7);
    g.fillStyle(0xffd93d, 1);
    g.fillCircle(cx + lean * 0.65, cy - 34, 9);
    g.fillStyle(0xffffff, 0.7);
    g.fillCircle(cx - 3 + lean * 0.65, cy - 37, 2.8);
    g.fillStyle(0x060b18, 1);
    g.fillRect(cx - 7 + lean * 0.65, cy - 37, 14, 5);

    // Iconic wide Pole Position rear spoiler wing with shadow underside
    g.fillStyle(0x0d152a, 1);
    g.fillRect(cx - 46 + lean * 0.3, cy - 30, 6, 14);
    g.fillRect(cx + 40 + lean * 0.3, cy - 30, 6, 14);
    g.fillStyle(0x94a3b8, 1);
    g.fillRoundedRect(cx - 60 + lean * 0.35, cy - 34, 120, 10, 3);
    g.fillStyle(0xf8fafc, 1);
    g.fillRoundedRect(cx - 60 + lean * 0.35, cy - 37, 120, 9, 3);
    g.fillStyle(carColor, 1);
    g.fillRect(cx - 56 + lean * 0.35, cy - 34, 112, 4);

    // Glowing tail / brake lights + soft bloom
    const brakeGlow = this.braking ? 1 : 0.72;
    g.fillStyle(0xff2e55, this.braking ? 0.35 : 0.16);
    g.fillRoundedRect(cx - 50, cy + 1, 30, 15, 4);
    g.fillRoundedRect(cx + 20, cy + 1, 30, 15, 4);
    g.fillStyle(0xff2e55, brakeGlow);
    g.fillRoundedRect(cx - 46, cy + 4, 22, 9, 2);
    g.fillRoundedRect(cx + 24, cy + 4, 22, 9, 2);

    // Dual Exhaust Pipes + Afterburner Turbo Flames!
    g.fillStyle(0x1f293d, 1);
    g.fillCircle(cx - 14, cy + 20, 6);
    g.fillCircle(cx + 14, cy + 20, 6);
    if (boosting) {
      const flameLen = 22 + Math.sin(this.animTime * 45) * 9;
      for (const fx of [cx - 14, cx + 14]) {
        g.fillStyle(0x38f9ff, 0.95);
        g.fillTriangle(fx - 7, cy + 22, fx + 7, cy + 22, fx, cy + 22 + flameLen);
        g.fillStyle(0xff2e88, 0.9);
        g.fillTriangle(fx - 4, cy + 22, fx + 4, cy + 22, fx, cy + 22 + flameLen * 0.65);
      }
    }
  }

  private drawRacingHud(
    state: RacingStateSnapshot,
    w: number,
    h: number,
    speed: number,
    boosting: boolean,
  ): void {
    const g = this.hudGfx;
    g.clear();

    // Bottom-right retro digital speedometer bezel
    const boxW = 196;
    const boxH = 78;
    const bx = w - boxW - 14;
    const by = h - boxH - 12;

    g.fillStyle(0x060d1f, 0.86);
    g.fillRoundedRect(bx, by, boxW, boxH, 10);
    g.lineStyle(1.8, boosting ? 0xff2e88 : 0x38f9ff, 0.85);
    g.strokeRoundedRect(bx, by, boxW, boxH, 10);

    // RPM / Speed progress bar
    const rpmFrac = Phaser.Math.Clamp(speed / MAX_TURBO_SPEED, 0, 1);
    const barW = boxW - 22;
    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(bx + 11, by + 10, barW, 10, 4);
    g.fillStyle(boosting ? 0xff2e88 : rpmFrac > 0.65 ? 0x4dff88 : 0x38f9ff, 0.95);
    g.fillRoundedRect(bx + 11, by + 10, Math.max(4, barW * rpmFrac), 10, 4);

    this.speedText
      .setText(`${Math.round(speed)} MPH`)
      .setColor(boosting ? '#ff2e88' : '#38f9ff');
    this.gearText
      .setText(boosting ? '★ TURBO OVERDRIVE ★' : 'GAS [↑] • STEER [←/→]')
      .setColor(boosting ? '#ffd93d' : '#93a9d1');

    // Bottom-left Live Race Progress Bar showing all coworkers' dots racing to the checkered flag!
    const pW = Math.min(280, w * 0.34);
    const pH = 40;
    const px = 14;
    const py = h - pH - 12;
    g.fillStyle(0x060d1f, 0.84);
    g.fillRoundedRect(px, py, pW, pH, 10);
    g.lineStyle(1.4, 0x38f9ff, 0.6);
    g.strokeRoundedRect(px, py, pW, pH, 10);

    const lineX0 = px + 14;
    const lineX1 = px + pW - 14;
    const lineY = py + pH / 2;
    g.lineStyle(3, 0x263963, 1);
    g.lineBetween(lineX0, lineY, lineX1, lineY);
    // Mid-point (Lap 2 marker) & Finish checkered tick
    g.lineStyle(1.5, 0xffd93d, 0.7);
    g.lineBetween((lineX0 + lineX1) / 2, lineY - 7, (lineX0 + lineX1) / 2, lineY + 7);
    g.lineStyle(2.5, 0xffffff, 0.95);
    g.lineBetween(lineX1, lineY - 9, lineX1, lineY + 9);

    const totalDist = state.track.lap_length * state.track.total_laps;
    for (const r of state.racers) {
      const prog = r.player_id === this.myId ? this.localProgress : (this.rivals.get(r.player_id)?.progress ?? r.progress);
      const frac = Phaser.Math.Clamp(prog / Math.max(1, totalDist), 0, 1);
      const dotX = Phaser.Math.Linear(lineX0, lineX1, frac);
      g.fillStyle(hexToNum(r.player_color), 1);
      g.fillCircle(dotX, lineY, r.player_id === this.myId ? 6 : 4.5);
      if (r.player_id === this.myId) {
        g.lineStyle(1.5, 0xffffff, 1);
        g.strokeCircle(dotX, lineY, 6);
      }
    }
  }
}
