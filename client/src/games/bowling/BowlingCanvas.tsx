import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { BowlingStateSnapshot, ThemeId } from '../../types/protocol';
import { BowlingScene } from './BowlingScene';

interface BowlingCanvasProps {
  bowling: BowlingStateSnapshot;
  myId: string | null;
  theme: ThemeId;
  onSubmitRoll: (laneX: number, power: number, spin: number) => void;
}

export function BowlingCanvas({
  bowling,
  myId,
  theme,
  onSubmitRoll,
}: BowlingCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BowlingScene | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const submitRef = useRef(onSubmitRoll);
  submitRef.current = onSubmitRoll;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    container.innerHTML = '';

    const scene = new BowlingScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme, {
      onSubmitRoll: (laneX, power, spin) => submitRef.current(laneX, power, spin),
    });

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: 1280,
      height: 720,
      backgroundColor: '#070a1c',
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [scene],
    });
    gameRef.current = game;

    return () => {
      game.destroy(true);
      container.innerHTML = '';
      gameRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setBridge(myId, theme, {
      onSubmitRoll: (laneX, power, spin) => submitRef.current(laneX, power, spin),
    });
    scene.syncState(bowling, myId);
  }, [bowling, myId, theme]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
