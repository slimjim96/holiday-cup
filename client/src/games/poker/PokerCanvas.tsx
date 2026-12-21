import { useEffect, useRef } from 'react';
import type { PokerStateSnapshot, ThemeId } from '../../types/protocol';
import { mountArcadeGame } from '../shared/ArcadeScene';
import { PokerScene } from './PokerScene';

interface PokerCanvasProps {
  poker: PokerStateSnapshot;
  myId: string | null;
  theme: ThemeId;
}

export function PokerCanvas({ poker, myId, theme }: PokerCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<PokerScene | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const scene = new PokerScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme);

    const unmount = mountArcadeGame(container, scene, '#070b18');
    return () => {
      unmount();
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
