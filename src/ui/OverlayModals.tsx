import React, { useState } from 'react';
import {
  Download,
  Home,
  Keyboard,
  Play,
  RotateCcw,
  Save,
  Users,
  X,
} from 'lucide-react';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

export const APP_VERSION = '5.0.0';

interface PauseModalProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  onResume: () => void;
  onReturnTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  snap,
  engineRef,
  onResume,
  onReturnTitle,
}) => {
  const [showControls, setShowControls] = useState(false);
  const [showCoop, setShowCoop] = useState(false);
  const [roomCode, setRoomCode] = useState(snap.multiplayer.roomId || 'VNEON-1');
  const [playerName, setPlayerName] = useState(snap.multiplayer.playerName || 'Игрок');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/78 p-4">
      <div className="obsidian-panel-solid flex w-full max-w-[440px] flex-col gap-3 rounded-sm p-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-wider text-white uppercase">
              Пауза
            </h2>
            <p className="font-mono-num text-[11px] text-slate-400">
              {snap.archetypeLabelRu} · Сид {snap.seed} · v{APP_VERSION}
            </p>
          </div>
          <button
            type="button"
            onClick={onResume}
            className="bevel-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-slate-300"
            aria-label="Продолжить"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {showControls ? (
          <div className="flex flex-col gap-2 text-xs text-slate-200">
            {[
              ['WASD / Стрелки', 'Передвижение (2×W — бег)'],
              ['Пробел / 2×Пробел', 'Прыжок / Полёт в Творческом режиме'],
              ['ЛКМ / ПКМ', 'Добыча или атака / Установка блока или еда'],
              ['V / C / X / R', 'Рывок / Фазовый блинк / Импульс / Перегрузка'],
              ['E / J / M / T', 'Инвентарь / Центр Героя / Карта / Консоль'],
              ['F5 / F3 / N', 'Камера 1–3 лицо / Отладка / Звук'],
            ].map(([k, desc]) => (
              <div
                key={k}
                className="flex items-center justify-between border-b border-slate-800/80 py-1.5"
              >
                <span className="font-mono-num font-bold text-cyan-300">{k}</span>
                <span className="text-right text-slate-300">{desc}</span>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setShowControls(false)}
              className="bevel-btn mt-2 cursor-pointer rounded-xs py-2 text-xs font-bold text-white"
            >
              Назад
            </button>
          </div>
        ) : showCoop ? (
          <div className="flex flex-col gap-3 text-xs">
            <div className="rounded-xs border border-slate-800 bg-slate-900/90 p-3 text-slate-300">
              Статус: <strong className="text-cyan-300">{snap.multiplayer.statusText}</strong>
              {snap.multiplayer.connected && ` · Игроков рядом: ${snap.multiplayer.peerCount}`}
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Имя героя</span>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                className="rounded-xs border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white outline-none focus:border-cyan-400"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Код комнаты</span>
              <input
                type="text"
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                className="font-mono-num rounded-xs border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-cyan-200 outline-none focus:border-cyan-400"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {snap.multiplayer.connected ? (
                <button
                  type="button"
                  onClick={() => engineRef.current?.disconnectRoom()}
                  className="cursor-pointer rounded-xs border border-rose-500 bg-rose-600/80 py-2 font-bold text-white"
                >
                  Отключиться
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => engineRef.current?.connectRoom(roomCode, playerName)}
                  className="bevel-primary cursor-pointer rounded-xs py-2 font-bold text-slate-950"
                >
                  Войти в комнату
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCoop(false)}
                className="bevel-btn cursor-pointer rounded-xs py-2 font-bold text-white"
              >
                Назад
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={onResume}
              className="bevel-primary flex cursor-pointer items-center justify-center gap-2 rounded-xs py-2.5 font-display text-sm font-bold tracking-wider text-slate-950 uppercase"
            >
              <Play className="h-4 w-4 fill-slate-950" />
              Продолжить игру
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => engineRef.current?.saveCurrentWorld(false)}
                className="bevel-btn flex cursor-pointer items-center justify-center gap-1.5 rounded-xs py-2 text-xs font-semibold text-emerald-200"
              >
                <Save className="h-3.5 w-3.5" />
                Сохранить мир
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.saveCurrentWorld(true)}
                className="bevel-btn flex cursor-pointer items-center justify-center gap-1.5 rounded-xs py-2 text-xs font-semibold text-cyan-200"
              >
                <Download className="h-3.5 w-3.5" />
                Экспорт JSON
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setShowCoop(true)}
                className="bevel-btn flex cursor-pointer items-center justify-center gap-1.5 rounded-xs py-2 text-xs font-semibold text-slate-200"
              >
                <Users className="h-3.5 w-3.5" />
                Мультиплеер
              </button>
              <button
                type="button"
                onClick={() => setShowControls(true)}
                className="bevel-btn flex cursor-pointer items-center justify-center gap-1.5 rounded-xs py-2 text-xs font-semibold text-slate-200"
              >
                <Keyboard className="h-3.5 w-3.5" />
                Управление
              </button>
            </div>

            <button
              type="button"
              onClick={onReturnTitle}
              className="mt-1 flex cursor-pointer items-center justify-center gap-2 rounded-xs border border-rose-800/80 bg-rose-950/50 py-2 text-xs font-semibold text-rose-200 hover:border-rose-500"
            >
              <Home className="h-3.5 w-3.5" />
              Выйти в главное меню
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export const GameOverModal: React.FC<{
  snap: HudSnapshot;
  onRespawn: () => void;
  onReturnTitle: () => void;
}> = ({ snap, onRespawn, onReturnTitle }) => (
  <div className="fixed inset-0 z-40 flex items-center justify-center bg-rose-950/65 p-4">
    <div className="obsidian-panel-solid flex w-full max-w-[390px] flex-col items-center gap-4 rounded-sm border-rose-500/70 p-6 text-center">
      <h2 className="font-display text-2xl font-extrabold tracking-wider text-rose-400 uppercase">
        Герой пал
      </h2>
      <p className="text-xs text-slate-300">{snap.deathReason || 'Здоровье иссякло'}</p>
      <div className="flex w-full flex-col gap-2">
        <button
          type="button"
          onClick={onRespawn}
          className="bevel-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xs py-2.5 font-display text-sm font-bold text-slate-950 uppercase"
        >
          <RotateCcw className="h-4 w-4" />
          Возродиться на площади
        </button>
        <button
          type="button"
          onClick={onReturnTitle}
          className="bevel-btn w-full cursor-pointer rounded-xs py-2 text-xs font-semibold text-slate-200"
        >
          Главное меню
        </button>
      </div>
    </div>
  </div>
);

export const DebugOverlay: React.FC<{ snap: HudSnapshot }> = ({ snap }) => (
  <div className="obsidian-panel font-mono-num pointer-events-none fixed top-14 left-3.5 z-20 flex flex-col gap-0.5 rounded-xs px-3 py-2 text-[11px] text-cyan-200">
    <div className="font-bold text-white">Minecraft by Neon · vNeon 5.0 Remake (v{APP_VERSION})</div>
    <div>
      FPS: {snap.fps} · Чанки: {snap.loadedChunks} · Мобы: {snap.mobCount} ·{' '}
      {snap.isSoftwareGl ? 'Software GL' : 'Hardware WebGL2'}
    </div>
    <div>
      XYZ: {snap.x}, {snap.y}, {snap.z} · Биом: {snap.biomeRu}
    </div>
    <div>
      Сид: {snap.seed} · Режим: {snap.mode} · Undo: {snap.undoCount}
    </div>
  </div>
);

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[#080d16] p-6 text-slate-100">
          <div className="obsidian-panel-solid max-w-md rounded-sm p-6">
            <h1 className="font-display text-lg font-bold text-rose-400">
              Сбой рендеринга vNeon 5.0
            </h1>
            <p className="mt-2 text-xs text-slate-300">{this.state.error.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="bevel-primary mt-4 cursor-pointer rounded-xs px-4 py-2 text-xs font-bold text-slate-950"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
