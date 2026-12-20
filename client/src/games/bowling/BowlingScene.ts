import Phaser from 'phaser';
import { sound } from '../../services/sound';
import type {
  BowlingRollRecord,
  BowlingStateSnapshot,
  ThemeId,
} from '../../types/protocol';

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
const NEAR_PLANE = 1.0;
const RELEASE_DELAY = 0.22;

function hexToNum(hex: string | undefined, fallback = 0x38f9ff): number {
  if (!hex || typeof hex !== 'string') return fallback;
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

export class BowlingScene extends Phaser.Scene {
  private callbacks: BowlingSceneCallbacks | null = null;
  private latestState: BowlingStateSnapshot | null = null;
  private myId: string | null = null;
  private themeId: ThemeId = 'holiday84';

  // Graphics layers
  private bgGfx!: Phaser.GameObjects.Graphics;
  private laneGfx!: Phaser.GameObjects.Graphics;
  private worldGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;

  // Overhead neon marquee text & callout
  private marqueeText!: Phaser.GameObjects.Text;
  private calloutText!: Phaser.GameObjects.Text;

  // 3-Step Meter HUD
  private meterContainer!: Phaser.GameObjects.Container;
  private meterGfx!: Phaser.GameObjects.Graphics;
  private meterTitleText!: Phaser.GameObjects.Text;
  private posLabelText!: Phaser.GameObjects.Text;
  private powerLabelText!: Phaser.GameObjects.Text;
  private spinLabelText!: Phaser.GameObjects.Text;
  private meterHintText!: Phaser.GameObjects.Text;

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

  // Playback state
  private activeRoll: BowlingRollRecord | null = null;
  private rollElapsed = 0;
  private releasePlayed = false;
  private impactPlayed = false;
  private gutterPlayed = false;
  private resultFanfarePlayed = false;
  private ballPos = { x: 0.35, y: -2.2, spinAngle: 0, inGutter: false, visible: true };
  private impactSparks: Array<{ x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; color: number }> = [];

  constructor() {
    super('BowlingScene');
  }

  public setBridge(myId: string | null, theme: ThemeId, callbacks: BowlingSceneCallbacks): void {
    this.myId = myId;
    this.themeId = theme;
    this.callbacks = callbacks;
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#070a1c');

    this.bgGfx = this.add.graphics().setDepth(1);
    this.laneGfx = this.add.graphics().setDepth(2);
    this.worldGfx = this.add.graphics().setDepth(4);
    this.hudGfx = this.add.graphics().setDepth(30);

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

    this.meterTitleText = this.add
      .text(0, -84, 'STEP 1 / 3 • POSITION ON LANE', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#38f9ff',
      })
      .setOrigin(0.5);

    this.posLabelText = this.add
      .text(164, -56, 'LANE POS', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        color: '#ffd93d',
      })
      .setOrigin(1, 0.5);

    this.powerLabelText = this.add
      .text(164, -12, 'STRENGTH', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.spinLabelText = this.add
      .text(164, 32, 'SPIN / HOOK', {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '10px',
        color: '#93a9d1',
      })
      .setOrigin(1, 0.5);

    this.meterHintText = this.add
      .text(0, 72, 'PRESS [SPACE] OR CLICK TO LOCK LANE POSITION', {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '10px',
        color: '#b5c8ea',
      })
      .setOrigin(0.5);

    this.meterContainer.add([
      this.meterGfx,
      this.meterTitleText,
      this.posLabelText,
      this.powerLabelText,
      this.spinLabelText,
      this.meterHintText,
    ]);
  }

  private layoutHud(): void {
    if (!this.meterContainer) return;
    const w = this.scale.width;
    const h = this.scale.height;
    if (w >= 860) {
      this.meterContainer.setPosition(w - 208, h - 122);
    } else {
      this.meterContainer.setPosition(w / 2, h - 122);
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
          this.posPhase = 0;
          this.laneX = 0.0;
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
      sound.play('meter_lock');
    } else if (this.stage === 'power') {
      this.lockedPower = this.evalPower();
      this.stage = 'spin';
      this.spinPhase = 0;
      sound.play('meter_lock');
    } else if (this.stage === 'spin') {
      this.lockedSpin = this.evalSpin();
      this.stage = 'submitted';
      this.meterContainer.setVisible(false);
      sound.play('meter_lock');
      this.callbacks?.onSubmitRoll(this.laneX, this.lockedPower, this.lockedSpin);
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
    this.releasePlayed = false;
    this.impactPlayed = false;
    this.gutterPlayed = false;
    this.resultFanfarePlayed = false;
    this.impactSparks = [];
    this.calloutText.setVisible(false);
    this.ballPos = {
      x: roll.lane_x * 1.48,
      y: -1.6,
      spinAngle: 0,
      inGutter: false,
      visible: true,
    };
  }

  public update(_time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.animTime += dt;
    const state = this.latestState;
    if (!state) return;

    // 1. Update aiming controls & meters (snappy arcade challenge speeds!)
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

    // 3. Render 3D Neon Alley
    this.renderAlley3D(state);
    this.drawPinRackHud(state);
  }

  private updatePlaybackAndCamera(dt: number, state: BowlingStateSnapshot): void {
    if (state.phase === 'aiming') {
      const bx = this.isMyTurn() ? this.laneX * 1.48 : 0.0;
      this.ballPos = { x: bx, y: -2.0, spinAngle: 0, inGutter: false, visible: true };
      this.targetCamX = bx * 0.18;
      this.targetCamY = -10.8;
      this.targetCamZ = 7.6;
      this.targetCamDownTilt = 0.26;
      return;
    }

    if (state.phase === 'ball_rolling' && this.activeRoll) {
      const roll = this.activeRoll;
      this.rollElapsed += dt;

      if (this.rollElapsed < RELEASE_DELAY) {
        this.ballPos = {
          x: roll.lane_x * 1.48,
          y: Phaser.Math.Linear(-2.4, 0.0, this.rollElapsed / RELEASE_DELAY),
          spinAngle: 0,
          inGutter: false,
          visible: true,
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

      if (sample.in_gutter && !this.gutterPlayed) {
        this.gutterPlayed = true;
        sound.play('gutter');
      }

      if (roll.impact_time !== null && rollT >= roll.impact_time && !this.impactPlayed) {
        this.impactPlayed = true;
        sound.play('pin_crash');
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          this.impactSparks.push({
            x: sample.x,
            y: Math.min(62, sample.y + 0.5),
            z: 0.9,
            vx: Math.cos(ang) * (2.5 + (i % 3) * 1.4),
            vy: Math.sin(ang) * 2.5 + 3.0,
            vz: 4.5 + (i % 4) * 1.5,
            age: 0,
            color: i % 2 === 0 ? 0xffd93d : 0x38f9ff,
          });
        }
      }

      if (rollT >= roll.duration_sec - 0.15 && !this.resultFanfarePlayed) {
        this.resultFanfarePlayed = true;
        if (roll.is_strike) {
          sound.play('strike');
          this.calloutText.setText('STRIKE!!').setColor('#ffd93d').setVisible(true);
        } else if (roll.is_spare) {
          sound.play('spare');
          this.calloutText.setText('SPARE!').setColor('#4dff88').setVisible(true);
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
    return this.scale.height * 1.02;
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
    return {
      sx: this.scale.width * 0.5 + c.rx * scale,
      sy: this.scale.height * 0.36 - c.up * scale,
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
    const w = this.scale.width;
    const h = this.scale.height;
    const primaryAccent =
      this.themeId === 'synthwave' ? 0xff4fd8 : this.themeId === 'farewell' ? 0xffd166 : 0x38f9ff;
    const secondaryAccent =
      this.themeId === 'farewell' ? 0x06d6a0 : 0xff2e88;

    // 1. Alley Background & Glowing Overhead Perspective Arches
    const bg = this.bgGfx;
    bg.clear();
    bg.fillStyle(0x070b1c, 1);
    bg.fillRect(0, 0, w, h);

    // Subtle cosmic floor & dark neighboring alley panels
    bg.fillStyle(0x0b1228, 1);
    bg.fillRect(0, h * 0.34, w, h * 0.66);

    // Overhead perspective neon arches down the alley ceiling
    for (const archY of [5, 18, 32, 46, 60]) {
      const tl = this.project(-4.8, archY, 7.5);
      const tr = this.project(4.8, archY, 7.5);
      const bl = this.project(-4.8, archY, 0);
      const br = this.project(4.8, archY, 0);
      if (tl && tr && bl && br) {
        const col = archY % 2 === 0 ? primaryAccent : secondaryAccent;
        bg.lineStyle(2, col, 0.28);
        bg.lineBetween(bl.sx, bl.sy, tl.sx, tl.sy);
        bg.lineBetween(tl.sx, tl.sy, tr.sx, tr.sy);
        bg.lineBetween(tr.sx, tr.sy, br.sx, br.sy);
      }
    }

    // 2. Lane Surface, Gutters, Wood Boards, Aim Arrows, Foul Line & Masking Unit
    const lg = this.laneGfx;
    lg.clear();

    // Adjacent shadowy lanes for bowling-center realism
    for (const offset of [-5.8, 5.8]) {
      this.fillQuad(
        lg,
        [
          { x: offset - 1.75, y: -10 },
          { x: offset + 1.75, y: -10 },
          { x: offset + 1.75, y: 64 },
          { x: offset - 1.75, y: 64 },
        ],
        0x17142b,
        0.9,
      );
    }

    // Left & Right Gutters (recessed dark troughs)
    this.fillQuad(
      lg,
      [
        { x: -2.42, y: -10 },
        { x: -LANE_HALF_W, y: -10 },
        { x: -LANE_HALF_W, y: 65.5 },
        { x: -2.42, y: 65.5 },
      ],
      0x060a16,
      1,
    );
    this.fillQuad(
      lg,
      [
        { x: LANE_HALF_W, y: -10 },
        { x: 2.42, y: -10 },
        { x: 2.42, y: 65.5 },
        { x: LANE_HALF_W, y: 65.5 },
      ],
      0x060a16,
      1,
    );

    // Polished 80s Maple Lane Deck (alternating warm wood planks with specular overhead sheen!)
    const plankCount = 7;
    const plankW = (LANE_HALF_W * 2) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const x0 = -LANE_HALF_W + i * plankW;
      const x1 = x0 + plankW;
      const centerDist = Math.abs(i - 3) / 3;
      const woodColor = i % 2 === 0 ? (centerDist < 0.4 ? 0xe5b16c : 0xd29754) : (centerDist < 0.4 ? 0xd99e59 : 0xc08242);
      this.fillQuad(
        lg,
        [
          { x: x0, y: -10 },
          { x: x1, y: -10 },
          { x: x1, y: 64.5 },
          { x: x0, y: 64.5 },
        ],
        woodColor,
        1,
      );
    }

    // Glossy overhead neon light reflection bands on oiled maple lane
    for (const sheenY of [8, 24, 42]) {
      this.fillQuad(
        lg,
        [
          { x: -1.15, y: sheenY },
          { x: 1.15, y: sheenY },
          { x: 1.05, y: sheenY + 5.5 },
          { x: -1.05, y: sheenY + 5.5 },
        ],
        0xfff4d6,
        0.12,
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

    // Glowing Neon Gutter Rails (LED strips!)
    for (const railX of [-LANE_HALF_W, LANE_HALF_W]) {
      const p0 = this.project(railX, -8, 0.04);
      const p1 = this.project(railX, 64.5, 0.04);
      if (p0 && p1) {
        lg.lineStyle(3, primaryAccent, 0.9);
        lg.lineBetween(p0.sx, p0.sy, p1.sx, p1.sy);
      }
    }

    // Foul Line (glowing neon magenta)
    const fl0 = this.project(-LANE_HALF_W, 0, 0.02);
    const fl1 = this.project(LANE_HALF_W, 0, 0.02);
    if (fl0 && fl1) {
      lg.lineStyle(4, secondaryAccent, 0.95);
      lg.lineBetween(fl0.sx, fl0.sy, fl1.sx, fl1.sy);
    }

    // 7 Classic Bowling Aiming Arrows at y = 15 ft
    for (let i = -3; i <= 3; i++) {
      const ax = i * 0.44;
      const ay = 15.0 + Math.abs(i) * 0.65;
      this.fillQuad(
        lg,
        [
          { x: ax, y: ay + 1.1 },
          { x: ax - 0.1, y: ay },
          { x: ax + 0.1, y: ay },
        ],
        0x3b2313,
        0.85,
      );
    }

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

    // Masking Unit Neon Board above pins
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
      lg.fillStyle(0x0c1633, 0.96);
      lg.fillPoints(mPts, true, true);
      lg.lineStyle(2.5, primaryAccent, 0.9);
      lg.strokePoints(mPts, true, true);

      const mx = (mTL.sx + mTR.sx) * 0.5;
      const my = (mTL.sy + mBL.sy) * 0.5;
      const marqueeLabel =
        state.phase === 'ball_rolling' && this.activeRoll && this.resultFanfarePlayed
          ? this.activeRoll.is_strike
            ? '★ STRIKE!! ★'
            : this.activeRoll.is_spare
              ? '★ SPARE! ★'
              : `FRAME ${state.current_frame}`
          : `LANE 01 • FRAME ${state.current_frame} / 10`;
      this.marqueeText
        .setText(marqueeLabel)
        .setPosition(mx, my)
        .setFontSize(Phaser.Math.Clamp(Math.round((mTR.sx - mTL.sx) * 0.068), 10, 18))
        .setVisible(true);
    } else {
      this.marqueeText.setVisible(false);
    }

    // Live Curved Aim/Hook Preview Line on the lane when it's your turn!
    if (this.isMyTurn() && (this.stage === 'position' || this.stage === 'power' || this.stage === 'spin')) {
      const startX = this.laneX * 1.48;
      const previewSpin = this.stage === 'spin' ? this.evalSpin() : 0;
      const lineColor = this.stage === 'spin' ? 0xff2e88 : 0x38f9ff;
      let px = startX;
      let prevScreen = this.project(px, 0.5, 0.05);
      for (let y = 3; y <= 58; y += 3) {
        const backend = Math.max(0, (y - 30) / 30);
        px = startX + previewSpin * (y * 0.008 + backend * backend * 1.25);
        const cur = this.project(Phaser.Math.Clamp(px, -1.72, 1.72), y, 0.05);
        if (prevScreen && cur) {
          lg.lineStyle(2.8, lineColor, 0.85 * (1 - y / 75));
          lg.lineBetween(prevScreen.sx, prevScreen.sy, cur.sx, cur.sy);
        }
        prevScreen = cur;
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

    // 3C. Active Bowling Ball
    if (this.ballPos.visible) {
      const ballRadiusFt = 0.37;
      const bGround = this.project(this.ballPos.x, this.ballPos.y, 0);
      const bCenter = this.project(this.ballPos.x, this.ballPos.y, ballRadiusFt);
      if (bCenter) {
        const activeId = state.active_player_id ?? state.last_roll?.player_id;
        const activeSheet = state.sheets.find((s) => s.player_id === activeId);
        const ballColor = hexToNum(activeSheet?.player_color, 0x38f9ff);
        renderQueue.push({
          depth: bCenter.fwd,
          draw: () => {
            const r = Phaser.Math.Clamp(bCenter.scale * ballRadiusFt, 4.5, 24);
            if (bGround) {
              wg.fillStyle(0x040712, 0.46);
              wg.fillEllipse(bGround.sx, bGround.sy + 1, r * 2.1, r * 0.72);
            }
            // 3D Shaded Glossy Neon Bowling Ball (base + dark underside crescent + bright specular gloss)
            const darkBall =
              ((Math.round(((ballColor >> 16) & 0xff) * 0.55) & 0xff) << 16) |
              ((Math.round(((ballColor >> 8) & 0xff) * 0.55) & 0xff) << 8) |
              (Math.round((ballColor & 0xff) * 0.55) & 0xff);
            wg.fillStyle(darkBall, 1);
            wg.fillCircle(bCenter.sx, bCenter.sy, r);
            wg.fillStyle(ballColor, 1);
            wg.fillCircle(bCenter.sx - r * 0.14, bCenter.sy - r * 0.14, r * 0.88);
            wg.lineStyle(1.6, 0x050a18, 0.85);
            wg.strokeCircle(bCenter.sx, bCenter.sy, r);
            // Rotating finger holes + crisp glossy specular highlight
            const sx = Math.sin(this.ballPos.spinAngle) * r * 0.42;
            const sy = Math.cos(this.ballPos.spinAngle) * r * 0.32;
            wg.fillStyle(0xffffff, 0.72);
            wg.fillEllipse(bCenter.sx - r * 0.3, bCenter.sy - r * 0.34, r * 0.48, r * 0.28);
            wg.fillStyle(0x081124, 0.78);
            wg.fillCircle(bCenter.sx + sx, bCenter.sy + sy, Math.max(1.5, r * 0.13));
            wg.fillCircle(bCenter.sx + sx + r * 0.18, bCenter.sy + sy - r * 0.08, Math.max(1.2, r * 0.1));
          },
        });
      }
    }

    // 3D. Visible Animated Bowler on the Approach (compact stance so all 10 pins stay clear!)
    const bowlerX =
      state.phase === 'ball_rolling' && this.activeRoll
        ? this.activeRoll.lane_x * 1.48 - 0.65
        : (this.isMyTurn() ? this.laneX * 1.48 : 0) - 0.65;
    const bowlerY =
      state.phase === 'ball_rolling' && this.activeRoll
        ? Phaser.Math.Linear(-4.0, -1.4, Phaser.Math.Clamp(this.rollElapsed / RELEASE_DELAY, 0, 1))
        : -4.0;
    const bFeet = this.project(bowlerX, bowlerY, 0);
    const bHead = this.project(bowlerX, bowlerY, 3.6);
    if (bFeet && bHead) {
      const hPx = Math.max(20, bFeet.sy - bHead.sy);
      const activeId = state.active_player_id ?? state.last_roll?.player_id;
      const activeSheet = state.sheets.find((s) => s.player_id === activeId);
      const shirtColor = hexToNum(activeSheet?.player_color, 0x38f9ff);
      const releaseP =
        state.phase === 'ball_rolling'
          ? Phaser.Math.Clamp(this.rollElapsed / (RELEASE_DELAY + 0.22), 0, 1)
          : this.stage === 'spin'
            ? -0.6
            : 0;
      renderQueue.push({
        depth: bFeet.fwd,
        draw: () => this.drawBowler3D(wg, bFeet.sx, bFeet.sy, hPx, shirtColor, releaseP),
      });
    }

    renderQueue.sort((a, b) => b.depth - a.depth);
    for (const item of renderQueue) item.draw();
  }

  private drawPin3D(
    g: Phaser.GameObjects.Graphics,
    sx: number,
    sy: number,
    h: number,
    fallFrac: number,
    fallAngle: number,
  ): void {
    const w = h * 0.34;
    if (fallFrac <= 0.01) {
      // 3D Cylindrical Shaded Classic Bowling Pin (cast shadow + dark side + lit highlight + twin red rings)
      g.fillStyle(0x040812, 0.42);
      g.fillEllipse(sx + w * 0.18, sy + 1.5, w * 1.55, w * 0.52);
      // Shaded right edge + bright ivory body
      g.fillStyle(0xc8d4e8, 1);
      g.fillEllipse(sx + w * 0.06, sy - h * 0.34, w * 1.06, h * 0.68);
      g.fillStyle(0xf8fbff, 1);
      g.fillEllipse(sx - w * 0.06, sy - h * 0.35, w * 0.86, h * 0.65);
      // Specular vertical rim highlight
      g.fillStyle(0xffffff, 0.9);
      g.fillRect(sx - w * 0.26, sy - h * 0.52, Math.max(1.2, w * 0.14), h * 0.34);
      // Neck & head with subtle right-side shadow
      g.fillStyle(0xc8d4e8, 1);
      g.fillRect(sx - w * 0.22, sy - h * 0.85, w * 0.44, h * 0.35);
      g.fillStyle(0xf8fbff, 1);
      g.fillRect(sx - w * 0.22, sy - h * 0.85, w * 0.28, h * 0.35);
      g.fillCircle(sx, sy - h * 0.88, w * 0.34);
      // Classic neon red stripes around neck
      g.fillStyle(0xff2e55, 1);
      g.fillRect(sx - w * 0.26, sy - h * 0.72, w * 0.52, Math.max(1.5, h * 0.06));
      g.fillRect(sx - w * 0.26, sy - h * 0.62, w * 0.52, Math.max(1.5, h * 0.05));
    } else {
      // Tumbling knocked pin!
      const tilt = fallFrac * (Math.PI * 0.52);
      const dir = Math.cos(fallAngle) >= 0 ? 1 : -1;
      const tipX = sx + Math.sin(tilt) * h * 0.85 * dir;
      const tipY = sy - Math.cos(tilt) * h * 0.85;
      const alpha = Math.max(0.25, 1 - fallFrac * 0.35);
      g.lineStyle(Math.max(2.5, w * 0.7), 0xf8fbff, alpha);
      g.lineBetween(sx, sy, tipX, tipY);
      g.lineStyle(Math.max(2, w * 0.5), 0xff2e55, alpha);
      g.lineBetween(
        Phaser.Math.Linear(sx, tipX, 0.65),
        Phaser.Math.Linear(sy, tipY, 0.65),
        Phaser.Math.Linear(sx, tipX, 0.78),
        Phaser.Math.Linear(sy, tipY, 0.78),
      );
    }
  }

  private drawBowler3D(
    g: Phaser.GameObjects.Graphics,
    feetX: number,
    feetY: number,
    h: number,
    shirtColor: number,
    releaseP: number,
  ): void {
    const u = h / 100;
    const kneeBend = releaseP > 0 ? Math.sin(releaseP * Math.PI) * 8 * u : 0;

    // Ground shadow
    g.fillStyle(0x040814, 0.45);
    g.fillEllipse(feetX + 4 * u, feetY + 2 * u, 40 * u, 11 * u);

    // Classic two-tone retro bowling shoes
    g.fillStyle(0xff2e88, 1);
    g.fillRoundedRect(feetX - 14 * u, feetY - 5 * u, 12 * u, 6 * u, 2 * u);
    g.fillStyle(0x38f9ff, 1);
    g.fillRoundedRect(feetX + 4 * u, feetY - 5 * u, 12 * u, 6 * u, 2 * u);

    // Legs
    const hipY = feetY - 40 * u + kneeBend;
    g.lineStyle(9 * u, 0x1a2644, 1);
    g.lineBetween(feetX - 8 * u, feetY - 4 * u, feetX - 5 * u, hipY);
    g.lineBetween(feetX + 10 * u, feetY - 4 * u, feetX + 6 * u, hipY);

    // 80s Bowling Shirt with retro contrast collar & vertical racing stripe
    const shoulderY = hipY - 30 * u;
    g.fillStyle(shirtColor, 1);
    g.beginPath();
    g.moveTo(feetX - 11 * u, hipY);
    g.lineTo(feetX + 11 * u, hipY);
    g.lineTo(feetX + 15 * u, shoulderY);
    g.lineTo(feetX - 15 * u, shoulderY);
    g.closePath();
    g.fillPath();

    g.fillStyle(0xffffff, 0.85);
    g.fillRect(feetX - 2.5 * u, shoulderY + 2 * u, 5 * u, 26 * u);

    // Head
    const headY = shoulderY - 10 * u;
    g.fillStyle(0xe5b28f, 1);
    g.fillCircle(feetX, headY, 9 * u);
    g.fillStyle(0x1f1726, 1);
    g.fillEllipse(feetX, headY - 4 * u, 18 * u, 10 * u);

    // Bowling arm swing (backswing -> forward follow-through!)
    const armSwingY =
      releaseP < 0
        ? shoulderY + 12 * u // backswing
        : releaseP > 0
          ? Phaser.Math.Linear(shoulderY + 28 * u, shoulderY - 14 * u, releaseP)
          : shoulderY + 26 * u;
    g.lineStyle(5 * u, shirtColor, 1);
    g.lineBetween(feetX + 13 * u, shoulderY + 4 * u, feetX + 20 * u, armSwingY);
    g.lineStyle(4.5 * u, shirtColor, 1);
    g.lineBetween(feetX - 13 * u, shoulderY + 4 * u, feetX - 20 * u, shoulderY + 22 * u);
  }

  // ============================================================================
  // 3-Step Meter HUD & Top-Right 10-Pin Rack Diagram
  // ============================================================================

  private drawMeterHud(): void {
    const g = this.meterGfx;
    g.clear();

    const panelW = 368;
    const panelH = 186;
    const barW = 320;
    const barH = 15;
    const barX = -barW / 2;

    const borderCol =
      this.stage === 'position' ? 0x38f9ff : this.stage === 'power' ? 0x4dff88 : 0xff2e88;

    g.fillStyle(0x060d1f, 0.92);
    g.fillRoundedRect(-panelW / 2, -panelH / 2 - 4, panelW, panelH, 14);
    g.lineStyle(2, borderCol, 0.92);
    g.strokeRoundedRect(-panelW / 2, -panelH / 2 - 4, panelW, panelH, 14);

    // 1. LANE POSITION BAR
    const posY = -44;
    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(barX, posY, barW, barH, 5);
    g.lineStyle(1.5, 0xffd93d, 0.65);
    g.lineBetween(0, posY - 2, 0, posY + barH + 2);
    const posNeedleX = this.laneX * (barW / 2 - 6);
    g.fillStyle(this.stage === 'position' ? 0x38f9ff : 0x93a9d1, 1);
    g.fillRect(posNeedleX - 3.5, posY - 3, 7, barH + 6);

    // 2. STRENGTH BAR
    const pwrVal = this.stage === 'power' ? this.evalPower() : this.stage === 'position' ? 0.5 : this.lockedPower;
    const pwrY = 0;
    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(barX, pwrY, barW, barH, 5);
    const pwrCol = pwrVal > 0.85 ? 0xff4d6d : pwrVal > 0.6 ? 0x4dff88 : 0x38f9ff;
    g.fillStyle(pwrCol, this.stage === 'position' ? 0.35 : 0.92);
    g.fillRoundedRect(barX + 2, pwrY + 2, Math.max(4, (barW - 4) * pwrVal), barH - 4, 4);
    g.fillStyle(0xffffff, this.stage === 'power' ? 1 : 0.55);
    g.fillRect(barX + barW * pwrVal - 2.5, pwrY - 3, 5, barH + 6);

    // 3. SPIN / HOOK BAR
    const spinVal = this.stage === 'spin' ? this.evalSpin() : this.stage === 'submitted' ? this.lockedSpin : 0;
    const spinY = 44;
    g.fillStyle(0x152547, 1);
    g.fillRoundedRect(barX, spinY, barW, barH, 5);
    g.fillStyle(0x4dff88, 0.25);
    g.fillRect(-18, spinY + 2, 36, barH - 4);
    g.lineStyle(1.5, 0xffd93d, 0.85);
    g.lineBetween(0, spinY - 3, 0, spinY + barH + 3);
    const spinNeedleX = spinVal * (barW / 2 - 6);
    g.fillStyle(this.stage === 'spin' ? 0xff2e88 : 0x93a9d1, 1);
    g.fillRect(spinNeedleX - 3.5, spinY - 3, 7, barH + 6);

    // Labels
    const boardTxt =
      Math.abs(this.laneX) < 0.08
        ? 'CENTER'
        : this.laneX > 0
          ? `RIGHT +${Math.round(this.laneX * 100)}%`
          : `LEFT ${Math.round(this.laneX * 100)}%`;
    this.posLabelText.setText(`LANE POS: ${boardTxt}`);

    const mph = Math.round(14 + pwrVal * 9);
    this.powerLabelText.setText(
      this.stage === 'position' ? 'STRENGTH: NEXT' : `STRENGTH: ${Math.round(pwrVal * 100)}% (~${mph} MPH)`,
    );

    const spinTxt =
      this.stage !== 'spin' && this.stage !== 'submitted'
        ? 'SPIN / HOOK: NEXT'
        : Math.abs(spinVal) < 0.09
          ? 'SPIN: STRAIGHT'
          : spinVal < 0
            ? `HOOK LEFT ${Math.abs(Math.round(spinVal * 100))}%`
            : `HOOK RIGHT ${Math.round(spinVal * 100)}%`;
    this.spinLabelText.setText(spinTxt);

    if (this.stage === 'position') {
      this.meterTitleText.setText('STEP 1 / 3 • LOCK LANE POSITION').setColor('#38f9ff');
      this.meterHintText.setText('TIMING SWEEP! PRESS [SPACE] OR CLICK TO LOCK');
    } else if (this.stage === 'power') {
      this.meterTitleText.setText('STEP 2 / 3 • LOCK STRENGTH').setColor('#4dff88');
      this.meterHintText.setText('PRESS [SPACE] OR CLICK TO LOCK BALL SPEED');
    } else {
      this.meterTitleText.setText('STEP 3 / 3 • LOCK SPIN / HOOK').setColor('#ff2e88');
      this.meterHintText.setText('PRESS [SPACE] OR CLICK TO RELEASE!');
    }
  }

  private drawPinRackHud(state: BowlingStateSnapshot): void {
    const g = this.hudGfx;
    g.clear();

    const boxW = 114;
    const boxH = 108;
    const x0 = this.scale.width - boxW - 14;
    const y0 = 14;

    g.fillStyle(0x060d1f, 0.84);
    g.fillRoundedRect(x0, y0, boxW, boxH, 10);
    g.lineStyle(1.5, 0x38f9ff, 0.65);
    g.strokeRoundedRect(x0, y0, boxW, boxH, 10);

    const cx = x0 + boxW / 2;
    const baseY = y0 + 82;

    for (const pin of PIN_LAYOUT) {
      const standing = state.standing_pins.includes(pin.id);
      const px = cx + pin.x * 24;
      const py = baseY - (pin.y - 60.0) * 21;
      if (standing) {
        g.fillStyle(0xffffff, 1);
        g.fillCircle(px, py, 5.5);
        g.lineStyle(1.5, 0xff2e88, 0.95);
        g.strokeCircle(px, py, 5.5);
      } else {
        g.fillStyle(0x203052, 0.55);
        g.fillCircle(px, py, 4);
      }
    }
  }
}
