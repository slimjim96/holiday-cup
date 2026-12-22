import Phaser from 'phaser';
import { sound } from '../../services/sound';
import { getHumorPack } from '../../themes/humor';
import { getTheme } from '../../themes/themes';
import type {
  GolfHole,
  GolfShotRecord,
  GolfStateSnapshot,
  MemberView,
  ThemeId,
  TrajectoryEvent,
} from '../../types/protocol';
import {
  blendColor,
  drawArcadeBezel,
  drawCenterZeroMeter,
  drawSegmentedMeter,
} from '../shared/arcadeHud';
import {
  defaultGolferAppearance,
  drawGolfer3D,
  shadeColor,
  type GolferPose,
} from './golferRenderer';
import { pickSceneryForHole, SceneryRenderer, type SceneryMeta } from './sceneryRenderer';
import { ArcadeScene } from '../shared/ArcadeScene';
import { ConfettiCannon, GlowPool } from '../shared/arcadeFx';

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

/** Static ground grid shared by the terrain and everything painted on it, so surfaces meet exactly. */
interface TerrainMesh {
  key: string;
  xs: number[];
  ys: number[];
  /** Vertex heights, row-major: `heights[row * xs.length + col]`. */
  heights: Float64Array;
  /** Per-cell sunlight multiplier and finished rough colour, row-major by cell. */
  light: Float64Array;
  color: Uint32Array;
  /** Per-frame projection scratch space, one entry per vertex. */
  sx: Float64Array;
  sy: Float64Array;
  fwd: Float64Array;
}

interface RenderItem {
  depth: number;
  draw: () => void;
}

const NEAR_PLANE = 2.4;
const SWING_IMPACT_DELAY = 0.18; // seconds from swing start to club-ball impact
const SWING_FOLLOW_DURATION = 0.34;

export class GolfScene extends ArcadeScene {
  private callbacks: GolfSceneCallbacks | null = null;
  private latestState: GolfStateSnapshot | null = null;
  private members: MemberView[] = [];
  private myId: string | null = null;
  private themeId: ThemeId = 'holiday84';
  private companyName = '';

  private renderedHoleSeed: number | null = null;
  private playedShotKey: string | null = null;
  private sceneryRenderer = new SceneryRenderer();
  private currentScenery: SceneryMeta = {
    kind: 'alpine_peaks',
    label: 'ALPINE PEAKS',
    fogColor: 0x1d4d6d,
  };

  // Graphics layers
  private skyGfx!: Phaser.GameObjects.Graphics;
  private groundGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private fxGfx!: Phaser.GameObjects.Graphics;
  private windParticleGfx!: Phaser.GameObjects.Graphics;

  // Floating world labels & ambient sky blimp
  private floatingCallout!: Phaser.GameObjects.Text;
  private blimpGfx!: Phaser.GameObjects.Graphics;
  private blimpBannerText!: Phaser.GameObjects.Text;
  private flightTelemetryText!: Phaser.GameObjects.Text;
  private blimpX = 240;
  private blimpQuipIdx = 0;
  private shotPeakZ = 0;
  private markerLabels: Phaser.GameObjects.Text[] = [];
  private yardLabels: Phaser.GameObjects.Text[] = [];

  // Wind Compass HUD (fixed top-left)
  private windHudGfx!: Phaser.GameObjects.Graphics;
  private windSpeedText!: Phaser.GameObjects.Text;
  private windDetailText!: Phaser.GameObjects.Text;
  private vistaBadgeText!: Phaser.GameObjects.Text;

  // Minimap (fixed top-right)
  private minimapGfx!: Phaser.GameObjects.Graphics;
  private minimapTitleText!: Phaser.GameObjects.Text;
  private minimapBallDot!: Phaser.GameObjects.Arc;

  // Dual-meter HUD (Strength -> Aim)
  private meterContainer!: Phaser.GameObjects.Container;
  private meterGfx!: Phaser.GameObjects.Graphics;
  private meterTitleText!: Phaser.GameObjects.Text;
  private meterStepText!: Phaser.GameObjects.Text;
  private powerRowLabel!: Phaser.GameObjects.Text;
  private aimRowLabel!: Phaser.GameObjects.Text;
  private powerValueText!: Phaser.GameObjects.Text;
  private aimValueText!: Phaser.GameObjects.Text;
  private pinTickLabel!: Phaser.GameObjects.Text;
  private meterHintText!: Phaser.GameObjects.Text;
  private lockFlash = 0;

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

  private terrainMesh: TerrainMesh | null = null;
  private skyGlow!: GlowPool;
  private worldGlow!: GlowPool;
  private confetti!: ConfettiCannon;
  private confettiShotKey = '';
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
    companyName: string,
    members: MemberView[],
    callbacks: GolfSceneCallbacks,
  ): void {
    this.myId = myId;
    this.themeId = theme;
    this.companyName = companyName;
    this.members = members;
    this.callbacks = callbacks;
    if (this.latestState) {
      this.currentScenery = pickSceneryForHole(this.latestState.hole, this.themeId);
      if (this.minimapGfx) {
        this.drawMinimap(this.latestState.hole);
      }
    }
  }

  public create(): void {
    this.setupViewport('#070d1f');

    this.skyGfx = this.add.graphics().setDepth(1);
    this.blimpGfx = this.add.graphics().setDepth(1.5);
    this.blimpBannerText = this.add
      .text(0, 0, '', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '8px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(0.5)
      .setDepth(1.6);

    this.groundGfx = this.add.graphics().setDepth(2);
    this.worldGfx = this.add.graphics().setDepth(4);
    this.fxGfx = this.add.graphics().setDepth(6);
    this.skyGlow = new GlowPool(this, 1.2);
    this.worldGlow = new GlowPool(this, 5);
    this.confetti = new ConfettiCannon(this, 17);
    this.windParticleGfx = this.add.graphics().setDepth(7);

    this.flightTelemetryText = this.add
      .text(640, 26, '', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#36e8ff',
        backgroundColor: 'rgba(6,13,31,0.88)',
        padding: { x: 12, y: 5 },
      })
      .setOrigin(0.5, 0)
      .setDepth(28)
      .setVisible(false);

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
    this.minimapTitleText = this.add
      .text(0, 22, 'HOLE MAP', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);
    this.minimapBallDot = this.add
      .circle(0, 0, 3.8, 0xffffff, 1)
      .setStrokeStyle(1.5, 0x050a18, 0.9)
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

    const barHalf = 178; // barW = 356

    this.meterStepText = this.add
      .text(-barHalf, -72, 'STEP 1/2', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#050a18',
        backgroundColor: '#36e8ff',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0, 0.5);

    this.meterTitleText = this.add
      .text(barHalf, -72, 'LOCK STRENGTH TO PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#36e8ff',
      })
      .setOrigin(1, 0.5);

    this.powerRowLabel = this.add
      .text(-barHalf, -44, 'STRENGTH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#f2f7ff',
      })
      .setOrigin(0, 0.5);

    this.powerValueText = this.add
      .text(barHalf, -44, '80% • ~150 YDS', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(1, 0.5);

    this.pinTickLabel = this.add
      .text(-barHalf + 356 * 0.8, -5, 'PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '8px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(0.5, 0);

    this.aimRowLabel = this.add
      .text(-barHalf, 13, 'AIM TO PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0, 0.5);

    this.aimValueText = this.add
      .text(barHalf, 13, 'NEXT', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.meterHintText = this.add
      .text(0, 66, '[SPACE] OR CLICK TO LOCK   •   [P] PEEK GREEN', {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#9fb5d9',
      })
      .setOrigin(0.5);

    this.meterContainer.add([
      this.meterGfx,
      this.meterStepText,
      this.meterTitleText,
      this.powerRowLabel,
      this.powerValueText,
      this.pinTickLabel,
      this.aimRowLabel,
      this.aimValueText,
      this.meterHintText,
    ]);
  }

  private layoutFixedHud(): void {
    if (!this.meterContainer) return;
    const w = this.viewW;
    const h = this.viewH;
    // Dock meters bottom-right on desktop so the golfer on the left-center tee is completely unobstructed
    if (w >= 860) {
      this.meterContainer.setPosition(w - 220, h - 104);
    } else {
      this.meterContainer.setPosition(w / 2, h - 104);
    }
    this.minimapTitleText?.setPosition(w - 14 - 58, 20);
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
          this.lockedPower = state.hole.pin_power;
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
      this.lockFlash = 1;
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
    this.shotPeakZ = 0;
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
    this.lockFlash = Math.max(0, this.lockFlash - dt * 3.5);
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
    if (state.phase === 'shot_in_flight' && this.impactTriggered) this.keepBallInFrame();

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

  /** Turns the chase camera just enough that the ball never leaves the visible frame. */
  private keepBallInFrame(): void {
    const dx = this.currentBall.x - this.camX;
    const dy = this.currentBall.y - this.camY;
    const flat = Math.hypot(dx, dy);
    if (flat < 1) return;
    const focal = this.focalLength();
    const elevation = Math.atan2(this.currentBall.z - this.camZ, flat);
    const bearing = Math.atan2(dx, dy);
    const maxUp = Math.atan((this.viewH * 0.46 - 92) / focal);
    const maxDown = Math.atan((this.viewH * 0.54 - 100) / focal);
    const maxSide = Math.atan((this.viewW * 0.5 - Math.min(170, this.viewW * 0.16)) / focal);
    this.camDownTilt = Phaser.Math.Clamp(this.camDownTilt, -maxDown - elevation, maxUp - elevation);
    this.camYaw = Phaser.Math.Clamp(this.camYaw, bearing - maxSide, bearing + maxSide);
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
      // Smoothly glides behind & cleanly above the soaring ball so water/terrain never clip near-plane!
      this.shotPeakZ = Math.max(this.shotPeakZ, sample.z);
      const chaseBlend = Phaser.Math.Clamp((flightT - 0.14) / 0.7, 0, 1);
      const followDist = Phaser.Math.Linear(10.5, 24.0, chaseBlend);
      const lookX = Phaser.Math.Linear(sample.x, hole.pin_x, 0.38);
      const lookY = Math.max(sample.y + 20, hole.pin_y);
      const desiredYaw = Math.atan2(lookX - this.camX, lookY - this.camY);

      this.targetCamX = sample.x - Math.sin(pinYaw) * followDist;
      this.targetCamY = sample.y - Math.cos(pinYaw) * followDist;
      const camGround = this.terrainHeight(hole, this.targetCamX, this.targetCamY);
      this.targetCamZ = Math.max(
        camGround + 4.8,
        Phaser.Math.Linear(3.35, 6.2 + sample.z * 0.64, chaseBlend),
      );
      this.targetCamYaw = Phaser.Math.Linear(pinYaw, desiredYaw, chaseBlend * 0.78);

      // Gently tilt downward as the ball descends onto the green so you see the exact roll to the pin
      const distToPin = Math.hypot(sample.x - hole.pin_x, sample.y - hole.pin_y);
      const greenFocusTilt = distToPin < 34 ? 0.25 : 0.16 + Math.min(sample.z, 25) * 0.0028;
      this.targetCamDownTilt = Phaser.Math.Linear(0.14, greenFocusTilt, chaseBlend);

      const carryYds = Math.round(Math.hypot(sample.x, sample.y));
      const apexFt = Math.round(this.shotPeakZ * 3);
      const pal = getTheme(this.themeId).phaser;
      this.flightTelemetryText
        .setPosition(this.viewW * 0.5, 52)
        .setText(`CARRY ${carryYds} YDS   •   APEX ${apexFt} FT`)
        .setColor(pal.primaryCss)
        .setVisible(true);
      return;
    }

    this.flightTelemetryText.setVisible(false);

    // Between shots: frame the resting ball and the pin together so the result reads at a glance
    if (state.last_shot) {
      const { landing_x: lx, landing_y: ly } = state.last_shot;
      const midX = (lx + hole.pin_x) * 0.5;
      const midY = (ly + hole.pin_y) * 0.5;
      const spread = Math.hypot(lx - hole.pin_x, ly - hole.pin_y);
      const back = Phaser.Math.Clamp(spread * 1.05 + 13, 18, 74);
      this.targetCamX = midX - Math.sin(pinYaw) * back;
      this.targetCamY = midY - Math.cos(pinYaw) * back;
      this.targetCamZ =
        Math.max(
          this.terrainHeight(hole, midX, midY),
          this.terrainHeight(hole, this.targetCamX, this.targetCamY),
        ) +
        back * 0.42;
      this.targetCamYaw = pinYaw;
      this.targetCamDownTilt = 0.34;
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
      this.floatingCallout.setPosition(this.viewW / 2, this.viewH * 0.38);
    }
    this.floatingCallout.setText(text).setColor(color).setVisible(true);
  }

  // ============================================================================
  // 3D Projection & Near-Plane Polygon Clipping
  // ============================================================================

  private focalLength(): number {
    return this.viewH * 0.92;
  }

  private horizonY(): number {
    const h = this.viewH;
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
      sx: this.viewW * 0.5 + c.rx * scale,
      sy: this.viewH * 0.46 - c.up * scale,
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

  /** Sand first, then water, so overlaps look the way the server scores them. */
  private hazardsInPaintOrder(hole: GolfHole): GolfHole['hazards'] {
    return [...hole.hazards].sort((a, b) => Number(a.kind === 'water') - Number(b.kind === 'water'));
  }

  protected onReduceEffects(): void {
    this.skyGlow.enabled = false;
    this.worldGlow.enabled = false;
  }

  private getTerrainMesh(hole: GolfHole): TerrainMesh {
    const key = `${hole.seed}:${this.themeId}:${this.currentScenery.kind}`;
    if (this.terrainMesh?.key === key) return this.terrainMesh;

    // Fine cells where the shot is played, widening out to the horizon so the course has no edge
    const ys: number[] = [];
    const playEnd = hole.green_y + hole.green_ry + 30;
    let y = -14;
    while (y < playEnd) {
      ys.push(y);
      y += 4;
    }
    for (let step = 6; y < playEnd + 520; step *= 1.45) {
      ys.push(y);
      y += step;
    }
    const side: number[] = [];
    let x = 3.5;
    while (x < 84) {
      side.push(x);
      x += 7;
    }
    for (let step = 12; x < 620; step *= 1.5) {
      side.push(x);
      x += step;
    }
    const xs = [...side.map((v) => -v).reverse(), ...side];

    const cols = xs.length;
    const rows = ys.length;
    const heights = new Float64Array(rows * cols);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) heights[r * cols + c] = this.terrainHeight(hole, xs[c], ys[r]);
    }

    const pal = getTheme(this.themeId).phaser;
    const light = new Float64Array((rows - 1) * (cols - 1));
    const color = new Uint32Array(light.length);
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i = r * cols + c;
        const [h00, h10, h01, h11] = [heights[i], heights[i + 1], heights[i + cols], heights[i + cols + 1]];
        const nx = -(h10 + h11 - h00 - h01) / (2 * (xs[c + 1] - xs[c]));
        const ny = -(h01 + h11 - h00 - h10) / (2 * (ys[r + 1] - ys[r]));
        // Sunlight from the upper-left, matching the shaded trees and golfer
        const sun = (nx * -0.52 + ny * -0.32 + 0.79) / Math.hypot(nx, ny, 1);
        const avgH = (h00 + h10 + h01 + h11) * 0.25;
        const cell = r * (cols - 1) + c;
        light[cell] = Phaser.Math.Clamp(0.5 + Phaser.Math.Clamp(sun, 0.2, 1.15) * 0.64 + avgH * 0.018, 0.55, 1.4);
        const mottle = 0.97 + ((((r * 73856093) ^ (c * 19349663)) >>> 0) % 100) / 1600;
        const rough = blendColor(pal.golfRough, pal.golfRoughHigh, Phaser.Math.SmoothStep(avgH, 0.4, 4.5));
        color[cell] = blendColor(
          shadeColor(rough, light[cell] * mottle),
          this.currentScenery.fogColor,
          this.fogAt((xs[c] + xs[c + 1]) / 2, (ys[r] + ys[r + 1]) / 2),
        );
      }
    }

    this.terrainMesh = {
      key,
      xs,
      ys,
      heights,
      light,
      color,
      sx: new Float64Array(rows * cols),
      sy: new Float64Array(rows * cols),
      fwd: new Float64Array(rows * cols),
    };
    return this.terrainMesh;
  }

  /** Atmospheric haze amount for a ground point, reaching near-full haze at the horizon. */
  private fogAt(x: number, y: number): number {
    const t = Phaser.Math.Clamp((Math.hypot(x * 0.7, y) - 60) / 420, 0, 1);
    return Math.pow(t, 0.85) * 0.94;
  }

  private meshColumn(mesh: TerrainMesh, x: number): number {
    let lo = 0;
    let hi = mesh.xs.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (mesh.xs[mid] <= x) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** Ground height as drawn (interpolated across the mesh), for painting surfaces flush with it. */
  private meshHeight(mesh: TerrainMesh, row: number, x: number, y: number): number {
    const c = this.meshColumn(mesh, x);
    const cols = mesh.xs.length;
    const tx = (x - mesh.xs[c]) / (mesh.xs[c + 1] - mesh.xs[c]);
    const ty = (y - mesh.ys[row]) / (mesh.ys[row + 1] - mesh.ys[row]);
    const i = row * cols + c;
    const near = mesh.heights[i] + (mesh.heights[i + 1] - mesh.heights[i]) * tx;
    const far = mesh.heights[i + cols] + (mesh.heights[i + cols + 1] - mesh.heights[i + cols]) * tx;
    return near + (far - near) * ty;
  }

  /**
   * Fills a ground strip between two depths. It is cut at the mesh columns, so every piece lies
   * exactly on the terrain cell beneath it and no slivers of rough show through.
   */
  private fillGroundStrip(
    g: Phaser.GameObjects.Graphics,
    mesh: TerrainMesh,
    row: number,
    ya: number,
    a0: number,
    a1: number,
    yb: number,
    b0: number,
    b1: number,
    colorAt: number | ((x: number) => number),
    alpha = 1,
  ): void {
    const { xs } = mesh;
    const minX = Math.min(a0, b0);
    const maxX = Math.max(a1, b1);
    // Opaque strips overlap the one behind by about a pixel to hide anti-aliased edges
    const seam = alpha === 1 ? 1.4 / this.focalLength() : 0;
    if (typeof colorAt === 'number') g.fillStyle(colorAt, alpha);

    for (let c = this.meshColumn(mesh, minX); c < xs.length - 1 && xs[c] < maxX; c++) {
      let piece = [
        { x: a0, y: ya },
        { x: a1, y: ya },
        { x: b1, y: yb },
        { x: b0, y: yb },
      ];
      if (xs[c] > minX) piece = this.clipAtX(piece, xs[c], 1);
      if (xs[c + 1] < maxX) piece = this.clipAtX(piece, xs[c + 1], -1);
      if (piece.length < 3) continue;
      if (typeof colorAt !== 'number') g.fillStyle(colorAt((xs[c] + xs[c + 1]) / 2), alpha);
      this.fillCamPolygon(
        g,
        piece.map(({ x, y }) => {
          const p = this.worldToCam(x, y, this.meshHeight(mesh, row, x, y));
          if (y === yb) p.up += Math.max(0, p.fwd) * seam;
          return p;
        }),
      );
    }
  }

  /** Keeps the part of a convex ground polygon on one side of a constant-X line. */
  private clipAtX(
    poly: Array<{ x: number; y: number }>,
    x: number,
    side: 1 | -1,
  ): Array<{ x: number; y: number }> {
    const out: Array<{ x: number; y: number }> = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const pIn = (p.x - x) * side >= 0;
      const qIn = (q.x - x) * side >= 0;
      if (pIn) out.push(p);
      if (pIn !== qIn) {
        // Horizontal edges keep their exact depth so neighbouring strips share identical vertices
        const y = p.y === q.y ? p.y : p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
        out.push({ x, y });
      }
    });
    return out;
  }

  private fillCamQuad(
    g: Phaser.GameObjects.Graphics,
    a: CamSpacePt,
    b: CamSpacePt,
    c: CamSpacePt,
    d: CamSpacePt,
  ): void {
    this.fillCamPolygon(g, [a, b, c, d]);
  }

  private fillCamPolygon(g: Phaser.GameObjects.Graphics, pts: CamSpacePt[]): void {
    const inFront = pts.filter((p) => p.fwd >= NEAR_PLANE).length;
    if (inFront === 0) return;
    const poly = inFront === pts.length ? pts : this.clipPolygonNearPlane(pts);
    if (poly.length < 3) return;
    const first = this.camToScreen(poly[0]);
    let prev = this.camToScreen(poly[1]);
    for (let i = 2; i < poly.length; i++) {
      const next = this.camToScreen(poly[i]);
      g.fillTriangle(first.sx, first.sy, prev.sx, prev.sy, next.sx, next.sy);
      prev = next;
    }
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
    if (alpha > 0) {
      g.fillStyle(fillColor, alpha);
      g.fillPoints(screenPts, true, true);
    }
    if (strokeColor !== undefined) {
      g.lineStyle(strokeWidth, strokeColor, strokeAlpha);
      g.strokePoints(screenPts, true, true);
    }
  }

  /**
   * Exact analytic horizontal intersection [xLeft, xRight] of a rotated ellipse with line `y`.
   * Returns null if `y` lies outside the ellipse's vertical span.
   */
  private ellipseSpanAtY(
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    y: number,
  ): { x0: number; x1: number } | null {
    const dy = y - cy;
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const invRx2 = 1 / Math.max(0.01, rx * rx);
    const invRy2 = 1 / Math.max(0.01, ry * ry);
    const A = c * c * invRx2 + s * s * invRy2;
    const B = 2 * dy * c * s * (invRx2 - invRy2);
    const C = dy * dy * (s * s * invRx2 + c * c * invRy2) - 1;
    const disc = B * B - 4 * A * C;
    if (disc < 0) return null;
    const sqrtD = Math.sqrt(Math.max(0, disc));
    return {
      x0: cx + (-B - sqrtD) / (2 * A),
      x1: cx + (-B + sqrtD) / (2 * A),
    };
  }

  /**
   * Paints the part of a ground ellipse that falls inside one mesh row. Drawing it within the
   * back-to-front row pass lets nearer hills hide farther ponds, bunkers and greens.
   */
  private drawEllipseRowSlice(
    g: Phaser.GameObjects.Graphics,
    mesh: TerrainMesh,
    row: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    fillColor: number,
    alpha: number,
    stroke?: { color: number; width: number; alpha: number },
  ): void {
    const yExtent = Math.hypot(rx * Math.sin(rot), ry * Math.cos(rot)) - 0.001;
    const from = Math.max(mesh.ys[row], cy - yExtent);
    const to = Math.min(mesh.ys[row + 1], cy + yExtent);
    if (to <= from) return;

    // Step by angle rather than distance so the rounded ends stay smooth
    const angleFrom = Math.asin(Phaser.Math.Clamp((from - cy) / yExtent, -1, 1));
    const angleTo = Math.asin(Phaser.Math.Clamp((to - cy) / yExtent, -1, 1));
    const slices = Math.max(1, Math.ceil((angleTo - angleFrom) / 0.17));
    const depthAt = (k: number) =>
      cy + yExtent * Math.sin(angleFrom + ((angleTo - angleFrom) * k) / slices);
    for (let k = 0; k < slices; k++) {
      const ya = k === 0 ? from : depthAt(k);
      const yb = k === slices - 1 ? to : depthAt(k + 1);
      const a = this.ellipseSpanAtY(cx, cy, rx, ry, rot, ya);
      const b = this.ellipseSpanAtY(cx, cy, rx, ry, rot, yb);
      if (!a || !b) continue;
      if (alpha > 0) this.fillGroundStrip(g, mesh, row, ya, a.x0, a.x1, yb, b.x0, b.x1, fillColor, alpha);
      if (!stroke) continue;
      g.lineStyle(stroke.width, stroke.color, stroke.alpha);
      for (const [xa, xb] of [
        [a.x0, b.x0],
        [a.x1, b.x1],
      ]) {
        const p = this.projectPoint(xa, ya, this.meshHeight(mesh, row, xa, ya));
        const q = this.projectPoint(xb, yb, this.meshHeight(mesh, row, xb, yb));
        if (p && q) g.lineBetween(p.sx, p.sy, q.sx, q.sy);
      }
    }
  }

  // ============================================================================
  // Main 3D Frame Renderer (Sky -> Horizon -> Course -> Depth-Sorted Entities)
  // ============================================================================

  private renderFrame3D(state: GolfStateSnapshot, dt: number): void {
    const hole = state.hole;
    const w = this.viewW;
    const h = this.viewH;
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
    this.skyGlow.begin();
    const light = this.sceneryRenderer.skyLight;
    if (light) this.skyGlow.add(light.x, light.y, light.radius, light.color, 0.55);
    this.skyGlow.end();

    this.drawSkyBlimp(w, hy, dt);
    this.drawGroundCourse3D(hole, w, h, hy, state);
    this.worldGlow.begin();
    this.drawWaterGlints(hole);
    this.drawWorldObjects3D(state);
    this.worldGlow.end();
    this.celebrateCloseShot(state, dt);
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

  /** Moonlight catching the ripples. */
  private drawWaterGlints(hole: GolfHole): void {
    for (const haz of hole.hazards) {
      if (haz.kind !== 'water') continue;
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4 + haz.x;
        const reach = 0.2 + ((i * 37) % 50) / 100;
        const x = haz.x + Math.cos(a) * haz.rx * reach + Math.sin(this.animTime * 0.4 + i) * 0.8;
        const y = haz.y + Math.sin(a) * haz.ry * reach;
        const p = this.projectPoint(x, y, this.terrainHeight(hole, x, y));
        if (!p || p.fwd < 8) continue;
        const shimmer = Math.max(0, Math.sin(this.animTime * 1.7 + i * 1.9));
        this.worldGlow.add(p.sx, p.sy, Phaser.Math.Clamp(p.scale * 1.5, 4, 60), 0xc8f1ff, 0.42 * shimmer, 0.22);
      }
    }
  }

  private celebrateCloseShot(state: GolfStateSnapshot, dt: number): void {
    this.confetti.update(dt);
    const shot = state.last_shot;
    if (state.phase !== 'shot_summary' || !shot || shot.in_water || shot.distance_ft > 10) return;
    const key = `${state.current_hole_index}:${shot.player_id}`;
    if (key === this.confettiShotKey) return;
    this.confettiShotKey = key;
    const pal = getTheme(this.themeId).phaser;
    const colors = [pal.primary, pal.secondary, pal.gold, pal.green];
    this.confetti.celebrate(this.viewW, this.viewH, colors, shot.hole_in_one ? 200 : 80);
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
    const pal = getTheme(this.themeId).phaser;

    const x0 = 14;
    const y0 = 14;
    const boxW = 118;
    const boxH = 142;
    const cx = x0 + boxW / 2;
    const cy = y0 + 46;
    const r = 30;

    const mph = Math.round(wind.speed);
    const windColor = mph >= 9 ? pal.secondary : mph >= 5 ? pal.gold : pal.primary;
    const windColorCss = mph >= 9 ? pal.secondaryCss : mph >= 5 ? pal.goldCss : pal.primaryCss;

    drawArcadeBezel(g, x0, y0, boxW, boxH, windColor, pal, 11, false);

    // Compass dial circle, 8-point degree ticks & crosshairs (UP = Tailwind toward pin)
    g.fillStyle(pal.panelInner, 0.94);
    g.fillCircle(cx, cy, r);
    g.lineStyle(1.4, windColor, 0.65);
    g.strokeCircle(cx, cy, r);

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const major = i % 2 === 0;
      const rIn = major ? r - 6 : r - 3.5;
      g.lineStyle(major ? 1.3 : 1, 0xffffff, major ? 0.35 : 0.16);
      g.lineBetween(
        cx + Math.cos(a) * rIn,
        cy + Math.sin(a) * rIn,
        cx + Math.cos(a) * (r - 1),
        cy + Math.sin(a) * (r - 1),
      );
    }

    // Animated directional wind arrow
    if (wind.speed >= 0.4) {
      const ang = Math.atan2(wind.relRight, wind.relTail); // 0 = straight UP (tail)
      const pulse = Math.sin(this.animTime * (2.5 + wind.speed * 0.25)) * 2.0;
      const len = Phaser.Math.Clamp(12 + wind.speed * 1.15, 13, 25) + pulse;
      const dirX = Math.sin(ang);
      const dirY = -Math.cos(ang);

      const startX = cx - dirX * (len * 0.52);
      const startY = cy - dirY * (len * 0.52);
      const tipX = cx + dirX * (len * 0.65);
      const tipY = cy + dirY * (len * 0.65);

      g.lineStyle(5, windColor, 0.24);
      g.lineBetween(startX, startY, tipX, tipY);
      g.lineStyle(3, windColor, 1);
      g.lineBetween(startX, startY, tipX, tipY);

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
      g.fillStyle(pal.primary, 0.88);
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

    this.windSpeedText.setPosition(cx, y0 + 84).setText(`WIND ${mph} MPH`).setColor(windColorCss);
    this.windDetailText.setPosition(cx, y0 + 101).setText(detail).setColor(pal.textMainCss);
    this.vistaBadgeText.setPosition(cx, y0 + 121).setText(this.currentScenery.label).setColor(pal.textMutedCss);
  }

  private drawSkyBlimp(w: number, hy: number, dt: number): void {
    const g = this.blimpGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;
    const quips = getHumorPack(this.themeId, this.companyName).golfBlimp;

    // Gentle cruise across the sky, wrapping cleanly & cycling dry-humor banners
    this.blimpX += dt * 19;
    if (this.blimpX > w + 180) {
      this.blimpX = -180;
      this.blimpQuipIdx = (this.blimpQuipIdx + 1) % quips.length;
    }

    const bx = this.blimpX - this.camYaw * 95;
    const by = Math.max(48, hy * 0.3) + Math.sin(this.animTime * 1.15) * 4.5;
    if (by > hy - 34) {
      this.blimpBannerText.setVisible(false);
      return;
    }

    // Tail fins (upper, lower, center stabilizer)
    g.fillStyle(pal.secondary, 0.92);
    g.fillTriangle(bx - 76, by - 4, bx - 98, by - 22, bx - 54, by - 14);
    g.fillTriangle(bx - 76, by + 4, bx - 98, by + 20, bx - 54, by + 13);
    g.fillStyle(0x94a3b8, 0.95);
    g.fillRect(bx - 96, by - 2, 22, 4);

    // Gondola cabin underneath
    g.fillStyle(0x0f172a, 0.96);
    g.fillRoundedRect(bx - 16, by + 18, 34, 10, 4);
    g.fillStyle(pal.primary, 0.8);
    g.fillRect(bx - 11, by + 21, 24, 3);

    // 3D Shaded Airship Envelope (shadow hull + sunlit upper crown)
    g.fillStyle(0x1f2d4d, 0.96);
    g.fillEllipse(bx, by + 2, 168, 44);
    g.fillStyle(0xdbe8f8, 0.96);
    g.fillEllipse(bx, by - 1, 164, 39);
    g.fillStyle(0xffffff, 0.55);
    g.fillEllipse(bx + 6, by - 10, 128, 13);
    g.lineStyle(1.4, pal.primary, 0.65);
    g.strokeEllipse(bx, by - 1, 164, 39);

    // Nose cone & blinking aviation beacon
    g.fillStyle(pal.secondary, 1);
    g.fillCircle(bx + 82, by - 1, 3.2);
    if (Math.sin(this.animTime * 5.2) > 0.25) {
      g.fillStyle(pal.gold, 0.45);
      g.fillCircle(bx - 94, by - 20, 6);
      g.fillStyle(pal.gold, 1);
      g.fillCircle(bx - 94, by - 20, 2.2);
    }

    // Glowing dark LED message board mounted along blimp hull
    const boardW = 114;
    const boardH = 15;
    g.fillStyle(0x060b18, 0.94);
    g.fillRoundedRect(bx - boardW / 2 + 4, by - boardH / 2 - 1, boardW, boardH, 4);
    g.lineStyle(1, pal.primary, 0.65);
    g.strokeRoundedRect(bx - boardW / 2 + 4, by - boardH / 2 - 1, boardW, boardH, 4);

    // Subtle trailing tow-banner with full readable dry-humor zinger!
    const quip = quips[this.blimpQuipIdx % quips.length];
    const bannerW = Math.min(280, Math.max(150, quip.length * 6.2 + 20));
    const bannerCx = bx - 106 - bannerW / 2;
    const waveY = Math.sin(this.animTime * 3.1) * 2.4;

    g.lineStyle(1.2, 0xcbd5e1, 0.6);
    g.lineBetween(bx - 88, by, bannerCx + bannerW / 2, by + waveY);

    g.fillStyle(0x071024, 0.88);
    g.fillRoundedRect(bannerCx - bannerW / 2, by - 10 + waveY, bannerW, 20, 4);
    g.lineStyle(1.2, pal.gold, 0.72);
    g.strokeRoundedRect(bannerCx - bannerW / 2, by - 10 + waveY, bannerW, 20, 4);

    this.blimpBannerText
      .setPosition(bannerCx, by + waveY)
      .setText(quip)
      .setColor(pal.goldCss)
      .setVisible(true);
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
    const pal = getTheme(this.themeId).phaser;

    // Back-to-front ground pass: terrain, then whatever is painted on it, one mesh row at a time.
    const mesh = this.getTerrainMesh(hole);
    const cols = mesh.xs.length;
    const halfFw = hole.fairway_width * 0.5;
    const fwEndY = hole.green_y + hole.green_ry + 10;
    const ripple = (Math.sin(this.animTime * 2.6) + 1) / 2;
    const fog = this.currentScenery.fogColor;

    const cosY = Math.cos(this.camYaw);
    const sinY = Math.sin(this.camYaw);
    const cosP = Math.cos(this.camDownTilt);
    const sinP = Math.sin(this.camDownTilt);
    const focal = this.focalLength();
    for (let r = 0, i = 0; r < mesh.ys.length; r++) {
      const dy = mesh.ys[r] - this.camY;
      for (let c = 0; c < cols; c++, i++) {
        const dx = mesh.xs[c] - this.camX;
        const dz = mesh.heights[i] - this.camZ;
        const ry = dx * sinY + dy * cosY;
        const fwd = ry * cosP - dz * sinP;
        mesh.fwd[i] = fwd;
        mesh.sx[i] = this.viewW * 0.5 + ((dx * cosY - dy * sinY) * focal) / fwd;
        mesh.sy[i] = this.viewH * 0.46 - ((ry * sinP + dz * cosP) * focal) / fwd;
      }
    }

    const fairwayCenter = (y: number) => hole.green_x * Phaser.Math.Clamp(y / hole.green_y, 0, 1);
    const fairwayHalf = (y: number) => (y < 15 ? Math.min(halfFw, 9 + Math.max(0, y) * 0.6) : halfFw);

    const surfaceOrder = this.hazardsInPaintOrder(hole);

    for (let r = mesh.ys.length - 2; r >= 0; r--) {
      const y0 = mesh.ys[r];
      const y1 = mesh.ys[r + 1];
      const ym = (y0 + y1) * 0.5;
      const fogT = this.fogAt(0, ym);

      // 1A. Lit rough and hills
      for (let c = 0; c < cols - 1; c++) {
        const i = r * cols + c;
        const quad = [i, i + 1, i + cols + 1, i + cols];
        const inFront = quad.filter((v) => mesh.fwd[v] >= NEAR_PLANE).length;
        if (inFront === 0) continue;
        g.fillStyle(mesh.color[r * (cols - 1) + c], 1);
        if (inFront < 4) {
          const pt = (v: number) =>
            this.worldToCam(mesh.xs[v % cols], mesh.ys[Math.floor(v / cols)], mesh.heights[v]);
          this.fillCamQuad(g, pt(quad[0]), pt(quad[1]), pt(quad[2]), pt(quad[3]));
          continue;
        }
        const [a, b, d, e] = quad;
        if (Math.max(mesh.sx[a], mesh.sx[b], mesh.sx[d], mesh.sx[e]) < 0) continue;
        if (Math.min(mesh.sx[a], mesh.sx[b], mesh.sx[d], mesh.sx[e]) > this.viewW) continue;
        g.fillTriangle(mesh.sx[a], mesh.sy[a], mesh.sx[b], mesh.sy[b], mesh.sx[d], mesh.sy[d]);
        g.fillTriangle(mesh.sx[a], mesh.sy[a], mesh.sx[d], mesh.sy[d], mesh.sx[e], mesh.sy[e]);
      }

      // 1B. Fairway with a lighter first cut along both edges and alternating mowing stripes
      if (y0 < fwEndY) {
        const fy1 = Math.min(y1, fwEndY);
        const lit = (base: number) => (x: number) =>
          blendColor(
            shadeColor(base, mesh.light[r * (cols - 1) + this.meshColumn(mesh, x)]),
            fog,
            fogT,
          );
        const stripe = Math.floor((ym + 200) / 8) % 2 === 0 ? pal.golfFairwayA : pal.golfFairwayB;
        const firstCut = blendColor(pal.golfRoughHigh, pal.golfFairwayA, 0.55);
        const [c0, c1, w0, w1] = [fairwayCenter(y0), fairwayCenter(fy1), fairwayHalf(y0), fairwayHalf(fy1)];
        for (const [extra, base] of [
          [2.2, firstCut],
          [0, stripe],
        ]) {
          this.fillGroundStrip(
            g, mesh, r,
            y0, c0 - w0 - extra, c0 + w0 + extra,
            fy1, c1 - w1 - extra, c1 + w1 + extra,
            lit(base),
          );
        }
      }

      // 1C. Tee Box Pad (rendered cleanly inside matching row)
      if (y0 <= 2.8 && y1 >= -3.2) {
        const ty0 = Math.max(y0, -3.2);
        const ty1 = Math.min(y1, 2.8);
        if (ty1 > ty0) {
          this.fillTerrainPolygon(
            g,
            hole,
            [
              { x: -4.4, y: ty0 },
              { x: 4.4, y: ty0 },
              { x: 4.4, y: ty1 },
              { x: -4.4, y: ty1 },
            ],
            0x134f35,
            1,
            undefined,
            0,
            0,
            0,
          );
          const innerY0 = Math.max(y0, -2.9);
          const innerY1 = Math.min(y1, 2.5);
          if (innerY1 > innerY0) {
            this.fillTerrainPolygon(
              g,
              hole,
              [
                { x: -4.1, y: innerY0 },
                { x: 4.1, y: innerY0 },
                { x: 4.1, y: innerY1 },
                { x: -4.1, y: innerY1 },
              ],
              0x259462,
              1,
              undefined,
              0,
              0,
              0,
            );
          }
        }
      }

      // 1D. Green: collar, putting surface, crown, distance rings and cup
      if (y1 >= hole.green_y - hole.green_ry - 3.5 && y0 <= hole.green_y + hole.green_ry + 3.5) {
        const paint = (
          x: number, y: number, rx: number, ry: number, color: number, alpha: number,
          stroke?: { color: number; width: number; alpha: number },
        ) => this.drawEllipseRowSlice(g, mesh, r, x, y, rx, ry, 0, blendColor(color, fog, fogT * 0.6), alpha, stroke);
        const { green_x: gx, green_y: gy, green_rx: grx, green_ry: gry, pin_x: px, pin_y: py } = hole;
        paint(gx, gy, grx + 3, gry + 3, 0x1a7a4b, 1);
        paint(gx, gy, grx, gry, 0x33bd72, 1, { color: 0xc8ffe0, width: 1.2, alpha: 0.45 });
        paint(gx - 1.5, gy - 1, grx * 0.64, gry * 0.64, 0x55dd90, 0.36);
        [10, 25, 45].forEach((ft, idx) =>
          paint(px, py, ft / 3, ft / 3, 0, 0, {
            color: 0xffffff, width: idx === 0 ? 1.4 : 1, alpha: idx === 0 ? 0.5 : 0.22,
          }),
        );
        paint(px, py, 0.55, 0.55, 0x040812, 1, { color: 0xffffff, width: 1.2, alpha: 0.9 });
      }

      // 1E. Bunkers over the green, water over both: the same priority the server scores with
      for (const haz of surfaceOrder) {
        const paint = (
          dx: number, dy: number, rx: number, ry: number, color: number, alpha: number, haze: number,
          stroke?: { color: number; width: number; alpha: number },
        ) =>
          this.drawEllipseRowSlice(
            g, mesh, r, haz.x + dx, haz.y + dy, rx, ry, haz.rotation, blendColor(color, fog, fogT * haze), alpha, stroke,
          );
        if (haz.kind === 'water') {
          paint(0, 0, haz.rx + 1.3, haz.ry + 1.3, 0x0b2f3f, 1, 0.9);
          paint(0, 0, haz.rx, haz.ry, pal.golfWater, 1, 0.75, { color: 0xc9f6ff, width: 1.2, alpha: 0.5 });
          paint(0, haz.ry * 0.08, haz.rx * 0.78, haz.ry * 0.74, pal.golfWaterDeep, 0.55, 0.7);
          // Sky reflection near the far bank, plus two slow ripple rings
          paint(-haz.rx * 0.18, haz.ry * 0.42, haz.rx * 0.5, haz.ry * 0.2, 0xd6f5ff, 0.2, 0.4);
          for (const phase of [0, 0.5]) {
            const t = (ripple + phase) % 1;
            paint(haz.rx * 0.12, -haz.ry * 0.1, haz.rx * (0.16 + t * 0.5), haz.ry * (0.16 + t * 0.5), 0, 0, 0, {
              color: 0xdffbff, width: 1, alpha: 0.32 * (1 - t),
            });
          }
        } else {
          paint(0, 0, haz.rx + 1.0, haz.ry + 1.0, 0x7d6a38, 1, 0.75);
          paint(0, 0, haz.rx, haz.ry, 0xcdaa62, 1, 0.7);
          paint(0.4, -0.35, haz.rx * 0.93, haz.ry * 0.88, 0xecd28c, 1, 0.65);
          paint(0.8, -0.7, haz.rx * 0.6, haz.ry * 0.52, 0xfae9b8, 0.7, 0.6);
        }
      }
    }

    // 2. Subtle neon yardage lines across fairway (50, 100, 150 yds) hugging hill height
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
    const placedSigns: Array<{ x: number; y: number }> = [];
    yardMarks.forEach((ym, idx) => {
      const cx = hole.green_x * (ym / hole.green_y);
      const lzL = this.terrainHeight(hole, cx - halfFw * 0.95, ym) + 0.04;
      const lzR = this.terrainHeight(hole, cx + halfFw * 0.95, ym) + 0.04;
      const left = this.projectPoint(cx - halfFw * 0.95, ym, lzL);
      const right = this.projectPoint(cx + halfFw * 0.95, ym, lzR);
      if (left && right) {
        g.lineStyle(1, pal.primary, 0.22);
        g.lineBetween(left.sx, left.sy, right.sx, right.sy);
        // Signs alternate sides of the fairway and give way when perspective stacks them up
        const x = idx % 2 === 0 ? right.sx + 20 : left.sx - 20;
        const clash = placedSigns.some((s) => Math.abs(s.x - x) < 44 && Math.abs(s.y - right.sy) < 18);
        if (left.fwd > 12 && left.fwd < 170 && !clash) {
          placedSigns.push({ x, y: right.sy });
          this.yardLabels[idx].setText(`${ym}`).setPosition(x, right.sy).setVisible(true);
        }
      }
    });

    // Tee box border outline (cleanly around pad)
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
      0,
      pal.primary,
      1.6,
      0.55,
      0.02,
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

    // 2. 3D Shaded Seasonal Trees (planted on 3D hill elevation with directional lighting + distance fog)
    const pal = getTheme(this.themeId).phaser;
    for (const tree of hole.trees) {
      const tz = this.terrainHeight(hole, tree.x, tree.y);
      const base = this.projectPoint(tree.x, tree.y, tz);
      const top = this.projectPoint(tree.x, tree.y, tz + tree.height);
      if (!base || !top || base.fwd < 5.0) continue;
      const heightPx = Phaser.Math.Clamp(base.sy - top.sy, 6, 300);
      const radiusPx = Phaser.Math.Clamp(tree.radius * base.scale * 0.85, 4, 110);
      items.push({
        depth: base.fwd,
        draw: () => {
          // Cast directional ground shadow
          g.fillStyle(0x04120e, 0.44);
          g.fillEllipse(base.sx + radiusPx * 0.34, base.sy + 2, radiusPx * 1.9, radiusPx * 0.46);
          // Shaded trunk
          const trunkW = Math.max(2, radiusPx * 0.24);
          g.fillStyle(0x3a2216, 1);
          g.fillRect(base.sx - trunkW / 2, base.sy - heightPx * 0.28, trunkW, heightPx * 0.28);
          g.fillStyle(0x5c3a28, 1);
          g.fillRect(base.sx - trunkW / 2, base.sy - heightPx * 0.28, trunkW * 0.45, heightPx * 0.28);
          // 3 tiered 3D shaded seasonal pine layers (sunlit left half + shadowed right half + fog)
          const fogT = Phaser.Math.Clamp((base.fwd - 65) / 180, 0, 0.42);
          const layers = [
            { yFrac: 0.22, hFrac: 0.42, wFrac: 1.0, lit: shadeColor(pal.golfTreeLit, 0.84), dark: pal.golfTreeDark },
            { yFrac: 0.45, hFrac: 0.38, wFrac: 0.78, lit: pal.golfTreeLit, dark: shadeColor(pal.golfTreeDark, 1.18) },
            { yFrac: 0.67, hFrac: 0.34, wFrac: 0.54, lit: pal.golfTreeTip, dark: shadeColor(pal.golfTreeLit, 0.78) },
          ];
          for (const l of layers) {
            const ly = base.sy - heightPx * l.yFrac;
            const lh = heightPx * l.hFrac;
            const lw = radiusPx * l.wFrac;
            g.fillStyle(blendColor(l.dark, this.currentScenery.fogColor, fogT), 1);
            g.fillTriangle(base.sx, ly, base.sx + lw, ly, base.sx, ly - lh);
            g.fillStyle(blendColor(l.lit, this.currentScenery.fogColor, fogT), 1);
            g.fillTriangle(base.sx - lw, ly, base.sx, ly, base.sx, ly - lh);
          }
          if (pal.motif === 'holiday_lights') this.trimTree(g, base.sx, base.sy, heightPx, radiusPx);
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
          this.worldGlow.add(pinBase.sx + flagDir * flagW * 0.4, topY + flagH * 0.5, flagW * 1.5, 0xff2e88, 0.38);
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

          if (this.currentBall.z > 0.6) {
            this.worldGlow.add(ballAir.sx, ballAir.sy, Phaser.Math.Clamp(ballAir.scale * 1.6, 22, 60), trailColor, 0.7);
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
                this.worldGlow.beam(a.sx, a.sy, b.sx, b.sy, 10 + frac * 18, trailColor, frac * 0.35);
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

  /** Christmas-tree lights and a star, scaled to the tree. */
  private trimTree(g: Phaser.GameObjects.Graphics, x: number, y: number, h: number, r: number): void {
    const topY = y - h * 1.01;
    const star = Phaser.Math.Clamp(h * 0.022, 1, 5);
    g.fillStyle(0xfff2c4, 1);
    g.fillCircle(x, topY, star);
    this.worldGlow.add(x, topY, star * 8, 0xffdf9e, 0.8);
    if (h < 26) return;
    const colors = [0xff4757, 0xffc857, 0x6bb8ff, 0x4fe39a];
    [
      { up: 0.25, half: 0.86, n: 5 },
      { up: 0.48, half: 0.64, n: 4 },
      { up: 0.7, half: 0.42, n: 3 },
    ].forEach(({ up, half, n }, row) => {
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * 2 - 1;
        const bx = x + t * r * half;
        const by = y - h * up - (1 - t * t) * h * 0.035;
        const color = colors[(i + row) % colors.length];
        g.fillStyle(color, 1);
        g.fillCircle(bx, by, star * 0.75);
        this.worldGlow.add(bx, by, star * 4.5, color, 0.55 + 0.3 * Math.sin(this.animTime * 2.6 + i * 2.1 + row));
      }
    });
  }

  private drawFx3D(_state: GolfStateSnapshot): void {
    this.fxGfx.clear();
    for (const b of this.activeBursts) {
      const pt = this.projectPoint(b.x, b.y, b.z);
      if (!pt || pt.fwd < 4.0) continue;
      const p = b.age / b.maxAge;
      const rPx = Phaser.Math.Clamp(b.maxRadiusYds * p * pt.scale, 6, 130);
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
    const pal = getTheme(this.themeId).phaser;

    const panelW = 404;
    const panelH = 176;
    const barW = 356;
    const barH = 20;
    const barX = -barW / 2;

    const isPower = this.meterStage === 'power';
    const isAim = this.meterStage === 'aim';
    const borderCol = isPower ? pal.primary : pal.secondary;

    drawArcadeBezel(g, -panelW / 2, -panelH / 2 - 4, panelW, panelH, borderCol, pal, 14, true);

    // Subtle header divider line
    g.lineStyle(1, 0xffffff, 0.08);
    g.lineBetween(barX, -57, barX + barW, -57);

    // Subtle lock-in confirmation flash on Step 1 -> Step 2 transition
    if (this.lockFlash > 0.02) {
      g.fillStyle(pal.gold, this.lockFlash * 0.14);
      g.fillRoundedRect(-panelW / 2 + 3, -panelH / 2 - 1, panelW - 6, panelH - 6, 12);
    }

    // METER 1: STRENGTH TO PIN (segmented LED meter with 80% PIN calibration marker)
    const powerVal = isPower ? this.evalPowerMeter() : this.lockedPower;
    const powerY = -30;
    drawSegmentedMeter(g, {
      x: barX,
      y: powerY,
      w: barW,
      h: barH,
      value: powerVal,
      segments: 26,
      active: isPower,
      locked: !isPower,
      palette: pal,
      sweetSpot: { start: hole.pin_power - 0.06, end: Math.min(1, hole.pin_power + 0.06) },
      targetTick: hole.pin_power,
    });

    // METER 2: AIM TO PIN (centered bidirectional gauge with center sweet-spot)
    const aimVal = isAim ? this.evalAimMeter() : isPower ? 0 : this.lockedAim;
    const aimY = 26;
    drawCenterZeroMeter(g, {
      x: barX,
      y: aimY,
      w: barW,
      h: barH,
      value: aimVal,
      active: isAim,
      locked: this.meterStage === 'submitted',
      palette: pal,
      needleColor: pal.secondary,
      centerZoneFrac: 0.13,
      ticks: 9,
    });

    // Dynamic text hierarchy (active row bright, inactive row cleanly subdued)
    // Scaled so the readout equals the pin yardage exactly at the PIN mark (it "plays like" that far)
    const pinYds = Math.hypot(hole.pin_x, hole.pin_y);
    const estYds = Math.round((pinYds * (0.18 + 0.82 * powerVal)) / (0.18 + 0.82 * hole.pin_power));
    this.pinTickLabel.setX(barX + 3 + (barW - 6) * hole.pin_power);
    this.meterStepText
      .setText(isPower ? 'STEP 1/2' : 'STEP 2/2')
      .setBackgroundColor(isPower ? pal.primaryCss : pal.secondaryCss);
    this.meterTitleText
      .setText(isPower ? 'LOCK STRENGTH TO PIN' : 'LOCK AIM TO PIN')
      .setColor(isPower ? pal.primaryCss : pal.secondaryCss);

    this.powerRowLabel
      .setText(isPower ? 'STRENGTH' : 'STRENGTH ✓')
      .setColor(isPower ? pal.textMainCss : pal.greenCss);
    this.powerValueText
      .setText(`${Math.round(powerVal * 100)}% • ~${estYds} YDS`)
      .setColor(isPower ? pal.goldCss : pal.textMutedCss);
    this.pinTickLabel.setColor(pal.goldCss).setAlpha(isPower ? 1 : 0.6);

    this.aimRowLabel
      .setText('AIM TO PIN')
      .setColor(isAim ? pal.textMainCss : pal.textMutedCss);
    this.aimValueText
      .setText(
        isPower
          ? 'NEXT'
          : aimVal < -0.06
            ? `${Math.abs(Math.round(aimVal * 19))}° LEFT`
            : aimVal > 0.06
              ? `${Math.round(aimVal * 19)}° RIGHT`
              : 'DEAD CENTER',
      )
      .setColor(
        isPower
          ? pal.textMutedCss
          : Math.abs(aimVal) <= 0.13
            ? pal.greenCss
            : pal.secondaryCss,
      );

    this.meterHintText.setColor(pal.textMutedCss);
  }

  private drawMinimap(hole: GolfHole): void {
    const g = this.minimapGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;
    const mapW = 116;
    const mapH = 196;
    const x0 = this.viewW - mapW - 14;
    const y0 = 14;

    drawArcadeBezel(g, x0, y0, mapW, mapH, pal.primary, pal, 11, false);
    this.minimapTitleText?.setPosition(x0 + mapW / 2, y0 + 7).setColor(pal.textMutedCss);

    // Inner tactical chart surface
    g.fillStyle(0x061320, 0.85);
    g.fillRoundedRect(x0 + 6, y0 + 22, mapW - 12, mapH - 28, 7);

    // Subtle distance grid lines
    g.lineStyle(1, pal.primary, 0.1);
    for (let gy = y0 + 52; gy < y0 + mapH - 18; gy += 34) {
      g.lineBetween(x0 + 10, gy, x0 + mapW - 10, gy);
    }

    const teeM = this.ydToMinimap(0, 0);
    const greenM = this.ydToMinimap(hole.green_x, hole.green_y);
    const pinM = this.ydToMinimap(hole.pin_x, hole.pin_y);
    if (!teeM || !greenM || !pinM) return;

    g.lineStyle(15, 0x1a684a, 0.92);
    g.lineBetween(teeM.x, teeM.y, greenM.x, greenM.y);

    g.fillStyle(pal.green, 0.88);
    g.fillEllipse(greenM.x, greenM.y, hole.green_rx * 1.15, hole.green_ry * 1.15);

    for (const h of this.hazardsInPaintOrder(hole)) {
      const m = this.ydToMinimap(h.x, h.y);
      if (!m) continue;
      g.fillStyle(h.kind === 'water' ? 0x1697d4 : 0xf0d58b, 0.95);
      g.fillEllipse(m.x, m.y, Math.max(8, h.rx * 1.05), Math.max(6, h.ry * 1.05));
    }

    g.fillStyle(pal.secondary, 1);
    g.fillCircle(pinM.x, pinM.y, 3.6);
    g.lineStyle(1.2, 0xffffff, 0.85);
    g.strokeCircle(pinM.x, pinM.y, 3.6);

    g.fillStyle(pal.primary, 1);
    g.fillCircle(teeM.x, teeM.y, 3.2);
  }

  private ydToMinimap(xYd: number, yYd: number): { x: number; y: number } | null {
    if (!this.scale) return null;
    const mapW = 116;
    const mapH = 196;
    const x0 = this.viewW - mapW - 14;
    const y0 = 14;
    const mx = x0 + mapW / 2 + xYd * 0.68;
    const my = y0 + mapH - 18 - yYd * 0.66;
    return {
      x: Phaser.Math.Clamp(mx, x0 + 10, x0 + mapW - 10),
      y: Phaser.Math.Clamp(my, y0 + 26, y0 + mapH - 10),
    };
  }
}
