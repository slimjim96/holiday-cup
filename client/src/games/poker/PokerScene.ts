import Phaser from 'phaser';
import { sound } from '../../services/sound';
import { getTheme } from '../../themes/themes';
import type {
  Card,
  PokerSeatView,
  PokerStateSnapshot,
  ThemeId,
} from '../../types/protocol';
import { drawArcadeBezel, hexToNum } from '../shared/arcadeHud';
import { ArcadeScene } from '../shared/ArcadeScene';
import { ConfettiCannon, GlowPool } from '../shared/arcadeFx';

function rankLabel(rank: number): string {
  switch (rank) {
    case 14:
      return 'A';
    case 13:
      return 'K';
    case 12:
      return 'Q';
    case 11:
      return 'J';
    default:
      return String(rank);
  }
}

function suitGlyph(suit: Card['suit']): { glyph: string; color: string } {
  switch (suit) {
    case 'hearts':
      return { glyph: '♥', color: '#e11d48' };
    case 'diamonds':
      return { glyph: '♦', color: '#e11d48' };
    case 'spades':
      return { glyph: '♠', color: '#0f172a' };
    case 'clubs':
      return { glyph: '♣', color: '#0f172a' };
  }
}

interface SeatLayout {
  x: number;
  y: number;
  betX: number;
  betY: number;
  isBottomHero: boolean;
  isTopHalf: boolean;
  isLeftSide: boolean;
}

/** Seconds on the scene clock, so an animation survives the table being rebuilt part-way through. */
interface TimedMove {
  at: number;
  duration: number;
  apply: (progress: number) => void;
}

interface ChipFlight {
  from: { x: number; y: number };
  to: { x: number; y: number };
  at: number;
  color: number;
  chips: number;
}

const DEAL_GAP = 0.07;
const DEAL_TIME = 0.34;
const BOARD_GAP = 0.16;
const BOARD_TIME = 0.46;
const CHIP_TIME = 0.42;

const POKER_HOUSE_QUIPS = [
  'CHIPS NOT REDEEMABLE FOR PTO',
  'BLUFFING COUNTS AS CROSS-FUNCTIONAL ALIGNMENT',
  'NO EXPENSE REPORTS AT THE TABLE',
  'PER MY LAST RAISE, CHECK OR FOLD',
  'ALL-IN REQUIRES MANAGER APPROVAL (JUST KIDDING)',
];

export class PokerScene extends ArcadeScene {
  private latestState: PokerStateSnapshot | null = null;
  private myId: string | null = null;
  private themeId: ThemeId = 'synthwave';

  private tableGfx!: Phaser.GameObjects.Graphics;
  private pulseGfx!: Phaser.GameObjects.Graphics;
  private dynamicContainer!: Phaser.GameObjects.Container;

  private lastHandNum = 0;
  private lastPhase = '';
  private lastActiveId: string | null = null;
  private clockOffsetMs = 0;
  private animTime = 0;

  private tableGlow!: GlowPool;
  private flightGfx!: Phaser.GameObjects.Graphics;
  private confetti!: ConfettiCannon;
  private moves: TimedMove[] = [];
  private chipFlights: ChipFlight[] = [];
  private dealtAt = -100;
  private boardDealtAt: number[] = [];
  private betMovedAt = new Map<string, number>();
  private lastBets = new Map<string, number>();

  constructor() {
    super('PokerScene');
  }

  public setBridge(myId: string | null, theme: ThemeId): void {
    this.myId = myId;
    this.themeId = theme;
  }

  public create(): void {
    this.setupViewport('#070b18');

    this.tableGfx = this.add.graphics().setDepth(1);
    this.pulseGfx = this.add.graphics().setDepth(8);
    this.dynamicContainer = this.add.container(0, 0).setDepth(5);
    this.tableGlow = new GlowPool(this, 2);
    this.flightGfx = this.add.graphics().setDepth(9);
    this.confetti = new ConfettiCannon(this, 12);

    this.drawStaticTable();

    if (this.latestState) {
      this.syncState(this.latestState, this.myId);
    }
  }

  public syncState(state: PokerStateSnapshot, myId: string | null): void {
    this.latestState = state;
    this.myId = myId;
    this.clockOffsetMs = state.server_now_ms - Date.now();
    if (!this.tableGfx) return;

    this.scheduleTableAction(state);

    if (state.active_player_id === myId && this.lastActiveId !== myId) {
      sound.play('turn_chime');
    }
    this.lastActiveId = state.active_player_id;

    this.drawStaticTable();
    this.rebuildTableEntities(state);
  }

  protected onReduceEffects(): void {
    this.tableGlow.enabled = false;
  }

  /** Compares the new state with the last one and times the cards and chips that should now move. */
  private scheduleTableAction(state: PokerStateSnapshot): void {
    const now = this.animTime;
    const pot = this.potPosition();

    if (state.hand_number !== this.lastHandNum) {
      const joinedMidHand = this.lastHandNum === 0 && state.phase !== 'pre_flop';
      this.lastHandNum = state.hand_number;
      this.dealtAt = joinedMidHand ? -100 : now;
      this.boardDealtAt = state.community_cards.map(() => -100);
      this.betMovedAt.clear();
      this.lastBets.clear();
      this.chipFlights = [];
      sound.play('card_deal');
    } else if (state.community_cards.length > this.boardDealtAt.length) {
      const already = this.boardDealtAt.length;
      for (let i = already; i < state.community_cards.length; i++) {
        this.boardDealtAt[i] = now + (i - already) * BOARD_GAP;
      }
      sound.play('card_deal');
    }

    for (const seat of state.seats) {
      const before = this.lastBets.get(seat.player_id) ?? 0;
      this.lastBets.set(seat.player_id, seat.current_bet);
      if (seat.current_bet > before) {
        this.betMovedAt.set(seat.player_id, now);
      } else if (seat.current_bet < before) {
        // Street over: sweep this bet into the pot
        const { betX, betY } = this.computeSeatPosition(state, seat.seat_index);
        this.chipFlights.push({
          from: { x: betX - 24, y: betY },
          to: pot,
          at: now,
          color: hexToNum(seat.player_color),
          chips: 4,
        });
      }
    }

    if (state.phase === 'showdown' && this.lastPhase !== 'showdown') {
      sound.play('pot_win');
      sound.play('crowd_cheer');
      const { gold, primary, secondary, green } = getTheme(this.themeId).phaser;
      for (const winner of state.winners) {
        const seat = state.seats.find((s) => s.player_id === winner.player_id);
        if (!seat) continue;
        const { x, y } = this.computeSeatPosition(state, seat.seat_index);
        for (let i = 0; i < 6; i++) {
          this.chipFlights.push({
            from: pot,
            to: { x: x + (i - 2.5) * 13, y: y - 6 },
            at: now + 0.55 + i * 0.09,
            color: i % 2 === 0 ? gold : hexToNum(seat.player_color),
            chips: 5,
          });
        }
        if (seat.player_id === this.myId) {
          this.confetti.celebrate(this.viewW, this.viewH, [gold, primary, secondary, green], 90);
        }
      }
    }
    this.lastPhase = state.phase;
  }

  private potPosition(): { x: number; y: number } {
    return { x: this.viewW * 0.5 - 78, y: this.viewH * 0.485 - 68 };
  }

  /** Where the dealer's deck sits; cards fly out from here. */
  private deckPosition(): { x: number; y: number } {
    return { x: this.viewW * 0.5 + 178, y: this.viewH * 0.485 - 68 };
  }

  private runMoves(): void {
    this.moves = this.moves.filter((move) => {
      const t = Phaser.Math.Clamp((this.animTime - move.at) / move.duration, 0, 1);
      move.apply(t);
      return t < 1;
    });

    const g = this.flightGfx;
    g.clear();
    this.chipFlights = this.chipFlights.filter((f) => this.animTime < f.at + CHIP_TIME);
    for (const f of this.chipFlights) {
      if (this.animTime < f.at) continue;
      const t = Phaser.Math.Easing.Cubic.InOut((this.animTime - f.at) / CHIP_TIME);
      const x = Phaser.Math.Linear(f.from.x, f.to.x, t);
      const y = Phaser.Math.Linear(f.from.y, f.to.y, t) - Math.sin(t * Math.PI) * 34;
      this.drawChipStack(g, x, y, f.color, 0xffffff, f.chips);
    }
  }

  /** Lounge lighting: a warm lamp over the felt, neon spill from the rail, and a halo on key seats. */
  private lightTable(state: PokerStateSnapshot): void {
    const pal = getTheme(this.themeId).phaser;
    const cx = this.viewW * 0.5;
    const cy = this.viewH * 0.485;
    const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 3.2);
    this.tableGlow.begin();
    this.tableGlow.add(cx, cy, 760, pal.primary, 0.16, 0.56);
    this.tableGlow.add(cx, cy - 16, 430, 0xffe8c2, 0.24, 0.46);
    this.tableGlow.add(cx, cy - 212, 460, pal.primary, 0.5, 0.085);
    this.tableGlow.add(cx, cy + 200, 460, pal.primary, 0.45, 0.085);
    for (const side of [-1, 1]) this.tableGlow.add(cx + side * 432, cy - 6, 92, pal.primary, 0.4, 2.2);
    const winners = new Set(state.winners.map((w) => w.player_id));
    for (const seat of state.seats) {
      const won = winners.has(seat.player_id);
      if (!won && !seat.is_active) continue;
      const { x, y } = this.computeSeatPosition(state, seat.seat_index);
      this.tableGlow.add(x, y, won ? 210 : 150, pal.gold, won ? 0.5 + pulse * 0.25 : 0.24 + pulse * 0.12, 0.62);
    }
    this.tableGlow.end();
  }

  public update(_time: number, deltaMs: number): void {
    this.animTime += Math.min(deltaMs / 1000, 0.05);
    const state = this.latestState;
    if (!state || !this.pulseGfx) return;

    const pal = getTheme(this.themeId).phaser;
    this.runMoves();
    this.lightTable(state);
    this.confetti.update(Math.min(deltaMs / 1000, 0.05));
    this.pulseGfx.clear();

    // Pulsing neon aura + live draining turn-timer bar on active seat
    const activeSeat = state.seats.find((s) => s.is_active);
    if (activeSeat && state.phase !== 'showdown' && state.phase !== 'match_complete') {
      const pos = this.computeSeatPosition(state, activeSeat.seat_index);
      const pw = pos.isBottomHero ? 176 : 164;
      const ph = 60;
      const pulse = 0.5 + 0.5 * Math.sin(this.animTime * 5.8);

      this.pulseGfx.lineStyle(5, pal.gold, 0.18 + pulse * 0.16);
      this.pulseGfx.strokeRoundedRect(pos.x - pw / 2 - 4, pos.y - ph / 2 - 4, pw + 8, ph + 8, 13);
      this.pulseGfx.lineStyle(2.2, pal.gold, 0.72 + pulse * 0.28);
      this.pulseGfx.strokeRoundedRect(pos.x - pw / 2 - 1, pos.y - ph / 2 - 1, pw + 2, ph + 2, 11);

      if (state.phase_ends_at_ms) {
        const remMs = Math.max(0, state.phase_ends_at_ms - (Date.now() + this.clockOffsetMs));
        const frac = Phaser.Math.Clamp(remMs / 25000, 0, 1);
        const barW = pw - 16;
        const barX = pos.x - barW / 2;
        const barY = pos.y + ph / 2 - 5;
        this.pulseGfx.fillStyle(0x050914, 0.85);
        this.pulseGfx.fillRoundedRect(barX, barY, barW, 3.5, 2);
        this.pulseGfx.fillStyle(frac < 0.28 ? pal.danger : pal.gold, 0.95);
        this.pulseGfx.fillRoundedRect(barX, barY, Math.max(3, barW * frac), 3.5, 2);
      }
    }
  }

  private drawStaticTable(): void {
    const g = this.tableGfx;
    g.clear();
    const pal = getTheme(this.themeId).phaser;

    const w = this.viewW;
    const h = this.viewH;
    const cx = w * 0.5;
    const cy = h * 0.485;

    // Deep velvet casino lounge floor
    g.fillStyle(pal.bgDeep, 1);
    g.fillRect(0, 0, w, h);

    // Subtle geometric lounge grid
    g.lineStyle(1, pal.primary, 0.065);
    for (let x = 0; x <= w; x += 52) g.lineBetween(x, 0, x, h);
    for (let y = 0; y <= h; y += 52) g.lineBetween(0, y, w, y);

    // Deep contact drop shadow under table
    g.fillStyle(0x02040a, 0.78);
    g.fillRoundedRect(cx - 456, cy - 208, 912, 434, 212);

    // Padded leather rail with sculpted 3D bevel highlight
    g.fillStyle(pal.railDark, 1);
    g.fillRoundedRect(cx - 446, cy - 206, 892, 422, 206);
    g.fillStyle(pal.railLight, 1);
    g.fillRoundedRect(cx - 444, cy - 212, 888, 412, 204);

    // Subtle specular sheen along top rail edge
    g.lineStyle(2, 0xffffff, 0.1);
    g.strokeRoundedRect(cx - 442, cy - 210, 884, 408, 202);

    // Primary & secondary neon rail accent strips
    g.lineStyle(3, pal.primary, 0.82);
    g.strokeRoundedRect(cx - 444, cy - 212, 888, 412, 204);
    g.lineStyle(1.8, pal.secondary, 0.55);
    g.strokeRoundedRect(cx - 418, cy - 186, 836, 360, 178);

    // Recessed felt lip shadow
    g.fillStyle(0x031712, 0.9);
    g.fillRoundedRect(cx - 408, cy - 176, 816, 340, 168);

    // Multi-layered spotlight-shaded casino felt
    g.fillStyle(pal.feltOuter, 1);
    g.fillRoundedRect(cx - 404, cy - 172, 808, 332, 164);
    g.fillStyle(pal.feltMid, 0.88);
    g.fillRoundedRect(cx - 378, cy - 152, 756, 292, 144);
    g.fillStyle(pal.feltInner, 0.68);
    g.fillRoundedRect(cx - 322, cy - 122, 644, 232, 114);
    g.fillStyle(pal.feltSpot, 0.28);
    g.fillEllipse(cx, cy - 10, 440, 168);

    // Golden casino betting rail ellipse inside felt
    g.lineStyle(1.4, pal.gold, 0.42);
    g.strokeRoundedRect(cx - 332, cy - 118, 664, 224, 110);
    g.lineStyle(1, 0xffffff, 0.08);
    g.strokeRoundedRect(cx - 326, cy - 112, 652, 212, 104);
  }

  private computeSeatPosition(state: PokerStateSnapshot, seatIndex: number): SeatLayout {
    const w = this.viewW;
    const h = this.viewH;
    const cx = w * 0.5;
    const cy = h * 0.485;
    const n = Math.max(1, state.seats.length);

    // Rotate oval so my seat always sits at bottom-center (angle = PI/2)
    const mySeatIdx = state.seats.findIndex((s) => s.player_id === this.myId);
    const relativeIdx = mySeatIdx >= 0 ? (seatIndex - mySeatIdx + n) % n : seatIndex;
    const angle = Math.PI / 2 + (relativeIdx / n) * Math.PI * 2;
    const isBottomHero = mySeatIdx >= 0 && relativeIdx === 0;

    const rx = 478;
    const ry = 248;
    const rawX = cx + Math.cos(angle) * rx;
    const rawY = cy + Math.sin(angle) * ry;

    // Generous viewport margins so no plate, badge, or card ever clips off-canvas
    const x = Phaser.Math.Clamp(rawX, 112, w - 112);
    const y = isBottomHero ? h - 62 : Phaser.Math.Clamp(rawY, 64, h - 68);
    const isTopHalf = !isBottomHero && y < cy - 80;
    const isLeftSide = x < cx - 140;

    // Bet chip piles sit cleanly inside the felt away from cards & community board
    let betX = cx + Math.cos(angle) * 282;
    let betY = cy + Math.sin(angle) * 144;
    if (isBottomHero) {
      betX = cx - 112;
      betY = cy + 124;
    } else if (isTopHalf) {
      betY = Math.max(betY, cy - 134);
    }

    return { x, y, betX, betY, isBottomHero, isTopHalf, isLeftSide };
  }

  private rebuildTableEntities(state: PokerStateSnapshot): void {
    this.moves = [];
    this.dynamicContainer.removeAll(true);
    const pal = getTheme(this.themeId).phaser;

    const w = this.viewW;
    const h = this.viewH;
    const cx = w * 0.5;
    const cy = h * 0.485;

    const g = this.add.graphics();
    this.dynamicContainer.add(g);

    // 1. Subtle Felt Watermark, Street Phase & Dry-Humor House Plaque
    const phaseLabel = state.phase.replace('_', ' ').toUpperCase();
    const quip = POKER_HOUSE_QUIPS[(state.hand_number - 1) % POKER_HOUSE_QUIPS.length];
    const watermark = this.add
      .text(cx, cy - 101, `MIAMI HOLD'EM  •  ${phaseLabel}  •  ${quip}`, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: pal.textMutedCss,
      })
      .setOrigin(0.5)
      .setAlpha(0.68);
    this.dynamicContainer.add(watermark);

    // 2. Central Pot Chip Stack & Beveled Pot Pill
    // Dealer's deck, and a pot stack that grows with the pot
    const deck = this.deckPosition();
    for (let i = 0; i < 4; i++) {
      this.drawCardBack(g, deck.x + i * 1.5, deck.y - i * 1.5, 34, 48, pal.secondary, pal.primary);
    }
    const pot = this.potPosition();
    const potChips = Phaser.Math.Clamp(2 + Math.floor(Math.log2(1 + state.pot / 25)), 2, 9);
    this.drawChipStack(g, pot.x, pot.y, pal.gold, pal.secondary, potChips);
    drawArcadeBezel(g, cx - 60, cy - 83, 156, 30, pal.gold, pal, 15, false);
    const potText = this.add
      .text(cx + 18, cy - 68, `POT  $${state.pot}`, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: pal.goldCss,
      })
      .setOrigin(0.5);
    this.dynamicContainer.add(potText);

    // 3. 5 Community Card Slots (Flop / Turn / River with smooth deal-in slide animation!)
    const cardW = 72;
    const cardH = 100;
    const gap = 14;
    const startX = cx - (cardW * 5 + gap * 4) / 2 + cardW / 2;
    const boardY = cy + 6;

    for (let i = 0; i < 5; i++) {
      const cardX = startX + i * (cardW + gap);
      const card = state.community_cards[i];
      if (card) {
        this.placeCard(cardX, boardY, cardW, cardH, card, pal.primary, this.boardDealtAt[i] ?? -100, BOARD_TIME);
      } else {
        g.fillStyle(0x041a14, 0.35);
        g.fillRoundedRect(cardX - cardW / 2, boardY - cardH / 2, cardW, cardH, 8);
        g.lineStyle(1.4, pal.primary, 0.22);
        g.strokeRoundedRect(cardX - cardW / 2, boardY - cardH / 2, cardW, cardH, 8);
      }
    }

    // 4. Live Action Ticker cleanly beneath community cards
    const latestLog = state.action_log[state.action_log.length - 1] ?? '';
    if (latestLog) {
      const logBgW = Math.min(440, Math.max(180, latestLog.length * 7.6 + 26));
      g.fillStyle(0x050a18, 0.62);
      g.fillRoundedRect(cx - logBgW / 2, cy + 66, logBgW, 24, 12);
      const logText = this.add
        .text(cx, cy + 78, latestLog.toUpperCase(), {
          fontFamily: '"Space Grotesk", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: pal.textMainCss,
        })
        .setOrigin(0.5);
      this.dynamicContainer.add(logText);
    }

    // 5. Render All Seats Around the Oval
    const winnerIds = new Set(state.winners.map((wn) => wn.player_id));
    for (const seat of state.seats) {
      this.drawSeat(g, state, seat, winnerIds.has(seat.player_id));
    }
  }

  private drawSeat(
    g: Phaser.GameObjects.Graphics,
    state: PokerStateSnapshot,
    seat: PokerSeatView,
    isWinner: boolean,
  ): void {
    const pal = getTheme(this.themeId).phaser;
    const pos = this.computeSeatPosition(state, seat.seat_index);
    const colNum = hexToNum(seat.player_color, pal.primary);
    const dimmed = seat.folded || seat.busted;

    const plateW = pos.isBottomHero ? 176 : 164;
    const plateH = 60;

    // Winner celebration halo
    if (isWinner) {
      g.lineStyle(6, pal.gold, 0.28);
      g.strokeRoundedRect(pos.x - plateW / 2 - 4, pos.y - plateH / 2 - 4, plateW + 8, plateH + 8, 14);
    }

    // Beveled Seat Plate
    if (dimmed) {
      g.fillStyle(pal.panelBg, 0.56);
      g.fillRoundedRect(pos.x - plateW / 2, pos.y - plateH / 2, plateW, plateH, 11);
      g.lineStyle(1.2, colNum, 0.3);
      g.strokeRoundedRect(pos.x - plateW / 2, pos.y - plateH / 2, plateW, plateH, 11);
    } else {
      drawArcadeBezel(
        g,
        pos.x - plateW / 2,
        pos.y - plateH / 2,
        plateW,
        plateH,
        isWinner ? pal.gold : seat.is_active ? pal.gold : colNum,
        pal,
        11,
        isWinner,
      );
    }

    // Avatar color badge
    g.fillStyle(colNum, dimmed ? 0.45 : 1);
    g.fillRoundedRect(pos.x - plateW / 2 + 9, pos.y - 16, 30, 30, 7);
    const initTxt = this.add
      .text(pos.x - plateW / 2 + 24, pos.y - 1, seat.player_initials, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#050a18',
      })
      .setOrigin(0.5);
    this.dynamicContainer.add(initTxt);

    // Name & Chip Stack
    const nameTxt = this.add
      .text(pos.x - plateW / 2 + 46, pos.y - 18, seat.player_name.slice(0, 12), {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: dimmed ? '#7a8baa' : pal.textMainCss,
      })
      .setOrigin(0, 0);
    const chipTxt = this.add
      .text(
        pos.x - plateW / 2 + 46,
        pos.y + 1,
        seat.busted ? 'BUSTED' : `$${seat.chips}`,
        {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: seat.busted ? pal.dangerCss : pal.greenCss,
        },
      )
      .setOrigin(0, 0);
    this.dynamicContainer.add([nameTxt, chipTxt]);

    // Last action pill positioned cleanly so it never collides with cards
    if (seat.last_action && !seat.busted) {
      const actColor =
        seat.last_action === 'FOLD'
          ? pal.dangerCss
          : seat.last_action.includes('ALL-IN')
            ? pal.goldCss
            : seat.last_action.includes('RAISE') || seat.last_action.includes('BET')
              ? pal.secondaryCss
              : pal.primaryCss;

      // Top seats put action badge above the plate; bottom/side seats put it below the plate
      const actY = pos.isTopHalf ? pos.y - plateH / 2 - 11 : pos.y + plateH / 2 + 10;
      const actTxt = this.add
        .text(pos.x, actY, seat.last_action, {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '9px',
          fontStyle: 'bold',
          color: actColor,
          backgroundColor: 'rgba(5,10,24,0.9)',
          padding: { x: 6, y: 2 },
        })
        .setOrigin(0.5);
      this.dynamicContainer.add(actTxt);
    }

    // Dealer (D) Puck
    if (seat.is_dealer) {
      const dx = pos.x + plateW / 2 + 12;
      const dy = pos.y - 14;
      g.fillStyle(pal.gold, 1);
      g.fillCircle(dx, dy, 11);
      g.lineStyle(1.6, 0x050a18, 1);
      g.strokeCircle(dx, dy, 11);
      const dTxt = this.add
        .text(dx, dy, 'D', {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#050a18',
        })
        .setOrigin(0.5);
      this.dynamicContainer.add(dTxt);
    }

    // Street Bet Chip Stack pushed smoothly onto felt from seat
    if (seat.current_bet > 0) {
      const chipCont = this.add.container(pos.betX, pos.betY);
      const cg = this.add.graphics();
      chipCont.add(cg);
      this.drawChipStack(cg, -24, 0, colNum, 0xffffff, Math.min(6, Math.max(2, Math.ceil(seat.current_bet / 40))));
      const betTxt = this.add
        .text(-10, 0, `$${seat.current_bet}`, {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: pal.goldCss,
          backgroundColor: 'rgba(5,10,24,0.85)',
          padding: { x: 5, y: 2 },
        })
        .setOrigin(0, 0.5);
      chipCont.add(betTxt);
      this.dynamicContainer.add(chipCont);
      this.moves.push({
        at: this.betMovedAt.get(seat.player_id) ?? -100,
        duration: 0.28,
        apply: (t) => {
          const k = Phaser.Math.Easing.Cubic.Out(t);
          chipCont.setPosition(Phaser.Math.Linear(pos.x, pos.betX, k), Phaser.Math.Linear(pos.y, pos.betY, k));
        },
      });
    }

    // Hole Cards — Smart Seat-Relative Placement (Zero Edge Clipping & Zero Plate Overlap!)
    if (!seat.busted && !seat.folded) {
      const winLift = isWinner ? -7 : 0;
      const n = state.seats.length;
      const order = (seat.seat_index - state.seats.findIndex((x) => x.is_dealer) - 1 + n * 2) % n;
      const arrival = (cardIdx: number) => this.dealtAt + (cardIdx * n + order) * DEAL_GAP;
      if (pos.isBottomHero && seat.hole_cards) {
        const cw = 64;
        const ch = 90;
        // Cards sit crisply ABOVE the hero plate with a clean 10px gap (lift on showdown win!)
        const cardY = pos.y - plateH / 2 - ch / 2 - 10 + winLift;
        const borderCol = isWinner ? pal.gold : pal.primary;
        if (isWinner) {
          g.fillStyle(pal.gold, 0.2);
          g.fillRoundedRect(pos.x - 74, cardY - ch / 2 - 6, 148, ch + 12, 12);
        }
        seat.hole_cards.forEach((card, i) =>
          this.placeCard(pos.x + (i === 0 ? -36 : 36), cardY, cw, ch, card, borderCol, arrival(i), DEAL_TIME + 0.12),
        );

        // Place hand-strength pill cleanly to the RIGHT of hero's cards (zero collision with bets!)
        if (state.my_best_hand) {
          const handPill = this.add
            .text(pos.x + 84, cardY, state.my_best_hand, {
              fontFamily: '"Orbitron", sans-serif',
              fontSize: '10px',
              fontStyle: 'bold',
              color: isWinner ? pal.goldCss : pal.greenCss,
              backgroundColor: 'rgba(5,10,24,0.92)',
              padding: { x: 8, y: 4 },
            })
            .setOrigin(0, 0.5);
          this.dynamicContainer.add(handPill);
          // Don't name the hand before its cards have turned over
          this.moves.push({
            at: arrival(1) + DEAL_TIME,
            duration: 0.2,
            apply: (t) => handPill.setAlpha(t),
          });
        }
      } else {
        const cw = 38;
        const ch = 54;
        // Top-half seats tuck cards cleanly BELOW their plate (never clipped at y=0!);
        // Side/lower seats tuck cards neatly ABOVE their plate.
        const cardY =
          (pos.isTopHalf
            ? pos.y + plateH / 2 + ch / 2 + 6
            : pos.y - plateH / 2 - ch / 2 - 6) + winLift;

        if (seat.hole_cards) {
          const borderCol = isWinner ? pal.gold : pal.primary;
          if (isWinner) {
            g.fillStyle(pal.gold, 0.22);
            g.fillRoundedRect(pos.x - 45, cardY - ch / 2 - 5, 90, ch + 10, 9);
          }
          seat.hole_cards.forEach((card, i) =>
            this.placeCard(pos.x + (i === 0 ? -21 : 21), cardY, cw, ch, card, borderCol, arrival(i), DEAL_TIME),
          );
          if (seat.hand_label) {
            const labelY = pos.isTopHalf ? cardY + ch / 2 + 12 : cardY - ch / 2 - 12;
            const hl = this.add
              .text(pos.x, labelY, seat.hand_label, {
                fontFamily: '"Orbitron", sans-serif',
                fontSize: '9px',
                fontStyle: 'bold',
                color: pal.goldCss,
                backgroundColor: 'rgba(5,10,24,0.92)',
                padding: { x: 6, y: 2 },
              })
              .setOrigin(0.5);
            this.dynamicContainer.add(hl);
          }
        } else {
          for (const i of [0, 1]) {
            this.placeCard(pos.x + (i === 0 ? -19 : 19), cardY, cw, ch, null, pal.primary, arrival(i), DEAL_TIME);
          }
        }
      }
    }
  }

  /**
   * Puts a card on the table, sliding it in from the deck if it was dealt a moment ago.
   * Pass `null` for a card that stays face down; anything else turns over as it lands.
   */
  private placeCard(
    x: number,
    y: number,
    w: number,
    h: number,
    card: Card | null,
    borderColor: number,
    dealtAt: number,
    duration: number,
  ): void {
    const pal = getTheme(this.themeId).phaser;
    const holder = this.add.container(x, y);
    this.dynamicContainer.add(holder);
    const back = this.add.graphics();
    this.drawCardBack(back, 0, 0, w, h, pal.secondary, pal.primary);
    const face = this.add.container(0, 0);
    if (card) {
      const faceGfx = this.add.graphics();
      face.add(faceGfx);
      this.drawPlayingCardInto(face, faceGfx, 0, 0, w, h, card, borderColor);
    }
    holder.add([back, face]);

    const deck = this.deckPosition();
    this.moves.push({
      at: dealtAt,
      duration,
      apply: (t) => {
        const slide = Phaser.Math.Easing.Cubic.Out(Math.min(1, t / 0.7));
        const turn = card ? Phaser.Math.Clamp((t - 0.45) / 0.55, 0, 1) : 0;
        const faceUp = card !== null && turn >= 0.5;
        holder
          .setVisible(this.animTime >= dealtAt)
          .setPosition(Phaser.Math.Linear(deck.x, x, slide), Phaser.Math.Linear(deck.y, y, slide))
          .setRotation((1 - slide) * -0.9)
          .setScale(Math.max(0.03, Math.abs(Math.cos(turn * Math.PI))), 1);
        back.setVisible(!faceUp);
        face.setVisible(faceUp);
      },
    });
  }

  private drawPlayingCardInto(
    parent: Phaser.GameObjects.Container,
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
    card: Card,
    borderColor: number,
  ): void {
    // Contact shadow
    g.fillStyle(0x02060f, 0.56);
    g.fillRoundedRect(cx - w / 2 + 3, cy - h / 2 + 4, w, h, 7);

    // Subtle ivory-to-cool paper gradient card face
    g.fillStyle(0xf8fafc, 1);
    g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 7);
    g.fillStyle(0xe2e8f0, 0.35);
    g.fillRoundedRect(cx - w / 2 + 2, cy + h * 0.08, w - 4, h * 0.4, {
      tl: 0,
      tr: 0,
      bl: 5,
      br: 5,
    });

    // Crisp rim
    g.lineStyle(1.6, borderColor, 0.85);
    g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 7);

    const { glyph, color } = suitGlyph(card.suit);
    const rankStr = rankLabel(card.rank);
    const isSmall = w < 48;

    // Top-left index
    const topRank = this.add
      .text(cx - w / 2 + (isSmall ? 4 : 6), cy - h / 2 + (isSmall ? 2 : 4), rankStr, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: isSmall ? '10px' : '14px',
        fontStyle: 'bold',
        color,
      })
      .setOrigin(0, 0);

    // Center suit emblem
    const centerSuit = this.add
      .text(cx, cy + (isSmall ? 4 : 2), glyph, {
        fontFamily: 'serif',
        fontSize: isSmall ? '20px' : '32px',
        color,
      })
      .setOrigin(0.5);

    parent.add([topRank, centerSuit]);

    // Mirrored bottom-right index on full-size community & hero cards
    if (!isSmall) {
      const botRank = this.add
        .text(cx + w / 2 - 6, cy + h / 2 - 4, rankStr, {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color,
        })
        .setOrigin(1, 1);
      parent.add(botRank);
    }
  }

  private drawCardBack(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
    accentA: number,
    accentB: number,
  ): void {
    g.fillStyle(0x02060f, 0.48);
    g.fillRoundedRect(cx - w / 2 + 2, cy - h / 2 + 3, w, h, 5);
    g.fillStyle(0x132046, 1);
    g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 5);
    g.lineStyle(1.4, accentA, 0.85);
    g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 5);
    g.lineStyle(1, accentB, 0.52);
    g.strokeRoundedRect(cx - w / 2 + 4, cy - h / 2 + 4, w - 8, h - 8, 3);
    // Subtle center diamond emblem on card back
    g.fillStyle(accentB, 0.45);
    g.fillTriangle(cx, cy - 7, cx + 6, cy, cx, cy + 7);
    g.fillTriangle(cx, cy - 7, cx - 6, cy, cx, cy + 7);
  }

  private drawChipStack(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    color: number,
    stripe: number,
    count: number,
  ): void {
    // Contact shadow beneath chip stack
    g.fillStyle(0x02050c, 0.45);
    g.fillEllipse(x, y + 3, 21, 11);
    for (let i = 0; i < count; i++) {
      const cy = y - i * 3.4;
      g.fillStyle(color, 1);
      g.fillEllipse(x, cy, 18, 9);
      g.lineStyle(1.3, stripe, 0.88);
      g.strokeEllipse(x, cy, 18, 9);
    }
  }
}
