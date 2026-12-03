import React, { useEffect, useRef, useState } from 'react';
import { VNeonEngine, type HudSnapshot } from './engine/VNeonEngine';
import { ChatConsole } from './ui/ChatConsole';
import { HeroHubModal } from './ui/HeroHubModal';
import { Hud } from './ui/Hud';
import { InventoryModal } from './ui/InventoryModal';
import { DebugOverlay, ErrorBoundary, GameOverModal, PauseModal } from './ui/OverlayModals';
import { TitleScreen } from './ui/TitleScreen';
import { WorldMapModal } from './ui/WorldMapModal';

type ActiveModal = 'none' | 'inventory' | 'hero' | 'map' | 'chat';

const VNeonAppShell: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VNeonEngine | null>(null);

  const [snap, setSnap] = useState<HudSnapshot | null>(null);
  const [modal, setModal] = useState<ActiveModal>('none');
  const [chatInit, setChatInit] = useState('');
  const [showDebug, setShowDebug] = useState(false);

  const modalRef = useRef<ActiveModal>('none');
  modalRef.current = modal;

  // Mount VNeonEngine ONCE — decoupled from React HUD re-renders!
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new VNeonEngine(el, (nextSnap) => {
      setSnap(nextSnap);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Keep engine informed whenever a modal opens/closes
  useEffect(() => {
    engineRef.current?.setModalOpen(modal !== 'none');
  }, [modal]);

  // Global UI hotkeys (E, J, M, T, /, F3, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const eng = engineRef.current;
      if (!eng) return;

      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (e.code === 'F3') {
        e.preventDefault();
        setShowDebug((v) => !v);
        return;
      }

      if (e.code === 'Escape') {
        if (modalRef.current !== 'none') {
          e.preventDefault();
          setModal('none');
          return;
        }
        if (snap?.state === 'playing') {
          e.preventDefault();
          eng.pauseGame();
        } else if (snap?.state === 'paused') {
          e.preventDefault();
          eng.resumeGame();
        }
        return;
      }

      if (inInput || snap?.state !== 'playing') return;

      if (e.code === 'KeyE') {
        e.preventDefault();
        setModal((m) => (m === 'inventory' ? 'none' : 'inventory'));
      } else if (e.code === 'KeyJ') {
        e.preventDefault();
        setModal((m) => (m === 'hero' ? 'none' : 'hero'));
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        setModal((m) => (m === 'map' ? 'none' : 'map'));
      } else if (e.code === 'KeyT' && modalRef.current === 'none') {
        e.preventDefault();
        setChatInit('');
        setModal('chat');
      } else if (e.key === '/' && modalRef.current === 'none') {
        e.preventDefault();
        setChatInit('/');
        setModal('chat');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snap?.state]);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#080d16]">
      {/* Isolated WebGL2 3D Viewport */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Title Screen */}
      {snap?.state === 'title' && (
        <TitleScreen
          onStartWorld={(opts) => {
            setModal('none');
            engineRef.current?.startNewWorld(opts);
          }}
          onContinueWorld={() => {
            setModal('none');
            engineRef.current?.continueSavedWorld();
          }}
        />
      )}

      {/* Active Gameplay HUD */}
      {snap && (snap.state === 'playing' || snap.state === 'paused') && (
        <Hud
          snap={snap}
          engineRef={engineRef}
          onOpenInventory={() => setModal('inventory')}
          onOpenHeroHub={() => setModal('hero')}
          onOpenMap={() => setModal('map')}
          onOpenChat={() => {
            setChatInit('');
            setModal('chat');
          }}
          onPause={() => engineRef.current?.pauseGame()}
        />
      )}

      {/* F3 Telemetry Overlay */}
      {snap && showDebug && snap.state !== 'title' && <DebugOverlay snap={snap} />}

      {/* Modals */}
      {snap && snap.state === 'playing' && modal === 'inventory' && (
        <InventoryModal snap={snap} engineRef={engineRef} onClose={() => setModal('none')} />
      )}
      {snap && snap.state === 'playing' && modal === 'hero' && (
        <HeroHubModal snap={snap} engineRef={engineRef} onClose={() => setModal('none')} />
      )}
      {snap && snap.state === 'playing' && modal === 'map' && (
        <WorldMapModal snap={snap} engineRef={engineRef} onClose={() => setModal('none')} />
      )}
      {snap && snap.state === 'playing' && modal === 'chat' && (
        <ChatConsole
          snap={snap}
          engineRef={engineRef}
          initialValue={chatInit}
          onClose={() => setModal('none')}
        />
      )}

      {/* Pause & Game Over */}
      {snap && snap.state === 'paused' && (
        <PauseModal
          snap={snap}
          engineRef={engineRef}
          onResume={() => engineRef.current?.resumeGame()}
          onReturnTitle={() => {
            setModal('none');
            engineRef.current?.returnToTitle();
          }}
        />
      )}

      {snap && snap.state === 'gameover' && (
        <GameOverModal
          snap={snap}
          onRespawn={() => engineRef.current?.respawnPlayer()}
          onReturnTitle={() => {
            setModal('none');
            engineRef.current?.returnToTitle();
          }}
        />
      )}
    </main>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <VNeonAppShell />
    </ErrorBoundary>
  );
}
