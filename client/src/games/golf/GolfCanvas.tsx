import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { GolfStateSnapshot, MemberView, ThemeId } from '../../types/protocol';
import { GolfScene } from './GolfScene';

interface GolfCanvasProps {
  golf: GolfStateSnapshot;
  members: MemberView[];
  myId: string | null;
  theme: ThemeId;
  companyName: string;
  onSubmitShot: (power: number, aim: number) => void;
}

export function GolfCanvas({
  golf,
  members,
  myId,
  theme,
  companyName,
  onSubmitShot,
}: GolfCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<GolfScene | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const submitRef = useRef(onSubmitShot);
  submitRef.current = onSubmitShot;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    container.innerHTML = '';

    const scene = new GolfScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme, companyName, members, {
      onSubmitShot: (power, aim) => submitRef.current(power, aim),
    });

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: 1280,
      height: 720,
      backgroundColor: '#071a20',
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
    scene.setBridge(myId, theme, companyName, members, {
      onSubmitShot: (power, aim) => submitRef.current(power, aim),
    });
    scene.syncState(golf, myId);
  }, [golf, members, myId, theme, companyName]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
