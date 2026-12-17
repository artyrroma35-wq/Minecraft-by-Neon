import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { signInWithGoogle, signOutGoogle, sanitizeCloudRoomCode } from '../firebase';
import {
  MultiplayerClient,
  type CloudRoomPageCursor,
  type CloudRoomSummary,
} from '../engine/multiplayerClient';
import { DimensionId } from '../game/world';
import { tDimension } from '../game/i18n';
import { GoogleSignInButton } from './GoogleSignInButton';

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
  const isPublic = false;
  const [rooms, setRooms] = useState<CloudRoomSummary[]>([]);
  const [roomsCursor, setRoomsCursor] = useState<CloudRoomPageCursor | null>(null);
  const [hasMoreRooms, setHasMoreRooms] = useState(false);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [loadingMoreRooms, setLoadingMoreRooms] = useState(false);
  const [deletingRoomId, setDeletingRoomId] = useState<string | null>(null);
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
      setRoomsCursor(null);
      setHasMoreRooms(false);
      return;
    }
    setLoadingRooms(true);
    try {
      const page = await MultiplayerClient.listUserRoomsPage(null);
      setRooms(page.items);
      setRoomsCursor(page.nextCursor);
      setHasMoreRooms(page.hasMore);
    } catch (err) {
      console.warn('Не удалось загрузить список облачных комнат:', err);
    } finally {
      setLoadingRooms(false);
    }
  }, [authUser]);

  const fetchMoreRooms = useCallback(async () => {
    if (!authUser || !roomsCursor || !hasMoreRooms || loadingMoreRooms) return;
    setLoadingMoreRooms(true);
    try {
      const page = await MultiplayerClient.listUserRoomsPage(roomsCursor);
      setRooms((prev) => {
        const seen = new Set(prev.map((r) => r.roomId));
        const next = [...prev];
        for (const item of page.items) {
          if (!seen.has(item.roomId)) next.push(item);
        }
        return next;
      });
      setRoomsCursor(page.nextCursor);
      setHasMoreRooms(page.hasMore);
    } catch (err) {
      console.warn('Не удалось загрузить следующую страницу комнат:', err);
    } finally {
      setLoadingMoreRooms(false);
    }
  }, [authUser, roomsCursor, hasMoreRooms, loadingMoreRooms]);

  const handleDeleteRoom = async (targetRoomId: string) => {
    if (!authUser || deletingRoomId) return;
    setDeletingRoomId(targetRoomId);
    try {
      if (connected && roomId === targetRoomId) {
        onDisconnect();
      }
      await MultiplayerClient.deleteUserRoom(targetRoomId);
      setRooms((prev) => prev.filter((r) => r.roomId !== targetRoomId));
    } catch (err) {
      console.warn('Не удалось удалить облачную комнату:', err);
      setAuthError('Не удалось удалить облачную комнату. Попробуйте ещё раз.');
    } finally {
      setDeletingRoomId(null);
    }
  };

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
      setRoomsCursor(null);
      setHasMoreRooms(false);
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
          <div className="mb-4 bg-[#1c1c1c] border-2 border-[#3f3f3f] px-3 py-3 text-xs text-[#c6c6c6] text-center">
            Проверка облачной авторизации...
          </div>
        ) : !authUser ? (
          <div className="mb-4 bg-[#1c1c1c] border-2 border-[#4a4a4a] p-4 flex flex-col gap-3">
            {roomId && (
              <div className="bg-black/35 border border-[#4a4a4a] px-3 py-1.5 text-xs text-[#ffdf6b] flex items-center justify-between">
                <span>Целевая комната:</span>
                <strong className="font-mono-num text-white">{roomId}</strong>
              </div>
            )}
            <div className="text-xs text-[#d4d4d4] leading-relaxed">
              Войдите через Google, чтобы создавать общие миры и играть с друзьями с любых устройств (ПК, телефон), из разных сетей и с разных аккаунтов. Все постройки и чат синхронизируются в реальном времени через облако.
            </div>
            <div className="flex justify-center pt-1">
              <GoogleSignInButton
                testId="mp-google-signin-btn"
                label="Войти через Google для сетевой игры"
                loading={signingIn}
                onClick={() => void handleGoogleSignIn()}
                className="w-full"
              />
            </div>
          </div>
        ) : (
          <>
            {/* Signed-in account bar */}
            <div className="mb-3 bg-[#1c1c1c] border border-[#3f3f3f] px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#5a9649] shrink-0" />
                <span className="text-[#d4d4d4] truncate">
                  Аккаунт: <strong className="text-white">{authUser.displayName || authUser.email}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleGoogleSignOut()}
                className="text-[11px] text-[#a8a8a8] hover:text-white underline cursor-pointer shrink-0"
              >
                Сменить аккаунт
              </button>
            </div>

            {/* Connection status banner */}
            <div
              className={`mb-4 border-2 px-3 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                connected
                  ? 'bg-[#1d3319] border-[#4b803e] text-[#d4ecd0]'
                  : 'bg-[#1c1c1c] border-[#3f3f3f] text-[#c6c6c6]'
              }`}
            >
              <div className="flex flex-col gap-0.5">
                <span className="font-semibold">
                  {connected
                    ? `● В комнате «${roomId}» · Игроков онлайн: ${players.length + 1}`
                    : '○ Офлайн — введите код комнаты или выберите мир из списка ниже'}
                </span>
                {connected && (
                  <span className="text-[11px] text-[#b8deb2]">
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
                    className="bg-[#8f2424] hover:bg-[#a82c2c] border border-black px-2.5 py-1 font-pixel text-[10px] text-white cursor-pointer"
                  >
                    Выйти
                  </button>
                </div>
              )}
            </div>

            {/* Join / create room form */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2.5">
              <div>
                <label className="block text-[11px] text-[#c6c6c6] mb-1">Имя в мире</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={24}
                  className="w-full bg-[#121212] border border-[#4a4a4a] px-2.5 py-2 text-xs text-white outline-none focus:border-[#c6c6c6]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#c6c6c6] mb-1">Код комнаты (латиница/цифры)</label>
                <input
                  type="text"
                  value={roomInput}
                  onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                  maxLength={24}
                  placeholder="SURVIVAL-1"
                  className="w-full bg-[#121212] border border-[#4a4a4a] px-2.5 py-2 text-xs text-white outline-none focus:border-[#c6c6c6] font-mono-num"
                />
              </div>
            </div>

            <div className="mb-3 text-[11px] text-[#94a3b8]">
              Все облачные комнаты изолированы за вашим аккаунтом Google — доступ к чтению и записи есть только у вас.
            </div>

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
                title="Скопировать прямую ссылку на комнату"
              >
                {copiedLink ? 'Готово!' : 'Ссылка'}
              </button>
            </div>

            {/* Online players in current room */}
            {connected && (
              <div className="bg-[#1c1c1c] border-2 border-[#0e0e0e] p-3 mb-4">
                <div className="font-pixel text-xs text-[#8cc868] mb-2">
                  Активная сессия «{roomId}» ({players.length + 1})
                </div>
                <div className="flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center justify-between bg-black/35 px-2.5 py-1.5">
                    <span className="text-[#ffdf6b] font-bold">{playerName} (Вы)</span>
                    <span className="text-[11px] text-[#a0a0a0]">Онлайн</span>
                  </div>
                  {players.map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 bg-black/35 px-2.5 py-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 shrink-0" style={{ backgroundColor: p.color }} />
                        <span className="text-white truncate">{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-[#a0a0a0] font-mono-num">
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

            {/* Paginated owner-scoped cloud rooms from Firestore */}
            <div className="bg-[#1c1c1c] border-2 border-[#0e0e0e] p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-pixel text-xs text-[#e6e6e6]">Ваши облачные комнаты</span>
                <button
                  type="button"
                  onClick={() => void fetchRooms()}
                  className="text-[11px] text-[#a8a8a8] hover:text-white underline cursor-pointer"
                >
                  {loadingRooms ? 'Загрузка...' : 'Обновить'}
                </button>
              </div>
              {rooms.length === 0 ? (
                <p className="text-[11px] text-[#a0a0a0]">
                  У вас пока нет сохранённых облачных комнат — введите любой код выше, чтобы создать первую!
                </p>
              ) : (
                <div className="flex flex-col gap-1.5 max-h-44 overflow-y-auto">
                  {rooms.map((r) => (
                    <div
                      key={r.roomId}
                      className="flex items-center justify-between gap-2 bg-black/35 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="text-white font-bold font-mono-num">{r.roomId}</span>
                        <span className="text-[11px] text-[#a0a0a0] ml-2">
                          Сид: {r.seed}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={connecting || deletingRoomId === r.roomId}
                          onClick={() => void handleConnectSubmit(r.roomId)}
                          className="mc-btn px-2.5 py-0.5 text-[10px] cursor-pointer disabled:opacity-60"
                        >
                          Войти
                        </button>
                        <button
                          type="button"
                          disabled={connecting || deletingRoomId === r.roomId}
                          onClick={() => void handleDeleteRoom(r.roomId)}
                          className="bg-[#7f1d1d] hover:bg-[#991b1b] border border-black px-2 py-0.5 text-[10px] text-white cursor-pointer disabled:opacity-60"
                          title={`Удалить комнату ${r.roomId}`}
                        >
                          {deletingRoomId === r.roomId ? '...' : '✕'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {hasMoreRooms && (
                    <button
                      type="button"
                      disabled={loadingMoreRooms}
                      onClick={() => void fetchMoreRooms()}
                      className="mc-btn w-full py-1.5 text-[11px] cursor-pointer disabled:opacity-60 mt-1"
                    >
                      {loadingMoreRooms ? 'Загрузка...' : 'Загрузить ещё'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
