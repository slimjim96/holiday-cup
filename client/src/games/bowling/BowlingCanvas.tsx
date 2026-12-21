import { useEffect, useRef } from 'react';
import type { BowlingStateSnapshot, MemberView, ThemeId } from '../../types/protocol';
import { mountArcadeGame } from '../shared/ArcadeScene';
import { BowlingScene } from './BowlingScene';

interface BowlingCanvasProps {
  bowling: BowlingStateSnapshot;
  members: MemberView[];
  myId: string | null;
  theme: ThemeId;
  companyName: string;
  onSubmitRoll: (laneX: number, power: number, spin: number) => void;
}

export function BowlingCanvas({
  bowling,
  members,
  myId,
  theme,
  companyName,
  onSubmitRoll,
}: BowlingCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BowlingScene | null>(null);
  const submitRef = useRef(onSubmitRoll);
  submitRef.current = onSubmitRoll;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const scene = new BowlingScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme, companyName, members, {
      onSubmitRoll: (laneX, power, spin) => submitRef.current(laneX, power, spin),
    });

    const unmount = mountArcadeGame(container, scene, '#070a1c', { portraitOnPhones: true });
    return () => {
      unmount();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setBridge(myId, theme, companyName, members, {
      onSubmitRoll: (laneX, power, spin) => submitRef.current(laneX, power, spin),
    });
    scene.syncState(bowling, myId);
  }, [bowling, members, myId, theme, companyName]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
