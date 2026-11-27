import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { signInWithGoogle, signOutGoogle, sanitizeCloudRoomCode } from '../firebase';
import { MultiplayerClient, type CloudRoomSummary } from '../engine/multiplayerClient';
import { DimensionId } from '../game/world';
import { tDimension } from '../game/i18n';

interface RemotePlayerItem {
  id: string;
  name: string;
  color: string;
  dimension: DimensionId;
  x: number;
  y: number;
  z: number;
}

interface MultiplayerModalProps {
  authUser: User | null;
  authReady: boolean;
  connected: boolean;
  roomId: string;
  roomSeed: string;
  playerName: string;
  errorMessage: string | null;
  players: RemotePlayerItem[];
  onConnect: (roomId: string, playerName: string, isPublic: boolean) => Promise<void> | void;
  onDisconnect: () => void;
  onTeleportToPlayer: (x: number, y: number, z: number, dimension: DimensionId) => void;
  onClose: () => void;
}

export function MultiplayerModal({
  authUser,
  authReady,
  connected,
  roomId,
  roomSeed,
  playerName,
  errorMessage,
  players,
  onConnect,
  onDisconnect,
  onTeleportToPlayer,
  onClose,
}: MultiplayerModalProps) {
  const defaultName = authUser?.displayName?.split(' ')[0]?.slice(0, 18) || playerName || 'Стив';
  const [nameInput, setNameInput] = useState(defaultName);
  const [roomInput, setRoomInput] = useState(roomId || 'SURVIVAL-1');
  const [isPublic, setIsPublic] = useState(true);
  const [rooms, setRooms] = useState<CloudRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (authUser?.displayName && (!nameInput || nameInput === 'Стив')) {
      setNameInput(authUser.displayName.split(' ')[0].slice(0, 18));
    }
  }, [authUser, nameInput]);

  useEffect(() => {
    if (roomId) setRoomInput(roomId);
  }, [roomId]);

  const fetchRooms = useCallback(async () => {
    if (!authUser) {
      setRooms([]);
      return;
    }
    setLoadingRooms(true);
    try {
      const list = await MultiplayerClient.listPublicRooms();
      setRooms(list);
    } catch (err) {
      console.warn('Не удалось загрузить список облачных комнат:', err);
    } finally {
      setLoadingRooms(false);
    }
  }, [authUser]);

  useEffect(() => {
    if (authReady && authUser) {
      void fetchRooms();
    }
  }, [authReady, authUser, connected, fetchRooms]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Не удалось выполнить вход через Google. Разрешите всплывающие окна и попробуйте снова.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    if (connected) onDisconnect();
    try {
      await signOutGoogle();
      setRooms([]);
    } catch {
      // ignore
    }
  };

  const handleConnectSubmit = async (targetRoom = roomInput) => {
    if (!authUser) return;
    setConnecting(true);
    setAuthError(null);
    try {
      const cleanCode = sanitizeCloudRoomCode(targetRoom);
      setRoomInput(cleanCode);
      await onConnect(cleanCode, nameInput, isPublic);
    } finally {
      setConnecting(false);
    }
  };

  const handleCopyInvite = async () => {
    const code = sanitizeCloudRoomCode(connected ? roomId : roomInput);
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // Fallback copy via temporary input
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2400);
    }
  };

  const activeError = authError || errorMessage;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="mc-panel-dark w-full max-w-[580px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="multiplayer-modal"
      >
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Облачный мультиплеер
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">
              Глобальный кооператив через Firebase — работает между любыми устройствами, сетями и аккаунтами
            </p>
          </div>
          <button type="button" onClick={onClose} className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer shrink-0">
            Закрыть
          </button>
        </div>

        {activeError && (
          <div className="mb-3 bg-[#7f1d1d]/75 border-2 border-[#ef4444] px-3 py-2 text-xs text-[#fecaca]">
            {activeError}
          </div>
        )}

        {/* Google Account Auth Bar */}
        {!authReady ? (
          <div className="mb-4 bg-[#1e293b]/80 border-2 border-[#475569] px-3 py-3 text-xs text-[#cbd5e1] text-center">
            Проверка облачной авторизации...
          </div>
        ) : !authUser ? (
          <div className="mb-4 bg-[#1e293b]/90 border-2 border-[#38bdf8]/60 p-4 flex flex-col gap-3">
            {roomId && (
              <div className="bg-black/35 border border-[#38bdf8]/40 px-3 py-1.5 text-xs text-[#7dd3fc] flex items-center justify-between">
                <span>Целевая комната:</span>
                <strong className="font-mono-num text-white">{roomId}</strong>
              </div>
            )}
            <div className="text-xs text-[#e2e8f0] leading-relaxed">
              Войдите через Google, чтобы создавать общие миры и играть с друзьями с любых устройств (ПК, телефон), из разных сетей и с разных аккаунтов. Все постройки и чат синхронизируются в реальном времени через облако.
            </div>
            <button
              type="button"
              data-testid="mp-google-signin-btn"
              disabled={signingIn}
              onClick={() => void handleGoogleSignIn()}
              className="mc-btn-primary w-full py-2.5 px-4 font-pixel text-xs cursor-pointer disabled:opacity-60"
            >
              {signingIn ? 'Открываем окно Google...' : 'Войти через Google для сетевой игры'}
            </button>
          </div>
        ) : (
          <>
            {/* Signed-in account bar */}
            <div className="mb-3 bg-[#1e293b]/80 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#22c55e] shrink-0" />
                <span className="text-[#e2e8f0] truncate">
                  Аккаунт: <strong className="text-white">{authUser.displayName || authUser.email}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleGoogleSignOut()}
                className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer shrink-0"
              >
                Сменить аккаунт
              </button>
            </div>

            {/* Connection status banner */}
            <div
              className={`mb-4 border-2 px-3 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                connected
                  ? 'bg-[#14532d]/60 border-[#22c55e] text-[#dcfce7]'
                  : 'bg-[#1e293b]/80 border-[#475569] text-[#cbd5e1]'
              }`}
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold">
                  {connected
                    ? `● В комнате «${roomId}» · Игроков онлайн: ${players.length + 1}`
                    : '○ Офлайн — введите код комнаты или выберите мир из списка ниже'}
                </span>
                {connected && (
                  <span className="text-[11px] text-[#bbf7d0]/90">
                    Общий сид мира: {roomSeed} · Постройки и чат сохраняются в облаке
                  </span>
                )}
              </div>
              {connected && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite()}
                    className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                  >
                    {copiedLink ? 'Скопировано!' : 'Ссылка-инвайт'}
                  </button>
                  <button
                    type="button"
                    onClick={onDisconnect}
                    className="bg-[#991b1b] hover:bg-[#b91c1c] px-2.5 py-1 font-pixel text-[10px] text-white cursor-pointer"
                  >
                    Выйти
                  </button>
                </div>
              )}
            </div>

            {/* Join / create room form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2.5">
              <div>
                <label className="block text-[11px] text-[#cbd5e1] mb-1">Имя в мире</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={24}
                  className="w-full bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#4ade80]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#cbd5e1] mb-1">Код комнаты (латиница/цифры)</label>
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                  maxLength={24}
                  placeholder="SURVIVAL-1"
                  className="w-full bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#4ade80] font-mono-num"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1] mb-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="accent-[#4ade80]"
              />
              Публичная комната (отображается в общем списке серверов для друзей)
            </label>

            <div className="flex gap-2 mb-4">
              <button
                type="button"
                disabled={connecting}
                onClick={() => void handleConnectSubmit()}
                className="mc-btn mc-btn-primary flex-1 py-2.5 font-pixel text-xs cursor-pointer disabled:opacity-60"
              >
                {connecting
                  ? 'Подключение к облаку...'
                  : connected
                    ? 'Переподключиться / Сменить комнату'
                    : 'Подключиться / Создать комнату'}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="mc-btn px-3 py-2.5 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                title="Скопировать прямую ссылку на комнату для друзей"
              >
                {copiedLink ? 'Готово!' : 'Пригласить'}
              </button>
            </div>

            {/* Online players in current room */}
            {connected && (
              <div className="bg-[#23262e] border-2 border-black/60 p-3 mb-4">
                <div className="font-pixel text-xs text-[#4ade80] mb-2">
                  Игроки в комнате «{roomId}» ({players.length + 1})
                </div>
                <div className="flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center justify-between bg-black/35 px-2.5 py-1.5">
                    <span className="text-[#fde047] font-bold">{playerName} (Вы)</span>
                    <span className="text-[11px] text-[#94a3b8]">Онлайн</span>
                  </div>
                  {players.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 bg-black/35 px-2.5 py-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="text-white truncate">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-[#94a3b8] font-mono-num">
                          {tDimension(p.dimension)} · {p.x}, {p.z}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onTeleportToPlayer(p.x, p.y, p.z, p.dimension);
                            onClose();
                          }}
                          className="mc-btn px-2 py-0.5 font-pixel text-[10px] cursor-pointer"
                          title={`Телепортироваться к ${p.name}`}
                        >
                          ТП
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Active public cloud rooms from Firestore */}
            <div className="bg-[#23262e] border-2 border-black/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-pixel text-xs text-[#38bdf8]">Облачные комнаты (глобальный список)</span>
                <button
                  type="button"
                  onClick={() => void fetchRooms()}
                  className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer"
                >
                  {loadingRooms ? 'Загрузка...' : 'Обновить'}
                </button>
              </div>
              {rooms.length === 0 ? (
                <p className="text-[11px] text-[#94a3b8]">
                  Пока нет публичных комнат — введите любой код выше и создайте первый облачный мир!
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-36 overflow-y-auto">
                  {rooms.map((r) => (
                    <div
                      key={r.roomId}
                      className="flex items-center justify-between gap-2 bg-black/35 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="text-white font-bold font-mono-num">{r.roomId}</span>
                        <span className="text-[11px] text-[#94a3b8] ml-2">
                          Хост: {r.hostName} · Сид: {r.seed}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={connecting}
                        onClick={() => void handleConnectSubmit(r.roomId)}
                        className="mc-btn px-2.5 py-0.5 text-[10px] cursor-pointer shrink-0"
                      >
                        Войти
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
