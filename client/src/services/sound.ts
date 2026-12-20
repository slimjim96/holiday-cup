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
  | 'lap_chime'
  | 'card_deal'
  | 'chip_bet'
  | 'check_tap'
  | 'fold_whoosh'
  | 'pot_win';

/**
 * SoundManager supports drop-in Adobe Firefly audio assets placed in:
 *   client/public/assets/sfx/<name>.mp3  (or .ogg)
 * If a custom Firefly asset isn't present yet, it synthesizes crisp 80s Web Audio SFX.
 */
class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private customBuffers = new Map<SfxName, AudioBuffer | null>();
  private loading = new Set<SfxName>();

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
