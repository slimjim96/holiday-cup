import Phaser from 'phaser';
import { ArcadeGraphics } from './ArcadeGraphics';

/** Logical canvas size every scene lays out against, whatever the real pixel density is. */
export const ARCADE_W = 1280;
export const ARCADE_H = 720;

const PORTRAIT_W = 560;
const PORTRAIT_BREAKPOINT_PX = 600;
const MAX_RENDER_SCALE = 2;
const SLOW_FRAME_MS = 24;
const SLOW_FRAMES_BEFORE_DOWNGRADE = 90;

/**
 * Base scene for the canvas games. Scenes draw in logical units (`viewW` x `viewH`) while the
 * backing canvas matches the physical pixels on screen, so shapes and text stay sharp on
 * high-density displays instead of being stretched up from 1280x720.
 */
export class ArcadeScene extends Phaser.Scene {
  protected viewW = ARCADE_W;
  protected viewH = ARCADE_H;
  protected renderScale = 1;
  private slowFrames = 0;
  private qualityLevel = 0;

  protected setupViewport(backgroundColor: string): void {
    this.viewW = this.registry.get('viewW') ?? ARCADE_W;
    this.viewH = this.registry.get('viewH') ?? ARCADE_H;
    this.renderScale = this.registry.get('renderScale') ?? 1;
    this.cameras.main
      .setBackgroundColor(backgroundColor)
      .setOrigin(0, 0)
      .setZoom(this.renderScale);

    const createText = this.add.text.bind(this.add);
    this.add.text = (x, y, text, style) => createText(x, y, text, style).setResolution(this.renderScale);
    this.add.graphics = (config) => this.add.existing(new ArcadeGraphics(this, config));

    this.events.on(Phaser.Scenes.Events.UPDATE, this.watchFrameTime, this);
  }

  /** Re-fits the backing canvas after the page is resized or moved to another display. */
  public setRenderScale(scale: number): void {
    if (!this.cameras?.main || Math.abs(scale - this.renderScale) < 0.02) return;
    this.renderScale = scale;
    this.registry.set('renderScale', scale);
    this.scale.setGameSize(Math.round(this.viewW * scale), Math.round(this.viewH * scale));
    this.cameras.main.setSize(this.scale.width, this.scale.height).setZoom(scale);
    const refresh = (objects: Phaser.GameObjects.GameObject[]) => {
      for (const obj of objects) {
        if (obj instanceof Phaser.GameObjects.Text) obj.setResolution(scale);
        else if (obj instanceof Phaser.GameObjects.Container) refresh(obj.list);
      }
    };
    refresh(this.children.list);
  }

  /** Called once if the device cannot keep up; scenes with optional effects switch them off here. */
  protected onReduceEffects(): void {}

  private watchFrameTime(_time: number, deltaMs: number): void {
    if (this.qualityLevel >= 2) return;
    // Ignore long stalls: those are tab switches, not a slow GPU.
    if (deltaMs > 250) return;
    this.slowFrames = Math.max(0, this.slowFrames + (deltaMs > SLOW_FRAME_MS ? 1 : -1));
    if (this.slowFrames < SLOW_FRAMES_BEFORE_DOWNGRADE) return;
    this.slowFrames = 0;
    this.qualityLevel += 1;
    if (this.qualityLevel === 1) {
      this.onReduceEffects();
    } else {
      this.registry.set('maxRenderScale', 1);
      this.setRenderScale(1);
    }
  }
}

interface ArcadeGameOptions {
  /** Lets the scene use a taller logical view on phones instead of a tiny letterboxed 16:9 one. */
  portraitOnPhones?: boolean;
}

/** Boots a scene inside `container` and returns a cleanup function. */
export function mountArcadeGame(
  container: HTMLElement,
  scene: ArcadeScene,
  backgroundColor: string,
  options: ArcadeGameOptions = {},
): () => void {
  container.innerHTML = '';
  const cssW = container.clientWidth || ARCADE_W;
  const cssH = container.clientHeight || ARCADE_H;
  const portrait = Boolean(options.portraitOnPhones) && cssW < PORTRAIT_BREAKPOINT_PX && cssH > cssW;
  const viewW = portrait ? PORTRAIT_W : ARCADE_W;
  const viewH = portrait ? Math.round((PORTRAIT_W * cssH) / cssW) : ARCADE_H;

  const fitScale = (max: number) => {
    const shown = Math.min(
      (container.clientWidth || viewW) / viewW,
      (container.clientHeight || viewH) / viewH,
    );
    return Phaser.Math.Clamp(shown * (window.devicePixelRatio || 1), 1, max);
  };
  const renderScale = fitScale(MAX_RENDER_SCALE);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: container,
    width: Math.round(viewW * renderScale),
    height: Math.round(viewH * renderScale),
    backgroundColor,
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    callbacks: {
      preBoot: (g) => {
        g.registry.set('viewW', viewW);
        g.registry.set('viewH', viewH);
        g.registry.set('renderScale', renderScale);
      },
    },
    scene: [scene],
  });

  let resizeTimer = 0;
  const observer = new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      scene.setRenderScale(fitScale(game.registry.get('maxRenderScale') ?? MAX_RENDER_SCALE));
    }, 180);
  });
  observer.observe(container);

  return () => {
    window.clearTimeout(resizeTimer);
    observer.disconnect();
    game.destroy(true);
    container.innerHTML = '';
  };
}
