import Phaser from 'phaser';
import { sound } from '../../services/sound';
import { getHumorPack } from '../../themes/humor';
import { getTheme, type PhaserThemePalette } from '../../themes/themes';
import type {
  BowlingRollRecord,
  BowlingStateSnapshot,
  MemberView,
  ThemeId,
} from '../../types/protocol';
import {
  drawArcadeBezel,
  blendColor,
  drawCenterZeroMeter,
  drawSegmentedMeter,
  hexToNum,
} from '../shared/arcadeHud';
import { ArcadeScene } from '../shared/ArcadeScene';
import { ConfettiCannon, GlowPool } from '../shared/arcadeFx';
import { ballPath, LANE_X_FEET } from './laneMotion';

type BowlStage = 'idle' | 'position' | 'power' | 'spin' | 'submitted';

export interface BowlingSceneCallbacks {
  onSubmitRoll: (laneX: number, power: number, spin: number) => void;
}

interface CamPt {
  rx: number;
  fwd: number;
  up: number;
}

interface ScreenPt {
  sx: number;
  sy: number;
  fwd: number;
  scale: number;
}

const PIN_LAYOUT: ReadonlyArray<{ id: number; x: number; y: number }> = [
  { id: 1, x: 0.0, y: 60.0 },
  { id: 2, x: -0.5, y: 60.866 },
  { id: 3, x: 0.5, y: 60.866 },
  { id: 4, x: -1.0, y: 61.732 },
  { id: 5, x: 0.0, y: 61.732 },
  { id: 6, x: 1.0, y: 61.732 },
  { id: 7, x: -1.5, y: 62.598 },
  { id: 8, x: -0.5, y: 62.598 },
  { id: 9, x: 0.5, y: 62.598 },
  { id: 10, x: 1.5, y: 62.598 },
];

const LANE_HALF_W = 1.75;
const BUMPER_H = 0.42;
const BUMPER_W = 0.5;
const BUMPER_LENGTH = 58.6;
const BUMPER_STRIPES = 24;
/** Just inside where the server's rail stops the ball (lane half width less the ball radius). */
const BUMPER_CONTACT_X = 1.3;
const NEAR_PLANE = 1.0;
const RELEASE_DELAY = 0.22;
/** The aim line gives out short of the pins, so the end of the hook is left to judgement. */
const AIM_LINE_FADE_Y = 32;
const AIM_LINE_END_Y = 50;

/** Needles start anywhere in their sweep, so a throw is aimed rather than tapped out from memory. */
const randomPhase = () => Math.random() * Math.PI * 2;

export class BowlingScene extends ArcadeScene {
  private callbacks: BowlingSceneCallbacks | null = null;
  private latestState: BowlingStateSnapshot | null = null;
  private members: MemberView[] = [];
  private myId: string | null = null;
  private themeId: ThemeId = 'holiday84';
  private companyName = '';

  // Graphics layers
  private bgGfx!: Phaser.GameObjects.Graphics;
  private laneGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private laneGlow!: GlowPool;
  private worldGlow!: GlowPool;
  private confetti!: ConfettiCannon;
  private tickerGfx!: Phaser.GameObjects.Graphics;

  // Overhead neon marquee text, rolling dry-humor LED ticker, callout & pin-rack header
  private marqueeText!: Phaser.GameObjects.Text;
  private tickerText!: Phaser.GameObjects.Text;
  private tickerMaskShape!: Phaser.GameObjects.Graphics;
  private tickerScrollX = 0;
  private tickerKey = '';
  private calloutText!: Phaser.GameObjects.Text;
  private pinRackTitleText!: Phaser.GameObjects.Text;
  private pinRackCountText!: Phaser.GameObjects.Text;

  // 3-Step Meter HUD
  private meterContainer!: Phaser.GameObjects.Container;
  private meterGfx!: Phaser.GameObjects.Graphics;
  private meterStepText!: Phaser.GameObjects.Text;
  private meterTitleText!: Phaser.GameObjects.Text;
  private posRowLabel!: Phaser.GameObjects.Text;
  private posLabelText!: Phaser.GameObjects.Text;
  private powerRowLabel!: Phaser.GameObjects.Text;
  private powerLabelText!: Phaser.GameObjects.Text;
  private spinRowLabel!: Phaser.GameObjects.Text;
  private spinLabelText!: Phaser.GameObjects.Text;
  private meterHintText!: Phaser.GameObjects.Text;
  private lockFlash = 0;

  // Controls & meter state
  private stage: BowlStage = 'idle';
  private laneX = 0.0; // -1..+1
  private posPhase = 0;
  private powerPhase = 0;
  private spinPhase = 0;
  private lockedPower = 0.78;
  private lockedSpin = 0.0;
  private currentRollKey: string | null = null;
  private playedRollKey: string | null = null;

  // 3D Camera (feet) — elevated, slightly wider arcade perspective
  private camX = 0;
  private camY = -10.8;
  private camZ = 7.6;
  private camDownTilt = 0.26;
  private targetCamX = 0;
  private targetCamY = -10.8;
  private targetCamZ = 7.6;
  private targetCamDownTilt = 0.26;

  private animTime = 0;
  private shakeTimer = 0;
  private calloutAge = 0;

  // Playback state
  private activeRoll: BowlingRollRecord | null = null;
  private rollElapsed = 0;
  private releasePlayed = false;
  private impactPlayed = false;
  private gutterPlayed = false;
  private bumperFlash = 0;
  private ballDrift = 0;
  private lastBallX = 0;
  private resultFanfarePlayed = false;
  private ballPos = { x: 0.35, y: -2.2, spinAngle: 0, inGutter: false, visible: true };
  private ballTrail: Array<{ x: number; y: number }> = [];
  private impactSparks: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; color: number }> = [];

  constructor() {
    super('BowlingScene');
  }

  public setBridge(
    myId: string | null,
    theme: ThemeId,
    companyName: string,
    members: MemberView[],
    callbacks: BowlingSceneCallbacks,
  ): void {
    this.myId = myId;
    this.themeId = theme;
    this.companyName = companyName;
    this.members = members;
    this.callbacks = callbacks;
  }

  public create(): void {
    this.setupViewport('#070a1c');

    this.bgGfx = this.add.graphics().setDepth(1);
    this.laneGfx = this.add.graphics().setDepth(2);
    this.worldGfx = this.add.graphics().setDepth(4);
    this.tickerGfx = this.add.graphics().setDepth(28);
    this.hudGfx = this.add.graphics().setDepth(30);
    this.laneGlow = new GlowPool(this, 3);
    this.worldGlow = new GlowPool(this, 6);
    this.confetti = new ConfettiCannon(this, 18);

    // Overhead Rolling Dry-Humor LED Ticker Board (clipped cleanly inside LED housing)
    this.tickerMaskShape = this.make.graphics({ x: 0, y: 0 }, false);
    this.tickerText = this.add
      .text(0, 29, '', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#ffc940',
      })
      .setOrigin(0, 0.5)
      .setDepth(29);
    this.tickerText.setMask(this.tickerMaskShape.createGeometryMask());

    this.marqueeText = this.add
      .text(0, 0, "TURBO BOWL '84", {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#38f9ff',
        stroke: '#050a18',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(5);

    this.calloutText = this.add
      .text(0, 0, '', {
        fontFamily: '"Press Start 2P", monospace',
        fontSize: '22px',
        color: '#ffd93d',
        stroke: '#050a18',
        strokeThickness: 7,
      })
      .setOrigin(0.5)
      .setDepth(20)
      .setVisible(false);

    this.pinRackTitleText = this.add
      .text(0, 20, 'PIN RACK', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);

    this.pinRackCountText = this.add
      .text(0, 110, '10 STANDING', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#36e8ff',
      })
      .setOrigin(0.5, 0)
      .setDepth(31);

    this.buildMeterHud();

    this.input.keyboard?.on('keydown-SPACE', () => this.handleAction());
    this.input.keyboard?.on('keydown-ENTER', () => this.handleAction());
    this.input.on('pointerdown', () => this.handleAction());

    this.scale.on('resize', () => this.layoutHud());
    this.layoutHud();

    if (this.latestState) {
      this.syncState(this.latestState, this.myId);
    }
  }

  private buildMeterHud(): void {
    this.meterContainer = this.add.container(0, 0).setDepth(40).setVisible(false);
    this.meterGfx = this.add.graphics();

    const barHalf = 180; // barW = 360

    this.meterStepText = this.add
      .text(-barHalf, -96, 'STEP 1/3', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#050a18',
        backgroundColor: '#36e8ff',
        padding: { x: 6, y: 2 },
      })
      .setOrigin(0, 0.5);

    this.meterTitleText = this.add
      .text(barHalf, -96, 'LOCK LANE POSITION', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#36e8ff',
      })
      .setOrigin(1, 0.5);

    this.posRowLabel = this.add
      .text(-barHalf, -68, 'LANE POSITION', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#f2f7ff',
      })
      .setOrigin(0, 0.5);

    this.posLabelText = this.add
      .text(barHalf, -68, 'CENTER', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(1, 0.5);

    this.powerRowLabel = this.add
      .text(-barHalf, -14, 'BALL SPEED', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0, 0.5);

    this.powerLabelText = this.add
      .text(barHalf, -14, 'NEXT', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.spinRowLabel = this.add
      .text(-barHalf, 40, 'SPIN / HOOK', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(0, 0.5);

    this.spinLabelText = this.add
      .text(barHalf, 40, 'NEXT', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.meterHintText = this.add
      .text(0, 91, '[SPACE] OR CLICK TO LOCK', {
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
      this.posRowLabel,
      this.posLabelText,
      this.powerRowLabel,
      this.powerLabelText,
      this.spinRowLabel,
      this.spinLabelText,
      this.meterHintText,
    ]);
  }

  private layoutHud(): void {
    if (!this.meterContainer) return;
    const w = this.viewW;
    const h = this.viewH;
    if (w >= 860) {
      this.meterContainer.setPosition(w - 222, h - 126);
    } else {
      this.meterContainer.setPosition(w / 2, h - 126);
    }
    this.calloutText.setPosition(w / 2, h * 0.28);
  }

  private isMyTurn(): boolean {
    return (
      this.latestState?.phase === 'aiming' &&
      this.latestState.active_player_id === this.myId
    );
  }

  public syncState(state: BowlingStateSnapshot, myId: string | null): void {
    this.latestState = state;
    this.myId = myId;
    if (!this.bgGfx) return;

    const myTurn = state.phase === 'aiming' && state.active_player_id === myId;
    const rollKey = `${state.current_frame}:${state.current_turn_index}:${state.roll_in_frame}:${state.active_player_id ?? ''}`;

    if (state.phase === 'aiming') {
      this.activeRoll = null;
      this.calloutText.setVisible(false);
      this.snapCameraToApproach();

      if (this.currentRollKey !== rollKey) {
        this.currentRollKey = rollKey;
        if (myTurn) {
          this.stage = 'position';
          this.posPhase = randomPhase();
          this.laneX = this.evalPosition();
          this.powerPhase = 0;
          this.spinPhase = 0;
          this.lockedPower = 0.78;
          this.lockedSpin = 0;
          sound.play('turn_chime');
        } else {
          this.stage = 'idle';
        }
      }
      this.meterContainer.setVisible(
        myTurn && (this.stage === 'position' || this.stage === 'power' || this.stage === 'spin'),
      );
    } else if (state.phase === 'ball_rolling' && state.last_roll) {
      this.meterContainer.setVisible(false);
      this.stage = 'idle';

      const playKey = `${state.current_frame}:${state.roll_in_frame}:${state.last_roll.player_id}:${state.last_roll.pins_knocked}:${state.last_roll.lane_x.toFixed(3)}`;
      if (this.playedRollKey !== playKey) {
        this.playedRollKey = playKey;
        this.startRollPlayback(state.last_roll);
      }
    } else {
      this.meterContainer.setVisible(false);
      this.stage = 'idle';
    }
  }

  private snapCameraToApproach(): void {
    this.camX = 0;
    this.camY = -10.8;
    this.camZ = 7.6;
    this.camDownTilt = 0.26;
    this.targetCamX = this.camX;
    this.targetCamY = this.camY;
    this.targetCamZ = this.camZ;
    this.targetCamDownTilt = this.camDownTilt;
  }

  private handleAction(): void {
    if (!this.isMyTurn()) return;

    if (this.stage === 'position') {
      this.laneX = this.evalPosition();
      this.stage = 'power';
      this.powerPhase = 0;
      this.lockFlash = 1;
      sound.play('meter_lock');
    } else if (this.stage === 'power') {
      this.lockedPower = this.evalPower();
      this.stage = 'spin';
      this.spinPhase = randomPhase();
      this.lockFlash = 1;
      sound.play('meter_lock');
    } else if (this.stage === 'spin') {
      this.lockedSpin = this.evalSpin();
      this.stage = 'submitted';
      this.meterContainer.setVisible(false);
      sound.play('meter_lock');
      this.callbacks?.onSubmitRoll(this.laneX, this.lockedPower, this.lockedSpin);
    }
  }

  /** Striped rails filling both gutters. Drawn in short lengths so they survive the ball camera. */
  private drawBumpers(g: Phaser.GameObjects.Graphics, color: number): void {
    const flash = Math.min(1, this.bumperFlash);
    for (const side of [-1, 1]) {
      const inner = side * LANE_HALF_W;
      const outer = side * (LANE_HALF_W + BUMPER_W);
      for (let i = 0; i < BUMPER_STRIPES; i++) {
        const y0 = 0.4 + (i * BUMPER_LENGTH) / BUMPER_STRIPES;
        const y1 = 0.4 + ((i + 1) * BUMPER_LENGTH) / BUMPER_STRIPES;
        const stripe = blendColor(i % 2 === 0 ? color : 0xf4f0f2, 0xffffff, flash * 0.6);
        const face = (x0: number, z0: number, x1: number, z1: number) => [
          { x: x0, y: y0, z: z0 },
          { x: x0, y: y1, z: z0 },
          { x: x1, y: y1, z: z1 },
          { x: x1, y: y0, z: z1 },
        ];
        this.fillQuad(g, face(inner, 0, inner, BUMPER_H), blendColor(stripe, 0x000000, 0.45), 1);
        this.fillQuad(g, face(inner, BUMPER_H, outer, BUMPER_H), blendColor(stripe, 0x000000, 0.12), 1);
      }
    }
  }

  private evalPosition(): number {
    // Sweeps continuously left-to-right across the lane boards for arcade timing challenge
    return Math.sin(this.posPhase) * 0.94;
  }

  private evalPower(): number {
    const wave = (Math.sin(this.powerPhase - Math.PI / 2) + 1) / 2;
    return 0.15 + wave * 0.85;
  }

  private evalSpin(): number {
    return Math.sin(this.spinPhase);
  }

  private startRollPlayback(roll: BowlingRollRecord): void {
    this.activeRoll = roll;
    this.rollElapsed = 0;
    this.shakeTimer = 0;
    this.calloutAge = 0;
    this.releasePlayed = false;
    this.impactPlayed = false;
    this.gutterPlayed = false;
    this.bumperFlash = 0;
    this.ballDrift = 0;
    this.lastBallX = roll.lane_x * LANE_X_FEET;
    this.resultFanfarePlayed = false;
    this.ballTrail = [];
    this.impactSparks = [];
    this.calloutText.setVisible(false);
    this.ballPos = {
      x: roll.lane_x * LANE_X_FEET,
      y: -1.6,
      spinAngle: 0,
      inGutter: false,
      visible: false, // held in bowler's hand until release!
    };
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.animTime += dt;
    this.bumperFlash = Math.max(0, this.bumperFlash - dt * 3);
    const state = this.latestState;
    if (!state) return;

    // 1. Update aiming controls & meters (snappy arcade challenge speeds!)
    this.lockFlash = Math.max(0, this.lockFlash - dt * 3.5);
    if (this.isMyTurn()) {
      if (this.stage === 'position') {
        this.posPhase += dt * 3.15;
        this.laneX = this.evalPosition();
      } else if (this.stage === 'power') {
        this.powerPhase += dt * 3.85;
      } else if (this.stage === 'spin') {
        this.spinPhase += dt * 4.15;
      }
      this.drawMeterHud();
    }

    // 2. Playback & Camera
    this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.calloutText.visible) {
      this.calloutAge += dt;
      const pop = Math.min(1, this.calloutAge / 0.24);
      const scale = pop < 1 ? 0.55 + Math.sin(pop * Math.PI * 0.72) * 0.58 : 1.0 + Math.sin(this.animTime * 6) * 0.035;
      this.calloutText.setScale(scale);
    }

    this.updatePlaybackAndCamera(dt, state);

    const camLerp = Math.min(1, dt * 5.0);
    this.camX = Phaser.Math.Linear(this.camX, this.targetCamX, camLerp);
    this.camY = Phaser.Math.Linear(this.camY, this.targetCamY, camLerp);
    this.camZ = Phaser.Math.Linear(this.camZ, this.targetCamZ, camLerp);
    this.camDownTilt = Phaser.Math.Linear(this.camDownTilt, this.targetCamDownTilt, camLerp);

    // Update impact sparks
    for (let i = this.impactSparks.length - 1; i >= 0; i--) {
      const sp = this.impactSparks[i];
      sp.age += dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z = Math.max(0, sp.z + sp.vz * dt);
      sp.vz -= 16 * dt;
      if (sp.age > 0.55) this.impactSparks.splice(i, 1);
    }

    // 3. Render 3D Neon Alley, Rolling LED Ticker & Pin Rack HUD
    this.laneGlow.begin();
    this.worldGlow.begin();
    this.renderAlley3D(state);
    this.drawCosmicLighting(state);
    this.laneGlow.end();
    this.worldGlow.end();
    this.confetti.update(dt);
    this.drawOverheadTicker(dt);
    this.drawPinRackHud(state);
  }

  protected onReduceEffects(): void {
    this.laneGlow.enabled = false;
    this.worldGlow.enabled = false;
  }

  private throwConfetti(count: number): void {
    const pal = getTheme(this.themeId).phaser;
    this.confetti.celebrate(this.viewW, this.viewH, [pal.primary, pal.secondary, pal.gold, pal.green], count);
  }

  /** A neon tube in the alley, with the light narrowing into the distance. */
  private neonTube(pool: GlowPool, x: number, z: number, y0: number, y1: number, widthFt: number, color: number, alpha: number): void {
    const pieces = 7;
    for (let i = 0; i < pieces; i++) {
      // Shorter pieces up close, where perspective changes fastest
      const a = this.project(x, y0 + (y1 - y0) * (i / pieces) ** 2, z);
      const b = this.project(x, y0 + (y1 - y0) * ((i + 1) / pieces) ** 2, z);
      if (a && b) pool.beam(a.sx, a.sy, b.sx, b.sy, Math.max(5, ((a.scale + b.scale) / 2) * widthFt), color, alpha);
    }
  }

  /** Cosmic-bowling light: glowing rails, neon reflected in the lane oil, and roving colour spots. */
  private drawCosmicLighting(state: BowlingStateSnapshot): void {
    const pal = getTheme(this.themeId).phaser;
    const floor = this.laneGlow;
    const nearY = Math.max(-8, this.camY + 5);

    for (const side of [-1, 1]) {
      this.neonTube(floor, side * LANE_HALF_W, 0.04, nearY, 64.5, 0.5, pal.primary, 0.6);
      this.neonTube(floor, side * 4.05, 0.04, nearY, 64, 0.45, pal.secondary, 0.5);
      // Overhead light mirrored in the oil
      this.neonTube(floor, side * 0.95, 0.02, Math.max(3, nearY), 60, 0.55, 0xfff0d2, 0.13);
    }
    const foulL = this.project(-LANE_HALF_W, 0, 0.02);
    const foulR = this.project(LANE_HALF_W, 0, 0.02);
    if (foulL && foulR) floor.beam(foulL.sx, foulL.sy, foulR.sx, foulR.sy, 30, pal.secondary, 0.6);

    // Pin deck: warm spotlight, neon sign, and the sign's reflection running up the lane
    const deck = this.project(0, 60, 0.4);
    const sign = this.project(0, 62.5, 4.6);
    const mirror = this.project(0, 50, 0);
    if (deck) floor.add(deck.sx, deck.sy, deck.scale * 3.4, 0xffe9c4, 0.5, 0.55);
    if (sign) {
      floor.add(sign.sx, sign.sy, sign.scale * 5.2, pal.primary, 0.32, 0.5);
      floor.add(sign.sx, sign.sy, this.viewW * 0.42, pal.secondary, 0.2, 0.3);
    }
    if (mirror && deck) floor.add(mirror.sx, mirror.sy, deck.scale * 2, pal.primary, 0.2, 1.5);

    for (let i = 0; i < 5; i++) {
      const t = this.animTime * 0.35 + i * 1.7;
      const spot = this.project(Math.sin(t) * 6.4, 26 + Math.cos(t * 0.8 + i) * 20, 0);
      const color = [pal.primary, pal.secondary, pal.green, pal.gold, pal.secondary][i];
      if (spot) floor.add(spot.sx, spot.sy, Phaser.Math.Clamp(spot.scale * 1.7, 14, 130), color, 0.26, 0.4);
    }

    if (this.ballPos.visible) {
      const ball = this.project(this.ballPos.x, this.ballPos.y, 0.1);
      const owner = state.sheets.find((s) => s.player_id === (this.activeRoll?.player_id ?? ''));
      if (ball) floor.add(ball.sx, ball.sy, ball.scale * 1.5, hexToNum(owner?.player_color, pal.primary), 0.6, 0.5);
    }
    for (const sp of this.impactSparks) {
      const p = this.project(sp.x, sp.y, sp.z);
      if (p) this.worldGlow.add(p.sx, p.sy, p.scale * 0.45, sp.color, Math.max(0, 1 - sp.age / 0.55) * 0.8);
    }
    if (this.calloutText.visible && (this.activeRoll?.is_strike || this.activeRoll?.is_spare)) {
      const color = this.activeRoll.is_strike ? pal.gold : pal.green;
      this.worldGlow.add(this.calloutText.x, this.calloutText.y, 260, color, 0.35 + 0.1 * Math.sin(this.animTime * 7), 0.5);
    }
  }

  private drawOverheadTicker(dt: number): void {
    const w = this.viewW;
    const pal = getTheme(this.themeId).phaser;
    // The narrow phone view has no room for it beside the pin rack
    this.tickerGfx.setVisible(w >= 900);
    this.tickerText.setVisible(w >= 900);
    if (w < 900) return;
    const boxW = Math.min(720, Math.max(360, w - 340));
    const boxH = 34;
    const x0 = Math.round((w - boxW) * 0.5);
    const y0 = 14;

    const g = this.tickerGfx;
    g.clear();
    drawArcadeBezel(g, x0, y0, boxW, boxH, pal.primary, pal, 9, false);

    // Subtle LED matrix recess & scanline accent
    g.fillStyle(0x040712, 0.94);
    g.fillRoundedRect(x0 + 8, y0 + 5, boxW - 16, boxH - 10, 5);
    g.lineStyle(1, pal.primary, 0.16);
    g.lineBetween(x0 + 12, y0 + boxH * 0.5, x0 + boxW - 12, y0 + boxH * 0.5);

    // Corner LED status pips
    const blink = Math.sin(this.animTime * 4.5) > 0;
    g.fillStyle(blink ? pal.secondary : pal.gold, 0.9);
    g.fillCircle(x0 + 16, y0 + boxH * 0.5, 2.8);
    g.fillCircle(x0 + boxW - 16, y0 + boxH * 0.5, 2.8);

    // Update mask rect to clip scrolling text neatly inside the LED screen
    const clipX = x0 + 24;
    const clipW = boxW - 48;
    this.tickerMaskShape.clear();
    this.tickerMaskShape.fillStyle(0xffffff, 1);
    this.tickerMaskShape.fillRect(clipX, y0 + 4, clipW, boxH - 8);

    // Rebuild rolling string when theme or company name changes
    const key = `${this.themeId}|${this.companyName}`;
    if (this.tickerKey !== key) {
      this.tickerKey = key;
      const quips = getHumorPack(this.themeId, this.companyName).bowlingTicker;
      const joined = quips.join('     ★     ');
      this.tickerText.setText(`${joined}     ★     ${joined}`);
      this.tickerScrollX = 0;
    }

    const halfWidth = Math.max(200, this.tickerText.width * 0.5);
    this.tickerScrollX = (this.tickerScrollX + dt * 54) % halfWidth;
    this.tickerText
      .setPosition(clipX - this.tickerScrollX, y0 + boxH * 0.5)
      .setColor(pal.goldCss);
  }

  private updatePlaybackAndCamera(dt: number, state: BowlingStateSnapshot): void {
    if (state.phase === 'aiming') {
      const bx = this.isMyTurn() ? this.laneX * LANE_X_FEET : 0.0;
      this.ballTrail = [];
      // Ball is held in bowler's hand during aiming!
      this.ballPos = { x: bx, y: -2.0, spinAngle: 0, inGutter: false, visible: false };
      this.targetCamX = bx * 0.16;
      this.targetCamY = -10.6;
      this.targetCamZ = 7.4;
      this.targetCamDownTilt = 0.26;
      return;
    }

    if (state.phase === 'ball_rolling' && this.activeRoll) {
      const roll = this.activeRoll;
      this.rollElapsed += dt;

      if (this.rollElapsed < RELEASE_DELAY) {
        // Bowler is stepping & swinging ball forward toward foul line
        this.ballPos = {
          x: roll.lane_x * LANE_X_FEET,
          y: Phaser.Math.Linear(-2.4, 0.0, this.rollElapsed / RELEASE_DELAY),
          spinAngle: 0,
          inGutter: false,
          visible: false,
        };
        return;
      }

      if (!this.releasePlayed) {
        this.releasePlayed = true;
        sound.play('bowl_roll');
      }

      const rollT = this.rollElapsed - RELEASE_DELAY;
      const pts = roll.trajectory;
      let sample = pts[pts.length - 1];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (rollT >= a.t && rollT <= b.t) {
          const f = (rollT - a.t) / Math.max(0.0001, b.t - a.t);
          sample = {
            t: rollT,
            x: Phaser.Math.Linear(a.x, b.x, f),
            y: Phaser.Math.Linear(a.y, b.y, f),
            spin_angle: Phaser.Math.Linear(a.spin_angle, b.spin_angle, f),
            in_gutter: a.in_gutter || b.in_gutter,
          };
          break;
        }
      }

      this.ballPos = {
        x: sample.x,
        y: sample.y,
        spinAngle: sample.spin_angle,
        inGutter: sample.in_gutter,
        visible: sample.y < 65.4,
      };
      if (sample.y >= 0.4 && sample.y < 62 && !sample.in_gutter) {
        const lastT = this.ballTrail[this.ballTrail.length - 1];
        if (!lastT || Math.hypot(sample.x - lastT.x, sample.y - lastT.y) > 0.8) {
          this.ballTrail.push({ x: sample.x, y: sample.y });
          if (this.ballTrail.length > 36) this.ballTrail.shift();
        }
      }

      // A bumper bounce is the only time the ball turns back from the edge of the lane
      const drift = sample.x - this.lastBallX;
      const turnedBack = drift * this.ballDrift < 0 && Math.abs(sample.x) > BUMPER_CONTACT_X;
      if (this.latestState?.bumpers && turnedBack && this.bumperFlash < 0.5 && !this.impactPlayed) {
        this.bumperFlash = 1;
        sound.play('bounce');
        for (let i = 0; i < 6; i++) {
          this.impactSparks.push({
            x: sample.x,
            y: sample.y,
            z: 0.5,
            vx: -Math.sign(sample.x) * (1 + (i % 3)),
            vy: 3 + (i % 2) * 2,
            vz: 1.5 + (i % 3),
            age: 0,
            color: i % 2 === 0 ? 0xffd93d : 0xffffff,
          });
        }
      }
      if (Math.abs(drift) > 0.0005) this.ballDrift = drift;
      this.lastBallX = sample.x;

      if (sample.in_gutter && !this.gutterPlayed) {
        this.gutterPlayed = true;
        sound.play('gutter');
      }

      if (roll.impact_time !== null && rollT >= roll.impact_time && !this.impactPlayed) {
        this.impactPlayed = true;
        this.shakeTimer = roll.is_strike ? 0.28 : 0.16;
        sound.play('pin_crash');
        const sparkCount = roll.is_strike ? 24 : 14;
        for (let i = 0; i < sparkCount; i++) {
          const ang = (i / sparkCount) * Math.PI * 2;
          this.impactSparks.push({
            x: sample.x,
            y: Math.min(62, sample.y + 0.5),
            z: 0.9,
            vx: Math.cos(ang) * (2.6 + (i % 3) * 1.5),
            vy: Math.sin(ang) * 2.5 + 3.2,
            vz: 4.8 + (i % 4) * 1.5,
            age: 0,
            color: i % 2 === 0 ? 0xffd93d : 0x36e8ff,
          });
        }
      }

      if (rollT >= roll.duration_sec - 0.15 && !this.resultFanfarePlayed) {
        this.resultFanfarePlayed = true;
        this.calloutAge = 0;
        if (roll.is_strike) {
          sound.play('strike');
          this.throwConfetti(150);
          this.calloutText.setText('★ STRIKE!! ★').setColor('#ffd93d').setVisible(true);
        } else if (roll.is_spare) {
          sound.play('spare');
          this.throwConfetti(60);
          this.calloutText.setText('★ SPARE! ★').setColor('#4dff88').setVisible(true);
        } else if (roll.is_gutter) {
          this.calloutText.setText('GUTTER!').setColor('#ff4d6d').setVisible(true);
        } else if (roll.is_split) {
          this.calloutText.setText(`${roll.pins_knocked} PINS • SPLIT!`).setColor('#ff9f1c').setVisible(true);
        } else {
          this.calloutText
            .setText(`${roll.pins_knocked} PIN${roll.pins_knocked === 1 ? '' : 'S'}!`)
            .setColor('#38f9ff')
            .setVisible(true);
        }
      }

      // 3D Ball-Follow Lane Camera (elevated wider view gliding down to the pin deck)
      const chaseY = Math.min(44.0, Math.max(-10.8, sample.y - 14.5));
      this.targetCamX = sample.x * 0.22;
      this.targetCamY = chaseY;
      this.targetCamZ = Phaser.Math.Linear(7.6, 4.6, Phaser.Math.Clamp(sample.y / 52, 0, 1));
      this.targetCamDownTilt = Phaser.Math.Linear(0.26, 0.27, Phaser.Math.Clamp(sample.y / 56, 0, 1));
      return;
    }

    // Roll pause / Frame summary: elevated close-up view of the pin deck!
    this.targetCamX = 0;
    this.targetCamY = 43.0;
    this.targetCamZ = 5.2;
    this.targetCamDownTilt = 0.29;
  }

  // ============================================================================
  // 3D Perspective Projection (Feet) — Widened Stylized Arcade Lane View
  // ============================================================================

  private focal(): number {
    return this.viewH * 1.02;
  }

  private worldToCam(wx: number, wy: number, wz: number): CamPt {
    // Stretch X gently (~1.58x) for a wider, readable stylized arcade/isometric lane feel
    const rx = (wx - this.camX) * 1.58;
    const ry = wy - this.camY;
    const rz = wz - this.camZ;
    const cP = Math.cos(this.camDownTilt);
    const sP = Math.sin(this.camDownTilt);
    return {
      rx,
      fwd: ry * cP - rz * sP,
      up: ry * sP + rz * cP,
    };
  }

  private camToScreen(c: CamPt): ScreenPt {
    const scale = this.focal() / c.fwd;
    const shakeX = this.shakeTimer > 0 ? Math.sin(this.animTime * 65) * 6.5 * (this.shakeTimer / 0.28) : 0;
    const shakeY = this.shakeTimer > 0 ? Math.cos(this.animTime * 58) * 4.5 * (this.shakeTimer / 0.28) : 0;
    return {
      sx: this.viewW * 0.5 + c.rx * scale + shakeX,
      sy: this.viewH * 0.36 - c.up * scale + shakeY,
      fwd: c.fwd,
      scale,
    };
  }

  private project(wx: number, wy: number, wz: number): ScreenPt | null {
    const c = this.worldToCam(wx, wy, wz);
    if (c.fwd < NEAR_PLANE) return null;
    return this.camToScreen(c);
  }

  private fillQuad(
    g: Phaser.GameObjects.Graphics,
    pts: Array<{ x: number; y: number; z?: number }>,
    color: number,
    alpha = 1,
  ): void {
    const camPts = pts.map((p) => this.worldToCam(p.x, p.y, p.z ?? 0));
    // Clip near plane
    const clipped: CamPt[] = [];
    for (let i = 0; i < camPts.length; i++) {
      const a = camPts[i];
      const b = camPts[(i + 1) % camPts.length];
      const aIn = a.fwd >= NEAR_PLANE;
      const bIn = b.fwd >= NEAR_PLANE;
      if (aIn && bIn) clipped.push(b);
      else if (aIn && !bIn) {
        const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
        clipped.push({ rx: a.rx + (b.rx - a.rx) * t, fwd: NEAR_PLANE, up: a.up + (b.up - a.up) * t });
      } else if (!aIn && bIn) {
        const t = (NEAR_PLANE - a.fwd) / (b.fwd - a.fwd);
        clipped.push({ rx: a.rx + (b.rx - a.rx) * t, fwd: NEAR_PLANE, up: a.up + (b.up - a.up) * t });
        clipped.push(b);
      }
    }
    if (clipped.length < 3) return;
    const screenPts = clipped.map((c) => {
      const s = this.camToScreen(c);
      return new Phaser.Geom.Point(s.sx, s.sy);
    });
    g.fillStyle(color, alpha);
    g.fillPoints(screenPts, true, true);
  }

  // ============================================================================
  // 3D Cosmic 80s Bowling Alley Renderer
  // ============================================================================

  private renderAlley3D(state: BowlingStateSnapshot): void {
    const w = this.viewW;
    const h = this.viewH;
    const pal = getTheme(this.themeId).phaser;
    const primaryAccent = pal.primary;
    const secondaryAccent = pal.secondary;

    // 1. Sleek Cosmic Bowling Center Architecture (Clean Cove Ceiling + Converging Light Strips)
    const bg = this.bgGfx;
    bg.clear();
    bg.fillStyle(pal.alleyBg, 1);
    bg.fillRect(0, 0, w, h);

    // Upper cosmic ceiling cove & warm ambient bowling center wall gradient
    bg.fillStyle(pal.alleyWall, 1);
    bg.fillGradientStyle(pal.alleyBg, pal.alleyBg, pal.alleyWall, pal.alleyWall, 1);
    bg.fillRect(0, 0, w, h * 0.34);

    bg.fillStyle(pal.alleyFloor, 1);
    bg.fillGradientStyle(pal.alleyWall, pal.alleyWall, pal.alleyFloor, pal.alleyFloor, 1);
    bg.fillRect(0, h * 0.34, w, h * 0.66);

    const wallY = h * 0.34;
    bg.lineStyle(1.4, primaryAccent, 0.28);
    bg.lineBetween(0, wallY, w, wallY);

    // Converging perspective ceiling light strips leading the eye cleanly down to the pins!
    for (const [lx, col] of [
      [-2.3, primaryAccent],
      [0, pal.gold],
      [2.3, primaryAccent],
      [-5.6, secondaryAccent],
      [5.6, secondaryAccent],
    ] as Array<[number, number]>) {
      const c0 = this.project(lx, -2, 7.6);
      const c1 = this.project(lx, 62, 6.8);
      if (c0 && c1) {
        bg.lineStyle(6, col, 0.08);
        bg.lineBetween(c0.sx, c0.sy, c1.sx, c1.sy);
        bg.lineStyle(1.6, col, 0.32);
        bg.lineBetween(c0.sx, c0.sy, c1.sx, c1.sy);
      }
    }

    // Subtle recessed ceiling cove lamps (clean ovals along the light tracks, no harsh wireframe poles!)
    for (const lampY of [12, 28, 44, 58]) {
      for (const lx of [-2.3, 2.3]) {
        const lp = this.project(lx, lampY, 7.2);
        if (lp) {
          const lr = Phaser.Math.Clamp(lp.scale * 0.22, 3, 12);
          bg.fillStyle(primaryAccent, 0.16);
          bg.fillEllipse(lp.sx, lp.sy, lr * 3.2, lr * 1.1);
          bg.fillStyle(0xffffff, 0.78);
          bg.fillEllipse(lp.sx, lp.sy, lr * 1.4, lr * 0.45);
        }
      }
    }

    // 2. Lane Surface, Adjacent Active Lanes, Ball Return, Kickbacks & Masking Unit
    const lg = this.laneGfx;
    lg.clear();

    // Adjacent Lit Cosmic Lanes (wood planks + dark gutters + subtle neon rail + mini masking units)
    for (const offset of [-5.8, 5.8]) {
      // Recessed gutters flanking adjacent lane
      this.fillQuad(
        lg,
        [
          { x: offset - 2.3, y: -10 },
          { x: offset + 2.3, y: -10 },
          { x: offset + 2.3, y: 64 },
          { x: offset - 2.3, y: 64 },
        ],
        0x070a18,
        0.85,
      );
      // Dimmed oiled wood surface on neighboring lane
      this.fillQuad(
        lg,
        [
          { x: offset - 1.75, y: -10 },
          { x: offset + 1.75, y: -10 },
          { x: offset + 1.75, y: 64 },
          { x: offset - 1.75, y: 64 },
        ],
        pal.alleyWall,
        0.82,
      );
      this.fillQuad(
        lg,
        [
          { x: offset - 1.1, y: -10 },
          { x: offset + 1.1, y: -10 },
          { x: offset + 1.1, y: 64 },
          { x: offset - 1.1, y: 64 },
        ],
        pal.laneWoodDark,
        0.22,
      );
      // Subtle neon rail accent on adjacent lanes
      const nr0 = this.project(offset + (offset < 0 ? 1.75 : -1.75), -6, 0.04);
      const nr1 = this.project(offset + (offset < 0 ? 1.75 : -1.75), 64, 0.04);
      if (nr0 && nr1) {
        lg.lineStyle(1.8, secondaryAccent, 0.36);
        lg.lineBetween(nr0.sx, nr0.sy, nr1.sx, nr1.sy);
      }
      // Adjacent masking unit silhouette
      this.fillQuad(
        lg,
        [
          { x: offset - 2.1, y: 62.5, z: 3.1 },
          { x: offset + 2.1, y: 62.5, z: 3.1 },
          { x: offset + 2.1, y: 62.5, z: 5.8 },
          { x: offset - 2.1, y: 62.5, z: 5.8 },
        ],
        pal.panelBg,
        0.88,
      );
    }

    // Classic Glowing Ball Return Hood & Rack on left approach divider!
    const brBase = this.project(-3.05, -2.2, 0);
    if (brBase) {
      const s = Phaser.Math.Clamp(brBase.scale * 0.42, 16, 46);
      lg.fillStyle(0x040712, 0.55);
      lg.fillEllipse(brBase.sx, brBase.sy + 4, s * 2.5, s * 0.65);
      // Sleek hooded fiberglass ball return housing
      lg.fillStyle(pal.panelInner, 1);
      lg.fillRoundedRect(brBase.sx - s * 0.95, brBase.sy - s * 1.1, s * 1.9, s * 1.15, 8);
      lg.lineStyle(1.8, primaryAccent, 0.78);
      lg.strokeRoundedRect(brBase.sx - s * 0.95, brBase.sy - s * 1.1, s * 1.9, s * 1.15, 8);
      // 3 glossy spare bowling balls resting in rack
      const rackCols = [pal.secondary, pal.gold, pal.primary];
      rackCols.forEach((rc, idx) => {
        const bx = brBase.sx - s * 0.52 + idx * (s * 0.52);
        const by = brBase.sy - s * 0.35;
        lg.fillStyle(rc, 0.95);
        lg.fillCircle(bx, by, s * 0.25);
        lg.fillStyle(0xffffff, 0.5);
        lg.fillCircle(bx - s * 0.07, by - s * 0.08, s * 0.08);
      });
    }

    // Left & Right Gutters (deep recessed troughs with inner shadow rim)
    for (const side of [-1, 1]) {
      const xIn = side < 0 ? -LANE_HALF_W : LANE_HALF_W;
      const xOut = side < 0 ? -2.45 : 2.45;
      this.fillQuad(
        lg,
        [
          { x: Math.min(xIn, xOut), y: -10 },
          { x: Math.max(xIn, xOut), y: -10 },
          { x: Math.max(xIn, xOut), y: 65.5 },
          { x: Math.min(xIn, xOut), y: 65.5 },
        ],
        0x050814,
        1,
      );
      // Subtle gutter bottom highlight reflection
      const gMid = (xIn + xOut) * 0.5;
      const g0 = this.project(gMid, -4, 0.01);
      const g1 = this.project(gMid, 64, 0.01);
      if (g0 && g1) {
        lg.lineStyle(1.2, primaryAccent, 0.16);
        lg.lineBetween(g0.sx, g0.sy, g1.sx, g1.sy);
      }
    }

    // Polished Theme-Tinted Maple Lane Deck (9 alternating warm planks + seam grain!)
    const plankCount = 9;
    const plankW = (LANE_HALF_W * 2) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const x0 = -LANE_HALF_W + i * plankW;
      const x1 = x0 + plankW;
      const centerDist = Math.abs(i - 4) / 4;
      const isLight = i % 2 === 0;
      const woodColor = isLight
        ? centerDist < 0.45
          ? pal.laneWoodLight
          : pal.laneWoodDark
        : centerDist < 0.45
          ? pal.laneWoodDark
          : pal.laneWoodDark;
      this.fillQuad(
        lg,
        [
          { x: x0, y: -10 },
          { x: x1, y: -10 },
          { x: x1, y: 64.5 },
          { x: x0, y: 64.5 },
        ],
        woodColor,
        isLight ? 1 : 0.9,
      );
      // Crisp subtle maple board seam line
      const s0 = this.project(x0, -8, 0.01);
      const s1 = this.project(x0, 64, 0.01);
      if (s0 && s1 && i > 0) {
        lg.lineStyle(1, 0x3b2210, 0.16);
        lg.lineBetween(s0.sx, s0.sy, s1.sx, s1.sy);
      }
    }

    // Neon gutter rail color reflections along waxed maple outer edges
    for (const side of [-1, 1]) {
      const rx0 = side < 0 ? -LANE_HALF_W : LANE_HALF_W - 0.34;
      const rx1 = side < 0 ? -LANE_HALF_W + 0.34 : LANE_HALF_W;
      this.fillQuad(
        lg,
        [
          { x: rx0, y: 0 },
          { x: rx1, y: 0 },
          { x: rx1, y: 64 },
          { x: rx0, y: 64 },
        ],
        primaryAccent,
        0.13,
      );
    }

    // Glossy overhead oil-pattern light reflection bands on maple lane
    for (const sheenY of [8, 22, 38, 52]) {
      this.fillQuad(
        lg,
        [
          { x: -1.18, y: sheenY },
          { x: 1.18, y: sheenY },
          { x: 1.08, y: sheenY + 5.2 },
          { x: -1.08, y: sheenY + 5.2 },
        ],
        0xfff6de,
        0.13,
      );
    }

    // Wooden Pin-Pit Side Kickback Walls (left & right framing the pin deck)
    for (const side of [-1, 1]) {
      const kx = side * 2.48;
      this.fillQuad(
        lg,
        [
          { x: kx, y: 58.0, z: 0 },
          { x: kx, y: 65.5, z: 0 },
          { x: kx, y: 65.5, z: 3.1 },
          { x: kx, y: 58.0, z: 2.2 },
        ],
        pal.panelInner,
        0.94,
      );
    }

    // Approach apron darker wood behind foul line
    this.fillQuad(
      lg,
      [
        { x: -LANE_HALF_W, y: -10 },
        { x: LANE_HALF_W, y: -10 },
        { x: LANE_HALF_W, y: 0 },
        { x: -LANE_HALF_W, y: 0 },
      ],
      0x996534,
      0.55,
    );

    // Glowing Dual-Layer Neon Gutter Rails (soft bloom + crisp LED filament)
    for (const railX of [-LANE_HALF_W, LANE_HALF_W]) {
      const p0 = this.project(railX, -8, 0.04);
      const p1 = this.project(railX, 64.5, 0.04);
      if (p0 && p1) {
        lg.lineStyle(7, primaryAccent, 0.18);
        lg.lineBetween(p0.sx, p0.sy, p1.sx, p1.sy);
        lg.lineStyle(2.4, primaryAccent, 0.92);
        lg.lineBetween(p0.sx, p0.sy, p1.sx, p1.sy);
      }
    }

    if (this.latestState?.bumpers) this.drawBumpers(lg, secondaryAccent);

    // Foul Line (glowing neon accent)
    const fl0 = this.project(-LANE_HALF_W, 0, 0.02);
    const fl1 = this.project(LANE_HALF_W, 0, 0.02);
    if (fl0 && fl1) {
      lg.lineStyle(7, secondaryAccent, 0.24);
      lg.lineBetween(fl0.sx, fl0.sy, fl1.sx, fl1.sy);
      lg.lineStyle(3, secondaryAccent, 0.96);
      lg.lineBetween(fl0.sx, fl0.sy, fl1.sx, fl1.sy);
    }

    // Approach & Range-Finder Dots (7 classic alignment dots at y = -2.5 & y = 7 ft)
    for (const dotY of [-2.5, 7.0]) {
      for (let i = -3; i <= 3; i++) {
        const dp = this.project(i * 0.44, dotY, 0.02);
        if (dp) {
          lg.fillStyle(i === 0 ? secondaryAccent : 0x3b2313, i === 0 ? 0.85 : 0.7);
          lg.fillCircle(dp.sx, dp.sy, Phaser.Math.Clamp(dp.scale * 0.04, 1.5, 4));
        }
      }
    }

    // 7 Classic Bowling Aiming Arrows at y = 15 ft (subtle pocket target accent on 2nd arrows!)
    for (let i = -3; i <= 3; i++) {
      const ax = i * 0.44;
      const ay = 15.0 + Math.abs(i) * 0.65;
      const isPocketArrow = Math.abs(i) === 1;
      this.fillQuad(
        lg,
        [
          { x: ax, y: ay + 1.15 },
          { x: ax - 0.11, y: ay },
          { x: ax + 0.11, y: ay },
        ],
        i === 0 ? 0x26140a : isPocketArrow ? 0x5c2b12 : 0x452915,
        0.92,
      );
      if (isPocketArrow) {
        const pTip = this.project(ax, ay + 0.55, 0.03);
        if (pTip) {
          lg.fillStyle(pal.gold, 0.22);
          lg.fillCircle(pTip.sx, pTip.sy, Phaser.Math.Clamp(pTip.scale * 0.12, 2, 7));
        }
      }
    }

    // Glowing Hook-Break Trail Ribbon on the oiled maple lane behind the rolling ball!
    if (this.ballTrail.length > 1) {
      const activeId = state.active_player_id ?? state.last_roll?.player_id;
      const activeSheet = state.sheets.find((s) => s.player_id === activeId);
      const trailCol = hexToNum(activeSheet?.player_color, primaryAccent);
      for (let i = 1; i < this.ballTrail.length; i++) {
        const a = this.project(this.ballTrail[i - 1].x, this.ballTrail[i - 1].y, 0.05);
        const b = this.project(this.ballTrail[i].x, this.ballTrail[i].y, 0.05);
        if (a && b) {
          const frac = i / this.ballTrail.length;
          lg.lineStyle(1.5 + frac * 4.5, trailCol, frac * 0.52);
          lg.lineBetween(a.sx, a.sy, b.sx, b.sy);
        }
      }
    }

    // Soft glowing pin-deck illumination pad
    this.fillQuad(
      lg,
      [
        { x: -1.7, y: 58.2 },
        { x: 1.7, y: 58.2 },
        { x: 1.7, y: 64.2 },
        { x: -1.7, y: 64.2 },
      ],
      0xfff6e0,
      0.14,
    );

    // Dark Pin Pit Backwall & Overhead Neon Masking Signboard
    this.fillQuad(
      lg,
      [
        { x: -2.6, y: 65.5, z: 0 },
        { x: 2.6, y: 65.5, z: 0 },
        { x: 2.6, y: 65.5, z: 3.4 },
        { x: -2.6, y: 65.5, z: 3.4 },
      ],
      0x050814,
      1,
    );

    // Masking Unit Neon Board above pins with Seasonal Theme Accents
    const mTL = this.project(-2.7, 62.5, 6.2);
    const mTR = this.project(2.7, 62.5, 6.2);
    const mBL = this.project(-2.7, 62.5, 3.1);
    const mBR = this.project(2.7, 62.5, 3.1);
    if (mTL && mTR && mBL && mBR) {
      const mPts = [
        new Phaser.Geom.Point(mTL.sx, mTL.sy),
        new Phaser.Geom.Point(mTR.sx, mTR.sy),
        new Phaser.Geom.Point(mBR.sx, mBR.sy),
        new Phaser.Geom.Point(mBL.sx, mBL.sy),
      ];
      lg.fillStyle(pal.panelBg, 0.96);
      lg.fillPoints(mPts, true, true);
      lg.lineStyle(5, primaryAccent, 0.18);
      lg.strokePoints(mPts, true, true);
      lg.lineStyle(2.4, primaryAccent, 0.92);
      lg.strokePoints(mPts, true, true);

      // Subtle seasonal neon motif bulbs along the top trim of the masking unit
      this.drawMaskingSeasonalTrim(lg, mTL.sx, mTR.sx, mTL.sy + 5, pal);

      const mx = (mTL.sx + mTR.sx) * 0.5;
      const my = (mTL.sy + mBL.sy) * 0.5 + 3;
      const marqueeLabel =
        state.phase === 'ball_rolling' && this.activeRoll && this.resultFanfarePlayed
          ? this.activeRoll.is_strike
            ? '★ STRIKE!! ★'
            : this.activeRoll.is_spare
              ? '★ SPARE! ★'
              : `FRAME ${state.current_frame}`
          : `LANE 01  •  FRAME ${state.current_frame} / 10`;
      this.marqueeText
        .setText(marqueeLabel)
        .setColor(pal.primaryCss)
        .setPosition(mx, my)
        .setFontSize(Phaser.Math.Clamp(Math.round((mTR.sx - mTL.sx) * 0.068), 10, 18))
        .setVisible(true);
    } else {
      this.marqueeText.setVisible(false);
    }

    // Animated Pin-Setter Sweep Bar during roll_pause!
    if (state.phase === 'roll_pause') {
      const sweepZ = 1.65 + Math.sin(this.animTime * 4.5) * 0.85;
      this.fillQuad(
        lg,
        [
          { x: -2.2, y: 58.6, z: sweepZ },
          { x: 2.2, y: 58.6, z: sweepZ },
          { x: 2.2, y: 58.6, z: sweepZ + 0.42 },
          { x: -2.2, y: 58.6, z: sweepZ + 0.42 },
        ],
        0x1e293b,
        0.96,
      );
      const sbL = this.project(-2.15, 58.55, sweepZ + 0.21);
      const sbR = this.project(2.15, 58.55, sweepZ + 0.21);
      if (sbL && sbR) {
        lg.lineStyle(2.2, pal.gold, 0.9);
        lg.lineBetween(sbL.sx, sbL.sy, sbR.sx, sbR.sy);
      }
    }

    // Live Curved Aim/Hook Preview Line on the lane when it's your turn!
    if (this.isMyTurn() && (this.stage === 'position' || this.stage === 'power' || this.stage === 'spin')) {
      const spin = this.stage === 'spin' ? this.evalSpin() : 0;
      const power = this.stage === 'spin' ? this.lockedPower : 0.76;
      const lineColor = this.stage === 'spin' ? 0xff2e88 : 0x38f9ff;
      const path = ballPath(this.laneX, power, spin, state.bumpers, AIM_LINE_END_Y);
      let prev = this.project(path[0].x, 0.5, 0.05);
      for (let i = 6; i < path.length; i += 6) {
        const cur = this.project(path[i].x, path[i].y, 0.05);
        const fade = Phaser.Math.Clamp((AIM_LINE_END_Y - path[i].y) / (AIM_LINE_END_Y - AIM_LINE_FADE_Y), 0, 1);
        if (prev && cur && fade > 0) {
          lg.lineStyle(2.8, lineColor, 0.85 * fade);
          lg.lineBetween(prev.sx, prev.sy, cur.sx, cur.sy);
        }
        prev = cur;
      }
    }

    // 3. Depth-Sorted 3D World Objects (Pins, Sparks, Ball, Bowler)
    const wg = this.worldGfx;
    wg.clear();
    const renderQueue: Array<{ depth: number; draw: () => void }> = [];

    // 3A. 10 Bowling Pins
    const rollT = Math.max(0, this.rollElapsed - RELEASE_DELAY);
    for (const layout of PIN_LAYOUT) {
      const outcome =
        state.phase === 'ball_rolling' && this.activeRoll
          ? this.activeRoll.pin_outcomes.find((p) => p.pin_id === layout.id)
          : null;

      let visible = false;
      let px = layout.x;
      let py = layout.y;
      let fallFrac = 0;
      let fallAngle = 0;

      if (outcome) {
        if (!outcome.start_standing) continue;
        visible = true;
        if (outcome.knocked && rollT >= outcome.knock_time) {
          fallFrac = Phaser.Math.Clamp((rollT - outcome.knock_time) / 0.36, 0, 1);
          const ease = 1 - Math.pow(1 - fallFrac, 2);
          px = Phaser.Math.Linear(outcome.start_x, outcome.end_x, ease);
          py = Phaser.Math.Linear(outcome.start_y, outcome.end_y, ease);
          fallAngle = outcome.fall_angle;
        }
      } else {
        visible = state.standing_pins.includes(layout.id);
      }

      if (!visible) continue;
      const base = this.project(px, py, 0);
      const top = this.project(px, py, 1.35);
      if (!base || !top) continue;
      const pinH = Math.max(8, base.sy - top.sy);
      renderQueue.push({
        depth: base.fwd,
        draw: () => this.drawPin3D(wg, base.sx, base.sy, pinH, fallFrac, fallAngle),
      });
    }

    // 3B. Impact Sparks
    for (const sp of this.impactSparks) {
      const p = this.project(sp.x, sp.y, sp.z);
      if (!p) continue;
      const alpha = Math.max(0, 1 - sp.age / 0.55);
      renderQueue.push({
        depth: p.fwd,
        draw: () => {
          wg.fillStyle(sp.color, alpha);
          wg.fillCircle(p.sx, p.sy, Math.max(2, p.scale * 0.08));
        },
      });
    }

    // 3C. Active Rolling Bowling Ball (with accurate ▽ 3-hole spherical projection + lane reflection!)
    const activeId = state.active_player_id ?? state.last_roll?.player_id;
    const activeSheet = state.sheets.find((s) => s.player_id === activeId);
    const activeMember = this.members.find((m) => m.id === activeId);
    const ballColor = hexToNum(activeMember?.color ?? activeSheet?.player_color, pal.primary);

    if (this.ballPos.visible) {
      const ballRadiusFt = 0.38;
      const bGround = this.project(this.ballPos.x, this.ballPos.y, 0);
      const bCenter = this.project(this.ballPos.x, this.ballPos.y, ballRadiusFt);
      if (bCenter) {
        const hookTilt = this.activeRoll?.spin ?? 0;
        const rollAngle = this.ballPos.y * 1.45;
        renderQueue.push({
          depth: bCenter.fwd,
          draw: () => {
            const r = Phaser.Math.Clamp(bCenter.scale * ballRadiusFt, 5, 25);
            this.drawBowlingBall3D(
              wg,
              bCenter.sx,
              bCenter.sy,
              r,
              ballColor,
              rollAngle,
              hookTilt,
              bGround?.sy ?? bCenter.sy + r,
            );
          },
        });
      }
    }

    // 3D. Fluid 3D-Shaded Bowler on Approach (holds the 3-hole ball in-hand, backswings, lunges & releases!)
    const isRolling = state.phase === 'ball_rolling' && this.activeRoll !== null;
    const approachFrac = isRolling
      ? Phaser.Math.Clamp(this.rollElapsed / RELEASE_DELAY, 0, 1)
      : 0;
    const bowlerX =
      (isRolling && this.activeRoll
        ? this.activeRoll.lane_x * LANE_X_FEET
        : this.isMyTurn()
          ? this.laneX * LANE_X_FEET
          : 0) - 0.34;
    const bowlerY = isRolling ? Phaser.Math.Linear(-3.6, -0.75, approachFrac) : -3.6;

    const bFeet = this.project(bowlerX, bowlerY, 0);
    const bHead = this.project(bowlerX, bowlerY, 3.85);
    if (bFeet && bHead) {
      const hPx = Math.max(24, bFeet.sy - bHead.sy);
      const shirtColor = ballColor;
      const skinColor = hexToNum(activeMember?.skin_tone, 0xe5b28f);
      const hatStyle = activeMember?.hat_style ?? 'none';

      // Pose phase: 0 = address (holding ball), -0.35 = push-away, -1.0 = full backswing, 0..+1 = lunge & follow-through
      let posePhase = 0;
      let holdingBall = !isRolling || this.rollElapsed < RELEASE_DELAY;
      if (isRolling) {
        if (this.rollElapsed < RELEASE_DELAY) {
          posePhase = Phaser.Math.Linear(-0.95, 0.15, approachFrac);
        } else {
          const post = Phaser.Math.Clamp((this.rollElapsed - RELEASE_DELAY) / 0.35, 0, 1);
          posePhase = Phaser.Math.Linear(0.15, 1.0, 1 - Math.pow(1 - post, 2));
          holdingBall = false;
        }
      } else if (this.stage === 'power') {
        posePhase = -0.35;
      } else if (this.stage === 'spin') {
        posePhase = -0.95;
      }

      renderQueue.push({
        depth: bFeet.fwd,
        draw: () =>
          this.drawBowler3D(
            wg,
            bFeet.sx,
            bFeet.sy,
            hPx,
            shirtColor,
            skinColor,
            hatStyle,
            posePhase,
            holdingBall,
          ),
      });
    }

    renderQueue.sort((a, b) => b.depth - a.depth);
    for (const item of renderQueue) item.draw();

    // Subtle celebration starburst behind Strike / Spare callout!
    if (this.calloutText.visible && this.activeRoll && (this.activeRoll.is_strike || this.activeRoll.is_spare)) {
      const cx = this.calloutText.x;
      const cy = this.calloutText.y;
      const burstCol = this.activeRoll.is_strike ? pal.gold : pal.green;
      const rays = 12;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + this.animTime * 1.4;
        const rIn = 46;
        const rOut = 92 + Math.sin(this.animTime * 8 + i) * 14;
        wg.lineStyle(3, burstCol, 0.24);
        wg.lineBetween(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn * 0.48, cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut * 0.48);
      }
    }
  }

  /**
   * Renders a glossy 3D shaded bowling ball with accurate 3-hole inverted-triangle (▽) finger grip
   * (2 smaller finger holes on top, 1 slightly larger thumb hole centered below) rotating naturally
   * across the front hemisphere of the sphere, plus a soft maple-lane reflection underneath.
   */
  private drawBowlingBall3D(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    r: number,
    ballColor: number,
    rollAngle: number,
    hookTilt: number,
    groundY: number,
  ): void {
    // 1. Soft waxed-maple reflection & ground contact shadow
    g.fillStyle(ballColor, 0.16);
    g.fillEllipse(cx, groundY + r * 0.28, r * 1.6, r * 0.42);
    g.fillStyle(0x040712, 0.48);
    g.fillEllipse(cx + r * 0.08, groundY + 1.5, r * 2.05, r * 0.65);

    // 2. 3D Shaded Sphere Body (deep shadow rim -> main pearl finish -> upper-left specular highlight)
    const rCh = (ballColor >> 16) & 0xff;
    const gCh = (ballColor >> 8) & 0xff;
    const bCh = ballColor & 0xff;
    const deepBall =
      ((Math.round(rCh * 0.42) & 0xff) << 16) |
      ((Math.round(gCh * 0.42) & 0xff) << 8) |
      (Math.round(bCh * 0.42) & 0xff);
    const brightBall =
      ((Math.min(255, Math.round(rCh * 1.24)) & 0xff) << 16) |
      ((Math.min(255, Math.round(gCh * 1.24)) & 0xff) << 8) |
      (Math.min(255, Math.round(bCh * 1.24)) & 0xff);

    g.fillStyle(deepBall, 1);
    g.fillCircle(cx, cy, r);
    g.fillStyle(ballColor, 1);
    g.fillCircle(cx - r * 0.1, cy - r * 0.12, r * 0.89);
    g.fillStyle(brightBall, 0.42);
    g.fillCircle(cx - r * 0.22, cy - r * 0.24, r * 0.56);

    // Crisp specular light gleam
    g.fillStyle(0xffffff, 0.72);
    g.fillEllipse(cx - r * 0.34, cy - r * 0.36, r * 0.44, r * 0.24);

    // 3. Accurate 3-Hole Inverted-Triangle Grip (▽): 2 top finger holes + 1 centered bottom thumb hole
    const holes: ReadonlyArray<{ x: number; y: number; z: number; rad: number }> = [
      { x: -0.22, y: -0.24, z: 0.946, rad: 0.115 }, // left finger (top-left)
      { x: 0.22, y: -0.24, z: 0.946, rad: 0.115 },  // right finger (top-right)
      { x: 0.0, y: 0.24, z: 0.97, rad: 0.145 },     // thumb hole (bottom-center, slightly larger)
    ];

    const cRoll = Math.cos(rollAngle);
    const sRoll = Math.sin(rollAngle);
    const tilt = hookTilt * 0.48;
    const cTilt = Math.cos(tilt);
    const sTilt = Math.sin(tilt);

    for (const h of holes) {
      // Pitch forward around X-axis as ball rolls toward the pins (top goes forward/away, bottom comes up!)
      const rx0 = h.x;
      const ry0 = h.y * cRoll + h.z * sRoll;
      const rz0 = -h.y * sRoll + h.z * cRoll;

      // Subtle hook-axis roll around Z
      const px = rx0 * cTilt - ry0 * sTilt;
      const py = rx0 * sTilt + ry0 * cTilt;
      const pz = rz0;

      // Only draw when on the camera-facing front hemisphere
      if (pz <= 0.06) continue;

      const hx = cx + px * r * 0.84;
      const hy = cy + py * r * 0.84;
      const hr = Math.max(1.3, r * h.rad);
      const foreshorten = Phaser.Math.Clamp(pz, 0.28, 1);

      // Subtle drilled-edge bevel + deep dark core
      g.fillStyle(0x030712, Math.min(0.95, 0.4 + pz * 0.55));
      g.fillEllipse(hx, hy, hr * 2 * (0.65 + 0.35 * foreshorten), hr * 2 * foreshorten);
      g.lineStyle(0.8, 0xffffff, 0.22 * pz);
      g.strokeEllipse(hx, hy, hr * 2 * (0.65 + 0.35 * foreshorten), hr * 2 * foreshorten);
    }

    // Crisp outer rim definition
    g.lineStyle(1.4, 0x050a18, 0.82);
    g.strokeCircle(cx, cy, r);
  }

  /**
   * Sculpted classic hourglass bowling pin with maple-lane reflection when standing,
   * and full rotated/tumbling hourglass silhouette (no stick lines!) when knocked!
   */
  private drawPin3D(
    g: Phaser.GameObjects.Graphics,
    sx: number,
    sy: number,
    h: number,
    fallFrac: number,
    fallAngle: number,
  ): void {
    const w = h * 0.36;

    // Helper to transform local pin-space (lx, ly) where (0, 0) = base center, (0, -h) = crown
    // into rotated screen coords for tumbling knockdown!
    const dir = Math.cos(fallAngle) >= 0 ? 1 : -1;
    const tilt = fallFrac <= 0.01 ? 0 : fallFrac * (Math.PI * 0.62) * dir;
    const hopY = fallFrac <= 0.01 ? 0 : Math.sin(fallFrac * Math.PI) * h * 0.42;
    const pivotX = sx;
    const pivotY = sy - h * 0.38 - hopY;
    const cT = Math.cos(tilt);
    const sT = Math.sin(tilt);
    const alpha = fallFrac <= 0.01 ? 1 : Math.max(0.28, 1 - fallFrac * 0.32);

    const toPt = (lx: number, lyFromBase: number): Phaser.Geom.Point => {
      const relY = lyFromBase + h * 0.38; // relative to pivot
      return new Phaser.Geom.Point(
        pivotX + lx * cT - relY * sT,
        pivotY + lx * sT + relY * cT,
      );
    };

    // 1. Subtle waxed-maple lane reflection + contact shadow when standing
    if (fallFrac <= 0.01) {
      g.fillStyle(0xf8fbff, 0.085);
      g.fillEllipse(sx, sy + h * 0.16, w * 0.9, h * 0.28);
      g.fillStyle(0x040812, 0.42);
      g.fillEllipse(sx + w * 0.15, sy + 1.5, w * 1.45, w * 0.45);
    } else {
      g.fillStyle(0x040812, 0.24 * alpha);
      g.fillEllipse(sx, sy + 2, w * 1.6, w * 0.45);
    }

    // 2. Sculpted Hourglass Pin Silhouette (Right shadow half + Left sunlit ivory half)
    const profileRight: Array<[number, number]> = [
      [0, 0],
      [w * 0.34, 0],
      [w * 0.5, -h * 0.26],
      [w * 0.44, -h * 0.48],
      [w * 0.22, -h * 0.68],
      [w * 0.28, -h * 0.86],
      [w * 0.2, -h * 0.97],
      [0, -h],
    ];
    const profileLeft: Array<[number, number]> = [
      [0, 0],
      [-w * 0.34, 0],
      [-w * 0.5, -h * 0.26],
      [-w * 0.44, -h * 0.48],
      [-w * 0.22, -h * 0.68],
      [-w * 0.28, -h * 0.86],
      [-w * 0.2, -h * 0.97],
      [0, -h],
    ];

    g.fillStyle(0xc5d2e8, alpha);
    g.fillPoints(profileRight.map(([lx, ly]) => toPt(lx, ly)), true, true);
    g.fillStyle(0xf8fbff, alpha);
    g.fillPoints(profileLeft.map(([lx, ly]) => toPt(lx, ly)), true, true);

    // Specular highlight ridge down sunlit side
    const sp0 = toPt(-w * 0.24, -h * 0.22);
    const sp1 = toPt(-w * 0.18, -h * 0.52);
    g.lineStyle(Math.max(1.1, w * 0.14), 0xffffff, 0.85 * alpha);
    g.lineBetween(sp0.x, sp0.y, sp1.x, sp1.y);

    // Classic twin crimson neck stripes (rotated seamlessly with the tumbling pin!)
    for (const bandY of [-h * 0.66, -h * 0.74]) {
      const bL = toPt(-w * 0.25, bandY);
      const bR = toPt(w * 0.25, bandY);
      g.lineStyle(Math.max(1.5, h * 0.055), 0xff2e55, alpha);
      g.lineBetween(bL.x, bL.y, bR.x, bR.y);
    }
  }

  private drawMaskingSeasonalTrim(
    g: Phaser.GameObjects.Graphics,
    xLeft: number,
    xRight: number,
    y: number,
    pal: PhaserThemePalette,
  ): void {
    const count = 9;
    const span = xRight - xLeft - 18;
    if (span < 40) return;
    for (let i = 0; i < count; i++) {
      const bx = xLeft + 9 + (i / (count - 1)) * span;
      const pulse = 0.55 + 0.45 * Math.sin(this.animTime * 4 + i * 0.8);
      const col =
        i % 3 === 0 ? pal.primary : i % 3 === 1 ? pal.secondary : pal.gold;
      g.fillStyle(col, pulse * 0.35);
      g.fillCircle(bx, y, 5);
      g.fillStyle(col, 0.92);
      g.fillCircle(bx, y, 2.2);
    }
  }

  /**
   * Fluid 3D-shaded retro bowler with athletic lunge posture, holding the 3-hole ball
   * in-hand during address & backswing, then stepping into a pro follow-through!
   */
  private drawBowler3D(
    g: Phaser.GameObjects.Graphics,
    feetX: number,
    feetY: number,
    h: number,
    shirtColor: number,
    skinColor: number,
    hatStyle: string,
    posePhase: number,
    holdingBall: boolean,
  ): void {
    const u = h / 100;
    const rCh = (shirtColor >> 16) & 0xff;
    const gCh = (shirtColor >> 8) & 0xff;
    const bCh = shirtColor & 0xff;
    const shirtDark =
      ((Math.round(rCh * 0.64) & 0xff) << 16) |
      ((Math.round(gCh * 0.64) & 0xff) << 8) |
      (Math.round(bCh * 0.64) & 0xff);
    const shirtLight =
      ((Math.min(255, Math.round(rCh * 1.24)) & 0xff) << 16) |
      ((Math.min(255, Math.round(gCh * 1.24)) & 0xff) << 8) |
      (Math.min(255, Math.round(bCh * 1.24)) & 0xff);

    const lunge = posePhase > 0 ? Math.sin(Math.min(1, posePhase) * Math.PI * 0.65) : 0;
    const backCoil = posePhase < 0 ? Math.min(1, -posePhase) : 0;
    const kneeBend = (lunge * 10 + backCoil * 4) * u;

    // Ground shadow
    g.fillStyle(0x040814, 0.48);
    g.fillEllipse(feetX + 4 * u, feetY + 2 * u, 44 * u, 12 * u);

    // Athletic Staggered Legs & Two-Tone Retro Bowling Shoes
    const leftFootX = feetX - 9 * u;
    const leftFootY = feetY - 2 * u;
    const rightFootX = feetX + 10 * u - lunge * 16 * u; // trail leg sweeps gracefully behind on lunge!
    const rightFootY = feetY + 2 * u + lunge * 4 * u;

    const hipX = feetX + backCoil * 2 * u;
    const hipY = feetY - 39 * u + kneeBend;

    const leftKneeX = leftFootX - 2 * u;
    const leftKneeY = (leftFootY + hipY) * 0.52;
    const rightKneeX = rightFootX + 2 * u;
    const rightKneeY = (rightFootY + hipY) * 0.54;

    // Trail (right) leg
    g.lineStyle(8.5 * u, 0x131d36, 1);
    g.lineBetween(rightFootX, rightFootY - 2 * u, rightKneeX, rightKneeY);
    g.lineBetween(rightKneeX, rightKneeY, hipX + 5 * u, hipY);
    g.fillStyle(0x36e8ff, 1);
    g.fillRoundedRect(rightFootX - 6 * u, rightFootY - 5 * u, 13 * u, 6 * u, 2.5 * u);

    // Lead (left) slide leg
    g.lineStyle(9.2 * u, 0x1e2c4f, 1);
    g.lineBetween(leftFootX, leftFootY - 2 * u, leftKneeX, leftKneeY);
    g.lineBetween(leftKneeX, leftKneeY, hipX - 5 * u, hipY);
    g.fillStyle(0xff4fd8, 1);
    g.fillRoundedRect(leftFootX - 6 * u, leftFootY - 5 * u, 13 * u, 6 * u, 2.5 * u);
    g.fillStyle(0xf8fbff, 0.9);
    g.fillRect(leftFootX - 4 * u, leftFootY - 1.5 * u, 9 * u, 2 * u);

    // 3D Shaded 80s Bowling Shirt (sunlit left half + shadowed right half + contrast piping)
    const shoulderX = hipX + (backCoil * 3 - lunge * 2) * u;
    const shoulderY = hipY - 30 * u + lunge * 3 * u;

    // Left lit torso half
    g.fillStyle(shirtColor, 1);
    g.beginPath();
    g.moveTo(hipX - 11 * u, hipY);
    g.lineTo(hipX + 1 * u, hipY);
    g.lineTo(shoulderX + 1 * u, shoulderY);
    g.lineTo(shoulderX - 15 * u, shoulderY + 1 * u);
    g.closePath();
    g.fillPath();

    // Right shaded torso half
    g.fillStyle(shirtDark, 1);
    g.beginPath();
    g.moveTo(hipX + 1 * u, hipY);
    g.lineTo(hipX + 11 * u, hipY);
    g.lineTo(shoulderX + 15 * u, shoulderY + 1 * u);
    g.lineTo(shoulderX + 1 * u, shoulderY);
    g.closePath();
    g.fillPath();

    // Specular shoulder ridge + classic white vertical bowling-shirt stripe
    g.lineStyle(2.2 * u, shirtLight, 0.8);
    g.lineBetween(shoulderX - 14 * u, shoulderY + 1 * u, shoulderX + 12 * u, shoulderY + 1 * u);
    g.fillStyle(0xffffff, 0.9);
    g.fillRect(shoulderX - 2.4 * u, shoulderY + 2 * u, 4.8 * u, 26 * u);

    // Head & Customized Lobby Hat
    const headX = shoulderX;
    const headY = shoulderY - 10 * u;
    g.fillStyle(skinColor, 1);
    g.fillCircle(headX, headY, 9 * u);
    if (hatStyle === 'cap') {
      g.fillStyle(shirtColor, 1);
      g.fillEllipse(headX, headY - 4 * u, 19 * u, 11 * u);
      g.fillStyle(0xf8fbff, 0.95);
      g.fillRect(headX - 8 * u, headY - 3 * u, 16 * u, 2.8 * u);
    } else if (hatStyle === 'visor') {
      g.fillStyle(0x1f1726, 1);
      g.fillEllipse(headX, headY - 4.5 * u, 18 * u, 10 * u);
      g.fillStyle(shirtColor, 1);
      g.fillRect(headX - 10 * u, headY - 3.5 * u, 20 * u, 3.2 * u);
    } else if (hatStyle === 'beanie') {
      g.fillStyle(shirtColor, 1);
      g.fillEllipse(headX, headY - 5 * u, 19 * u, 12 * u);
      g.fillStyle(0xffffff, 0.95);
      g.fillCircle(headX, headY - 12 * u, 3.4 * u);
    } else {
      g.fillStyle(0x1f1726, 1);
      g.fillEllipse(headX, headY - 4 * u, 18 * u, 10 * u);
    }

    // Left Counterbalance Arm (extends out cleanly for balance during backswing & lunge!)
    const balOut = (16 + (backCoil + lunge) * 14) * u;
    const balDrop = (22 - (backCoil + lunge) * 10) * u;
    g.lineStyle(5 * u, shirtColor, 1);
    g.lineBetween(shoulderX - 13 * u, shoulderY + 4 * u, shoulderX - balOut * 0.65, shoulderY + balDrop * 0.55);
    g.lineStyle(4 * u, skinColor, 1);
    g.lineBetween(shoulderX - balOut * 0.65, shoulderY + balDrop * 0.55, shoulderX - balOut, shoulderY + balDrop);

    // Right Bowling Arm (Address -> Backswing -> Foul-Line Release -> High Pro Follow-Through!)
    let handX = shoulderX + 17 * u;
    let handY = shoulderY + 24 * u;
    if (posePhase < 0) {
      // Swings back & slightly outward on backswing
      handX = shoulderX + (17 + backCoil * 10) * u;
      handY = shoulderY + (24 - backCoil * 18) * u;
    } else if (posePhase > 0) {
      // Sweeps down to foul line then rises cleanly up into high follow-through!
      handX = shoulderX + (17 - posePhase * 6) * u;
      handY = shoulderY + Phaser.Math.Linear(30, -18, posePhase) * u;
    }

    const elbowX = Phaser.Math.Linear(shoulderX + 13 * u, handX, 0.5) + 3 * u;
    const elbowY = Phaser.Math.Linear(shoulderY + 4 * u, handY, 0.5) + 2 * u;
    g.lineStyle(5.4 * u, shirtDark, 1);
    g.lineBetween(shoulderX + 13 * u, shoulderY + 4 * u, elbowX, elbowY);
    g.lineStyle(4.2 * u, skinColor, 1);
    g.lineBetween(elbowX, elbowY, handX, handY);

    // Render the accurate ▽ 3-hole bowling ball RIGHT IN THE BOWLER'S HAND before release!
    if (holdingBall) {
      const ballR = Phaser.Math.Clamp(13.5 * u, 9, 22);
      const bx = handX + 2 * u;
      const by = handY + ballR * 0.35;
      this.drawBowlingBall3D(g, bx, by, ballR, shirtColor, -0.35 + backCoil * 0.85, 0, feetY + 1);
    }
  }

  // ============================================================================
  // 3-Step Meter HUD & Top-Right 10-Pin Rack Diagram
  // ============================================================================

  private drawMeterHud(): void {
    const g = this.meterGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;

    const panelW = 408;
    const panelH = 224;
    const barW = 360;
    const barH = 18;
    const barX = -barW / 2;

    const isPos = this.stage === 'position';
    const isPower = this.stage === 'power';
    const isSpin = this.stage === 'spin';

    const borderCol = isPos ? pal.primary : isPower ? pal.green : pal.secondary;
    drawArcadeBezel(g, -panelW / 2, -panelH / 2 - 4, panelW, panelH, borderCol, pal, 14, true);

    // Header separator
    g.lineStyle(1, 0xffffff, 0.08);
    g.lineBetween(barX, -82, barX + barW, -82);

    if (this.lockFlash > 0.02) {
      g.fillStyle(pal.gold, this.lockFlash * 0.14);
      g.fillRoundedRect(-panelW / 2 + 3, -panelH / 2 - 1, panelW - 6, panelH - 6, 12);
    }

    // 1. LANE POSITION RAIL (with 7 lane-arrow alignment ticks)
    drawCenterZeroMeter(g, {
      x: barX,
      y: -55,
      w: barW,
      h: barH,
      value: this.laneX,
      active: isPos,
      locked: !isPos,
      palette: pal,
      needleColor: pal.primary,
      centerZoneFrac: 0,
      ticks: 7,
    });

    // 2. BALL SPEED / STRENGTH (segmented LED meter with green strike sweet-spot)
    const pwrVal = isPower ? this.evalPower() : isPos ? 0.5 : this.lockedPower;
    drawSegmentedMeter(g, {
      x: barX,
      y: -1,
      w: barW,
      h: barH,
      value: pwrVal,
      segments: 24,
      active: isPower,
      locked: isSpin || this.stage === 'submitted',
      palette: pal,
      sweetSpot: { start: 0.65, end: 0.88 },
    });

    // 3. SPIN / HOOK (centered bidirectional hook meter)
    const spinVal = isSpin ? this.evalSpin() : this.stage === 'submitted' ? this.lockedSpin : 0;
    drawCenterZeroMeter(g, {
      x: barX,
      y: 53,
      w: barW,
      h: barH,
      value: spinVal,
      active: isSpin,
      locked: this.stage === 'submitted',
      palette: pal,
      needleColor: pal.secondary,
      centerZoneFrac: 0,
      ticks: 9,
    });

    // Crisp Row Headers & Dynamic Readouts
    const boardTxt =
      Math.abs(this.laneX) < 0.08
        ? 'CENTER'
        : this.laneX > 0
          ? `RIGHT +${Math.round(this.laneX * 100)}%`
          : `LEFT ${Math.round(this.laneX * 100)}%`;
    this.posRowLabel
      .setText(isPos ? 'LANE POSITION' : 'LANE POSITION ✓')
      .setColor(isPos ? pal.textMainCss : pal.greenCss);
    this.posLabelText
      .setText(boardTxt)
      .setColor(isPos ? pal.primaryCss : pal.textMutedCss);

    const mph = Math.round(14 + pwrVal * 9);
    this.powerRowLabel
      .setText(isPos ? 'BALL SPEED' : isPower ? 'BALL SPEED' : 'BALL SPEED ✓')
      .setColor(isPower ? pal.textMainCss : isPos ? pal.textMutedCss : pal.greenCss);
    this.powerLabelText
      .setText(isPos ? 'NEXT' : `${Math.round(pwrVal * 100)}% • ${mph} MPH`)
      .setColor(isPower ? pal.greenCss : pal.textMutedCss);

    const spinTxt =
      !isSpin && this.stage !== 'submitted'
        ? 'NEXT'
        : Math.abs(spinVal) < 0.09
          ? 'STRAIGHT'
          : spinVal < 0
            ? `HOOK LEFT ${Math.abs(Math.round(spinVal * 100))}%`
            : `HOOK RIGHT ${Math.round(spinVal * 100)}%`;
    this.spinRowLabel
      .setText('SPIN / HOOK')
      .setColor(isSpin ? pal.textMainCss : pal.textMutedCss);
    this.spinLabelText
      .setText(spinTxt)
      .setColor(isSpin ? pal.secondaryCss : pal.textMutedCss);

    const firstBall = (this.latestState?.standing_pins.length ?? 10) === 10;
    if (isPos) {
      this.meterStepText.setText('STEP 1/3').setBackgroundColor(pal.primaryCss);
      this.meterTitleText.setText('LOCK LANE POSITION').setColor(pal.primaryCss);
      this.meterHintText.setText(firstBall ? '[SPACE] OR CLICK TO LOCK  •  START WIDE OF CENTER' : '[SPACE] OR CLICK TO LOCK  •  LINE UP THE PINS LEFT');
    } else if (isPower) {
      this.meterStepText.setText('STEP 2/3').setBackgroundColor(pal.greenCss);
      this.meterTitleText.setText('LOCK BALL SPEED').setColor(pal.greenCss);
      this.meterHintText.setText('[SPACE] IN THE GREEN OR THE PINS WILL NOT CARRY');
    } else {
      this.meterStepText.setText('STEP 3/3').setBackgroundColor(pal.secondaryCss);
      this.meterTitleText.setText('LOCK SPIN / HOOK').setColor(pal.secondaryCss);
      this.meterHintText.setText(firstBall ? '[SPACE] WHEN IT CURVES IN BESIDE THE HEAD PIN' : '[SPACE] WHEN IT CURVES INTO THE PINS LEFT');
    }
    this.meterHintText.setColor(pal.textMutedCss);
  }

  private drawPinRackHud(state: BowlingStateSnapshot): void {
    const g = this.hudGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;

    const boxW = 122;
    const boxH = 124;
    const x0 = this.viewW - boxW - 14;
    const y0 = 14;

    drawArcadeBezel(g, x0, y0, boxW, boxH, pal.primary, pal, 11, false);

    this.pinRackTitleText.setPosition(x0 + boxW / 2, y0 + 7).setColor(pal.textMutedCss);
    const standingCount = state.standing_pins.length;
    this.pinRackCountText
      .setPosition(x0 + boxW / 2, y0 + boxH - 17)
      .setText(standingCount === 10 ? '10 PINS UP' : `${standingCount} LEFT`)
      .setColor(standingCount === 0 ? pal.goldCss : pal.primaryCss);

    const cx = x0 + boxW / 2;
    const baseY = y0 + 91;

    for (const pin of PIN_LAYOUT) {
      const standing = state.standing_pins.includes(pin.id);
      const px = cx + pin.x * 24;
      const py = baseY - (pin.y - 60.0) * 21;
      if (standing) {
        g.fillStyle(pal.secondary, 0.28);
        g.fillCircle(px, py, 7.2);
        g.fillStyle(0xf8fbff, 1);
        g.fillCircle(px, py, 5.4);
        g.lineStyle(1.6, pal.secondary, 0.95);
        g.strokeCircle(px, py, 5.4);
      } else {
        g.fillStyle(pal.trackBg, 0.55);
        g.fillCircle(px, py, 3.8);
      }
    }
  }
}
