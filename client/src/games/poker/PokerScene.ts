import Phaser from 'phaser';
import { sound } from '../../services/sound';
import type {
  Card,
  PokerSeatView,
  PokerStateSnapshot,
  ThemeId,
} from '../../types/protocol';

function hexToNum(hex: string | undefined, fallback = 0x38f9ff): number {
  if (!hex || typeof hex !== 'string') return fallback;
  return Phaser.Display.Color.HexStringToColor(hex).color;
}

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

export class PokerScene extends Phaser.Scene {
  private latestState: PokerStateSnapshot | null = null;
  private myId: string | null = null;
  private themeId: ThemeId = 'holiday84';

  private tableGfx!: Phaser.GameObjects.Graphics;
  private pulseGfx!: Phaser.GameObjects.Graphics;
  private dynamicContainer!: Phaser.GameObjects.Container;

  private lastHandNum = 0;
  private lastCommunityCount = 0;
  private lastPhase = '';
  private lastActiveId: string | null = null;
  private animTime = 0;

  constructor() {
    super('PokerScene');
  }

  public setBridge(myId: string | null, theme: ThemeId): void {
    this.myId = myId;
    this.themeId = theme;
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#070b18');

    this.tableGfx = this.add.graphics().setDepth(1);
    this.pulseGfx = this.add.graphics().setDepth(2);
    this.dynamicContainer = this.add.container(0, 0).setDepth(5);

    this.drawStaticTable();

    if (this.latestState) {
      this.syncState(this.latestState, this.myId);
    }
  }

  public syncState(state: PokerStateSnapshot, myId: string | null): void {
    this.latestState = state;
    this.myId = myId;
    if (!this.tableGfx) return;

    // Trigger crisp poker SFX on state transitions
    if (state.hand_number !== this.lastHandNum) {
      this.lastHandNum = state.hand_number;
      this.lastCommunityCount = state.community_cards.length;
      sound.play('card_deal');
    } else if (state.community_cards.length > this.lastCommunityCount) {
      this.lastCommunityCount = state.community_cards.length;
      sound.play('card_deal');
    }

    if (state.phase === 'showdown' && this.lastPhase !== 'showdown') {
      sound.play('pot_win');
    }
    this.lastPhase = state.phase;

    if (state.active_player_id === myId && this.lastActiveId !== myId) {
      sound.play('turn_chime');
    }
    this.lastActiveId = state.active_player_id;

    this.drawStaticTable();
    this.rebuildTableEntities(state);
  }

  public update(_time: number, deltaMs: number): void {
    this.animTime += Math.min(deltaMs / 1000, 0.05);
    const state = this.latestState;
    if (!state || !this.pulseGfx) return;

    // Subtle pulsing neon highlight ring around the active seat
    this.pulseGfx.clear();
    const activeSeat = state.seats.find((s) => s.is_active);
    if (activeSeat) {
      const pos = this.computeSeatPosition(state, activeSeat.seat_index);
      const pulse = 0.55 + 0.45 * Math.sin(this.animTime * 6.0);
      this.pulseGfx.lineStyle(3.5, 0xffd93d, pulse);
      this.pulseGfx.strokeRoundedRect(pos.x - 84, pos.y - 34, 168, 68, 12);
    }
  }

  private drawStaticTable(): void {
    const g = this.tableGfx;
    g.clear();

    const w = this.scale.width;
    const h = this.scale.height;
    const cx = w * 0.5;
    const cy = h * 0.48;

    const accentA =
      this.themeId === 'synthwave' ? 0xff4fd8 : this.themeId === 'farewell' ? 0xffd166 : 0x38f9ff;
    const accentB = this.themeId === 'farewell' ? 0x06d6a0 : 0xff2e88;

    // Velvet casino lounge floor
    g.fillStyle(0x070c1b, 1);
    g.fillRect(0, 0, w, h);

    // Subtle neon floor grid behind table
    g.lineStyle(1, accentA, 0.08);
    for (let x = 0; x <= w; x += 48) g.lineBetween(x, 0, x, h);
    for (let y = 0; y <= h; y += 48) g.lineBetween(0, y, w, y);

    // Drop shadow under table
    g.fillStyle(0x02040a, 0.72);
    g.fillRoundedRect(cx - 472, cy - 232, 944, 480, 232);

    // Outer padded midnight leather rail with 3D top specular highlight bevel
    g.fillStyle(0x0f1428, 1);
    g.fillRoundedRect(cx - 462, cy - 232, 924, 468, 228);
    g.fillStyle(0x1b2340, 1);
    g.fillRoundedRect(cx - 460, cy - 238, 920, 460, 226);
    g.lineStyle(3.5, accentA, 0.85);
    g.strokeRoundedRect(cx - 460, cy - 238, 920, 460, 226);

    // Inner neon trim ring + recessed felt lip shadow
    g.lineStyle(2, accentB, 0.65);
    g.strokeRoundedRect(cx - 434, cy - 208, 868, 408, 200);

    // Lush retro emerald-teal felt surface with layered overhead casino spotlight shading!
    g.fillStyle(0x094637, 1);
    g.fillRoundedRect(cx - 422, cy - 196, 844, 384, 188);
    g.fillStyle(0x0e614c, 0.85);
    g.fillRoundedRect(cx - 398, cy - 176, 796, 344, 168);
    g.fillStyle(0x147d62, 0.65);
    g.fillRoundedRect(cx - 340, cy - 142, 680, 276, 134);
    g.fillStyle(0x1c9979, 0.28);
    g.fillEllipse(cx, cy - 12, 460, 190);

    // Golden betting line ellipse inside felt
    g.lineStyle(1.6, 0xffd93d, 0.42);
    g.strokeRoundedRect(cx - 344, cy - 134, 688, 260, 126);
  }

  private computeSeatPosition(
    state: PokerStateSnapshot,
    seatIndex: number,
  ): { x: number; y: number; betX: number; betY: number; isBottomHero: boolean } {
    const w = this.scale.width;
    const h = this.scale.height;
    const cx = w * 0.5;
    const cy = h * 0.48;
    const n = Math.max(1, state.seats.length);

    // Rotate oval so my seat always sits at bottom-center (angle = PI/2)
    const mySeatIdx = state.seats.findIndex((s) => s.player_id === this.myId);
    const relativeIdx = mySeatIdx >= 0 ? (seatIndex - mySeatIdx + n) % n : seatIndex;
    const angle = Math.PI / 2 + (relativeIdx / n) * Math.PI * 2;

    const rx = 478;
    const ry = 250;
    const x = cx + Math.cos(angle) * rx;
    const y = cy + Math.sin(angle) * ry;

    // Bet chip pile sits slightly inward toward table center
    const betX = cx + Math.cos(angle) * (rx * 0.68);
    const betY = cy + Math.sin(angle) * (ry * 0.62);

    return {
      x: Phaser.Math.Clamp(x, 100, w - 100),
      y: Phaser.Math.Clamp(y, 56, h - 66),
      betX,
      betY,
      isBottomHero: mySeatIdx >= 0 && relativeIdx === 0,
    };
  }

  private rebuildTableEntities(state: PokerStateSnapshot): void {
    this.dynamicContainer.removeAll(true);

    const w = this.scale.width;
    const h = this.scale.height;
    const cx = w * 0.5;
    const cy = h * 0.48;

    const g = this.add.graphics();
    this.dynamicContainer.add(g);

    // 1. Felt Center Watermark & Phase Label
    const phaseLabel = state.phase.replace('_', ' ').toUpperCase();
    const watermark = this.add
      .text(cx, cy - 114, `MIAMI HOLD'EM '84  •  ${phaseLabel}`, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: '#6ee7c8',
      })
      .setOrigin(0.5)
      .setAlpha(0.72);
    this.dynamicContainer.add(watermark);

    // 2. Central Pot Chip Stack & Counter
    this.drawChipStack(g, cx - 72, cy - 82, 0xffd93d, 0xff2e88, 5);
    g.fillStyle(0x060d1f, 0.88);
    g.fillRoundedRect(cx - 56, cy - 97, 152, 30, 15);
    g.lineStyle(1.6, 0xffd93d, 0.85);
    g.strokeRoundedRect(cx - 56, cy - 97, 152, 30, 15);
    const potText = this.add
      .text(cx + 20, cy - 82, `POT  $${state.pot}`, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffd93d',
      })
      .setOrigin(0.5);
    this.dynamicContainer.add(potText);

    // 3. 5 Community Card Slots (Flop / Turn / River)
    const cardW = 74;
    const cardH = 104;
    const gap = 14;
    const startX = cx - ((cardW * 5 + gap * 4) / 2) + cardW / 2;
    const boardY = cy + 2;

    for (let i = 0; i < 5; i++) {
      const cardX = startX + i * (cardW + gap);
      const card = state.community_cards[i];
      if (card) {
        this.drawPlayingCard(g, cardX, boardY, cardW, cardH, card);
      } else {
        // Subtle empty felt slot outline
        g.lineStyle(1.5, 0x7ef9ff, 0.25);
        g.strokeRoundedRect(cardX - cardW / 2, boardY - cardH / 2, cardW, cardH, 8);
      }
    }

    // 4. Live Action Ticker beneath community cards
    const latestLog = state.action_log[state.action_log.length - 1] ?? '';
    if (latestLog) {
      const logText = this.add
        .text(cx, cy + 78, latestLog.toUpperCase(), {
          fontFamily: '"Space Grotesk", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: '#d8e9ff',
        })
        .setOrigin(0.5);
      this.dynamicContainer.add(logText);
    }

    // 5. Render All Seats Around the Oval
    for (const seat of state.seats) {
      this.drawSeat(g, state, seat);
    }
  }

  private drawSeat(
    g: Phaser.GameObjects.Graphics,
    state: PokerStateSnapshot,
    seat: PokerSeatView,
  ): void {
    const pos = this.computeSeatPosition(state, seat.seat_index);
    const colNum = hexToNum(seat.player_color, 0x38f9ff);
    const dimmed = seat.folded || seat.busted;

    // Seat Plate
    const plateW = 160;
    const plateH = 60;
    g.fillStyle(0x081024, dimmed ? 0.62 : 0.94);
    g.fillRoundedRect(pos.x - plateW / 2, pos.y - plateH / 2, plateW, plateH, 10);
    g.lineStyle(seat.is_active ? 2.5 : 1.5, seat.is_active ? 0xffd93d : colNum, dimmed ? 0.35 : 0.9);
    g.strokeRoundedRect(pos.x - plateW / 2, pos.y - plateH / 2, plateW, plateH, 10);

    // Avatar color pill
    g.fillStyle(colNum, dimmed ? 0.45 : 1);
    g.fillRoundedRect(pos.x - plateW / 2 + 8, pos.y - 16, 30, 30, 6);
    const initTxt = this.add
      .text(pos.x - plateW / 2 + 23, pos.y - 1, seat.player_initials, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: '9px',
        fontStyle: 'bold',
        color: '#050a18',
      })
      .setOrigin(0.5);
    this.dynamicContainer.add(initTxt);

    // Name & Chips
    const nameTxt = this.add
      .text(pos.x - plateW / 2 + 45, pos.y - 17, seat.player_name.slice(0, 12), {
        fontFamily: '"Space Grotesk", sans-serif',
        fontSize: '12px',
        fontStyle: 'bold',
        color: dimmed ? '#7a8baa' : '#f4f8ff',
      })
      .setOrigin(0, 0);
    const chipTxt = this.add
      .text(
        pos.x - plateW / 2 + 45,
        pos.y + 1,
        seat.busted ? 'BUSTED' : `$${seat.chips}`,
        {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
          color: seat.busted ? '#ff4d6d' : '#4dff88',
        },
      )
      .setOrigin(0, 0);
    this.dynamicContainer.add([nameTxt, chipTxt]);

    // Last action pill on bottom edge of seat plate
    if (seat.last_action && !seat.busted) {
      const actColor =
        seat.last_action === 'FOLD'
          ? '#ff4d6d'
          : seat.last_action.includes('ALL-IN')
            ? '#ffd93d'
            : seat.last_action.includes('RAISE') || seat.last_action.includes('BET')
              ? '#ff4fd8'
              : '#38f9ff';
      const actTxt = this.add
        .text(pos.x, pos.y + plateH / 2 + 8, seat.last_action, {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '9px',
          fontStyle: 'bold',
          color: actColor,
          backgroundColor: 'rgba(5,10,24,0.85)',
          padding: { x: 5, y: 2 },
        })
        .setOrigin(0.5, 0);
      this.dynamicContainer.add(actTxt);
    }

    // Dealer (D) Puck
    if (seat.is_dealer) {
      const dx = pos.x + plateW / 2 + 10;
      const dy = pos.y - 14;
      g.fillStyle(0xffd93d, 1);
      g.fillCircle(dx, dy, 11);
      g.lineStyle(1.5, 0x050a18, 1);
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

    // Street Bet Chip Stack pushed onto felt
    if (seat.current_bet > 0) {
      this.drawChipStack(g, pos.betX - 24, pos.betY, colNum, 0xffffff, 3);
      const betTxt = this.add
        .text(pos.betX - 10, pos.betY, `$${seat.current_bet}`, {
          fontFamily: '"Orbitron", sans-serif',
          fontSize: '11px',
          fontStyle: 'bold',
          color: '#ffd93d',
          backgroundColor: 'rgba(5,10,24,0.78)',
          padding: { x: 4, y: 1 },
        })
        .setOrigin(0, 0.5);
      this.dynamicContainer.add(betTxt);
    }

    // Hole Cards (Extra-Large for Bottom Hero, Compact for Opponents!)
    if (!seat.busted && !seat.folded) {
      if (pos.isBottomHero && seat.hole_cards) {
        const cw = 64;
        const ch = 92;
        const cardY = pos.y - 68;
        this.drawPlayingCard(g, pos.x - 36, cardY, cw, ch, seat.hole_cards[0]);
        this.drawPlayingCard(g, pos.x + 36, cardY, cw, ch, seat.hole_cards[1]);

        if (state.my_best_hand) {
          const handPill = this.add
            .text(pos.x, cardY - 58, state.my_best_hand, {
              fontFamily: '"Orbitron", sans-serif',
              fontSize: '11px',
              fontStyle: 'bold',
              color: '#4dff88',
              backgroundColor: 'rgba(5,10,24,0.88)',
              padding: { x: 8, y: 3 },
            })
            .setOrigin(0.5);
          this.dynamicContainer.add(handPill);
        }
      } else {
        const cw = 36;
        const ch = 52;
        const cardY = pos.y - plateH / 2 - 26;
        if (seat.hole_cards) {
          this.drawPlayingCard(g, pos.x - 20, cardY, cw, ch, seat.hole_cards[0]);
          this.drawPlayingCard(g, pos.x + 20, cardY, cw, ch, seat.hole_cards[1]);
          if (seat.hand_label) {
            const hl = this.add
              .text(pos.x, cardY - 34, seat.hand_label, {
                fontFamily: '"Orbitron", sans-serif',
                fontSize: '9px',
                fontStyle: 'bold',
                color: '#ffd93d',
                backgroundColor: 'rgba(5,10,24,0.9)',
                padding: { x: 5, y: 2 },
              })
              .setOrigin(0.5);
            this.dynamicContainer.add(hl);
          }
        } else {
          this.drawCardBack(g, pos.x - 19, cardY, cw, ch);
          this.drawCardBack(g, pos.x + 19, cardY, cw, ch);
        }
      }
    }
  }

  private drawPlayingCard(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
    card: Card,
  ): void {
    // Card shadow
    g.fillStyle(0x02060f, 0.52);
    g.fillRoundedRect(cx - w / 2 + 3, cy - h / 2 + 4, w, h, 7);

    // Crisp cream card face
    g.fillStyle(0xf8fafc, 1);
    g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 7);
    g.lineStyle(1.6, 0x38f9ff, 0.85);
    g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 7);

    const { glyph, color } = suitGlyph(card.suit);
    const rankStr = rankLabel(card.rank);
    const isSmall = w < 48;

    const topRank = this.add
      .text(cx - w / 2 + (isSmall ? 5 : 7), cy - h / 2 + (isSmall ? 3 : 5), rankStr, {
        fontFamily: '"Orbitron", sans-serif',
        fontSize: isSmall ? '11px' : '16px',
        fontStyle: 'bold',
        color,
      })
      .setOrigin(0, 0);

    const centerSuit = this.add
      .text(cx, cy + (isSmall ? 6 : 8), glyph, {
        fontFamily: 'serif',
        fontSize: isSmall ? '20px' : '34px',
        color,
      })
      .setOrigin(0.5);

    this.dynamicContainer.add([topRank, centerSuit]);
  }

  private drawCardBack(
    g: Phaser.GameObjects.Graphics,
    cx: number,
    cy: number,
    w: number,
    h: number,
  ): void {
    g.fillStyle(0x02060f, 0.45);
    g.fillRoundedRect(cx - w / 2 + 2, cy - h / 2 + 3, w, h, 5);
    g.fillStyle(0x16244f, 1);
    g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 5);
    g.lineStyle(1.4, 0xff2e88, 0.85);
    g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 5);
    g.lineStyle(1, 0x38f9ff, 0.55);
    g.strokeRoundedRect(cx - w / 2 + 4, cy - h / 2 + 4, w - 8, h - 8, 3);
  }

  private drawChipStack(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    color: number,
    stripe: number,
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const cy = y - i * 3.5;
      g.fillStyle(color, 1);
      g.fillEllipse(x, cy, 18, 9);
      g.lineStyle(1.2, stripe, 0.85);
      g.strokeEllipse(x, cy, 18, 9);
    }
  }
}
