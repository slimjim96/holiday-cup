import type { ThemeId } from '../types/protocol';

export type SfxName =
  | 'click'
  | 'meter_lock'
  | 'swing'
  | 'bounce'
  | 'bunker'
  | 'water'
  | 'tree'
  | 'hole_in_one'
  | 'turn_chime'
  | 'fanfare'
  | 'crowd_cheer'
  | 'podium_fanfare'
  | 'bowl_roll'
  | 'pin_crash'
  | 'gutter'
  | 'strike'
  | 'spare'
  | 'race_beep'
  | 'race_go'
  | 'turbo_boost'
  | 'crash'
  | 'oil_spin'
  | 'car_bump'
  | 'tire_squeal'
  | 'lap_chime'
  | 'card_deal'
  | 'chip_bet'
  | 'check_tap'
  | 'fold_whoosh'
  | 'pot_win';

export type BgmTrack = 'lobby' | 'golf' | 'bowling' | 'racing' | 'poker' | 'party' | 'podium';

/**
 * SoundManager supports drop-in Adobe Firefly audio assets placed in:
 *   client/public/assets/sfx/<name>.mp3
 *   client/public/assets/music/<track>.mp3 (and optional lobby_<theme>.mp3)
 *
 * When a custom Firefly asset isn't present yet, it synthesizes crisp 80s Web Audio
 * fallbacks for both SFX and subtle background synth loops.
 */
class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmEnabled = false;
  private currentBgmTrack: BgmTrack = 'lobby';
  private currentTheme: ThemeId = 'synthwave';

  private customBuffers = new Map<SfxName, AudioBuffer | null>();
  private loading = new Set<SfxName>();

  private bgmAudioEl: HTMLAudioElement | null = null;
  private bgmLoadedKey: string | null = null;
  private bgmMissingKeys = new Set<string>();
  private synthLoopTimer: number | null = null;
  private synthStep = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  public setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    if (!enabled) {
      this.stopBgmPlayback();
    } else {
      void this.syncBgm(this.currentBgmTrack, this.currentTheme);
    }
  }

  public async syncBgm(track: BgmTrack, theme: ThemeId): Promise<void> {
    this.currentBgmTrack = track;
    this.currentTheme = theme;
    if (!this.bgmEnabled) {
      this.stopBgmPlayback();
      return;
    }

    const candidates =
      track === 'lobby' ? [`lobby_${theme}`, 'lobby'] : [track, 'lobby'];

    for (const key of candidates) {
      if (this.bgmMissingKeys.has(key)) continue;
      if (this.bgmLoadedKey === key && this.bgmAudioEl) {
        if (this.bgmAudioEl.paused) {
          void this.bgmAudioEl.play().catch(() => {});
        }
        return;
      }
      const ok = await this.tryStartBgmFile(key);
      if (ok) return;
    }

    // No custom Firefly .mp3 found yet -> play gentle 80s procedural synth pad loop
    this.stopFileBgm();
    this.startProceduralBgm();
  }

  private async tryStartBgmFile(key: string): Promise<boolean> {
    try {
      const url = `/assets/music/${key}.mp3`;
      const resp = await fetch(url, { method: 'HEAD' });
      const ct = resp.headers.get('content-type') || '';
      if (!resp.ok || !ct.includes('audio')) {
        this.bgmMissingKeys.add(key);
        return false;
      }
      if (!this.bgmEnabled) return true;
      this.stopProceduralBgm();
      this.stopFileBgm();
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = 0.28;
      this.bgmAudioEl = audio;
      this.bgmLoadedKey = key;
      await audio.play().catch(() => {});
      return true;
    } catch {
      this.bgmMissingKeys.add(key);
      return false;
    }
  }

  private stopFileBgm(): void {
    if (this.bgmAudioEl) {
      this.bgmAudioEl.pause();
      this.bgmAudioEl.currentTime = 0;
      this.bgmAudioEl = null;
      this.bgmLoadedKey = null;
    }
  }

  private startProceduralBgm(): void {
    if (this.synthLoopTimer !== null || typeof window === 'undefined') return;
    // Gentle low-volume 80s arpeggio pad that shifts chord progression per context
    const chordsByTrack: Record<BgmTrack, number[][]> = {
      lobby: [
        [220, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 329.63],
        [196.0, 246.94, 293.66, 392.0],
        [164.81, 196.0, 246.94, 329.63],
      ],
      golf: [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 329.63],
        [196.0, 246.94, 293.66, 392.0],
      ],
      bowling: [
        [196.0, 246.94, 293.66, 349.23],
        [220.0, 261.63, 329.63, 392.0],
        [261.63, 329.63, 392.0, 440.0],
        [196.0, 246.94, 293.66, 392.0],
      ],
      racing: [
        [220.0, 261.63, 329.63, 440.0],
        [246.94, 293.66, 369.99, 493.88],
        [261.63, 329.63, 392.0, 523.25],
        [196.0, 246.94, 293.66, 392.0],
      ],
      poker: [
        [174.61, 207.65, 261.63, 311.13],
        [196.0, 233.08, 293.66, 349.23],
        [164.81, 196.0, 246.94, 293.66],
        [146.83, 174.61, 220.0, 261.63],
      ],
      party: [
        [261.63, 329.63, 392.0, 523.25],
        [293.66, 349.23, 440.0, 587.33],
        [196.0, 246.94, 293.66, 392.0],
        [220.0, 261.63, 329.63, 440.0],
      ],
      podium: [
        [261.63, 329.63, 392.0, 523.25],
        [293.66, 369.99, 440.0, 587.33],
        [329.63, 392.0, 493.88, 659.25],
        [261.63, 329.63, 392.0, 523.25],
      ],
    };

    const tick = () => {
      if (!this.bgmEnabled) return;
      const ctx = this.ensureContext(true);
      if (!ctx) return;
      const prog = chordsByTrack[this.currentBgmTrack] ?? chordsByTrack.lobby;
      const chord = prog[Math.floor(this.synthStep / 4) % prog.length];
      const note = chord[this.synthStep % chord.length];
      const now = ctx.currentTime;

      // Soft pulsing synth arpeggio + subtle bass root every 4 beats
      this.tone(ctx, note, note, 0.24, 'triangle', 0.032, now);
      if (this.synthStep % 4 === 0) {
        this.tone(ctx, chord[0] * 0.5, chord[0] * 0.5, 0.55, 'sine', 0.045, now);
      }
      this.synthStep++;
    };

    tick();
    this.synthLoopTimer = window.setInterval(tick, 270);
  }

  private stopProceduralBgm(): void {
    if (this.synthLoopTimer !== null) {
      window.clearInterval(this.synthLoopTimer);
      this.synthLoopTimer = null;
    }
  }

  private stopBgmPlayback(): void {
    this.stopFileBgm();
    this.stopProceduralBgm();
  }

  private ensureContext(forBgm = false): AudioContext | null {
    if (!forBgm && this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public preloadFireflyAssets(): void {
    const names: SfxName[] = [
      'click',
      'meter_lock',
      'swing',
      'bounce',
      'bunker',
      'water',
      'tree',
      'hole_in_one',
      'turn_chime',
      'fanfare',
      'crowd_cheer',
      'podium_fanfare',
      'bowl_roll',
      'pin_crash',
      'gutter',
      'strike',
      'spare',
      'race_beep',
      'race_go',
      'turbo_boost',
      'crash',
      'oil_spin',
      'car_bump',
      'tire_squeal',
      'lap_chime',
      'card_deal',
      'chip_bet',
      'check_tap',
      'fold_whoosh',
      'pot_win',
    ];
    for (const name of names) {
      void this.tryLoadCustom(name);
    }
  }

  private async tryLoadCustom(name: SfxName): Promise<void> {
    if (this.customBuffers.has(name) || this.loading.has(name)) return;
    this.loading.add(name);
    try {
      const resp = await fetch(`/assets/sfx/${name}.mp3`);
      if (!resp.ok) {
        this.customBuffers.set(name, null);
        return;
      }
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('audio')) {
        this.customBuffers.set(name, null);
        return;
      }
      const ctx = this.ensureContext();
      if (!ctx) return;
      const arr = await resp.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.customBuffers.set(name, decoded);
    } catch {
      this.customBuffers.set(name, null);
    } finally {
      this.loading.delete(name);
    }
  }

  public play(name: SfxName): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const custom = this.customBuffers.get(name);
    if (custom) {
      const src = ctx.createBufferSource();
      src.buffer = custom;
      src.connect(ctx.destination);
      src.start();
      return;
    }

    // 80s Retro Web Audio Synth Fallbacks
    const now = ctx.currentTime;
    switch (name) {
      case 'click':
        this.tone(ctx, 640, 880, 0.06, 'square', 0.08, now);
        break;
      case 'meter_lock':
        this.tone(ctx, 520, 1040, 0.09, 'square', 0.11, now);
        break;
      case 'swing':
        this.noiseSweep(ctx, 0.16, 400, 1600, 0.16, now);
        this.tone(ctx, 220, 520, 0.11, 'triangle', 0.14, now);
        break;
      case 'bounce':
        this.tone(ctx, 260, 140, 0.08, 'triangle', 0.12, now);
        break;
      case 'bunker':
        this.noiseSweep(ctx, 0.22, 900, 260, 0.18, now);
        break;
      case 'water':
        this.noiseSweep(ctx, 0.35, 1400, 320, 0.2, now);
        this.tone(ctx, 420, 160, 0.26, 'sine', 0.12, now);
        break;
      case 'tree':
        this.tone(ctx, 180, 95, 0.12, 'sawtooth', 0.14, now);
        break;
      case 'turn_chime':
        this.tone(ctx, 523.25, 523.25, 0.1, 'square', 0.09, now);
        this.tone(ctx, 659.25, 659.25, 0.14, 'square', 0.09, now + 0.11);
        break;
      case 'hole_in_one':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
          this.tone(ctx, freq, freq, 0.16, 'square', 0.11, now + i * 0.09);
        });
        break;
      case 'fanfare':
        [440, 554.37, 659.25, 880].forEach((freq, i) => {
          this.tone(ctx, freq, freq, 0.18, 'triangle', 0.12, now + i * 0.1);
        });
        break;
      case 'crowd_cheer':
        this.noiseSweep(ctx, 0.8, 900, 1400, 0.1, now);
        [523.25, 659.25, 783.99].forEach((freq, i) => {
          this.tone(ctx, freq, freq * 1.02, 0.22, 'triangle', 0.08, now + i * 0.07);
        });
        break;
      case 'podium_fanfare':
        [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
          this.tone(ctx, freq, freq, i === 6 ? 0.55 : 0.16, 'triangle', 0.13, now + i * 0.11);
        });
        break;
      case 'bowl_roll':
        this.noiseSweep(ctx, 0.45, 190, 120, 0.12, now);
        this.tone(ctx, 110, 82, 0.35, 'triangle', 0.08, now);
        break;
      case 'pin_crash':
        this.noiseSweep(ctx, 0.28, 2200, 620, 0.22, now);
        this.tone(ctx, 920, 380, 0.14, 'square', 0.11, now);
        this.tone(ctx, 1240, 540, 0.12, 'triangle', 0.1, now + 0.05);
        break;
      case 'gutter':
        this.tone(ctx, 180, 75, 0.24, 'sawtooth', 0.12, now);
        break;
      case 'strike':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
          this.tone(ctx, freq, freq * 1.01, 0.18, 'square', 0.11, now + i * 0.08);
        });
        break;
      case 'spare':
        this.tone(ctx, 587.33, 587.33, 0.12, 'triangle', 0.12, now);
        this.tone(ctx, 880, 880, 0.2, 'triangle', 0.12, now + 0.11);
        break;
      case 'race_beep':
        this.tone(ctx, 440, 440, 0.13, 'square', 0.11, now);
        break;
      case 'race_go':
        this.tone(ctx, 880, 1175, 0.28, 'square', 0.13, now);
        break;
      case 'turbo_boost':
        this.tone(ctx, 260, 980, 0.28, 'sawtooth', 0.1, now);
        this.noiseSweep(ctx, 0.3, 600, 2600, 0.12, now);
        break;
      case 'crash':
        this.noiseSweep(ctx, 0.32, 1200, 180, 0.22, now);
        this.tone(ctx, 150, 55, 0.26, 'sawtooth', 0.16, now);
        break;
      case 'oil_spin':
        this.tone(ctx, 740, 320, 0.25, 'triangle', 0.11, now);
        this.tone(ctx, 520, 260, 0.22, 'sine', 0.09, now + 0.14);
        break;
      case 'car_bump':
        this.noiseSweep(ctx, 0.12, 700, 160, 0.16, now);
        this.tone(ctx, 120, 60, 0.12, 'square', 0.1, now);
        break;
      case 'tire_squeal':
        this.noiseSweep(ctx, 0.3, 2600, 1900, 0.05, now);
        this.tone(ctx, 980, 860, 0.3, 'triangle', 0.035, now);
        break;
      case 'lap_chime':
        [659.25, 880, 1174.66].forEach((freq, i) => {
          this.tone(ctx, freq, freq, 0.14, 'square', 0.1, now + i * 0.07);
        });
        break;
      case 'card_deal':
        this.noiseSweep(ctx, 0.08, 1800, 900, 0.12, now);
        this.tone(ctx, 520, 320, 0.05, 'triangle', 0.06, now);
        break;
      case 'chip_bet':
        this.tone(ctx, 1760, 2100, 0.05, 'sine', 0.09, now);
        this.tone(ctx, 2240, 1880, 0.06, 'sine', 0.08, now + 0.045);
        break;
      case 'check_tap':
        this.tone(ctx, 190, 110, 0.06, 'triangle', 0.12, now);
        this.tone(ctx, 190, 110, 0.06, 'triangle', 0.11, now + 0.09);
        break;
      case 'fold_whoosh':
        this.noiseSweep(ctx, 0.14, 900, 300, 0.1, now);
        break;
      case 'pot_win':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, i) => {
          this.tone(ctx, freq, freq, 0.16, 'triangle', 0.12, now + i * 0.08);
        });
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (startFreq !== endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private noiseSweep(
    ctx: AudioContext,
    duration: number,
    startFreq: number,
    endFreq: number,
    volume: number,
    startTime: number,
  ): void {
    const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(startFreq, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, endFreq), startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(startTime);
  }
}

export const sound = new SoundManager();
