import { useEffect, useRef } from 'react';
import type { RacingStateSnapshot, ThemeId } from '../../types/protocol';
import { mountArcadeGame } from '../shared/ArcadeScene';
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
  touchPads: boolean;
  onTelemetry: (payload: RacingTelemetryPayload) => void;
}

export function RacingCanvas({
  racing,
  myId,
  spectateTargetId,
  theme,
  companyName,
  virtualControls,
  touchPads,
  onTelemetry,
}: RacingCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<RacingScene | null>(null);
  const telemetryRef = useRef(onTelemetry);
  telemetryRef.current = onTelemetry;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const scene = new RacingScene();
    sceneRef.current = scene;
    scene.setBridge(myId, spectateTargetId, theme, companyName, {
      onTelemetry: (p) => telemetryRef.current(p),
    });

    const unmount = mountArcadeGame(container, scene, '#09051d', { portraitOnPhones: true });
    return () => {
      unmount();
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

  useEffect(() => {
    sceneRef.current?.setGaugesOnTop(touchPads);
  }, [touchPads]);

  return (
    <div className="arcade-viewport-frame">
      <div
        ref={mountRef}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
      />
    </div>
  );
}
