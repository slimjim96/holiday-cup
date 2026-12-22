import { useEffect, useRef } from 'react';
import type { GolfStateSnapshot, MemberView, ThemeId } from '../../types/protocol';
import { mountArcadeGame } from '../shared/ArcadeScene';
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
  const submitRef = useRef(onSubmitShot);
  submitRef.current = onSubmitShot;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const scene = new GolfScene();
    sceneRef.current = scene;
    scene.setBridge(myId, theme, companyName, members, {
      onSubmitShot: (power, aim) => submitRef.current(power, aim),
    });

    const unmount = mountArcadeGame(container, scene, '#071a20', { portraitOnPhones: true });
    return () => {
      unmount();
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
