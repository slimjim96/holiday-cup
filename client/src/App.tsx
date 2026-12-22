import { useEffect, useState } from 'react';
import { ApplesView } from './components/ApplesView';
import { BowlingHud } from './components/BowlingHud';
import { CupPodiumView } from './components/CupPodiumView';
import { GolfHud } from './components/GolfHud';
import { HeaderBar } from './components/HeaderBar';
import { LandingView } from './components/LandingView';
import { LobbyView } from './components/LobbyView';
import { PokerHud } from './components/PokerHud';
import { RacingHud } from './components/RacingHud';
import { ScattergoriesView } from './components/ScattergoriesView';
import { SeasonalBackdrop } from './components/SeasonalBackdrop';
import { sound, type BgmTrack } from './services/sound';
import { wsClient } from './services/wsClient';
import { applyThemeToDocument, getSeasonalDefaultTheme, getTheme } from './themes/themes';
import type { RoomSnapshot, ThemeId } from './types/protocol';

interface ToastItem {
  id: number;
  message: string;
  kind: 'notice' | 'error';
}

export function App() {
  const [wsStatus, setWsStatus] = useState<'connecting' | 'open' | 'closed'>('connecting');
  const [myId, setMyId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [previewTheme, setPreviewTheme] = useState<ThemeId>(() => getSeasonalDefaultTheme());
  const [muted, setMuted] = useState(false);
  const [bgmEnabled, setBgmEnabled] = useState(false);
  const [crtEnabled, setCrtEnabled] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const initialRoomCode = (() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().slice(0, 6);
  })();

  const activeTheme: ThemeId = room ? room.config.theme : previewTheme;

  const pushToast = (message: string, kind: 'notice' | 'error' = 'notice') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  };

  useEffect(() => {
    applyThemeToDocument(activeTheme);
    const titlePrefix = room ? room.config.event_name : getTheme(activeTheme).defaultEventTitle;
    document.title = `${titlePrefix} — Corporate Retro Arcade`;
  }, [activeTheme, room?.config.event_name]);

  useEffect(() => {
    sound.preloadFireflyAssets();
    wsClient.connect();

    const unsubStatus = wsClient.onStatus((status) => {
      setWsStatus(status);
      if (status === 'closed') {
        setRoom((prev) => {
          if (prev) {
            pushToast('Server disconnected — returned to home screen.', 'error');
          }
          return null;
        });
        setMyId(null);
      }
    });
    const unsubMsg = wsClient.onMessage((msg) => {
      switch (msg.type) {
        case 'welcome':
          setMyId(msg.member_id);
          setRoom(msg.room);
          sound.play('fanfare');
          break;
        case 'room_state':
          setRoom(msg.room);
          break;
        case 'notice':
          pushToast(msg.message, 'notice');
          break;
        case 'error':
          pushToast(msg.message, 'error');
          break;
        case 'pong':
          break;
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, []);

  const activeBgmTrack: BgmTrack = !room || room.phase === 'lobby'
    ? 'lobby'
    : room.phase === 'podium'
      ? 'podium'
      : room.scattergories || room.apples
        ? 'party'
        : room.poker
          ? 'poker'
          : room.racing
            ? 'racing'
            : room.bowling
              ? 'bowling'
              : 'golf';

  useEffect(() => {
    void sound.syncBgm(activeBgmTrack, activeTheme);
  }, [activeBgmTrack, activeTheme, bgmEnabled]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    sound.setMuted(next);
  };

  const handleToggleBgm = () => {
    const next = !bgmEnabled;
    setBgmEnabled(next);
    sound.setBgmEnabled(next);
  };

  const handlePlayAgain = () => {
    sound.play('fanfare');
    wsClient.send({ type: 'start_game' });
  };

  const handleLeaveRoom = () => {
    sound.play('click');
    wsClient.send({ type: 'leave_room' });
    setRoom(null);
    setMyId(null);
  };

  return (
    <div className={`app-shell ${crtEnabled ? 'crt-enabled' : ''}`} data-motif={getTheme(activeTheme).phaser.motif}>
      <div className="retro-grid-bg" />
      {/* The canvas games cover the page and bring their own weather */}
      {!(room?.golf || room?.bowling || room?.racing || room?.poker) && (
        <SeasonalBackdrop themeId={activeTheme} />
      )}

      <HeaderBar
        room={room}
        themeId={activeTheme}
        wsStatus={wsStatus}
        muted={muted}
        bgmEnabled={bgmEnabled}
        crtEnabled={crtEnabled}
        onToggleMute={handleToggleMute}
        onToggleBgm={handleToggleBgm}
        onToggleCrt={() => setCrtEnabled((v) => !v)}
        onLeaveRoom={handleLeaveRoom}
      />

      {!room ? (
        <LandingView
          initialRoomCode={initialRoomCode}
          previewTheme={previewTheme}
          onPreviewThemeChange={(t) => {
            sound.play('click');
            setPreviewTheme(t);
          }}
          onCreateRoom={(payload) => {
            sound.play('click');
            wsClient.send({ type: 'create_room', ...payload });
          }}
          onJoinRoom={(payload) => {
            sound.play('click');
            wsClient.send({ type: 'join_room', ...payload });
          }}
        />
      ) : room.phase === 'lobby' ? (
        <LobbyView
          room={room}
          myId={myId}
          onUpdateConfig={(patch) => {
            sound.play('click');
            wsClient.send({ type: 'update_config', ...patch });
          }}
          onUpdateAppearance={(patch) => {
            sound.play('click');
            wsClient.send({ type: 'update_appearance', ...patch });
          }}
          onToggleRole={(role) => {
            sound.play('click');
            wsClient.send({ type: 'toggle_role', role });
          }}
          onStartGame={() => {
            sound.play('fanfare');
            wsClient.send({ type: 'start_game' });
          }}
          onShowPodium={() => {
            sound.play('podium_fanfare');
            wsClient.send({ type: 'show_podium' });
          }}
        />
      ) : room.phase === 'podium' ? (
        <CupPodiumView
          room={room}
          myId={myId}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : room.scattergories ? (
        <ScattergoriesView
          room={room}
          myId={myId}
          onSubmitAnswers={(answers) => {
            wsClient.send({ type: 'scatter_submit_answers', answers });
          }}
          onToggleObjection={(category_index, target_player_id) => {
            wsClient.send({ type: 'scatter_toggle_objection', category_index, target_player_id });
          }}
          onAdvance={() => {
            sound.play('click');
            wsClient.send({ type: 'scatter_advance' });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : room.apples ? (
        <ApplesView
          room={room}
          myId={myId}
          onSubmitCard={(card_id) => {
            wsClient.send({ type: 'apples_submit_card', card_id });
          }}
          onPickWinner={(submission_id) => {
            wsClient.send({ type: 'apples_pick_winner', submission_id });
          }}
          onAudienceVote={(submission_id) => {
            wsClient.send({ type: 'apples_audience_vote', submission_id });
          }}
          onAdvance={() => {
            sound.play('click');
            wsClient.send({ type: 'apples_advance' });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : room.poker ? (
        <PokerHud
          room={room}
          myId={myId}
          onAction={(action) => {
            wsClient.send({ type: 'poker_action', ...action });
          }}
          onNextHand={() => {
            sound.play('click');
            wsClient.send({ type: 'poker_next_hand' });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : room.racing ? (
        <RacingHud
          room={room}
          myId={myId}
          onTelemetry={(payload) => {
            wsClient.send({ type: 'racing_update', ...payload });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : room.bowling ? (
        <BowlingHud
          room={room}
          myId={myId}
          onSubmitRoll={(lane_x, power, spin) => {
            wsClient.send({ type: 'bowling_submit_roll', lane_x, power, spin });
          }}
          onAdvance={() => {
            sound.play('click');
            wsClient.send({ type: 'bowling_advance' });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      ) : (
        <GolfHud
          room={room}
          myId={myId}
          onSubmitShot={(power, aim) => {
            wsClient.send({ type: 'golf_submit_shot', power, aim });
          }}
          onAdvance={() => {
            sound.play('click');
            wsClient.send({ type: 'golf_advance' });
          }}
          onPlayAgain={handlePlayAgain}
          onReturnToLobby={() => {
            sound.play('click');
            wsClient.send({ type: 'return_to_lobby' });
          }}
        />
      )}

      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.message}
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
