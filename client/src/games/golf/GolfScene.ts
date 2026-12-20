import Phaser from 'phaser';
import { sound } from '../../services/sound';
import type {
  GolfHole,
  GolfShotRecord,
  GolfStateSnapshot,
  MemberView,
  ThemeId,
  TrajectoryEvent,
} from '../../types/protocol';
import {
  defaultGolferAppearance,
  drawGolfer3D,
  shadeColor,
  type GolferPose,
} from './golferRenderer';
import { pickSceneryForHole, SceneryRenderer, type SceneryMeta } from './sceneryRenderer';

type MeterStage = 'idle' | 'power' | 'aim' | 'submitted';

export interface GolfSceneCallbacks {
  onSubmitShot: (power: number, aim: number) => void;
}

interface CamSpacePt {
  rx: number;
  fwd: number;
  up: number;
}

interface ProjectedPt {
  sx: number;
  sy: number;
  fwd: number;
  scale: number;
}

interface RenderItem {
  depth: number;
  draw: () => void;
}

const NEAR_PLANE = 1.2;
const SWING_IMPACT_DELAY = 0.18; // seconds from swing start to club-ball impact
const SWING_FOLLOW_DURATION = 0.34;

export class GolfScene extends Phaser.Scene {
  private callbacks: GolfSceneCallbacks | null = null;
  private latestState: GolfStateSnapshot | null = null;
  private members: MemberView[] = [];
  private myId: string | null = null;
  private themeId: ThemeId = 'holiday84';

  private renderedHoleSeed: number | null = null;
  private playedShotKey: string | null = null;
  private sceneryRenderer = new SceneryRenderer();
  private currentScenery: SceneryMeta = { kind: 'alpine_peaks', label: 'ALPINE PEAKS' };

  // Graphics layers
  private skyGfx!: Phaser.GameObjects.Graphics;
  private groundGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private windParticleGfx!: Phaser.GameObjects.Graphics;

  // Floating world labels (pooled / updated per frame)
  private floatingCallout!: Phaser.GameObjects.Text;
  private markerLabels: Phaser.GameObjects.Text[] = [];
  private yardLabels: Phaser.GameObjects.Text[] = [];

  // Wind Compass HUD (fixed top-left)
  private windHudGfx!: Phaser.GameObjects.Graphics;
  private windSpeedText!: Phaser.GameObjects.Text;
  private windDetailText!: Phaser.GameObjects.Text;
  private vistaBadgeText!: Phaser.GameObjects.Text;

  // Minimap (fixed top-right)
  private minimapGfx!: Phaser.GameObjects.Graphics;
  private minimapBallDot!: Phaser.GameObjects.Arc;

  // Dual-meter HUD (Strength -> Aim)
  private meterContainer!: Phaser.GameObjects.Container;
  private meterGfx!: Phaser.GameObjects.Graphics;
  private meterTitleText!: Phaser.GameObjects.Text;
  private meterHintText!: Phaser.GameObjects.Text;
  private powerValueText!: Phaser.GameObjects.Text;
  private aimValueText!: Phaser.GameObjects.Text;

  // Meter state
  private meterStage: MeterStage = 'idle';
  private powerPhase = 0;
  private aimPhase = 0;
  private lockedPower = 0.8;
  private lockedAim = 0.0;
  private currentTurnKey: string | null = null;

  // 3D Camera state (in world yards)
  private camX = -0.4;
  private camY = -9.6;
  private camZ = 3.2;
  private camYaw = 0;
  private camDownTilt = 0.145;

  private targetCamX = -0.4;
  private targetCamY = -9.6;
  private targetCamZ = 3.2;
  private targetCamYaw = 0;
  private targetCamDownTilt = 0.145;

  private peekingPin = false;
  private animTime = 0;

  // Deterministic shot playback
  private activeShot: GolfShotRecord | null = null;
  private shotAnimElapsed = 0; // includes SWING_IMPACT_DELAY
  private impactTriggered = false;
  private lastTriggeredEventIdx = -1;
  private currentBall = { x: 0, y: 0, z: 0 };
  private trailPoints: Array<{ x: number; y: number; z: number }> = [];
  private activeBursts: Array<{
    x: number;
    y: number;
    z: number;
    color: number;
    age: number;
    maxAge: number;
    maxRadiusYds: number;
  }> = [];

  constructor() {
    super('GolfScene');
  }

  public setBridge(
    myId: string | null,
    theme: ThemeId,
    members: MemberView[],
    callbacks: GolfSceneCallbacks,
  ): void {
    this.myId = myId;
    this.themeId = theme;
    this.members = members;
    this.callbacks = callbacks;
    if (this.latestState) {
      this.currentScenery = pickSceneryForHole(this.latestState.hole, this.themeId);
    }
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#070d1f');

    this.skyGfx = this.add.graphics().setDepth(1);
    this.groundGfx = this.add.graphics().setDepth(2);
    this.worldGfx = this.add.graphics().setDepth(4);
    this.fxGfx = this.add.graphics().setDepth(6);
    this.windParticleGfx = this.add.graphics().setDepth(7);

    this.floatingCallout = this.add
      .text(0, 0, '', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffd93d',
        stroke: '#050a18',
        strokeThickness: 5,
      })
      .setOrigin(0.5)
      .setDepth(18)
      .setVisible(false);

    // Wind Compass HUD fixed top-left
    this.windHudGfx = this.add.graphics().setDepth(30);
    this.windSpeedText = this.add
      .text(70, 95, 'WIND 0 MPH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#38f9ff',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);
    this.windDetailText = this.add
      .text(70, 111, 'CALM', {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#d2e2ff',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);
    this.vistaBadgeText = this.add
      .text(70, 131, 'ALPINE PEAKS', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        color: '#93a9d1',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);

    // Minimap fixed top-right
    this.minimapGfx = this.add.graphics().setDepth(30);
    this.minimapBallDot = this.add
      .circle(0, 0, 3.5, 0xffffff, 1)
      .setDepth(31)
      .setVisible(false);

    this.buildMeterHud();

    // Controls: SPACE / ENTER / Click to lock Strength then Aim; P to Peek Green
    this.input.keyboard?.on('keydown-SPACE', () => this.handleMeterAction());
    this.input.keyboard?.on('keydown-ENTER', () => this.handleMeterAction());
    this.input.keyboard?.on('keydown-P', () => {
      if (this.latestState?.phase === 'aiming') {
        this.peekingPin = !this.peekingPin;
        sound.play('click');
      }
    });
    this.input.on('pointerdown', () => this.handleMeterAction());

    this.scale.on('resize', () => {
      this.layoutFixedHud();
      if (this.latestState) {
        this.drawMinimap(this.latestState.hole);
      }
    });

    this.layoutFixedHud();

    if (this.latestState) {
      this.syncState(this.latestState, this.myId);
    }
  }

  private buildMeterHud(): void {
    this.meterContainer = this.add.container(0, 0).setDepth(40).setVisible(false);
    this.meterGfx = this.add.graphics();

    this.meterTitleText = this.add
      .text(0, -66, 'STEP 1 / 2 • LOCK STRENGTH TO PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#38f9ff',
      })
      .setOrigin(0.5);

    this.powerValueText = this.add
      .text(165, -34, 'STRENGTH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        color: '#ffd93d',
      })
      .setOrigin(1, 0.5);

    this.aimValueText = this.add
      .text(165, 14, 'AIM TO PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.meterHintText = this.add
      .text(0, 52, '[SPACE] OR CLICK TO LOCK  •  [P] PEEK GREEN', {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '11px',
        color: '#b5c8ea',
      })
      .setOrigin(0.5);

    this.meterContainer.add([
      this.meterGfx,
      this.meterTitleText,
      this.powerValueText,
      this.aimValueText,
      this.meterHintText,
    ]);
  }

  private layoutFixedHud(): void {
    if (!this.meterContainer) return;
    const w = this.scale.width;
    const h = this.scale.height;
    // Dock meters bottom-right on desktop so the golfer on the left-center tee is completely unobstructed
    if (w >= 860) {
      this.meterContainer.setPosition(w - 208, h - 98);
    } else {
      this.meterContainer.setPosition(w / 2, h - 96);
    }
  }

  public syncState(state: GolfStateSnapshot, myId: string | null): void {
    this.latestState = state;
    this.myId = myId;

    if (!this.skyGfx) return;

    if (this.renderedHoleSeed !== state.hole.seed) {
      this.renderedHoleSeed = state.hole.seed;
      this.currentScenery = pickSceneryForHole(state.hole, this.themeId);
      this.drawMinimap(state.hole);
      this.activeShot = null;
      this.playedShotKey = null;
      this.trailPoints = [];
      this.activeBursts = [];
      this.floatingCallout.setVisible(false);
      this.peekingPin = false;
      this.snapCameraBehindTee(state.hole);
    }

    const isMyTurn = state.phase === 'aiming' && state.active_player_id === myId;
    const turnKey = `${state.hole.hole_number}:${state.current_turn_index}:${state.active_player_id ?? ''}`;

    if (state.phase === 'aiming') {
      this.activeShot = null;
      this.trailPoints = [];
      this.floatingCallout.setVisible(false);
      this.currentBall = { x: 0, y: 0, z: 0 };

      if (this.currentTurnKey !== turnKey) {
        this.currentTurnKey = turnKey;
        this.snapCameraBehindTee(state.hole);
        if (isMyTurn) {
          this.meterStage = 'power';
          this.powerPhase = 0;
          this.aimPhase = 0;
          this.lockedPower = 0.8;
          this.lockedAim = 0;
          sound.play('turn_chime');
        } else {
          this.meterStage = 'idle';
        }
      }
      this.meterContainer.setVisible(isMyTurn && (this.meterStage === 'power' || this.meterStage === 'aim'));
    } else if (state.phase === 'shot_in_flight' && state.last_shot) {
      this.meterContainer.setVisible(false);
      this.meterStage = 'idle';
      this.peekingPin = false;

      const shotKey = `${state.hole.hole_number}:${state.current_hole_shots.length}:${state.last_shot.player_id}`;
      if (this.playedShotKey !== shotKey) {
        this.playedShotKey = shotKey;
        this.startShotPlayback(state.last_shot);
      }
    } else {
      // shot_summary / hole_summary / match_complete
      this.meterContainer.setVisible(false);
      this.meterStage = 'idle';
      this.peekingPin = false;
      if (state.last_shot) {
        this.currentBall = {
          x: state.last_shot.landing_x,
          y: state.last_shot.landing_y,
          z: 0,
        };
      }
    }
  }

  private snapCameraBehindTee(hole: GolfHole): void {
    const pinYaw = Math.atan2(hole.pin_x, hole.pin_y);
    const backDist = 9.4;
    this.camX = -Math.sin(pinYaw) * backDist - 0.35;
    this.camY = -Math.cos(pinYaw) * backDist;
    this.camZ = 3.15;
    this.camYaw = pinYaw;
    this.camDownTilt = 0.14;

    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this.targetCamZ = this.camZ;
    this.targetCamYaw = this.camYaw;
    this.targetCamDownTilt = this.camDownTilt;
  }

  private handleMeterAction(): void {
    if (!this.latestState || this.latestState.phase !== 'aiming') return;
    if (this.latestState.active_player_id !== this.myId) return;

    if (this.meterStage === 'power') {
      this.lockedPower = this.evalPowerMeter();
      this.meterStage = 'aim';
      this.aimPhase = 0;
      sound.play('meter_lock');
    } else if (this.meterStage === 'aim') {
      this.lockedAim = this.evalAimMeter();
      this.meterStage = 'submitted';
      this.meterContainer.setVisible(false);
      this.callbacks?.onSubmitShot(this.lockedPower, this.lockedAim);
    }
  }

  private evalPowerMeter(): number {
    const wave = (Math.sin(this.powerPhase - Math.PI / 2) + 1) / 2;
    return 0.08 + wave * 0.92;
  }

  private evalAimMeter(): number {
    return Math.sin(this.aimPhase);
  }

  private startShotPlayback(shot: GolfShotRecord): void {
    this.activeShot = shot;
    this.shotAnimElapsed = 0;
    this.impactTriggered = false;
    this.lastTriggeredEventIdx = -1;
    this.currentBall = { x: 0, y: 0, z: 0 };
    this.trailPoints = [];
    this.floatingCallout.setVisible(false);
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.animTime += dt;

    const state = this.latestState;
    if (!state) return;

    // 1. Update dual meters if aiming
    if (state.phase === 'aiming' && state.active_player_id === this.myId) {
      if (this.meterStage === 'power') {
        this.powerPhase += dt * 3.0;
      } else if (this.meterStage === 'aim') {
        this.aimPhase += dt * 3.5;
      }
      this.drawMeterHud(state.hole);
    }

    // 2. Update shot playback & camera targets
    this.updateCameraAndPlayback(dt, state);

    // 3. Smoothly interpolate 3D camera
    const camLerp = Math.min(1, dt * 4.4);
    this.camX = Phaser.Math.Linear(this.camX, this.targetCamX, camLerp);
    this.camY = Phaser.Math.Linear(this.camY, this.targetCamY, camLerp);
    this.camZ = Phaser.Math.Linear(this.camZ, this.targetCamZ, camLerp);
    this.camYaw = Phaser.Math.Linear(this.camYaw, this.targetCamYaw, camLerp);
    this.camDownTilt = Phaser.Math.Linear(this.camDownTilt, this.targetCamDownTilt, camLerp);

    // 4. Update burst rings
    for (let i = this.activeBursts.length - 1; i >= 0; i--) {
      this.activeBursts[i].age += dt;
      if (this.activeBursts[i].age >= this.activeBursts[i].maxAge) {
        this.activeBursts.splice(i, 1);
      }
    }

    // 5. Render full 3D horizon frame + live wind effects
    this.renderFrame3D(state, dt);

    // 6. Update minimap dot
    const mm = this.ydToMinimap(this.currentBall.x, this.currentBall.y);
    if (mm) {
      this.minimapBallDot.setPosition(mm.x, mm.y).setVisible(true);
    }
  }

  private updateCameraAndPlayback(dt: number, state: GolfStateSnapshot): void {
    const hole = state.hole;
    const pinYaw = Math.atan2(hole.pin_x, hole.pin_y);

    if (state.phase === 'aiming') {
      if (this.peekingPin) {
        // Elevated scenic look at the green, pin, and surrounding hazards
        this.targetCamX = hole.green_x - Math.sin(pinYaw) * 34;
        this.targetCamY = hole.green_y - Math.cos(pinYaw) * 34;
        this.targetCamZ = 15.5;
        this.targetCamYaw = Math.atan2(hole.pin_x - this.targetCamX, hole.pin_y - this.targetCamY);
        this.targetCamDownTilt = 0.36;
      } else {
        // Classic behind-the-golfer tee view looking over fairway toward horizon
        const backDist = 9.4;
        this.targetCamX = -Math.sin(pinYaw) * backDist - 0.35;
        this.targetCamY = -Math.cos(pinYaw) * backDist;
        this.targetCamZ = 3.15;
        this.targetCamYaw = pinYaw;
        this.targetCamDownTilt = 0.14;
      }
      return;
    }

    if (state.phase === 'shot_in_flight' && this.activeShot) {
      const shot = this.activeShot;
      this.shotAnimElapsed += dt;

      if (this.shotAnimElapsed < SWING_IMPACT_DELAY) {
        // Stay behind the golfer while they wind up & swing through the tee ball!
        this.currentBall = { x: 0, y: 0, z: 0 };
        return;
      }

      if (!this.impactTriggered) {
        this.impactTriggered = true;
        sound.play('swing');
        this.activeBursts.push({
          x: 0,
          y: 0,
          z: 0.2,
          color: 0x38f9ff,
          age: 0,
          maxAge: 0.32,
          maxRadiusYds: 1.8,
        });
      }

      const flightT = this.shotAnimElapsed - SWING_IMPACT_DELAY;
      const pts = shot.trajectory;
      if (pts.length === 0) return;

      for (let i = this.lastTriggeredEventIdx + 1; i < pts.length; i++) {
        if (pts[i].t <= flightT) {
          this.lastTriggeredEventIdx = i;
          this.handleTrajectoryEvent(pts[i].event, pts[i].x, pts[i].y, pts[i].z);
        } else {
          break;
        }
      }

      let sample = pts[pts.length - 1];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (flightT >= a.t && flightT <= b.t) {
          const f = (flightT - a.t) / Math.max(0.0001, b.t - a.t);
          sample = {
            t: flightT,
            x: Phaser.Math.Linear(a.x, b.x, f),
            y: Phaser.Math.Linear(a.y, b.y, f),
            z: Phaser.Math.Linear(a.z, b.z, f),
            event: 'none',
          };
          break;
        }
      }

      this.currentBall = { x: sample.x, y: sample.y, z: sample.z };
      this.trailPoints.push({ x: sample.x, y: sample.y, z: sample.z });
      if (this.trailPoints.length > 95) {
        this.trailPoints.shift();
      }

      // 3D Ball-Follow Horizon Camera:
      // Smoothly sweeps out behind the soaring ball looking past it toward the pin & horizon!
      const chaseBlend = Phaser.Math.Clamp((flightT - 0.12) / 0.65, 0, 1);
      const followDist = Phaser.Math.Linear(9.4, 21.0, chaseBlend);
      const lookX = Phaser.Math.Linear(sample.x, hole.pin_x, 0.35);
      const lookY = Math.max(sample.y + 18, hole.pin_y);
      const desiredYaw = Math.atan2(lookX - this.camX, lookY - this.camY);

      this.targetCamX = sample.x - Math.sin(pinYaw) * followDist;
      this.targetCamY = sample.y - Math.cos(pinYaw) * followDist;
      const camGround = this.terrainHeight(hole, this.targetCamX, this.targetCamY);
      this.targetCamZ = Math.max(
        camGround + 3.2,
        Phaser.Math.Linear(3.15, 5.2 + sample.z * 0.54, chaseBlend),
      );
      this.targetCamYaw = Phaser.Math.Linear(pinYaw, desiredYaw, chaseBlend * 0.8);

      // Gently tilt downward as the ball descends onto the green so you see the exact roll to the pin
      const distToPin = Math.hypot(sample.x - hole.pin_x, sample.y - hole.pin_y);
      const greenFocusTilt = distToPin < 34 ? 0.27 : 0.16 + Math.min(sample.z, 25) * 0.003;
      this.targetCamDownTilt = Phaser.Math.Linear(0.14, greenFocusTilt, chaseBlend);
      return;
    }

    // Shot Summary / Hole Summary / Match Complete -> Scenic green close-up behind landing spot
    if (state.last_shot) {
      const midX = (state.last_shot.landing_x + hole.pin_x) * 0.5;
      const midY = (state.last_shot.landing_y + hole.pin_y) * 0.5;
      this.targetCamX = midX - Math.sin(pinYaw) * 24;
      this.targetCamY = midY - Math.cos(pinYaw) * 24;
      this.targetCamZ = this.terrainHeight(hole, midX, midY) + 8.6;
      this.targetCamYaw = Math.atan2(midX - this.targetCamX, midY - this.targetCamY);
      this.targetCamDownTilt = 0.28;
    }
  }

  private handleTrajectoryEvent(evt: TrajectoryEvent, x: number, y: number, z: number): void {
    switch (evt) {
      case 'bounce':
        sound.play('bounce');
        this.activeBursts.push({ x, y, z: 0.05, color: 0x9ef0ff, age: 0, maxAge: 0.35, maxRadiusYds: 2.2 });
        break;
      case 'bunker':
        sound.play('bunker');
        this.activeBursts.push({ x, y, z: 0.1, color: 0xf2d179, age: 0, maxAge: 0.55, maxRadiusYds: 3.6 });
        this.showCalloutAtWorld(x, y, 3.0, 'SAND BUNKER!', '#ffd93d');
        break;
      case 'water':
        sound.play('water');
        this.activeBursts.push({ x, y, z: 0.1, color: 0x38f9ff, age: 0, maxAge: 0.8, maxRadiusYds: 5.5 });
        this.showCalloutAtWorld(x, y, 3.4, 'WATER HAZARD!', '#38f9ff');
        break;
      case 'tree':
        sound.play('tree');
        this.activeBursts.push({ x, y, z: Math.max(2, z), color: 0x4dff88, age: 0, maxAge: 0.45, maxRadiusYds: 3.4 });
        this.showCalloutAtWorld(x, y, Math.max(4, z + 2), 'TREE DEFLECTION!', '#ff9f1c');
        break;
      case 'hole_in_one':
        sound.play('hole_in_one');
        this.activeBursts.push({ x, y, z: 0.2, color: 0xffd93d, age: 0, maxAge: 1.2, maxRadiusYds: 8.0 });
        this.activeBursts.push({ x, y, z: 0.4, color: 0xff2e88, age: 0, maxAge: 0.95, maxRadiusYds: 6.0 });
        this.showCalloutAtWorld(x, y, 4.5, 'HOLE IN ONE!! +150 PTS', '#ffd93d');
        break;
      default:
        break;
    }
  }

  private showCalloutAtWorld(x: number, y: number, z: number, text: string, color: string): void {
    const p = this.projectPoint(x, y, z);
    if (p) {
      this.floatingCallout.setPosition(p.sx, p.sy);
    } else {
      this.floatingCallout.setPosition(this.scale.width / 2, this.scale.height * 0.38);
    }
    this.floatingCallout.setText(text).setColor(color).setVisible(true);
  }

  // ============================================================================
  // 3D Projection & Near-Plane Polygon Clipping
  // ============================================================================

  private focalLength(): number {
    return this.scale.height * 0.92;
  }

  private horizonY(): number {
    const h = this.scale.height;
    return h * 0.46 - this.focalLength() * Math.tan(this.camDownTilt);
  }

  private worldToCam(wx: number, wy: number, wz: number): CamSpacePt {
    const dx = wx - this.camX;
    const dy = wy - this.camY;
    const dz = wz - this.camZ;

    const cY = Math.cos(this.camYaw);
    const sY = Math.sin(this.camYaw);
    const rx = dx * cY - dy * sY;
    const ry = dx * sY + dy * cY;

    const cP = Math.cos(this.camDownTilt);
    const sP = Math.sin(this.camDownTilt);
    const fwd = ry * cP - dz * sP;
    const up = ry * sP + dz * cP;
    return { rx, fwd, up };
  }

  private camToScreen(c: CamSpacePt): ProjectedPt {
    const focal = this.focalLength();
    const scale = focal / c.fwd;
    return {
      sx: this.scale.width * 0.5 + c.rx * scale,
      sy: this.scale.height * 0.46 - c.up * scale,
      fwd: c.fwd,
      scale,
    };
  }

  private projectPoint(wx: number, wy: number, wz: number): ProjectedPt | null {
    const c = this.worldToCam(wx, wy, wz);
    if (c.fwd < NEAR_PLANE) return null;
    return this.camToScreen(c);
  }

  private clipPolygonNearPlane(poly: CamSpacePt[]): CamSpacePt[] {
    const out: CamSpacePt[] = [];
    const n = poly.length;
    if (n === 0) return out;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const aIn = a.fwd >= NEAR_PLANE;
      const bIn = b.fwd >= NEAR_PLANE;
      if (aIn && bIn) {
        out.push(b);
      } else if (aIn && !bIn) {
        const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
        out.push({
          rx: a.rx + (b.rx - a.rx) * t,
          fwd: NEAR_PLANE,
          up: a.up + (b.up - a.up) * t,
        });
      } else if (!aIn && bIn) {
        const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
        out.push({
          rx: a.rx + (b.rx - a.rx) * t,
          fwd: NEAR_PLANE,
          up: a.up + (b.up - a.up) * t,
        });
        out.push(b);
      }
    }
    return out;
  }

  /**
   * Deterministic 3D ground height (yards) matching Rust server `terrain_height` 1-to-1.
   */
  private terrainHeight(hole: GolfHole, x: number, y: number): number {
    const teeBlend = Phaser.Math.Clamp((y - 10) / 18, 0, 1);
    let h = Math.sin(y * 0.035) * 0.65 * teeBlend;

    if (hole.hills) {
      for (const hill of hole.hills) {
        const dx = (x - hill.x) / Math.max(1, hill.radius_x);
        const dy = (y - hill.y) / Math.max(1, hill.radius_y);
        const d2 = dx * dx + dy * dy;
        if (d2 < 9.0) {
          h += hill.height * Math.exp(-d2);
        }
      }
    }

    const gdx = (x - hole.green_x) / Math.max(1, hole.green_rx * 1.65);
    const gdy = (y - hole.green_y) / Math.max(1, hole.green_ry * 1.65);
    const gd2 = gdx * gdx + gdy * gdy;
    if (gd2 < 9.0) {
      h += (hole.green_elevation ?? 0) * Math.exp(-gd2 * 0.85);
    }

    for (const haz of hole.hazards) {
      if (haz.kind === 'water') {
        const dx = (x - haz.x) / Math.max(1, haz.rx * 1.25);
        const dy = (y - haz.y) / Math.max(1, haz.ry * 1.25);
        const d2 = dx * dx + dy * dy;
        if (d2 < 2.2) {
          const flatten = Math.exp(-d2 * 1.6);
          h = h * (1 - flatten) - 0.6 * flatten;
        }
      }
    }

    return h * teeBlend;
  }

  private fillTerrainPolygon(
    g: Phaser.GameObjects.Graphics,
    hole: GolfHole,
    worldPts: Array<{ x: number; y: number }>,
    fillColor: number,
    alpha = 1,
    strokeColor?: number,
    strokeWidth = 1.5,
    strokeAlpha = 0.8,
    zOffset = 0,
  ): void {
    const camPts = worldPts.map((p) =>
      this.worldToCam(p.x, p.y, this.terrainHeight(hole, p.x, p.y) + zOffset),
    );
    const clipped = this.clipPolygonNearPlane(camPts);
    if (clipped.length < 3) return;
    const screenPts = clipped.map((c) => {
      const p = this.camToScreen(c);
      return new Phaser.Geom.Point(p.sx, p.sy);
    });
    g.fillStyle(fillColor, alpha);
    g.fillPoints(screenPts, true, true);
    if (strokeColor !== undefined) {
      g.lineStyle(strokeWidth, strokeColor, strokeAlpha);
      g.strokePoints(screenPts, true, true);
    }
  }

  private ellipseWorldPoints(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    segments = 24,
  ): Array<{ x: number; y: number }> {
    const pts: Array<{ x: number; y: number }> = [];
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const lx = Math.cos(a) * rx;
      const ly = Math.sin(a) * ry;
      pts.push({
        x: cx + lx * c - ly * s,
        y: cy + lx * s + ly * c,
      });
    }
    return pts;
  }

  // ============================================================================
  // Main 3D Frame Renderer (Sky -> Horizon -> Course -> Depth-Sorted Entities)
  // ============================================================================

  private renderFrame3D(state: GolfStateSnapshot, dt: number): void {
    const hole = state.hole;
    const w = this.scale.width;
    const h = this.scale.height;
    const hy = Phaser.Math.Clamp(this.horizonY(), 40, h * 0.72);
    const wind = this.computeRelativeWind(hole);

    this.sceneryRenderer.drawBackdrop(
      this.skyGfx,
      this.currentScenery.kind,
      w,
      h,
      hy,
      this.camYaw,
      this.animTime,
    );
    this.drawGroundCourse3D(hole, w, h, hy, state);
    this.drawWorldObjects3D(state);
    this.drawFx3D(state);

    this.windParticleGfx.clear();
    this.sceneryRenderer.drawWindParticles(
      this.windParticleGfx,
      this.currentScenery.kind,
      w,
      h,
      hy,
      wind.relRight,
      wind.relTail,
      dt,
    );

    this.drawWindCompassHud(hole, wind);
  }

  private computeRelativeWind(hole: GolfHole): {
    relRight: number;
    relTail: number;
    speed: number;
  } {
    const pinYaw = Math.atan2(hole.pin_x, hole.pin_y);
    const c = Math.cos(pinYaw);
    const s = Math.sin(pinYaw);
    // Rotate world wind (wind_x, wind_y) into shot-relative right (+X) and tail (+Y) axes
    const relRight = hole.wind_x * c - hole.wind_y * s;
    const relTail = hole.wind_x * s + hole.wind_y * c;
    const speed = Math.hypot(hole.wind_x, hole.wind_y);
    return { relRight, relTail, speed };
  }

  private drawWindCompassHud(
    _hole: GolfHole,
    wind: { relRight: number; relTail: number; speed: number },
  ): void {
    const g = this.windHudGfx;
    g.clear();

    const x0 = 14;
    const y0 = 14;
    const boxW = 112;
    const boxH = 136;
    const cx = x0 + boxW / 2;
    const cy = y0 + 44;
    const r = 30;

    const mph = Math.round(wind.speed);
    const windColor = mph >= 9 ? 0xff3da6 : mph >= 5 ? 0xffd93d : 0x38f9ff;
    const windColorCss = mph >= 9 ? '#ff3da6' : mph >= 5 ? '#ffd93d' : '#38f9ff';

    // Panel backdrop
    g.fillStyle(0x060d1f, 0.84);
    g.fillRoundedRect(x0, y0, boxW, boxH, 10);
    g.lineStyle(1.5, windColor, 0.72);
    g.strokeRoundedRect(x0, y0, boxW, boxH, 10);

    // Compass dial circle & crosshairs (UP = Tailwind toward pin, DOWN = Headwind)
    g.fillStyle(0x0c1936, 0.9);
    g.fillCircle(cx, cy, r);
    g.lineStyle(1.4, windColor, 0.55);
    g.strokeCircle(cx, cy, r);
    g.lineStyle(1, 0xffffff, 0.16);
    g.lineBetween(cx - r + 4, cy, cx + r - 4, cy);
    g.lineBetween(cx, cy - r + 4, cx, cy + r - 4);

    // Animated directional wind arrow
    if (wind.speed >= 0.4) {
      const ang = Math.atan2(wind.relRight, wind.relTail); // 0 = straight UP (tail)
      const pulse = Math.sin(this.animTime * (2.5 + wind.speed * 0.25)) * 2.2;
      const len = Phaser.Math.Clamp(12 + wind.speed * 1.15, 13, 25) + pulse;
      const dirX = Math.sin(ang);
      const dirY = -Math.cos(ang);

      const startX = cx - dirX * (len * 0.52);
      const startY = cy - dirY * (len * 0.52);
      const tipX = cx + dirX * (len * 0.65);
      const tipY = cy + dirY * (len * 0.65);

      g.lineStyle(3.2, windColor, 1);
      g.lineBetween(startX, startY, tipX, tipY);

      // Arrowhead
      const headLen = 9;
      const perpX = -dirY;
      const perpY = dirX;
      g.fillStyle(windColor, 1);
      g.fillTriangle(
        tipX,
        tipY,
        tipX - dirX * headLen + perpX * 5.2,
        tipY - dirY * headLen + perpY * 5.2,
        tipX - dirX * headLen - perpX * 5.2,
        tipY - dirY * headLen - perpY * 5.2,
      );
    } else {
      g.fillStyle(0x38f9ff, 0.85);
      g.fillCircle(cx, cy, 4);
    }

    // Plain-English tactical callout
    let detail = 'CALM BREEZE';
    if (mph >= 1) {
      const parts: string[] = [];
      if (Math.abs(wind.relTail) >= 1.8) {
        parts.push(wind.relTail > 0 ? 'TAIL' : 'HEAD');
      }
      if (Math.abs(wind.relRight) >= 1.8) {
        parts.push(wind.relRight > 0 ? 'RIGHT' : 'LEFT');
      }
      detail = parts.length > 0 ? parts.join(' + ') : 'LIGHT';
    }

    this.windSpeedText.setText(`WIND ${mph} MPH`).setColor(windColorCss);
    this.windDetailText.setText(detail);
    this.vistaBadgeText.setText(this.currentScenery.label);
  }

  private drawGroundCourse3D(
    hole: GolfHole,
    _w: number,
    _h: number,
    _hy: number,
    state: GolfStateSnapshot,
  ): void {
    const g = this.groundGfx;
    g.clear();

    // 1. Directional-Lit 3D Rolling Terrain Mesh (Hills, Valleys & Mowed Fairway!)
    // Drawn back-to-front (far rows -> near rows) so tall hills naturally occlude valleys behind them.
    const rows = 26;
    const cols = 10;
    const startY = -12;
    const endY = hole.green_y + hole.green_ry + 56;
    const halfSpanX = 86;
    const halfFw = hole.fairway_width * 0.5;

    // Normalized sunlight direction coming from upper-left-front for rich 3D slope shading
    const lx = -0.52;
    const ly = -0.32;
    const lz = 0.79;

    for (let r = rows - 1; r >= 0; r--) {
      const y0 = Phaser.Math.Linear(startY, endY, r / rows);
      const y1 = Phaser.Math.Linear(startY, endY, (r + 1) / rows);
      const ym = (y0 + y1) * 0.5;
      const fwCenterX = hole.green_x * Phaser.Math.Clamp(ym / hole.green_y, 0, 1);
      const fwHalfAtY = ym < 15 ? Math.min(halfFw, 9 + Math.max(0, ym) * 0.6) : halfFw;

      for (let c = 0; c < cols; c++) {
        const x0 = Phaser.Math.Linear(-halfSpanX, halfSpanX, c / cols);
        const x1 = Phaser.Math.Linear(-halfSpanX, halfSpanX, (c + 1) / cols);
        const xm = (x0 + x1) * 0.5;

        const h00 = this.terrainHeight(hole, x0, y0);
        const h10 = this.terrainHeight(hole, x1, y0);
        const h11 = this.terrainHeight(hole, x1, y1);
        const h01 = this.terrainHeight(hole, x0, y1);

        // Compute quad surface normal for directional 3D hill shading
        const dzdx = ((h10 + h11) - (h00 + h01)) / Math.max(1, 2 * (x1 - x0));
        const dzdy = ((h01 + h11) - (h00 + h10)) / Math.max(1, 2 * (y1 - y0));
        const nx = -dzdx;
        const ny = -dzdy;
        const nz = 1.0;
        const nLen = Math.hypot(nx, ny, nz);
        const ndotl = Phaser.Math.Clamp((nx * lx + ny * ly + nz * lz) / nLen, 0.35, 1.15);
        const avgH = (h00 + h10 + h11 + h01) * 0.25;

        const onFairway =
          ym <= hole.green_y + hole.green_ry + 12 && Math.abs(xm - fwCenterX) <= fwHalfAtY;
        const baseColor = onFairway
          ? r % 2 === 0
            ? 0x166345
            : 0x1c7853
          : avgH > 2.4
            ? 0x11493a
            : 0x0b362b;

        // Apply slope lighting + subtle elevation brightness boost
        const shadeFactor = Phaser.Math.Clamp(0.68 + ndotl * 0.44 + avgH * 0.025, 0.58, 1.38);
        const litColor = shadeColor(baseColor, shadeFactor);

        const camPts = [
          this.worldToCam(x0, y0, h00),
          this.worldToCam(x1, y0, h10),
          this.worldToCam(x1, y1, h11),
          this.worldToCam(x0, y1, h01),
        ];
        const clipped = this.clipPolygonNearPlane(camPts);
        if (clipped.length < 3) continue;
        const screenPts = clipped.map((cp) => {
          const sp = this.camToScreen(cp);
          return new Phaser.Geom.Point(sp.sx, sp.sy);
        });

        g.fillStyle(litColor, 1);
        g.fillPoints(screenPts, true, true);

        // Subtle sunlit ridge contour shimmer on prominent hills
        if (!onFairway && avgH > 3.2 && ndotl > 0.78) {
          g.lineStyle(1, 0x4dff88, 0.14);
          g.strokePoints(screenPts, true, true);
        }
      }
    }

    // 2. Crisp Fairway Corridor Overlay (smooth mowed edges hugging the 3D hills)
    const fwStripes = 24;
    const fwEndY = hole.green_y + hole.green_ry + 10;
    for (let i = fwStripes - 1; i >= 0; i--) {
      const y0 = Phaser.Math.Linear(startY, fwEndY, i / fwStripes);
      const y1 = Phaser.Math.Linear(startY, fwEndY, (i + 1) / fwStripes);
      const cx0 = hole.green_x * Phaser.Math.Clamp(y0 / hole.green_y, 0, 1);
      const cx1 = hole.green_x * Phaser.Math.Clamp(y1 / hole.green_y, 0, 1);
      const w0 = y0 < 15 ? Math.min(halfFw, 9 + Math.max(0, y0) * 0.6) : halfFw;
      const w1 = y1 < 15 ? Math.min(halfFw, 9 + Math.max(0, y1) * 0.6) : halfFw;

      const ym = (y0 + y1) * 0.5;
      const cm = (cx0 + cx1) * 0.5;
      const slopeY =
        (this.terrainHeight(hole, cm, ym + 2) - this.terrainHeight(hole, cm, ym - 2)) * 0.25;
      const stripeCol = shadeColor(
        i % 2 === 0 ? 0x176647 : 0x1e7d57,
        Phaser.Math.Clamp(1.0 - slopeY * 0.45, 0.76, 1.24),
      );
      this.fillTerrainPolygon(
        g,
        hole,
        [
          { x: cx0 - w0, y: y0 },
          { x: cx0 + w0, y: y0 },
          { x: cx1 + w1, y: y1 },
          { x: cx1 - w1, y: y1 },
        ],
        stripeCol,
        0.92,
        undefined,
        0,
        0,
        0.04,
      );
    }

    // 3. Subtle neon yardage lines across fairway (50, 100, 150 yds) hugging hill height
    const yardMarks = [50, 100, 150].filter((ym) => ym < hole.green_y - hole.green_ry - 4);
    while (this.yardLabels.length < yardMarks.length) {
      this.yardLabels.push(
        this.add
          .text(0, 0, '', {
            fontFamily: '"Orbitron", sans-serif',
            fontSize: '10px',
            color: '#79f2d0',
            backgroundColor: 'rgba(6,13,31,0.65)',
            padding: { x: 4, y: 1 },
          })
          .setOrigin(0.5)
          .setDepth(3),
      );
    }
    this.yardLabels.forEach((lbl) => lbl.setVisible(false));
    yardMarks.forEach((ym, idx) => {
      const cx = hole.green_x * (ym / hole.green_y);
      const lzL = this.terrainHeight(hole, cx - halfFw * 0.95, ym) + 0.08;
      const lzR = this.terrainHeight(hole, cx + halfFw * 0.95, ym) + 0.08;
      const left = this.projectPoint(cx - halfFw * 0.95, ym, lzL);
      const right = this.projectPoint(cx + halfFw * 0.95, ym, lzR);
      if (left && right) {
        g.lineStyle(1, 0x38f9ff, 0.22);
        g.lineBetween(left.sx, left.sy, right.sx, right.sy);
        if (left.fwd > 12 && left.fwd < 170) {
          this.yardLabels[idx]
            .setText(`${ym}Y`)
            .setPosition(right.sx + 16, right.sy)
            .setVisible(true);
        }
      }
    });

    // 4. Shaded Tee Box Pad (slightly raised platform)
    this.fillTerrainPolygon(
      g,
      hole,
      [
        { x: -4.4, y: -3.2 },
        { x: 4.4, y: -3.2 },
        { x: 4.4, y: 2.8 },
        { x: -4.4, y: 2.8 },
      ],
      0x134f35,
      1,
      undefined,
      0,
      0,
      0.02,
    );
    this.fillTerrainPolygon(
      g,
      hole,
      [
        { x: -4.1, y: -2.9 },
        { x: 4.1, y: -2.9 },
        { x: 4.1, y: 2.5 },
        { x: -4.1, y: 2.5 },
      ],
      0x259462,
      1,
      0x38f9ff,
      1.6,
      0.58,
      0.08,
    );

    // 5. Shaded 3D Water Hazards & Sculpted Sand Bunkers
    const ripple = (Math.sin(this.animTime * 2.6) + 1) / 2;
    for (const h of hole.hazards) {
      if (h.kind === 'water') {
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x, h.y, h.rx + 1.4, h.ry + 1.4, h.rotation, 24),
          0x072c4d,
          1,
          undefined,
          0,
          0,
          0.04,
        );
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x, h.y, h.rx, h.ry, h.rotation, 24),
          0x0c7ab3,
          0.96,
          0x38f9ff,
          1.8,
          0.78,
          0.08,
        );
        // Deep water inner shade + sunlit shimmer reflection
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x, h.y, h.rx * 0.62, h.ry * 0.62, h.rotation, 18),
          0x094e7d,
          0.55,
          undefined,
          0,
          0,
          0.09,
        );
        const rScale = 0.36 + ripple * 0.36;
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x, h.y, h.rx * rScale, h.ry * rScale, h.rotation, 18),
          0x38f9ff,
          0.1,
          0x9ef9ff,
          1.2,
          0.45 * (1 - ripple * 0.45),
          0.1,
        );
      } else {
        // Recessed bunker shadow lip + warm shaded sand floor
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x, h.y, h.rx + 1.0, h.ry + 1.0, h.rotation, 20),
          0x8f6b32,
          1,
          undefined,
          0,
          0,
          0.05,
        );
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x + 0.4, h.y - 0.3, h.rx * 0.94, h.ry * 0.9, h.rotation, 20),
          0xedd185,
          1,
          undefined,
          0,
          0,
          0.08,
        );
        this.fillTerrainPolygon(
          g,
          hole,
          this.ellipseWorldPoints(h.x + 0.8, h.y - 0.6, h.rx * 0.62, h.ry * 0.56, h.rotation, 16),
          0xfae6ad,
          0.75,
          undefined,
          0,
          0,
          0.09,
        );
      }
    }

    // 6. Elevated Putting Green Apron + Shaded Putting Green + Proximity Rings
    this.fillTerrainPolygon(
      g,
      hole,
      this.ellipseWorldPoints(hole.green_x, hole.green_y, hole.green_rx + 3.0, hole.green_ry + 3.0, 0, 28),
      0x186c43,
      1,
      undefined,
      0,
      0,
      0.06,
    );
    this.fillTerrainPolygon(
      g,
      hole,
      this.ellipseWorldPoints(hole.green_x, hole.green_y, hole.green_rx, hole.green_ry, 0, 30),
      0x2fb56c,
      1,
      0x4dff88,
      1.8,
      0.7,
      0.1,
    );
    // Sunlit inner green crown highlight
    this.fillTerrainPolygon(
      g,
      hole,
      this.ellipseWorldPoints(hole.green_x - 1.5, hole.green_y - 1.0, hole.green_rx * 0.64, hole.green_ry * 0.64, 0, 22),
      0x42cf7f,
      0.35,
      undefined,
      0,
      0,
      0.11,
    );

    // Distance rings (10 ft, 25 ft, 45 ft) hugging green slope
    [10, 25, 45].forEach((ft, idx) => {
      const rYd = ft / 3;
      this.fillTerrainPolygon(
        g,
        hole,
        this.ellipseWorldPoints(hole.pin_x, hole.pin_y, rYd, rYd, 0, 24),
        0xffffff,
        0,
        0xffffff,
        idx === 0 ? 1.5 : 1,
        idx === 0 ? 0.48 : 0.22,
        0.12,
      );
    });

    // Cup hole ellipse on green
    this.fillTerrainPolygon(
      g,
      hole,
      this.ellipseWorldPoints(hole.pin_x, hole.pin_y, 0.52, 0.52, 0, 14),
      0x040812,
      1,
      0xffffff,
      1.2,
      0.9,
      0.13,
    );

    // 7. Aiming Sightline on Fairway hugging terrain height
    if (state.phase === 'aiming' && state.active_player_id === this.myId && !this.peekingPin) {
      const baseAngle = Math.atan2(hole.pin_x, hole.pin_y);
      const currentAim = this.meterStage === 'aim' ? this.evalAimMeter() : 0;
      const aimAngle = baseAngle + currentAim * ((19 * Math.PI) / 180);

      const p0 = this.projectPoint(0, 0, this.terrainHeight(hole, 0, 0) + 0.14);
      const pPin = this.projectPoint(
        hole.pin_x,
        hole.pin_y,
        this.terrainHeight(hole, hole.pin_x, hole.pin_y) + 0.14,
      );
      if (p0 && pPin) {
        g.lineStyle(1.4, 0xffffff, 0.18);
        g.lineBetween(p0.sx, p0.sy, pPin.sx, pPin.sy);
      }

      const aimColor = this.meterStage === 'aim' ? 0xff2e88 : 0x38f9ff;
      const segs = 12;
      for (let i = 0; i < segs; i++) {
        const d0 = 3 + i * 7;
        const d1 = d0 + 4.2;
        const ax = Math.sin(aimAngle) * d0;
        const ay = Math.cos(aimAngle) * d0;
        const bx = Math.sin(aimAngle) * d1;
        const by = Math.cos(aimAngle) * d1;
        const a = this.projectPoint(ax, ay, this.terrainHeight(hole, ax, ay) + 0.15);
        const b = this.projectPoint(bx, by, this.terrainHeight(hole, bx, by) + 0.15);
        if (a && b) {
          g.lineStyle(3, aimColor, 0.85 * (1 - i / (segs + 3)));
          g.lineBetween(a.sx, a.sy, b.sx, b.sy);
        }
      }
    }

    // 8. Measurement line from landed ball to pin hugging terrain height
    if (
      state.last_shot &&
      !state.last_shot.hole_in_one &&
      !state.last_shot.in_water &&
      (state.phase === 'shot_summary' ||
        state.phase === 'hole_summary' ||
        state.phase === 'match_complete' ||
        (state.phase === 'shot_in_flight' &&
          this.shotAnimElapsed - SWING_IMPACT_DELAY >= state.last_shot.duration_sec))
    ) {
      const bz = this.terrainHeight(hole, state.last_shot.landing_x, state.last_shot.landing_y) + 0.16;
      const pz = this.terrainHeight(hole, hole.pin_x, hole.pin_y) + 0.16;
      const bPt = this.projectPoint(state.last_shot.landing_x, state.last_shot.landing_y, bz);
      const pPt = this.projectPoint(hole.pin_x, hole.pin_y, pz);
      if (bPt && pPt) {
        g.lineStyle(2.5, 0xffd93d, 0.95);
        g.lineBetween(bPt.sx, bPt.sy, pPt.sx, pPt.sy);
      }
    }
  }

  private drawWorldObjects3D(state: GolfStateSnapshot): void {
    const g = this.worldGfx;
    g.clear();
    const hole = state.hole;
    const items: RenderItem[] = [];

    // Ensure marker label pool is hidden before placing visible ones
    this.markerLabels.forEach((lbl) => lbl.setVisible(false));
    let labelCursor = 0;

    // 1. Tee Markers
    for (const side of [-2.4, 2.4]) {
      const p = this.projectPoint(side, 0, 0.12);
      if (p) {
        items.push({
          depth: p.fwd,
          draw: () => {
            const r = Phaser.Math.Clamp(p.scale * 0.22, 2.5, 8);
            g.fillStyle(0xff2e88, 1);
            g.fillCircle(p.sx, p.sy, r);
            g.lineStyle(1, 0xffffff, 0.8);
            g.strokeCircle(p.sx, p.sy, r);
          },
        });
      }
    }

    // 2. 3D Shaded Pine Trees (planted right on 3D hill elevation with dual-tone directional lighting!)
    for (const tree of hole.trees) {
      const tz = this.terrainHeight(hole, tree.x, tree.y);
      const base = this.projectPoint(tree.x, tree.y, tz);
      const top = this.projectPoint(tree.x, tree.y, tz + tree.height);
      if (!base || !top) continue;
      const heightPx = Math.max(6, base.sy - top.sy);
      const radiusPx = Math.max(4, tree.radius * base.scale * 0.85);
      items.push({
        depth: base.fwd,
        draw: () => {
          // Cast directional ground shadow
          g.fillStyle(0x04120e, 0.46);
          g.fillEllipse(base.sx + radiusPx * 0.34, base.sy + 2, radiusPx * 1.9, radiusPx * 0.48);
          // Shaded trunk
          const trunkW = Math.max(2, radiusPx * 0.24);
          g.fillStyle(0x3a2216, 1);
          g.fillRect(base.sx - trunkW / 2, base.sy - heightPx * 0.28, trunkW, heightPx * 0.28);
          g.fillStyle(0x5c3a28, 1);
          g.fillRect(base.sx - trunkW / 2, base.sy - heightPx * 0.28, trunkW * 0.45, heightPx * 0.28);
          // 3 tiered 3D shaded pine layers (sunlit left half + shadowed right half!)
          const layers = [
            { yFrac: 0.22, hFrac: 0.42, wFrac: 1.0, lit: 0x166e4e, dark: 0x0a3d2b },
            { yFrac: 0.45, hFrac: 0.38, wFrac: 0.78, lit: 0x229164, dark: 0x10543a },
            { yFrac: 0.67, hFrac: 0.34, wFrac: 0.54, lit: 0x34bd80, dark: 0x186e4b },
          ];
          for (const l of layers) {
            const ly = base.sy - heightPx * l.yFrac;
            const lh = heightPx * l.hFrac;
            const lw = radiusPx * l.wFrac;
            g.fillStyle(l.dark, 1);
            g.fillTriangle(base.sx, ly, base.sx + lw, ly, base.sx, ly - lh);
            g.fillStyle(l.lit, 1);
            g.fillTriangle(base.sx - lw, ly, base.sx, ly, base.sx, ly - lh);
          }
        },
      });
    }

    // 3. Pin & Wind-Driven Waving Neon Flagstick (planted on elevated green!)
    const pinZ = this.terrainHeight(hole, hole.pin_x, hole.pin_y) + 0.1;
    const pinBase = this.projectPoint(hole.pin_x, hole.pin_y, pinZ);
    const pinTop = this.projectPoint(hole.pin_x, hole.pin_y, pinZ + 4.2);
    if (pinBase && pinTop) {
      const wind = this.computeRelativeWind(hole);
      const windStrength = Phaser.Math.Clamp(wind.speed / 12, 0.18, 1.15);
      const flagDir = wind.relRight >= 0 ? 1 : -1;
      const flutter = Math.sin(this.animTime * (4.5 + wind.speed * 0.65)) * (2.0 + windStrength * 3.2);
      const droop = (1 - Math.min(1, windStrength)) * 7;
      items.push({
        depth: pinBase.fwd,
        draw: () => {
          const poleH = Math.max(26, pinBase.sy - pinTop.sy);
          const topY = pinBase.sy - poleH;
          g.lineStyle(2.5, 0xf8fafc, 1);
          g.lineBetween(pinBase.sx, pinBase.sy, pinBase.sx, topY);
          const flagW = Phaser.Math.Clamp(poleH * 0.55, 16, 38) * (0.45 + 0.65 * windStrength);
          const flagH = Phaser.Math.Clamp(poleH * 0.28, 9, 18);
          g.fillStyle(0xff2e88, 1);
          g.beginPath();
          g.moveTo(pinBase.sx, topY);
          g.lineTo(pinBase.sx + flagDir * flagW, topY + flagH * 0.45 + droop + flutter * 0.5);
          g.lineTo(pinBase.sx, topY + flagH);
          g.closePath();
          g.fillPath();
        },
      });
    }

    // 4. Previous Players' Landing Markers on Current Hole
    for (const shot of state.current_hole_shots) {
      if (
        state.phase === 'shot_in_flight' &&
        state.last_shot &&
        shot.player_id === state.last_shot.player_id
      ) {
        continue;
      }
      const shotZ = this.terrainHeight(hole, shot.landing_x, shot.landing_y) + 0.1;
      const p = this.projectPoint(shot.landing_x, shot.landing_y, shotZ);
      if (!p) continue;
      const colorNum = Phaser.Display.Color.HexStringToColor(shot.player_color).color;
      const lblIndex = labelCursor++;
      if (lblIndex >= this.markerLabels.length) {
        this.markerLabels.push(
          this.add
            .text(0, 0, '', {
              fontFamily: '"Orbitron", sans-serif',
              fontSize: '10px',
              fontStyle: 'bold',
              color: '#ffffff',
              backgroundColor: 'rgba(5,10,24,0.82)',
              padding: { x: 4, y: 2 },
            })
            .setOrigin(0.5, 1)
            .setDepth(14),
        );
      }
      const tagText = shot.hole_in_one
        ? `${shot.player_initials} ACE!`
        : shot.in_water
          ? `${shot.player_initials} H2O`
          : `${shot.player_initials} ${shot.distance_ft.toFixed(1)}'`;
      const lbl = this.markerLabels[lblIndex];

      items.push({
        depth: p.fwd,
        draw: () => {
          const r = Phaser.Math.Clamp(p.scale * 0.22, 3, 7);
          g.fillStyle(colorNum, 1);
          g.fillCircle(p.sx, p.sy, r);
          g.lineStyle(1.5, 0xffffff, 0.9);
          g.lineBetween(p.sx, p.sy, p.sx, p.sy - 16);
          lbl.setText(tagText).setPosition(p.sx, p.sy - 18).setVisible(true);
        },
      });
    }

    // 5. Sideways 3D-Shaded Golfer Character standing beside the tee ball!
    const golferBase = this.projectPoint(-1.45, -0.15, 0.08);
    const golferHead = this.projectPoint(-1.45, -0.15, 2.15);
    if (golferBase && golferHead) {
      const golferHeightPx = Math.max(12, golferBase.sy - golferHead.sy);
      const activeId =
        state.active_player_id ?? state.last_shot?.player_id ?? state.standings[0]?.player_id ?? 'p1';
      const activeStanding = state.standings.find((s) => s.player_id === activeId);
      const activeMember = this.members.find((m) => m.id === activeId);
      const appearance = defaultGolferAppearance(
        activeId,
        activeMember?.color ?? activeStanding?.player_color ?? '#38f9ff',
        activeMember?.hat_style,
        activeMember?.skin_tone,
      );
      const pose = this.computeGolferPose(state);

      items.push({
        depth: golferBase.fwd,
        draw: () => {
          drawGolfer3D(g, golferBase.sx, golferBase.sy, golferHeightPx, appearance, pose);
        },
      });
    }

    // 6. Active Golf Ball + 3D Neon Parabolic Trail + Terrain-Hugging Ground Shadow
    const ballGroundZ = this.terrainHeight(hole, this.currentBall.x, this.currentBall.y) + 0.08;
    const ballGround = this.projectPoint(this.currentBall.x, this.currentBall.y, ballGroundZ);
    const ballAir = this.projectPoint(
      this.currentBall.x,
      this.currentBall.y,
      Math.max(ballGroundZ, this.currentBall.z),
    );
    if (ballAir) {
      const trailColorHex = state.last_shot?.player_color ?? '#38f9ff';
      const trailColor = Phaser.Display.Color.HexStringToColor(trailColorHex).color;
      items.push({
        depth: ballAir.fwd - 0.1,
        draw: () => {
          // Ground shadow directly beneath ball
          if (ballGround) {
            const shRadius = Phaser.Math.Clamp(ballGround.scale * 0.26, 2.5, 10) * Math.max(0.45, 1 - this.currentBall.z * 0.018);
            g.fillStyle(0x000000, 0.45);
            g.fillEllipse(ballGround.sx, ballGround.sy, shRadius * 2.1, shRadius * 0.85);
          }

          // 3D Parabolic Flight Tracer Ribbon
          if (this.trailPoints.length > 1) {
            for (let i = 1; i < this.trailPoints.length; i++) {
              const a = this.projectPoint(
                this.trailPoints[i - 1].x,
                this.trailPoints[i - 1].y,
                this.trailPoints[i - 1].z,
              );
              const b = this.projectPoint(
                this.trailPoints[i].x,
                this.trailPoints[i].y,
                this.trailPoints[i].z,
              );
              if (a && b) {
                const frac = i / this.trailPoints.length;
                g.lineStyle(1.5 + frac * 3.5, trailColor, frac * 0.85);
                g.lineBetween(a.sx, a.sy, b.sx, b.sy);
              }
            }
          }

          // Golf ball + subtle neon visibility halo
          const ballR = Phaser.Math.Clamp(ballAir.scale * 0.16, 4.2, 9.5);
          g.fillStyle(trailColor, 0.32);
          g.fillCircle(ballAir.sx, ballAir.sy, ballR * 1.75);
          g.fillStyle(0xffffff, 1);
          g.fillCircle(ballAir.sx, ballAir.sy, ballR);
          g.lineStyle(1.2, 0x091124, 0.9);
          g.strokeCircle(ballAir.sx, ballAir.sy, ballR);
        },
      });
    }

    // Painter's algorithm: farthest first -> nearest last
    items.sort((a, b) => b.depth - a.depth);
    for (const item of items) {
      item.draw();
    }
  }

  private computeGolferPose(state: GolfStateSnapshot): GolferPose {
    const breathe = Math.sin(this.animTime * 2.4);

    if (state.phase === 'aiming') {
      if (state.active_player_id === this.myId && this.meterStage === 'aim') {
        // Golfer winds into backswing proportional to locked strength!
        return {
          swingAngle: -(0.35 + this.lockedPower * 0.65),
          breathe: 0,
          swooshAlpha: 0,
          watchingFlight: false,
        };
      }
      // Subtle ready waggle at address
      return {
        swingAngle: Math.sin(this.animTime * 3.2) * 0.06,
        breathe,
        swooshAlpha: 0,
        watchingFlight: false,
      };
    }

    if (state.phase === 'shot_in_flight' && this.activeShot) {
      const backDepth = -(0.45 + this.activeShot.power * 0.55);
      if (this.shotAnimElapsed < SWING_IMPACT_DELAY) {
        // Quick windup into strike
        const p = this.shotAnimElapsed / SWING_IMPACT_DELAY;
        const swingAngle =
          p < 0.45
            ? Phaser.Math.Linear(0, backDepth, p / 0.45)
            : Phaser.Math.Linear(backDepth, 0, (p - 0.45) / 0.55);
        return {
          swingAngle,
          breathe: 0,
          swooshAlpha: p > 0.65 ? (p - 0.65) / 0.35 : 0,
          watchingFlight: false,
        };
      }
      const afterImpact = this.shotAnimElapsed - SWING_IMPACT_DELAY;
      const followP = Phaser.Math.Clamp(afterImpact / SWING_FOLLOW_DURATION, 0, 1);
      // Ease out into full high follow-through pose
      const eased = 1 - Math.pow(1 - followP, 3);
      return {
        swingAngle: eased,
        breathe: 0,
        swooshAlpha: Math.max(0, 1 - afterImpact / 0.24),
        watchingFlight: true,
      };
    }

    return {
      swingAngle: 0.9,
      breathe: breathe * 0.4,
      swooshAlpha: 0,
      watchingFlight: true,
    };
  }

  private drawFx3D(_state: GolfStateSnapshot): void {
    this.fxGfx.clear();
    for (const b of this.activeBursts) {
      const pt = this.projectPoint(b.x, b.y, b.z);
      if (!pt) continue;
      const p = b.age / b.maxAge;
      const rPx = Math.max(6, b.maxRadiusYds * p * pt.scale);
      this.fxGfx.lineStyle(3 * (1 - p) + 1, b.color, 1 - p);
      this.fxGfx.strokeEllipse(pt.sx, pt.sy, rPx * 2, rPx * 0.85);
    }
  }

  // ============================================================================
  // Dual Arcade Meters (Strength -> Aim) & 2D Top-Down Tactical Minimap
  // ============================================================================

  private drawMeterHud(hole: GolfHole): void {
    const g = this.meterGfx;
    g.clear();

    const panelW = 368;
    const panelH = 152;
    const barW = 322;
    const barH = 18;
    const barX = -barW / 2;

    g.fillStyle(0x060d1f, 0.9);
    g.fillRoundedRect(-panelW / 2, -panelH / 2 - 4, panelW, panelH, 14);
    g.lineStyle(2, this.meterStage === 'power' ? 0x38f9ff : 0xff2e88, 0.92);
    g.strokeRoundedRect(-panelW / 2, -panelH / 2 - 4, panelW, panelH, 14);

    // METER 1: STRENGTH TO PIN
    const powerVal = this.meterStage === 'power' ? this.evalPowerMeter() : this.lockedPower;
    const powerY = -22;

    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(barX, powerY, barW, barH, 6);

    const fillColor = powerVal > 0.92 ? 0xff4d6d : powerVal > 0.72 ? 0x4dff88 : 0x38f9ff;
    g.fillStyle(fillColor, 0.92);
    g.fillRoundedRect(barX + 2, powerY + 2, Math.max(4, (barW - 4) * powerVal), barH - 4, 4);

    // Golden pin-distance target tick at 80%
    const pinTargetX = barX + barW * 0.8;
    g.lineStyle(2.5, 0xffd93d, 1);
    g.lineBetween(pinTargetX, powerY - 5, pinTargetX, powerY + barH + 5);

    const pNeedleX = barX + barW * powerVal;
    g.fillStyle(0xffffff, 1);
    g.fillRect(pNeedleX - 2.5, powerY - 4, 5, barH + 8);

    // METER 2: AIM TO PIN
    const aimVal =
      this.meterStage === 'aim' ? this.evalAimMeter() : this.meterStage === 'power' ? 0 : this.lockedAim;
    const aimY = 24;

    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(barX, aimY, barW, barH, 6);

    g.fillStyle(0x4dff88, 0.35);
    g.fillRect(-24, aimY + 2, 48, barH - 4);
    g.lineStyle(2, 0xffd93d, 0.95);
    g.lineBetween(0, aimY - 4, 0, aimY + barH + 4);

    const aNeedleX = aimVal * (barW / 2 - 6);
    g.fillStyle(this.meterStage === 'aim' ? 0xff2e88 : 0x93a9d1, 1);
    g.fillRect(aNeedleX - 3, aimY - 4, 6, barH + 8);

    const estYds = Math.round(hole.max_club_distance_yds * (0.18 + 0.82 * powerVal));
    this.powerValueText.setText(`STRENGTH: ${Math.round(powerVal * 100)}% (~${estYds} YDS)`);
    this.aimValueText.setText(
      this.meterStage === 'power'
        ? 'AIM TO PIN: NEXT'
        : `AIM: ${aimVal < -0.06 ? `${Math.abs(Math.round(aimVal * 19))}° LEFT` : aimVal > 0.06 ? `${Math.round(aimVal * 19)}° RIGHT` : 'DEAD CENTER'}`,
    );
    this.meterTitleText.setText(
      this.meterStage === 'power'
        ? 'STEP 1 / 2 • LOCK STRENGTH TO PIN'
        : 'STEP 2 / 2 • LOCK AIM TO PIN',
    );
    this.meterTitleText.setColor(this.meterStage === 'power' ? '#38f9ff' : '#ff2e88');
  }

  private drawMinimap(hole: GolfHole): void {
    const g = this.minimapGfx;
    g.clear();
    const mapW = 108;
    const mapH = 186;
    const x0 = this.scale.width - mapW - 14;
    const y0 = 14;

    g.fillStyle(0x060d1f, 0.82);
    g.fillRoundedRect(x0, y0, mapW, mapH, 10);
    g.lineStyle(1.5, 0x38f9ff, 0.65);
    g.strokeRoundedRect(x0, y0, mapW, mapH, 10);

    const teeM = this.ydToMinimap(0, 0);
    const greenM = this.ydToMinimap(hole.green_x, hole.green_y);
    const pinM = this.ydToMinimap(hole.pin_x, hole.pin_y);
    if (!teeM || !greenM || !pinM) return;

    g.lineStyle(14, 0x1a684a, 0.9);
    g.lineBetween(teeM.x, teeM.y, greenM.x, greenM.y);

    for (const h of hole.hazards) {
      const m = this.ydToMinimap(h.x, h.y);
      if (!m) continue;
      g.fillStyle(h.kind === 'water' ? 0x1697d4 : 0xf0d58b, 0.95);
      g.fillEllipse(m.x, m.y, Math.max(8, h.rx * 1.05), Math.max(6, h.ry * 1.05));
    }

    g.fillStyle(0x4dff88, 0.85);
    g.fillEllipse(greenM.x, greenM.y, hole.green_rx * 1.15, hole.green_ry * 1.15);
    g.fillStyle(0xff2e88, 1);
    g.fillCircle(pinM.x, pinM.y, 3.5);

    g.fillStyle(0x38f9ff, 1);
    g.fillCircle(teeM.x, teeM.y, 3);
  }

  private ydToMinimap(xYd: number, yYd: number): { x: number; y: number } | null {
    if (!this.scale) return null;
    const mapW = 108;
    const mapH = 186;
    const x0 = this.scale.width - mapW - 14;
    const y0 = 14;
    const mx = x0 + mapW / 2 + xYd * 0.68;
    const my = y0 + mapH - 20 - yYd * 0.68;
    return {
      x: Phaser.Math.Clamp(mx, x0 + 6, x0 + mapW - 6),
      y: Phaser.Math.Clamp(my, y0 + 6, y0 + mapH - 6),
    };
  }
}
