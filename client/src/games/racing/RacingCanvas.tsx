import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { RacingStateSnapshot, ThemeId } from '../../types/protocol';
import { RacingScene, type RacingTelemetryPayload } from './RacingScene';

export interface VirtualRaceControls {
  left: boolean;
  right: boolean;
  gas: boolean;
  brake: boolean;
}

interface RacingCanvasProps {
  racing: RacingStateSnapshot;
  myId: string | null;
  spectateTargetId: string | null;
  theme: ThemeId;
  companyName: string;
  virtualControls: VirtualRaceControls;
  onTelemetry: (payload: RacingTelemetryPayload) => void;
}

export function RacingCanvas({
  racing,
  myId,
  spectateTargetId,
  theme,
  companyName,
  virtualControls,
  onTelemetry,
}: RacingCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RacingScene | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);
  const telemetryRef = useRef(onTelemetry);
  telemetryRef.current = onTelemetry;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    container.innerHTML = '';

    const scene = new RacingScene();
    sceneRef.current = scene;
    scene.setBridge(myId, spectateTargetId, theme, companyName, {
      onTelemetry: (p) => telemetryRef.current(p),
    });

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: container,
      width: 1280,
      height: 720,
      backgroundColor: '#09051d',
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
    scene.setBridge(myId, spectateTargetId, theme, companyName, {
      onTelemetry: (p) => telemetryRef.current(p),
    });
    scene.syncState(racing);
  }, [racing, myId, spectateTargetId, theme, companyName]);

  useEffect(() => {
    sceneRef.current?.setVirtualControls(virtualControls);
  }, [virtualControls]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
