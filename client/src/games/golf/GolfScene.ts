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

const NEAR_PLANE = 2.4;
const SWING_IMPACT_DELAY = 0.18; // seconds from swing start to club-ball impact
const SWING_FOLLOW_DURATION = 0.34;

export class GolfScene extends Phaser.Scene {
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
    this.cameras.main.setBackgroundColor('#070d1f');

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
      .text(-barHalf + 356 * 0.8, -33, 'PIN', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '8px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(0.5, 1);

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
    const w = this.scale.width;
    const h = this.scale.height;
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
        Phaser.Math.Linear(3.35, 6.2 + sample.z * 0.52, chaseBlend),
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
        .setPosition(this.scale.width * 0.5, 16)
        .setText(`CARRY ${carryYds} YDS   •   APEX ${apexFt} FT`)
        .setColor(pal.primaryCss)
        .setVisible(true);
      return;
    }

    this.flightTelemetryText.setVisible(false);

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
   * Renders a 3D ground ellipse as individual near-plane-clipped triangles fanning from its center.
   * Unlike single 24-vertex polygons (which can fold/tear in Earcut when a low chase cam passes
   * over sloped terrain or water), radial triangle fans NEVER self-intersect or distort!
   */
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
   * Renders the slice of a 3D ground ellipse lying inside horizontal depth row [y0, y1],
   * subdivided across X so every vertex sits at the exact `terrainHeight(hole, x, y)` of the ground.
   * Drawn inside the back-to-front row pass -> ZERO parallax sliding, ZERO polygon distortion,
   * and 100% accurate 3D hill occlusion!
   */
  private drawEllipseRowSlice(
    g: Phaser.GameObjects.Graphics,
    hole: GolfHole,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    rowY0: number,
    rowY1: number,
    fillColor: number,
    alpha: number,
    options?: {
      xSubdivs?: number;
      strokeColor?: number;
      strokeWidth?: number;
      strokeAlpha?: number;
    },
  ): void {
    const c = Math.cos(rot);
    const s = Math.sin(rot);
    const yExtent = Math.hypot(rx * s, ry * c);
    const yMin = cy - yExtent;
    const yMax = cy + yExtent;
    if (rowY1 <= yMin || rowY0 >= yMax) return;

    const ya = Math.max(rowY0, yMin + 0.001);
    const yb = Math.min(rowY1, yMax - 0.001);
    if (yb <= ya) return;

    const spanA = this.ellipseSpanAtY(cx, cy, rx, ry, rot, ya);
    const spanB = this.ellipseSpanAtY(cx, cy, rx, ry, rot, yb);
    if (!spanA || !spanB) return;

    const xSubdivs = options?.xSubdivs ?? 4;

    if (alpha > 0) {
      g.fillStyle(fillColor, alpha);
      for (let k = 0; k < xSubdivs; k++) {
        const f0 = k / xSubdivs;
        const f1 = (k + 1) / xSubdivs;
        const ax0 = Phaser.Math.Linear(spanA.x0, spanA.x1, f0);
        const ax1 = Phaser.Math.Linear(spanA.x0, spanA.x1, f1);
        const bx0 = Phaser.Math.Linear(spanB.x0, spanB.x1, f0);
        const bx1 = Phaser.Math.Linear(spanB.x0, spanB.x1, f1);

        const camPts = [
          this.worldToCam(ax0, ya, this.terrainHeight(hole, ax0, ya)),
          this.worldToCam(ax1, ya, this.terrainHeight(hole, ax1, ya)),
          this.worldToCam(bx1, yb, this.terrainHeight(hole, bx1, yb)),
          this.worldToCam(bx0, yb, this.terrainHeight(hole, bx0, yb)),
        ];
        const clipped = this.clipPolygonNearPlane(camPts);
        if (clipped.length < 3) continue;
        const screenPts = clipped.map((cp) => {
          const sp = this.camToScreen(cp);
          return new Phaser.Geom.Point(sp.sx, sp.sy);
        });
        g.fillPoints(screenPts, true, true);
      }
    }

    if (options?.strokeColor !== undefined) {
      g.lineStyle(options.strokeWidth ?? 1.5, options.strokeColor, options.strokeAlpha ?? 0.78);
      // Left & right curved boundary edges of this row slice
      const edges: Array<[number, number, number, number]> = [
        [spanA.x0, ya, spanB.x0, yb],
        [spanA.x1, ya, spanB.x1, yb],
      ];
      for (const [x0, y0, x1, y1] of edges) {
        const seg = this.clipPolygonNearPlane([
          this.worldToCam(x0, y0, this.terrainHeight(hole, x0, y0)),
          this.worldToCam(x1, y1, this.terrainHeight(hole, x1, y1)),
        ]);
        if (seg.length >= 2) {
          const sa = this.camToScreen(seg[0]);
          const sb = this.camToScreen(seg[1]);
          g.lineBetween(sa.sx, sa.sy, sb.sx, sb.sy);
        }
      }
      // Close very top/bottom caps cleanly if slice contains an endpoint
      if (rowY0 <= yMin + 0.02) {
        const seg = this.clipPolygonNearPlane([
          this.worldToCam(spanA.x0, ya, this.terrainHeight(hole, spanA.x0, ya)),
          this.worldToCam(spanA.x1, ya, this.terrainHeight(hole, spanA.x1, ya)),
        ]);
        if (seg.length >= 2) {
          const sa = this.camToScreen(seg[0]);
          const sb = this.camToScreen(seg[1]);
          g.lineBetween(sa.sx, sa.sy, sb.sx, sb.sy);
        }
      }
      if (rowY1 >= yMax - 0.02) {
        const seg = this.clipPolygonNearPlane([
          this.worldToCam(spanB.x0, yb, this.terrainHeight(hole, spanB.x0, yb)),
          this.worldToCam(spanB.x1, yb, this.terrainHeight(hole, spanB.x1, yb)),
        ]);
        if (seg.length >= 2) {
          const sa = this.camToScreen(seg[0]);
          const sb = this.camToScreen(seg[1]);
          g.lineBetween(sa.sx, sa.sy, sb.sx, sb.sy);
        }
      }
    }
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
    this.drawSkyBlimp(w, hy, dt);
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

    // Unified Back-to-Front 3D Ground Pass (Rough + Hills + Fairway + Water + Bunkers + Green + Tee Box)
    // Drawing EVERY ground surface inside the exact same depth row loop guarantees:
    // 1. Water, sand bunkers, and green stay 100% locked to the ground (ZERO camera parallax sliding!)
    // 2. Nearer hills naturally occlude farther ponds, bunkers, fairway, and green!
    const rows = 44;
    const cols = 18;
    const startY = -12;
    const endY = hole.green_y + hole.green_ry + 56;
    const fwEndY = hole.green_y + hole.green_ry + 10;
    const halfSpanX = 86;
    const halfFw = hole.fairway_width * 0.5;
    const ripple = (Math.sin(this.animTime * 2.6) + 1) / 2;

    // Normalized sunlight direction coming from upper-left-front for rich 3D slope shading
    const lx = -0.52;
    const ly = -0.32;
    const lz = 0.79;

    for (let r = rows - 1; r >= 0; r--) {
      const y0 = Phaser.Math.Linear(startY, endY, r / rows);
      const y1 = Phaser.Math.Linear(startY, endY, (r + 1) / rows);
      const ym = (y0 + y1) * 0.5;
      const depthFrac = Phaser.Math.Clamp((ym - 70) / Math.max(120, endY - 50), 0, 1);
      const fogT = depthFrac * depthFrac * 0.44;
      const fwCenterX = hole.green_x * Phaser.Math.Clamp(ym / hole.green_y, 0, 1);
      const fwHalfAtY = ym < 15 ? Math.min(halfFw, 9 + Math.max(0, ym) * 0.6) : halfFw;

      // 1A. Directional-Lit 3D Terrain Rough & Hills Quads for Row r
      for (let c = 0; c < cols; c++) {
        const x0 = Phaser.Math.Linear(-halfSpanX, halfSpanX, c / cols);
        const x1 = Phaser.Math.Linear(-halfSpanX, halfSpanX, (c + 1) / cols);
        const xm = (x0 + x1) * 0.5;

        const h00 = this.terrainHeight(hole, x0, y0);
        const h10 = this.terrainHeight(hole, x1, y0);
        const h11 = this.terrainHeight(hole, x1, y1);
        const h01 = this.terrainHeight(hole, x0, y1);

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
          ? Math.floor(r / 2) % 2 === 0
            ? pal.golfFairwayA
            : pal.golfFairwayB
          : avgH > 2.4
            ? pal.golfRoughHigh
            : pal.golfRough;

        const shadeFactor = Phaser.Math.Clamp(0.68 + ndotl * 0.44 + avgH * 0.025, 0.58, 1.38);
        const litColor = blendColor(shadeColor(baseColor, shadeFactor), this.currentScenery.fogColor, fogT);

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

        if (!onFairway && avgH > 3.2 && ndotl > 0.78) {
          g.lineStyle(1, pal.green, 0.12);
          g.strokePoints(screenPts, true, true);
        }
      }

      // 1B. Crisp Mowed Fairway Corridor Slice for Row r (subdivided across X to hug terrain exactly)
      if (y0 < fwEndY) {
        const fy1 = Math.min(y1, fwEndY);
        const cx0 = hole.green_x * Phaser.Math.Clamp(y0 / hole.green_y, 0, 1);
        const cx1 = hole.green_x * Phaser.Math.Clamp(fy1 / hole.green_y, 0, 1);
        const w0 = y0 < 15 ? Math.min(halfFw, 9 + Math.max(0, y0) * 0.6) : halfFw;
        const w1 = fy1 < 15 ? Math.min(halfFw, 9 + Math.max(0, fy1) * 0.6) : halfFw;
        const cm = (cx0 + cx1) * 0.5;
        const slopeY =
          (this.terrainHeight(hole, cm, ym + 2) - this.terrainHeight(hole, cm, ym - 2)) * 0.25;
        const rawStripe = shadeColor(
          Math.floor(r / 2) % 2 === 0 ? pal.golfFairwayA : pal.golfFairwayB,
          Phaser.Math.Clamp(1.0 - slopeY * 0.45, 0.76, 1.24),
        );
        const stripeCol = blendColor(rawStripe, this.currentScenery.fogColor, fogT);
        const fwSegs = 4;
        g.fillStyle(stripeCol, 0.94);
        for (let k = 0; k < fwSegs; k++) {
          const f0 = k / fwSegs;
          const f1 = (k + 1) / fwSegs;
          const ax0 = Phaser.Math.Linear(cx0 - w0, cx0 + w0, f0);
          const ax1 = Phaser.Math.Linear(cx0 - w0, cx0 + w0, f1);
          const bx0 = Phaser.Math.Linear(cx1 - w1, cx1 + w1, f0);
          const bx1 = Phaser.Math.Linear(cx1 - w1, cx1 + w1, f1);
          const camPts = [
            this.worldToCam(ax0, y0, this.terrainHeight(hole, ax0, y0)),
            this.worldToCam(ax1, y0, this.terrainHeight(hole, ax1, y0)),
            this.worldToCam(bx1, fy1, this.terrainHeight(hole, bx1, fy1)),
            this.worldToCam(bx0, fy1, this.terrainHeight(hole, bx0, fy1)),
          ];
          const clipped = this.clipPolygonNearPlane(camPts);
          if (clipped.length < 3) continue;
          const screenPts = clipped.map((cp) => {
            const sp = this.camToScreen(cp);
            return new Phaser.Geom.Point(sp.sx, sp.sy);
          });
          g.fillPoints(screenPts, true, true);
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

      // 1D. Water Hazards & Sand Bunkers Sliced Into Row r (100% locked to exact ground elevation!)
      for (const haz of hole.hazards) {
        if (haz.kind === 'water') {
          const bankCol = blendColor(0x072840, this.currentScenery.fogColor, fogT * 0.7);
          const waterCol = blendColor(pal.golfWater, this.currentScenery.fogColor, fogT * 0.65);
          const deepCol = blendColor(pal.golfWaterDeep, this.currentScenery.fogColor, fogT * 0.65);
          this.drawEllipseRowSlice(g, hole, haz.x, haz.y, haz.rx + 1.3, haz.ry + 1.3, haz.rotation, y0, y1, bankCol, 1, {
            xSubdivs: 4,
          });
          this.drawEllipseRowSlice(g, hole, haz.x, haz.y, haz.rx, haz.ry, haz.rotation, y0, y1, waterCol, 0.98, {
            xSubdivs: 4,
            strokeColor: pal.primary,
            strokeWidth: 1.5,
            strokeAlpha: 0.7,
          });
          this.drawEllipseRowSlice(
            g,
            hole,
            haz.x,
            haz.y,
            haz.rx * 0.62,
            haz.ry * 0.62,
            haz.rotation,
            y0,
            y1,
            deepCol,
            0.52,
            { xSubdivs: 3 },
          );
          const rScale = 0.36 + ripple * 0.34;
          this.drawEllipseRowSlice(
            g,
            hole,
            haz.x,
            haz.y,
            haz.rx * rScale,
            haz.ry * rScale,
            haz.rotation,
            y0,
            y1,
            pal.primary,
            0,
            {
              xSubdivs: 2,
              strokeColor: 0x9ef9ff,
              strokeWidth: 1.1,
              strokeAlpha: 0.4 * (1 - ripple * 0.45),
            },
          );
        } else {
          const lipCol = blendColor(0x8f6b32, this.currentScenery.fogColor, fogT * 0.65);
          const sandCol = blendColor(0xedd185, this.currentScenery.fogColor, fogT * 0.6);
          const hiCol = blendColor(0xfae6ad, this.currentScenery.fogColor, fogT * 0.55);
          this.drawEllipseRowSlice(g, hole, haz.x, haz.y, haz.rx + 1.0, haz.ry + 1.0, haz.rotation, y0, y1, lipCol, 1, {
            xSubdivs: 4,
          });
          this.drawEllipseRowSlice(
            g,
            hole,
            haz.x + 0.4,
            haz.y - 0.3,
            haz.rx * 0.94,
            haz.ry * 0.9,
            haz.rotation,
            y0,
            y1,
            sandCol,
            1,
            { xSubdivs: 4 },
          );
          this.drawEllipseRowSlice(
            g,
            hole,
            haz.x + 0.8,
            haz.y - 0.6,
            haz.rx * 0.62,
            haz.ry * 0.56,
            haz.rotation,
            y0,
            y1,
            hiCol,
            0.72,
            { xSubdivs: 3 },
          );
        }
      }

      // 1E. Putting Green Apron, Green, Crown, Proximity Rings & Cup Sliced Into Row r
      if (y1 >= hole.green_y - hole.green_ry - 3.5 && y0 <= hole.green_y + hole.green_ry + 3.5) {
        const apronCol = blendColor(0x186c43, this.currentScenery.fogColor, fogT * 0.6);
        const greenCol = blendColor(0x2fb56c, this.currentScenery.fogColor, fogT * 0.55);
        const crownCol = blendColor(0x42cf7f, this.currentScenery.fogColor, fogT * 0.5);

        this.drawEllipseRowSlice(
          g,
          hole,
          hole.green_x,
          hole.green_y,
          hole.green_rx + 3.0,
          hole.green_ry + 3.0,
          0,
          y0,
          y1,
          apronCol,
          1,
          { xSubdivs: 5 },
        );
        this.drawEllipseRowSlice(
          g,
          hole,
          hole.green_x,
          hole.green_y,
          hole.green_rx,
          hole.green_ry,
          0,
          y0,
          y1,
          greenCol,
          1,
          { xSubdivs: 5, strokeColor: pal.green, strokeWidth: 1.6, strokeAlpha: 0.7 },
        );
        this.drawEllipseRowSlice(
          g,
          hole,
          hole.green_x - 1.5,
          hole.green_y - 1.0,
          hole.green_rx * 0.64,
          hole.green_ry * 0.64,
          0,
          y0,
          y1,
          crownCol,
          0.34,
          { xSubdivs: 4 },
        );

        // Distance rings (10 ft, 25 ft, 45 ft) locked onto the green row slice
        [10, 25, 45].forEach((ft, idx) => {
          const rYd = ft / 3;
          this.drawEllipseRowSlice(g, hole, hole.pin_x, hole.pin_y, rYd, rYd, 0, y0, y1, 0xffffff, 0, {
            xSubdivs: 2,
            strokeColor: 0xffffff,
            strokeWidth: idx === 0 ? 1.4 : 1,
            strokeAlpha: idx === 0 ? 0.48 : 0.22,
          });
        });

        // Cup hole ellipse on green
        this.drawEllipseRowSlice(g, hole, hole.pin_x, hole.pin_y, 0.55, 0.55, 0, y0, y1, 0x040812, 1, {
          xSubdivs: 2,
          strokeColor: 0xffffff,
          strokeWidth: 1.2,
          strokeAlpha: 0.9,
        });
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
    yardMarks.forEach((ym, idx) => {
      const cx = hole.green_x * (ym / hole.green_y);
      const lzL = this.terrainHeight(hole, cx - halfFw * 0.95, ym) + 0.04;
      const lzR = this.terrainHeight(hole, cx + halfFw * 0.95, ym) + 0.04;
      const left = this.projectPoint(cx - halfFw * 0.95, ym, lzL);
      const right = this.projectPoint(cx + halfFw * 0.95, ym, lzR);
      if (left && right) {
        g.lineStyle(1, pal.primary, 0.22);
        g.lineBetween(left.sx, left.sy, right.sx, right.sy);
        if (left.fwd > 12 && left.fwd < 170) {
          this.yardLabels[idx]
            .setText(`${ym}Y`)
            .setPosition(right.sx + 16, right.sy)
            .setVisible(true);
        }
      }
    });

    // 3. Subtle putting-green elevation contour grid hugging exact green height
    const gridSteps = 5;
    for (let i = -gridSteps + 1; i < gridSteps; i++) {
      const gx = hole.green_x + (i / gridSteps) * hole.green_rx * 0.88;
      const spanY = Math.sqrt(Math.max(0, 1 - Math.pow((i / gridSteps) * 0.88, 2))) * hole.green_ry * 0.88;
      const gA = this.projectPoint(gx, hole.green_y - spanY, this.terrainHeight(hole, gx, hole.green_y - spanY) + 0.04);
      const gB = this.projectPoint(gx, hole.green_y + spanY, this.terrainHeight(hole, gx, hole.green_y + spanY) + 0.04);
      if (gA && gB) {
        g.lineStyle(1, 0xa8ffcf, 0.14);
        g.lineBetween(gA.sx, gA.sy, gB.sx, gB.sy);
      }

      const gy = hole.green_y + (i / gridSteps) * hole.green_ry * 0.88;
      const spanX = Math.sqrt(Math.max(0, 1 - Math.pow((i / gridSteps) * 0.88, 2))) * hole.green_rx * 0.88;
      const hA = this.projectPoint(hole.green_x - spanX, gy, this.terrainHeight(hole, hole.green_x - spanX, gy) + 0.04);
      const hB = this.projectPoint(hole.green_x + spanX, gy, this.terrainHeight(hole, hole.green_x + spanX, gy) + 0.04);
      if (hA && hB) {
        g.lineStyle(1, 0xa8ffcf, 0.14);
        g.lineBetween(hA.sx, hA.sy, hB.sx, hB.sy);
      }
    }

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
      sweetSpot: { start: 0.72, end: 0.86 },
      targetTick: 0.8,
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
    const estYds = Math.round(hole.max_club_distance_yds * (0.18 + 0.82 * powerVal));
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
    const x0 = this.scale.width - mapW - 14;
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

    for (const h of hole.hazards) {
      const m = this.ydToMinimap(h.x, h.y);
      if (!m) continue;
      g.fillStyle(h.kind === 'water' ? 0x1697d4 : 0xf0d58b, 0.95);
      g.fillEllipse(m.x, m.y, Math.max(8, h.rx * 1.05), Math.max(6, h.ry * 1.05));
    }

    g.fillStyle(pal.green, 0.88);
    g.fillEllipse(greenM.x, greenM.y, hole.green_rx * 1.15, hole.green_ry * 1.15);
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
    const x0 = this.scale.width - mapW - 14;
    const y0 = 14;
    const mx = x0 + mapW / 2 + xYd * 0.68;
    const my = y0 + mapH - 18 - yYd * 0.66;
    return {
      x: Phaser.Math.Clamp(mx, x0 + 10, x0 + mapW - 10),
      y: Phaser.Math.Clamp(my, y0 + 26, y0 + mapH - 10),
    };
  }
}
