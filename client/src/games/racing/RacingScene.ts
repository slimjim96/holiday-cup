import Phaser from 'phaser';
import { sound } from '../../services/sound';
import { getHumorPack } from '../../themes/humor';
import { getTheme, type PhaserThemePalette } from '../../themes/themes';
import type {
  RacingStateSnapshot,
  RacingTrack,
  ThemeId,
  TrackObjectDef,
} from '../../types/protocol';
import {
  bumpCar,
  cornerSpeed,
  MAX_NORMAL_SPEED,
  MAX_TURBO_SPEED,
  objectLapZ,
  sampleTrack,
  SPEED_TO_UNITS,
  stepCar,
  updateDraft,
  type CarMotion,
} from './racingPhysics';
import { blendColor, drawArcadeBezel, hexToNum } from '../shared/arcadeHud';
import { ArcadeScene } from '../shared/ArcadeScene';
import { ConfettiCannon, GlowPool, RoadWeather } from '../shared/arcadeFx';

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
  xAccum: number;
  yAccum: number;
  segIndex: number;
  worldLapZ: number;
  hill: number;
}

interface InterpolatedRival {
  finished: boolean;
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
/** The camera trails the car, so things reach the bumper on screen exactly when they hit it. */
const CHASE_GAP = 12;
const CAM_DEPTH = 1.05;
const CAM_HEIGHT = 1.65;
const ROAD_HALF_W = 1.15;
/** Car width as a share of the half-road at the same depth. */
const CAR_ROAD_SHARE = 0.25;

const newCar = (): CarMotion => ({
  progress: 0,
  laneX: 0,
  speed: 0,
  steer: 0,
  boostTimer: 0,
  spinTimer: 0,
  draft: 0,
});

export class RacingScene extends ArcadeScene {
  private callbacks: RacingSceneCallbacks | null = null;
  private latestState: RacingStateSnapshot | null = null;
  private myId: string | null = null;
  private spectateTargetId: string | null = null;
  private themeId: ThemeId = 'holiday84';
  private companyName = '';

  // Graphics layers
  private skyGfx!: Phaser.GameObjects.Graphics;
  private roadGfx!: Phaser.GameObjects.Graphics;
  private carGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private roadGlow!: GlowPool;
  private carGlow!: GlowPool;
  private weather!: RoadWeather;
  private confetti!: ConfettiCannon;
  private celebrated = false;

  // Text HUD
  private speedText!: Phaser.GameObjects.Text;
  private mphUnitText!: Phaser.GameObjects.Text;
  private gearBadgeText!: Phaser.GameObjects.Text;
  private statusHintText!: Phaser.GameObjects.Text;
  private progressTitleText!: Phaser.GameObjects.Text;
  private progressLapText!: Phaser.GameObjects.Text;
  private turnWarningText!: Phaser.GameObjects.Text;
  private centerBanner!: Phaser.GameObjects.Text;
  private rivalLabels: Phaser.GameObjects.Text[] = [];
  private billboardLabels: Phaser.GameObjects.Text[] = [];

  // Keyboard inputs
  private keyLeft?: Phaser.Input.Keyboard.Key;
  private keyRight?: Phaser.Input.Keyboard.Key;
  private keyUp?: Phaser.Input.Keyboard.Key;
  private keyDown?: Phaser.Input.Keyboard.Key;
  private keyA?: Phaser.Input.Keyboard.Key;
  private keyD?: Phaser.Input.Keyboard.Key;
  private keyW?: Phaser.Input.Keyboard.Key;
  private keyS?: Phaser.Input.Keyboard.Key;

  // Virtual touch controls & crash/oil spark particles
  private virtualControls = { left: false, right: false, gas: false, brake: false };
  private fxParticles: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number;
    maxAge: number;
    color: number;
    size: number;
  }> = [];

  // Local car physics (for active racer)
  private initializedLocal = false;
  private car: CarMotion = newCar();
  private localLap = 1;
  private braking = false;
  private sliding = false;
  private offRoad = false;
  private bumpCooldown = 0;
  private squealCooldown = 0;
  private raceStartedAt = 0;
  private shakeTimer = 0;
  private hitCooldowns = new Map<number, number>();
  private lastTelemetryAt = 0;
  private lastCountdownNum = 4;
  private serverClockOffsetMs = 0;
  private goSoundPlayed = false;

  // Background horizon parallax
  private skyOffset = 0;
  private animTime = 0;
  private raceElapsed = 0;

  // Smoothly interpolated rivals & spectate camera
  private rivals = new Map<string, InterpolatedRival>();
  private gaugesOnTop = false;

  constructor() {
    super('RacingScene');
  }

  public setVirtualControls(controls: {
    left: boolean;
    right: boolean;
    gas: boolean;
    brake: boolean;
  }): void {
    this.virtualControls = controls;
  }

  /** Moves the gauges clear of on-screen pedals. */
  public setGaugesOnTop(onTop: boolean): void {
    this.gaugesOnTop = onTop;
    this.layoutHud();
  }

  public setBridge(
    myId: string | null,
    spectateTargetId: string | null,
    theme: ThemeId,
    companyName: string,
    callbacks: RacingSceneCallbacks,
  ): void {
    this.myId = myId;
    this.spectateTargetId = spectateTargetId;
    this.themeId = theme;
    this.companyName = companyName;
    this.callbacks = callbacks;
  }

  public create(): void {
    this.setupViewport('#09051d');

    this.skyGfx = this.add.graphics().setDepth(1);
    this.roadGfx = this.add.graphics().setDepth(2);
    this.carGfx = this.add.graphics().setDepth(5);
    this.hudGfx = this.add.graphics().setDepth(20);
    this.roadGlow = new GlowPool(this, 3);
    this.carGlow = new GlowPool(this, 6);
    this.weather = new RoadWeather(this, 8);
    this.confetti = new ConfettiCannon(this, 26);

    this.speedText = this.add
      .text(0, 0, '0', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#36e8ff',
        stroke: '#050a18',
        strokeThickness: 4,
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    this.mphUnitText = this.add
      .text(0, 0, 'MPH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    this.gearBadgeText = this.add
      .text(0, 0, 'G1', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#050a18',
        backgroundColor: '#ffd93d',
        padding: { x: 7, y: 3 },
      })
      .setOrigin(1, 0.5)
      .setDepth(22);

    this.statusHintText = this.add
      .text(0, 0, '↑ GAS  •  ←/→ STEER  •  ↓ BRAKE', {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#9fb5d9',
      })
      .setOrigin(0.5, 0.5)
      .setDepth(22);

    this.progressTitleText = this.add
      .text(0, 0, 'TRACK PROGRESS', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0, 0.5)
      .setDepth(22);

    this.progressLapText = this.add
      .text(0, 0, 'LAP 1 / 2', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(1, 0.5)
      .setDepth(22);

    this.turnWarningText = this.add
      .text(640, 24, '', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffd93d',
        backgroundColor: 'rgba(6,11,24,0.85)',
        padding: { x: 12, y: 5 },
      })
      .setOrigin(0.5, 0)
      .setDepth(24)
      .setVisible(false);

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

  protected onReduceEffects(): void {
    this.roadGlow.enabled = false;
    this.carGlow.enabled = false;
    this.weather.enabled = false;
  }

  private layoutHud(): void {
    const w = this.viewW;
    const h = this.viewH;
    const boxW = 240;
    const boxH = 104;
    const bx = w - boxW - 14;
    const by = this.gaugesOnTop ? 14 : h - boxH - 14;

    this.speedText?.setPosition(bx + 16, by + 51);
    this.mphUnitText?.setPosition(bx + 98, by + 55);
    this.gearBadgeText?.setPosition(bx + boxW - 14, by + 51);
    this.statusHintText?.setPosition(bx + boxW / 2, by + boxH - 14);

    const pW = this.compact ? w - boxW - 42 : 310;
    const pH = 58;
    const px = 14;
    const py = this.gaugesOnTop ? 14 : h - pH - 14;
    this.progressTitleText?.setPosition(px + 14, py + 14);
    this.progressLapText?.setPosition(px + pW - 14, py + 14);

    this.centerBanner?.setPosition(w * 0.5, h * 0.34);
  }

  public syncState(state: RacingStateSnapshot): void {
    if (state.server_now_ms !== this.latestState?.server_now_ms) {
      this.serverClockOffsetMs = state.server_now_ms - Date.now();
    }
    this.latestState = state;

    if (state.started_at_ms !== this.raceStartedAt) this.resetForNewRace(state.started_at_ms);

    const myRacer = state.racers.find((r) => r.player_id === this.myId);
    if (myRacer && !this.initializedLocal) {
      this.initializedLocal = true;
      this.car.progress = myRacer.progress;
      this.car.laneX = myRacer.lane_x;
      this.car.speed = myRacer.speed;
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
          finished: r.finished,
        });
      } else {
        existing.targetProgress = r.progress;
        existing.targetLaneX = r.lane_x;
        existing.targetSpeed = r.speed;
        existing.boosting = r.boosting;
        existing.spinning = r.spinning;
        existing.finished = r.finished;
      }
    }
    // Anyone who left the room must not linger as an invisible car to crash into
    for (const id of this.rivals.keys()) {
      if (!state.racers.some((r) => r.player_id === id)) this.rivals.delete(id);
    }
  }

  /** "Race again" keeps this scene mounted, so everything from the last race has to go. */
  private resetForNewRace(startedAt: number): void {
    this.raceStartedAt = startedAt;
    this.initializedLocal = false;
    this.car = newCar();
    this.localLap = 1;
    this.rivals.clear();
    this.hitCooldowns.clear();
    this.fxParticles = [];
    this.raceElapsed = 0;
    this.lastCountdownNum = 4;
    this.goSoundPlayed = false;
    this.celebrated = false;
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
      if (rv.finished) {
        // The server parks finishers on the line; let them roll on out of everyone's way
        rv.speed = Math.max(130, rv.speed - dt * 20);
        rv.progress += rv.speed * SPEED_TO_UNITS * dt;
        continue;
      }
      const lerp = Math.min(1, dt * 11);
      // Keep rolling between updates; easing toward the last known spot would trail by a car length
      if (state.phase === 'racing') {
        rv.targetProgress += rv.targetSpeed * SPEED_TO_UNITS * dt;
        rv.progress += rv.targetSpeed * SPEED_TO_UNITS * dt;
      }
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
      this.car.speed = Math.max(40, this.car.speed - dt * 65);
      this.car.progress += this.car.speed * SPEED_TO_UNITS * dt * 0.4;
      this.car.boostTimer = 0;
      this.car.spinTimer = 0;
    }

    // Determine whose chase cam we are rendering (my car if racing, or chosen spectate target / race leader)
    let camProgress = this.car.progress;
    let camLaneX = this.car.laneX;
    let camSpeed = this.car.speed;
    let camBoosting = this.car.boostTimer > 0;
    let camSpinning = this.car.spinTimer > 0;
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

    // Update horizon curve parallax & spark particles
    const curSeg = sampleTrack(state.track, camProgress);
    this.skyOffset += curSeg.curve * camSpeed * dt * 0.0045;
    for (let i = this.fxParticles.length - 1; i >= 0; i--) {
      const p = this.fxParticles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      if (p.age >= p.maxAge) this.fxParticles.splice(i, 1);
    }

    if (myRacer?.finished && !this.celebrated) {
      this.celebrated = true;
      if (state.racers.indexOf(myRacer) < 3) this.throwConfetti();
    }
    this.confetti.update(dt);

    this.roadGlow.begin();
    this.carGlow.begin();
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
    this.roadGlow.end();
    this.carGlow.end();
    this.weather.update(
      dt,
      getTheme(this.themeId).phaser.motif,
      camSpeed / MAX_NORMAL_SPEED,
      curSeg.curve * (camSpeed / MAX_NORMAL_SPEED),
      this.viewW,
      this.viewH * 0.44,
    );
  }

  private throwConfetti(): void {
    const pal = getTheme(this.themeId).phaser;
    this.confetti.celebrate(this.viewW, this.viewH, [pal.primary, pal.secondary, pal.gold, pal.green]);
  }

  private get compact(): boolean {
    return this.viewW < 700;
  }

  private get carY(): number {
    return this.viewH - 76;
  }

  private updateCountdownBanner(state: RacingStateSnapshot): void {
    const place = state.racers.findIndex((r) => r.player_id === this.myId && r.finished) + 1;
    if (place > 0) {
      this.centerBanner
        .setText(place === 1 ? 'YOU WIN!' : `P${place} OF ${state.racers.length}`)
        .setColor(place <= 3 ? '#ffd93d' : '#f4f8ff')
        .setVisible(true);
      return;
    }
    if (state.phase === 'countdown' && state.phase_ends_at_ms) {
      // No state arrives during the countdown, so estimate server time from the local clock
      const msLeft = state.phase_ends_at_ms - (Date.now() + this.serverClockOffsetMs);
      const sec = Math.max(1, Math.ceil(msLeft / 1000));
      if (sec > 3) {
        this.centerBanner.setText('GET READY').setColor('#f4f8ff').setVisible(true);
      } else {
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
      } else if (this.car.boostTimer > 1.35) {
        this.centerBanner.setText('TURBO BOOST!').setColor('#38f9ff').setVisible(true);
      } else if (this.car.spinTimer > 0.25) {
        this.centerBanner.setText('OIL SPIN!').setColor('#ff4fd8').setVisible(true);
      } else if (this.offRoad && this.car.speed > 60) {
        this.centerBanner.setText('OFF TRACK').setColor('#ffd93d').setVisible(true);
      } else {
        this.centerBanner.setVisible(false);
      }
    } else {
      this.centerBanner.setVisible(false);
    }
  }

  private stepLocalCarPhysics(dt: number, nowTimeMs: number, track: RacingTrack): void {
    const accelPressed = Boolean(this.keyUp?.isDown || this.keyW?.isDown || this.virtualControls.gas);
    const brakePressed = Boolean(this.keyDown?.isDown || this.keyS?.isDown || this.virtualControls.brake);
    const leftPressed = Boolean(this.keyLeft?.isDown || this.keyA?.isDown || this.virtualControls.left);
    const rightPressed = Boolean(this.keyRight?.isDown || this.keyD?.isDown || this.virtualControls.right);

    this.braking = brakePressed;
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    this.bumpCooldown = Math.max(0, this.bumpCooldown - dt);
    this.squealCooldown = Math.max(0, this.squealCooldown - dt);

    // Decrement object hit cooldowns
    for (const [id, rem] of this.hitCooldowns.entries()) {
      if (rem - dt <= 0) this.hitCooldowns.delete(id);
      else this.hitCooldowns.set(id, rem - dt);
    }

    const steer = (rightPressed ? 1 : 0) - (leftPressed ? 1 : 0);
    const others = [...this.rivals]
      .filter(([id, rival]) => id !== this.myId && !rival.finished)
      .map(([, rival]) => rival);
    updateDraft(this.car, others, dt);
    const { sliding, offRoad } = stepCar(
      this.car,
      { steer, gas: accelPressed, brake: brakePressed },
      track,
      dt,
      this.animTime,
    );
    this.sliding = sliding;
    this.offRoad = offRoad;
    if (sliding || offRoad) this.kickUpDust(offRoad, dt);
    if (sliding && this.squealCooldown <= 0) {
      this.squealCooldown = 0.42;
      sound.play('tire_squeal');
    }
    if (offRoad && this.car.speed > 50) this.shakeTimer = Math.max(this.shakeTimer, 0.05);

    for (const rival of others) {
      const contact = bumpCar(this.car, rival, dt);
      if (!contact || this.bumpCooldown > 0) continue;
      this.bumpCooldown = 0.4;
      this.shakeTimer = contact === 'rear' ? 0.24 : 0.14;
      this.spawnCarBurst(0xffb03a, contact === 'rear' ? 12 : 7);
      sound.play('car_bump');
    }

    const totalDist = track.lap_length * track.total_laps;

    // Check lap crossing chime
    const newLap = Math.min(
      track.total_laps,
      Math.floor(Math.max(0, this.car.progress) / track.lap_length) + 1,
    );
    if (newLap > this.localLap) {
      this.localLap = newLap;
      sound.play('lap_chime');
    }

    // Check collisions with deterministic track objects (Turbo Pads, Oil Slicks, Barriers, Traffic)
    const lapZ = ((this.car.progress % track.lap_length) + track.lap_length) % track.lap_length;
    for (const obj of track.objects) {
      if (this.hitCooldowns.has(obj.id)) continue;
      const objZ = this.effectiveObjectLapZ(obj, track.lap_length);
      let dz = Math.abs(objZ - lapZ);
      if (dz > track.lap_length * 0.5) dz = track.lap_length - dz;
      const dx = Math.abs(obj.lane_x - this.car.laneX);

      const hitZ = obj.kind === 'turbo_pad' ? 6.5 : 4.5;
      const hitX = obj.kind === 'turbo_pad' ? 0.34 : 0.27;

      if (dz < hitZ && dx < hitX) {
        this.hitCooldowns.set(obj.id, 1.3);
        if (obj.kind === 'turbo_pad') {
          this.car.boostTimer = 1.95;
          this.car.speed = Math.max(this.car.speed + 55, 205);
          this.spawnCarBurst(0x36e8ff, 12);
          sound.play('turbo_boost');
        } else if (obj.kind === 'oil_slick') {
          this.car.spinTimer = 0.95;
          this.car.speed *= 0.62;
          this.spawnCarBurst(0xb86bff, 14);
          sound.play('oil_spin');
        } else {
          // Barrier or Traffic Car crash!
          this.car.speed *= 0.32;
          this.car.boostTimer = 0;
          this.shakeTimer = 0.32;
          this.spawnCarBurst(0xff9f1c, 18);
          sound.play('crash');
        }
      }
    }

    // Broadcast telemetry to Rust server every ~75ms (or immediately on finish)
    if (nowTimeMs - this.lastTelemetryAt >= 75 || this.car.progress >= totalDist) {
      this.lastTelemetryAt = nowTimeMs;
      this.callbacks?.onTelemetry({
        progress: this.car.progress,
        lane_x: this.car.laneX,
        speed: this.car.speed,
        boosting: this.car.boostTimer > 0,
        spinning: this.car.spinTimer > 0,
      });
    }
  }

  private effectiveObjectLapZ(obj: TrackObjectDef, lapLength: number): number {
    return objectLapZ(obj, lapLength, this.raceElapsed);
  }

  /** Tyre smoke from the rear wheels, or whatever the verge is made of. */
  private kickUpDust(offRoad: boolean, dt: number): void {
    if (this.car.speed < 40 || Math.random() > dt * 60) return;
    const pal = getTheme(this.themeId).phaser;
    for (const side of [-1, 1]) {
      this.fxParticles.push({
        x: this.viewW * 0.5 + this.car.steer * 22 + side * 52 + (Math.random() - 0.5) * 14,
        y: this.carY + 26,
        vx: side * 40 - this.car.steer * 90 + (Math.random() - 0.5) * 60,
        vy: -70 - Math.random() * 80,
        age: 0,
        maxAge: 0.3 + Math.random() * 0.2,
        color: offRoad ? blendColor(pal.grassB, 0xffffff, 0.35) : 0xc9cfdf,
        size: offRoad ? 6 + Math.random() * 5 : 5 + Math.random() * 3,
      });
    }
  }

  // ============================================================================
  // 80s Pseudo-3D Pole Position / OutRun Raster Renderer
  // ============================================================================

  private renderPolePositionFrame(
    state: RacingStateSnapshot,
    carProgress: number,
    camLaneX: number,
    camSpeed: number,
    camBoosting: boolean,
    camSpinning: boolean,
    camCarColor: string,
    camRacerId: string | null,
  ): void {
    const w = this.viewW;
    const h = this.viewH;
    const camProgress = carProgress - CHASE_GAP;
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
    const place = (relZ: number, xAccum: number, yAccum: number) => {
      const scale = CAM_DEPTH / (relZ * 0.075);
      return {
        scale,
        screenX: w * 0.5 + shakeX + (xAccum * 0.35 - camLaneX * ROAD_HALF_W) * scale * w * 0.34,
        screenY: horizonY + shakeY + (CAM_HEIGHT - yAccum * 0.14) * scale * h * 0.24,
        roadW: ROAD_HALF_W * scale * w * 0.44,
      };
    };

    // Seed curve & hill derivatives with fractional progress through current segment
    // so curves and hills glide smoothly with zero segment-boundary shudder!
    const baseSample = sampleTrack(track, baseSegIndex * SEG_LEN);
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

      const sample = sampleTrack(track, worldZ);
      xAccum += dxAccum;
      dxAccum += sample.curve * 0.042;
      yAccum += dyAccum;
      dyAccum += sample.hill * 0.018;

      const { scale, screenX, screenY, roadW } = place(relZ, xAccum, yAccum);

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
        xAccum,
        yAccum,
        segIndex: baseSegIndex + i,
        worldLapZ: lapZ,
        hill: sample.hill,
      });
    }

    /** Exact spot on the road at a distance, so cars glide instead of stepping between segments. */
    const roadAt = (relZ: number) => {
      const idx = Math.floor((relZ - projected[0].z) / SEG_LEN);
      const near = projected[idx];
      const far = projected[idx + 1];
      if (!near || !far) return null;
      const t = (relZ - near.z) / SEG_LEN;
      const spot = place(
        relZ,
        Phaser.Math.Linear(near.xAccum, far.xAccum, t),
        Phaser.Math.Linear(near.yAccum, far.yAccum, t),
      );
      return spot.screenY > far.clipY + 2 ? null : { idx: idx + 1, ...spot };
    };

    // 3. Draw Road Segments Back-to-Front (Far -> Near)
    const rg = this.roadGfx;
    rg.clear();

    const pal = getTheme(this.themeId).phaser;
    const grassA = pal.grassA;
    const grassB = pal.grassB;
    const curbA = pal.curbA;
    const curbB = 0xf4f8ff;
    const fogCol = pal.skyStops[2];

    // Collect sprites (track objects + rival cars) bucketed by segment index for accurate painter's sorting!
    const spritesBySeg = new Map<number, Array<() => void>>();
    const pushSprite = (projIdx: number, drawFn: () => void) => {
      if (projIdx < 0 || projIdx >= projected.length) return;
      const arr = spritesBySeg.get(projIdx) ?? [];
      arr.push(drawFn);
      spritesBySeg.set(projIdx, arr);
    };

    // Hide pooled rival & billboard labels before placing visible ones
    this.rivalLabels.forEach((l) => l.setVisible(false));
    this.billboardLabels.forEach((l) => l.setVisible(false));
    let rivalLabelIdx = 0;
    let billboardLabelIdx = 0;
    const humorBillboards = getHumorPack(this.themeId, this.companyName).racingBillboards;

    // Place Track Objects (Turbo Pads, Oil Slicks, Barriers, Traffic Cars)
    const camLapZ = ((camProgress % track.lap_length) + track.lap_length) % track.lap_length;
    for (const obj of track.objects) {
      const objLapZ = this.effectiveObjectLapZ(obj, track.lap_length);
      let relZ = objLapZ - camLapZ;
      if (relZ < -track.lap_length * 0.5) relZ += track.lap_length;
      if (relZ <= 5) continue;
      const p = roadAt(relZ);
      if (!p) continue;
      const sx = p.screenX + obj.lane_x * p.roadW;
      const sy = p.screenY;
      const wScale = p.roadW * 0.24;

      pushSprite(p.idx, () => this.drawTrackObject(rg, obj.kind, sx, sy, wScale));
    }

    // Place Live Coworker Rival Cars
    for (const r of state.racers) {
      if (r.player_id === camRacerId) continue;
      const rv = this.rivals.get(r.player_id);
      const rProg = rv ? rv.progress : r.progress;
      const rLaneX = rv ? rv.laneX : r.lane_x;
      const relZ = rProg - camProgress;
      if (relZ <= 7) continue;
      const p = roadAt(relZ);
      if (!p) continue;
      const sx = p.screenX + rLaneX * p.roadW;
      const sy = p.screenY;
      const carW = Math.max(9, p.roadW * CAR_ROAD_SHARE);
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

      pushSprite(p.idx, () => {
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
      const distFog = Phaser.Math.Clamp((i - 40) / (DRAW_SEGS - 34), 0, 1);
      const fogT = distFog * distFog * 0.42;

      // 3A. Grass shoulder band with atmospheric horizon haze
      rg.fillStyle(blendColor(alt ? grassA : grassB, fogCol, fogT), 1);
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
        blendColor(alt ? curbA : curbB, fogCol, fogT * 0.6),
      );

      // 3C. Hill-Shaded Road Asphalt (uphill crests catch sunlit sheen, valleys deepen!)
      const hillLit = far.hill > 0.2 ? 0x262d47 : far.hill < -0.2 ? 0x151929 : 0x1e2438;
      const rawAsphalt = isStartLine ? 0xffffff : alt ? hillLit : (far.hill > 0.2 ? 0x2c3452 : 0x22283d);
      const asphaltCol = isStartLine ? rawAsphalt : blendColor(rawAsphalt, fogCol, fogT * 0.45);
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

      // 3D. Start/Finish Gantry Arch, Neon Highway Lamps & Roadside 80s Props
      const posMod = (n: number, m: number) => ((n % m) + m) % m;
      if (posMod(far.segIndex, 600) === 0 || (far.worldLapZ >= 0 && far.worldLapZ < SEG_LEN)) {
        this.drawStartGantry(rg, far.screenX, drawFarY, far.roadW, pal);
      } else if (posMod(far.segIndex, 16) === 8) {
        this.drawHighwayLampPair(rg, far.screenX, drawFarY, far.roadW, pal, far.segIndex);
      } else if (posMod(far.segIndex, 7) === 0) {
        const side = posMod(far.segIndex, 14) === 0 ? -1 : 1;
        const propX = far.screenX + side * far.roadW * 1.48;
        const propSize = far.roadW * 0.36;
        if (posMod(far.segIndex, 21) === 0) {
          const msg = humorBillboards[Math.abs(Math.floor(far.segIndex / 21)) % humorBillboards.length];
          billboardLabelIdx = this.drawBillboard(
            rg,
            propX,
            drawFarY,
            propSize,
            pal,
            msg,
            billboardLabelIdx,
          );
        } else {
          this.drawRoadsideTree(rg, propX, drawFarY, propSize, pal);
        }
      }

      // 3E. Objects & Rival Cars at this depth
      const bucket = spritesBySeg.get(i);
      if (bucket) {
        for (const drawFn of bucket) drawFn();
      }
    }

    // Headlight pool on the asphalt ahead of the car
    this.roadGlow.add(w * 0.5 + shakeX, this.carY - 100, 250, 0xfff1cf, 0.26, 0.42);

    // 4. Foreground Chase-Cam Player Car + Turbo Speed Lines
    this.drawPlayerCar(w, h, camCarColor, camSpeed, camBoosting, camSpinning, shakeX, shakeY);

    // 4B. Corner warning: gold for a bend, red with a target speed when you are carrying too much
    let ahead = 0;
    for (const dz of [30, 60, 90, 125]) {
      const { curve } = sampleTrack(track, carProgress + dz);
      if (Math.abs(curve) > Math.abs(ahead)) ahead = curve;
    }
    const limit = cornerSpeed(ahead);
    const tooFast = limit < MAX_NORMAL_SPEED * 0.97 && camSpeed > limit + 4;
    if (state.phase === 'racing' && Math.abs(ahead) >= 0.55 && camSpeed > 50) {
      const call = tooFast ? `BRAKE TO ${Math.round(limit / 5) * 5}` : 'CORNER';
      this.turnWarningText
        .setPosition(w * 0.5, this.compact ? 134 : 20)
        .setText(ahead > 0 ? `${call}  ►►` : `◄◄  ${call}`)
        .setColor(tooFast ? '#ffffff' : pal.goldCss)
        .setBackgroundColor(tooFast ? 'rgba(214,32,62,0.92)' : 'rgba(6,11,24,0.85)')
        .setVisible(!tooFast || Math.sin(this.animTime * 16) > -0.5);
    } else {
      this.turnWarningText.setVisible(false);
    }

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
    g.fillTriangle(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2);
    g.fillTriangle(x1 - w1, y1, x2 + w2, y2, x2 - w2, y2);
  }

  private drawRacingSky(w: number, h: number, hy: number): void {
    const g = this.skyGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;
    const stops = [
      { stop: 0, col: pal.skyStops[0] },
      { stop: 0.42, col: pal.skyStops[1] },
      { stop: 0.78, col: pal.skyStops[2] },
      { stop: 1, col: pal.skyStops[3] },
    ];

    for (let i = 0; i < stops.length - 1; i++) {
      const y0 = Math.floor(hy * stops[i].stop);
      const y1 = Math.ceil(hy * stops[i + 1].stop) + 1;
      g.fillStyle(stops[i].col, 1);
      g.fillGradientStyle(stops[i].col, stops[i].col, stops[i + 1].col, stops[i + 1].col, 1);
      g.fillRect(0, y0, w, Math.max(1, y1 - y0));
    }

    // Retro striped sun / moon with soft atmospheric halo
    const sunX = w * 0.5 - ((this.skyOffset * 140) % (w * 0.8));
    const sunR = Math.min(w, h) * 0.11;
    const sunY = hy - sunR * 0.25;
    for (let i = 0; i < 46; i++) {
      const s = ((i + 1) * 2654435761) >>> 0;
      const starX = (((s & 0xffff) / 65535) * w - this.skyOffset * 60 + w * 40) % w;
      const starY = ((s >>> 16) / 65535) * hy * 0.62;
      g.fillStyle(0xffffff, (0.25 + 0.5 * Math.abs(Math.sin(this.animTime * 1.3 + i))) * (1 - starY / (hy * 0.7)));
      g.fillCircle(starX, starY, i % 6 === 0 ? 1.7 : 1);
    }
    // Low sun: soft halo in the sky and a long reflection down the road
    this.roadGlow.add(sunX, sunY, sunR * 3.4, pal.horizonGlow, 0.5);
    this.roadGlow.add(w * 0.5 + (sunX - w * 0.5) * 0.6, hy + h * 0.13, h * 0.2, pal.horizonGlow, 0.24, 1.3);
    g.fillStyle(pal.gold, 0.94);
    g.fillCircle(sunX, sunY, sunR);
    g.fillStyle(stops[2].col, 0.82);
    for (let i = 0; i < 4; i++) {
      g.fillRect(sunX - sunR - 2, sunY + sunR * (0.14 + i * 0.18), sunR * 2 + 4, 2 + i * 1.4);
    }

    // Far range, hazier and slower, with snow on the peaks in the cold themes
    const snowy = pal.motif === 'holiday_lights' || pal.motif === 'snowflakes';
    const farStep = (w + 260) / 9;
    const farShift = ((this.skyOffset * 150) % farStep + farStep) % farStep;
    const farBase = Math.floor((this.skyOffset * 150) / farStep);
    const farCol = blendColor(pal.mountainColor, pal.skyStops[2], 0.5);
    for (let i = -1; i <= 10; i++) {
      const idx = i + farBase;
      const px = i * farStep - farShift;
      const peak = 62 + Math.abs(Math.sin(idx * 2.17)) * 64;
      const half = farStep * (0.72 + 0.3 * Math.abs(Math.cos(idx * 1.31)));
      g.fillStyle(farCol, 1);
      g.fillTriangle(px - half, hy + 2, px + half, hy + 2, px, hy - peak);
      if (!snowy) continue;
      g.fillStyle(blendColor(0xf6f4ff, pal.skyStops[3], 0.28), 0.95);
      g.fillTriangle(px - half * 0.34, hy - peak * 0.66, px + half * 0.34, hy - peak * 0.66, px, hy - peak);
      g.fillStyle(farCol, 1);
      g.fillTriangle(px - half * 0.2, hy - peak * 0.655, px + half * 0.02, hy - peak * 0.655, px - half * 0.09, hy - peak * 0.78);
      g.fillTriangle(px + half * 0.04, hy - peak * 0.655, px + half * 0.24, hy - peak * 0.655, px + half * 0.13, hy - peak * 0.75);
    }

    // Scrolling parallax mountain silhouettes
    const step = (w + 200) / 14;
    const shift = ((this.skyOffset * 260) % step + step) % step;
    const base = Math.floor((this.skyOffset * 260) / step);
    g.fillStyle(pal.mountainColor, 1);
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

    // Soft atmospheric horizon bloom + glow line
    g.fillStyle(pal.horizonGlow, 0.14);
    g.fillRect(0, hy - 14, w, 16);
    g.lineStyle(2, pal.horizonGlow, 0.62);
    g.lineBetween(0, hy, w, hy);
    g.fillStyle(pal.grassA, 1);
    g.fillRect(0, hy, w, h - hy + 2);
  }

  private drawHighwayLampPair(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    y: number,
    roadW: number,
    pal: PhaserThemePalette,
    segIndex: number,
  ): void {
    const poleH = roadW * 0.62;
    if (poleH < 5) return;
    const festive = pal.motif === 'holiday_lights';
    const postW = Math.max(1.5, roadW * 0.036);
    const headY = y - poleH * 0.95;
    const lampCol = festive ? 0xffdf9e : pal.primary;
    for (const side of [-1, 1]) {
      const px = cx + side * roadW * 1.24;
      const armX = cx + side * roadW * 1.02;
      g.fillStyle(festive ? 0xf6f1ea : 0x475569, 1);
      g.fillRect(px - postW / 2, y - poleH, postW, poleH);
      if (festive && poleH > 40) {
        // Candy-cane stripes
        g.fillStyle(0xe0283c, 1);
        const stripe = poleH / 9;
        for (let i = 0; i < 9; i += 2) {
          const sy = y - poleH + i * stripe;
          g.fillTriangle(px - postW / 2, sy + stripe * 0.5, px + postW / 2, sy, px + postW / 2, sy + stripe);
          g.fillTriangle(px - postW / 2, sy + stripe * 0.5, px + postW / 2, sy + stripe, px - postW / 2, sy + stripe * 1.5);
        }
      }
      g.lineStyle(Math.max(1.2, postW * 0.8), festive ? 0xf6f1ea : 0x94a3b8, 1);
      g.lineBetween(px, y - poleH, armX, headY);
      g.fillStyle(0xfffaf0, 1);
      g.fillCircle(armX, headY, Math.max(1.2, roadW * 0.034));
      // Far lamps bloom; close ones settle down so they never wash out the frame
      const near = Phaser.Math.Clamp(roadW / 500, 0, 1);
      this.roadGlow.add(armX, headY, Phaser.Math.Clamp(roadW * 0.26, 7, 78), lampCol, 0.8 - near * 0.35);
      this.roadGlow.add(armX - side * roadW * 0.2, y, Math.min(roadW * 0.6, 260), lampCol, 0.24 - near * 0.12, 0.2);
    }

    // Bulbs strung across the road, on every other lamp pair
    if (!festive || roadW < 26 || Math.abs(Math.round(segIndex / 16)) % 2 === 1) return;
    const bulbs = [0xff4757, 0xffc857, 0x4fe39a, 0x6bb8ff];
    const span = roadW * 2.04;
    const sag = poleH * 0.2;
    const at = (t: number) => ({ x: cx - span / 2 + span * t, y: headY + sag * 4 * t * (1 - t) });
    g.lineStyle(Math.max(1, roadW * 0.006), 0x141022, 0.9);
    for (let i = 0; i < 12; i++) {
      const p = at(i / 12);
      const q = at((i + 1) / 12);
      g.lineBetween(p.x, p.y, q.x, q.y);
    }
    for (let i = 0; i < 11; i++) {
      const p = at((i + 1) / 12);
      const r = Phaser.Math.Clamp(roadW * 0.018, 1.2, 9);
      const col = bulbs[i % bulbs.length];
      const twinkle = 0.7 + 0.3 * Math.sin(this.animTime * 4 + i * 1.9);
      g.fillStyle(col, 1);
      g.fillCircle(p.x, p.y + r, r);
      this.roadGlow.add(p.x, p.y + r, r * 6, col, 0.75 * twinkle);
    }
  }

  private drawStartGantry(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    y: number,
    roadW: number,
    pal: PhaserThemePalette,
  ): void {
    const postW = Math.max(3, roadW * 0.08);
    const archH = Math.max(18, roadW * 0.72);
    g.fillStyle(0xdbeafe, 1);
    g.fillRect(cx - roadW * 1.15 - postW, y - archH, postW, archH);
    g.fillRect(cx + roadW * 1.15, y - archH, postW, archH);
    // Overhead banner bar
    const barH = Math.max(8, archH * 0.24);
    g.fillStyle(pal.panelBg, 0.96);
    g.fillRect(cx - roadW * 1.18, y - archH, roadW * 2.36, barH);
    g.lineStyle(2, pal.primary, 0.95);
    g.strokeRect(cx - roadW * 1.18, y - archH, roadW * 2.36, barH);
    this.roadGlow.beam(cx - roadW * 1.18, y - archH + barH, cx + roadW * 1.18, y - archH + barH, barH * 1.6, pal.primary, 0.5);
    const sq = barH / 3;
    if (sq < 3) return;
    // Checkered banner face
    for (let i = 0; i < Math.floor((roadW * 2.36) / sq); i++) {
      for (let row = 0; row < 3; row++) {
        if ((i + row) % 2 === 0) continue;
        g.fillStyle(0xffffff, 0.9);
        g.fillRect(cx - roadW * 1.18 + i * sq, y - archH + row * sq, sq, sq);
      }
    }
  }

  private drawRoadsideTree(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    pal: PhaserThemePalette,
  ): void {
    if (size < 5) return;
    g.fillStyle(0x051412, 0.42);
    g.fillEllipse(x + size * 0.16, y + 1, size * 0.9, size * 0.22);
    g.fillStyle(0x4a2f1d, 1);
    g.fillRect(x - size * 0.1, y - size * 0.35, size * 0.2, size * 0.35);
    // 3D split sunlit-left / shadowed-right seasonal canopy
    g.fillStyle(pal.golfTreeDark, 1);
    g.fillTriangle(x, y - size * 0.3, x + size * 0.55, y - size * 0.3, x, y - size * 1.3);
    g.fillStyle(pal.golfTreeLit, 1);
    g.fillTriangle(x - size * 0.55, y - size * 0.3, x, y - size * 0.3, x, y - size * 1.3);
    g.fillStyle(pal.golfTreeDark, 1);
    g.fillTriangle(x, y - size * 0.65, x + size * 0.42, y - size * 0.65, x, y - size * 1.52);
    g.fillStyle(pal.golfTreeTip, 1);
    g.fillTriangle(x - size * 0.42, y - size * 0.65, x, y - size * 0.65, x, y - size * 1.52);
    if (pal.motif !== 'holiday_lights' || size < 12) return;
    // Trimmed tree: a star on top and coloured lights along the branches
    g.fillStyle(0xfff2c4, 1);
    g.fillCircle(x, y - size * 1.54, size * 0.06);
    this.roadGlow.add(x, y - size * 1.54, size * 0.4, 0xffdf9e, 0.8);
    const bulbs = [0xff4757, 0xffc857, 0x6bb8ff];
    for (let i = 0; i < 7; i++) {
      const upper = i >= 4;
      const spread = upper ? 0.3 : 0.44;
      const bx = x + ((upper ? i - 5 : i - 1.5) / (upper ? 1 : 1.5)) * size * spread;
      const by = y - size * (upper ? 0.72 : 0.38);
      g.fillStyle(bulbs[i % 3], 1);
      g.fillCircle(bx, by, size * 0.035);
      this.roadGlow.add(bx, by, size * 0.2, bulbs[i % 3], 0.55 + 0.3 * Math.sin(this.animTime * 3 + i * 2 + x * 0.01));
    }
  }

  private drawBillboard(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    size: number,
    pal: PhaserThemePalette,
    slogan: string,
    labelIdx: number,
  ): number {
    if (size < 7) return labelIdx;
    const bw = size * 1.68;
    const bh = size * 0.66;
    g.fillStyle(0x93a9d1, 1);
    g.fillRect(x - bw * 0.32, y - size * 0.58, Math.max(2, size * 0.08), size * 0.58);
    g.fillRect(x + bw * 0.24, y - size * 0.58, Math.max(2, size * 0.08), size * 0.58);
    const boardY = y - size * 0.58 - bh;
    g.fillStyle(pal.panelBg, 0.96);
    g.fillRoundedRect(x - bw * 0.5, boardY, bw, bh, 4);
    g.lineStyle(2, pal.secondary, 0.95);
    g.strokeRoundedRect(x - bw * 0.5, boardY, bw, bh, 4);
    this.roadGlow.add(x, boardY + bh * 0.5, bw * 0.95, pal.secondary, 0.26, 0.6);

    if (size >= 34 && labelIdx < 6) {
      if (labelIdx >= this.billboardLabels.length) {
        this.billboardLabels.push(
          this.add
            .text(0, 0, '', {
              fontFamily: '"Orbitron", sans-serif',
              fontSize: '10px',
              fontStyle: 'bold',
              color: '#ffd93d',
            })
            .setOrigin(0.5)
            .setDepth(10),
        );
      }
      const lbl = this.billboardLabels[labelIdx];
      const fontPx = Phaser.Math.Clamp(Math.round(bh * 0.25), 8, 13);
      lbl
        .setText(slogan)
        .setFontSize(fontPx)
        .setColor(pal.goldCss)
        .setPosition(x, boardY + bh * 0.5)
        .setVisible(true);
      lbl.setScale(Math.min(1, (bw * 0.9) / lbl.width));
      return labelIdx + 1;
    }

    g.fillStyle(pal.primary, 0.78);
    g.fillRect(x - bw * 0.36, boardY + bh * 0.36, bw * 0.72, Math.max(2, bh * 0.24));
    return labelIdx;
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
      this.roadGlow.add(sx, sy, size * 1.9, 0x38f9ff, 0.55 * pulse, 0.42);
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
      if (blink) this.roadGlow.add(sx, sy - bh - size * 0.12, size * 0.9, 0xffb03a, 0.6);
    } else {
      // Traffic Pace Car (yellow retro sedan)
      this.drawRivalCar(g, sx, sy, size * (CAR_ROAD_SHARE / 0.24), 0xfbbf24, false);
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
    for (const side of [-0.3, 0.3]) this.roadGlow.add(sx + w * side, sy - h * 0.41, w * 0.34, 0xff2e55, 0.6);
    if (boosting) {
      this.roadGlow.add(sx, sy, w * 0.6, 0x38f9ff, 0.6);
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

    const cx = w * 0.5 + shakeX + this.car.steer * 22;
    const bounce = speed > 15 ? Math.sin(this.animTime * 22) * 0.9 : 0;
    const cy = this.carY + shakeY + bounce;
    const carColor = hexToNum(colorHex, 0x38f9ff);
    const lean = spinning ? Math.sin(this.animTime * 26) * 26 : this.car.steer * 10;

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

    // Ground shadow + subtle tire drift skid ribbons when cornering hard or spinning
    if (this.car.draft > 0.35 && !boosting) {
      // Slipstream: air rushing past on both sides
      for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const t = (this.animTime * 2.4 + i * 0.37) % 1;
        g.lineStyle(2, 0xffffff, 0.4 * this.car.draft * (1 - t));
        const x = cx + side * (60 + t * 74 + (i % 3) * 9);
        g.lineBetween(x, cy - 66 + t * 84, x + side * 10, cy - 40 + t * 100);
      }
    }
    if (this.sliding || spinning) {
      g.fillStyle(0x050812, 0.48);
      g.fillRect(cx - 56, cy + 28, 12, 22);
      g.fillRect(cx + 44, cy + 28, 12, 22);
    }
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
    for (const lx of [cx - 35, cx + 35]) {
      this.carGlow.add(lx, cy + 9, this.braking ? 62 : 34, 0xff2e55, this.braking ? 0.85 : 0.45);
    }

    // Dual Exhaust Pipes + Afterburner Turbo Flames!
    g.fillStyle(0x1f293d, 1);
    g.fillCircle(cx - 14, cy + 20, 6);
    g.fillCircle(cx + 14, cy + 20, 6);
    if (boosting) {
      const flameLen = 22 + Math.sin(this.animTime * 45) * 9;
      this.carGlow.add(cx, cy + 34, 96, 0x38f9ff, 0.75, 0.7);
      for (const fx of [cx - 14, cx + 14]) {
        g.fillStyle(0x38f9ff, 0.95);
        g.fillTriangle(fx - 7, cy + 22, fx + 7, cy + 22, fx, cy + 22 + flameLen);
        g.fillStyle(0xff2e88, 0.9);
        g.fillTriangle(fx - 4, cy + 22, fx + 4, cy + 22, fx, cy + 22 + flameLen * 0.65);
      }
    }

    // Impact / Oil-Spin / Boost Spark Particles around rear chassis
    for (const p of this.fxParticles) {
      const alpha = Math.max(0, 1 - p.age / p.maxAge);
      g.fillStyle(p.color, alpha);
      g.fillCircle(p.x, p.y, p.size * (0.5 + 0.5 * alpha));
    }
  }

  private spawnCarBurst(color: number, count: number): void {
    const cx = this.viewW * 0.5 + this.car.steer * 22;
    const cy = this.carY;
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 0.15 - Math.random() * Math.PI * 0.7;
      const spd = 110 + Math.random() * 220;
      this.fxParticles.push({
        x: cx + (Math.random() - 0.5) * 90,
        y: cy + (Math.random() - 0.5) * 20,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        age: 0,
        maxAge: 0.35 + Math.random() * 0.25,
        color: i % 3 === 0 ? 0xffd93d : color,
        size: 3 + Math.random() * 3.5,
      });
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
    const pal = getTheme(this.themeId).phaser;

    // 1. Bottom-Right Motorsport Digital Speedometer & 18-Segment LED Tachometer
    const boxW = 240;
    const boxH = 104;
    const bx = w - boxW - 14;
    const by = this.gaugesOnTop ? 14 : h - boxH - 14;

    drawArcadeBezel(
      g,
      bx,
      by,
      boxW,
      boxH,
      boosting ? pal.secondary : pal.primary,
      pal,
      12,
      boosting,
    );

    // 18-segment LED RPM tachometer bar at top of bezel
    const rpmFrac = Phaser.Math.Clamp(speed / MAX_TURBO_SPEED, 0, 1);
    const barX = bx + 14;
    const barY = by + 13;
    const barW = boxW - 28;
    const barH = 12;
    const segs = 18;
    const gap = 2.5;
    const segW = (barW - gap * (segs - 1)) / segs;

    g.fillStyle(0x050914, 0.9);
    g.fillRoundedRect(barX - 2, barY - 2, barW + 4, barH + 4, 4);
    for (let i = 0; i < segs; i++) {
      const f = (i + 0.5) / segs;
      const sx = barX + i * (segW + gap);
      const lit = f <= rpmFrac;
      const col =
        boosting && lit
          ? pal.secondary
          : f > 0.8
            ? pal.danger
            : f > 0.6
              ? pal.gold
              : f > 0.35
                ? pal.green
                : pal.primary;
      g.fillStyle(lit ? col : pal.trackBg, lit ? 0.96 : 0.4);
      g.fillRoundedRect(sx, barY, segW, barH, 1.5);
    }

    // Subtle divider above footer hint
    g.lineStyle(1, 0xffffff, 0.08);
    g.lineBetween(bx + 12, by + boxH - 27, bx + boxW - 12, by + boxH - 27);

    const speedRounded = Math.round(speed);
    const gear = boosting
      ? 'TURBO'
      : speedRounded < 42
        ? 'G1'
        : speedRounded < 88
          ? 'G2'
          : speedRounded < 135
            ? 'G3'
            : 'G4';

    this.speedText
      .setPosition(bx + 16, by + 52)
      .setText(`${speedRounded}`)
      .setColor(boosting ? pal.secondaryCss : pal.primaryCss);
    this.mphUnitText
      .setPosition(bx + 16 + Math.max(48, this.speedText.width + 6), by + 57)
      .setColor(pal.textMutedCss);
    this.gearBadgeText
      .setPosition(bx + boxW - 14, by + 52)
      .setText(gear)
      .setBackgroundColor(boosting ? pal.secondaryCss : pal.goldCss);
    this.statusHintText
      .setPosition(bx + boxW / 2, by + boxH - 14)
      .setText(
        boosting
          ? '★ TURBO OVERDRIVE ★'
          : this.car.draft > 0.35
            ? 'SLIPSTREAM: PULL OUT TO PASS'
            : this.gaugesOnTop
              ? 'HOLD GAS  •  BRAKE FOR BENDS'
              : '↑ GAS  •  ←/→ STEER  •  ↓ BRAKE',
      )
      .setColor(boosting || this.car.draft > 0.35 ? pal.goldCss : pal.textMutedCss);

    // 2. Bottom-Left Live Race Progress Bar with Lap Header & Staggered Driver Dots
    const pW = this.compact ? w - boxW - 42 : 310;
    const pH = 58;
    const px = 14;
    const py = this.gaugesOnTop ? 14 : h - pH - 14;

    drawArcadeBezel(g, px, py, pW, pH, pal.primary, pal, 11, false);

    const myRacer = state.racers.find((r) => r.player_id === this.myId) ?? state.racers[0];
    this.progressTitleText.setPosition(px + 14, py + 14).setColor(pal.textMutedCss);
    this.progressLapText
      .setPosition(px + pW - 14, py + 14)
      .setText(`LAP ${myRacer?.lap ?? 1} / ${state.track.total_laps}`)
      .setColor(pal.goldCss);

    const lineX0 = px + 16;
    const lineX1 = px + pW - 16;
    const lineY = py + 38;
    g.lineStyle(4, pal.trackBg, 1);
    g.lineBetween(lineX0, lineY, lineX1, lineY);

    // Mid-point (Lap 2 marker) & Finish checkered tick
    const midX = (lineX0 + lineX1) / 2;
    g.lineStyle(1.5, pal.gold, 0.78);
    g.lineBetween(midX, lineY - 8, midX, lineY + 8);
    g.lineStyle(2.5, 0xffffff, 0.95);
    g.lineBetween(lineX1, lineY - 9, lineX1, lineY + 9);

    const totalDist = state.track.lap_length * state.track.total_laps;
    state.racers.forEach((r, idx) => {
      const prog =
        r.player_id === this.myId
          ? this.car.progress
          : (this.rivals.get(r.player_id)?.progress ?? r.progress);
      const frac = Phaser.Math.Clamp(prog / Math.max(1, totalDist), 0, 1);
      const dotX = Phaser.Math.Linear(lineX0, lineX1, frac);
      const isMe = r.player_id === this.myId;
      // Subtle vertical stagger so packs of cars remain distinct
      const dotY = isMe ? lineY : lineY + ((idx % 3) - 1) * 4.2;

      if (isMe) {
        g.fillStyle(pal.primary, 0.32);
        g.fillCircle(dotX, dotY, 9.5);
      }
      g.fillStyle(hexToNum(r.player_color), 1);
      g.fillCircle(dotX, dotY, isMe ? 6 : 4.2);
      g.lineStyle(isMe ? 1.8 : 1, isMe ? 0xffffff : 0x050a18, 0.95);
      g.strokeCircle(dotX, dotY, isMe ? 6 : 4.2);
    });
  }
}
