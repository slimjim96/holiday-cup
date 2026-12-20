import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { PokerStateSnapshot, ThemeId } from '../../types/protocol';
import { PokerScene } from './PokerScene';

interface PokerCanvasProps {
  poker: PokerStateSnapshot;
  myId: string | null;
  theme: ThemeId;
}

export function PokerCanvas({ poker, myId, theme }: PokerCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<PokerScene | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    container.innerHTML = '';

    const scene = new PokerScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme);

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: 1280,
      height: 720,
      backgroundColor: '#070b18',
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
    scene.setBridge(myId, theme);
    scene.syncState(poker, myId);
  }, [poker, myId, theme]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
