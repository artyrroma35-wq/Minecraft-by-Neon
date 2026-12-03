import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { SavedWorldData } from '../engine/MinecraftEngine';
import {
  clearServiceAccessToken,
  signInToGoogleService,
} from '../firebase';
import {
  createDriveWorldFile,
  deleteDriveFile,
  downloadDriveWorldFile,
  DriveAuthError,
  ensureMinecraftFolder,
  formatDriveFileSize,
  formatDriveWorldFileName,
  isMinecraftWorldFile,
  isScreenshotImageFile,
  listDriveFiles,
  renameDriveFile,
  stripWorldFileExtension,
  updateDriveWorldFile,
  uploadDriveScreenshot,
  type DriveFileEntry,
} from '../services/googleDrive';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleDriveModalProps {
  authUser: User | null;
  accessToken: string | null;
  currentSeed: string;
  currentDay: number;
  isPlayingWorld: boolean;
  onExportWorld: () => SavedWorldData | null;
  onImportWorld: (data: SavedWorldData, label: string) => boolean;
  onCaptureScreenshot: () => Promise<Blob | null>;
  onClose: () => void;
}

type PendingConfirmAction =
  | { kind: 'delete'; file: DriveFileEntry }
  | { kind: 'overwrite'; file: DriveFileEntry }
  | { kind: 'rename'; file: DriveFileEntry; nextName: string };

function formatModifiedDate(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function GoogleDriveModal({
  authUser,
  accessToken,
  currentSeed,
  currentDay,
  isPlayingWorld,
  onExportWorld,
  onImportWorld,
  onCaptureScreenshot,
  onClose,
}: GoogleDriveModalProps) {
  const [folderId, setFolderId] = useState<string | null>(null);
  const [files, setFiles] = useState<DriveFileEntry[]>([]);
  const [scopeAll, setScopeAll] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [worldNameInput, setWorldNameInput] = useState(`Мир ${currentSeed} (День ${currentDay})`);
  const [loadingList, setLoadingList] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmAction | null>(null);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof DriveAuthError) {
      clearServiceAccessToken('drive');
      setErrorMessage(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setErrorMessage(msg || 'Произошла ошибка при обращении к Google Диску.');
  }, []);

  const refreshFiles = useCallback(
    async (token: string, targetFolderId?: string | null, queryStr = searchText, allDrive = scopeAll) => {
      setLoadingList(true);
      setErrorMessage(null);
      try {
        const ensuredFolder = targetFolderId ?? (await ensureMinecraftFolder(token));
        setFolderId(ensuredFolder);
        const list = await listDriveFiles(token, ensuredFolder, {
          search: queryStr,
          scopeAll: allDrive,
        });
        setFiles(list);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingList(false);
      }
    },
    [handleApiError, scopeAll, searchText],
  );

  useEffect(() => {
    if (accessToken) {
      void refreshFiles(accessToken, folderId, searchText, scopeAll);
    } else {
      setFiles([]);
      setFolderId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, scopeAll]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInToGoogleService('drive');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage('Не удалось войти в Google Диск. Разрешите всплывающие окна и попробуйте снова.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleDisconnect = () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setPendingConfirm(null);
    clearServiceAccessToken('drive');
  };

  const handleSaveNewWorld = async () => {
    if (!accessToken) return;
    const snapshot = onExportWorld();
    if (!snapshot) {
      setErrorMessage('Не удалось экспортировать текущий мир.');
      return;
    }

    const targetFileName = formatDriveWorldFileName(worldNameInput);
    const existing = files.find(
      (f) => f.name.toLowerCase() === targetFileName.toLowerCase(),
    );
    // Require explicit confirmation before overwriting an existing file on Google Drive!
    if (existing) {
      setPendingConfirm({ kind: 'overwrite', file: existing });
      return;
    }

    setBusyAction('save');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const ensuredFolder = folderId ?? (await ensureMinecraftFolder(accessToken));
      setFolderId(ensuredFolder);
      const created = await createDriveWorldFile(accessToken, ensuredFolder, worldNameInput, snapshot);
      setStatusMessage(`Мир «${stripWorldFileExtension(created.name)}» сохранён в Google Диск!`);
      await refreshFiles(accessToken, ensuredFolder);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadScreenshot = async () => {
    if (!accessToken) return;
    setBusyAction('screenshot');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const blob = await onCaptureScreenshot();
      if (!blob) {
        throw new Error('Не удалось сделать скриншот 3D-экрана.');
      }
      const ensuredFolder = folderId ?? (await ensureMinecraftFolder(accessToken));
      setFolderId(ensuredFolder);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const fileName = `Minecraft_${currentSeed}_${stamp}.png`;
      await uploadDriveScreenshot(accessToken, ensuredFolder, fileName, blob);
      setStatusMessage(`Скриншот «${fileName}» загружен в Google Диск!`);
      await refreshFiles(accessToken, ensuredFolder);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleLoadWorld = async (file: DriveFileEntry) => {
    if (!accessToken) return;
    setBusyAction(`load:${file.id}`);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const snapshot = await downloadDriveWorldFile(accessToken, file.id);
      const ok = onImportWorld(snapshot, stripWorldFileExtension(file.name));
      if (!ok) {
        throw new Error('Не удалось загрузить этот файл мира.');
      }
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!accessToken || !pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusyAction(`confirm:${action.file.id}`);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      if (action.kind === 'delete') {
        await deleteDriveFile(accessToken, action.file.id);
        setStatusMessage(`Файл «${action.file.name}» удалён из Google Диска.`);
      } else if (action.kind === 'overwrite') {
        const snapshot = onExportWorld();
        if (!snapshot) throw new Error('Не удалось экспортировать текущий мир.');
        await updateDriveWorldFile(accessToken, action.file.id, snapshot);
        setStatusMessage(`Сохранение «${stripWorldFileExtension(action.file.name)}» обновлено в Google Диске!`);
      } else if (action.kind === 'rename') {
        const cleanName = isMinecraftWorldFile(action.file)
          ? formatDriveWorldFileName(action.nextName)
          : action.nextName.trim().slice(0, 80) || action.file.name;
        await renameDriveFile(accessToken, action.file.id, cleanName);
        setStatusMessage(`Файл переименован в «${cleanName}».`);
      }
      await refreshFiles(accessToken, folderId);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pendingConfirm) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Google Диск — Облачные миры"
    >
      <div
        className="mc-panel-dark relative w-full max-w-[640px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="gdrive-modal"
      >
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Google Диск · Облачные миры
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">
              Храните резервные копии миров и 3D-скриншоты на вашем Google Диске и загружайте на любом устройстве
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer shrink-0"
          >
            Закрыть
          </button>
        </div>

        {errorMessage && (
          <div className="mb-3 bg-[#7f1d1d]/80 border-2 border-[#ef4444] px-3 py-2 text-xs text-[#fecaca]">
            {errorMessage}
          </div>
        )}

        {statusMessage && (
          <div className="mb-3 bg-[#14532d]/80 border-2 border-[#22c55e] px-3 py-2 text-xs text-[#dcfce7]">
            {statusMessage}
          </div>
        )}

        {!accessToken ? (
          <div className="bg-[#1e293b]/90 border-2 border-[#38bdf8]/60 p-4 flex flex-col items-center gap-3.5 text-center">
            <div className="text-xs text-[#e2e8f0] leading-relaxed max-w-[480px]">
              Войдите отдельно в <strong>Google Диск</strong>, чтобы сохранять миры Minecraft в папку «Minecraft Миры», загружать их с других устройств и сохранять 3D-скриншоты. Запрашиваются только права доступа к Google Диску.
            </div>
            <GoogleSignInButton
              testId="gdrive-google-signin-btn"
              label="Войти в Google Диск"
              loading={signingIn}
              onClick={() => void handleGoogleSignIn()}
            />
          </div>
        ) : (
          <>
            {/* Connected Account Bar */}
            <div className="mb-3 bg-[#1e293b]/80 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#22c55e] shrink-0" />
                <span className="text-[#e2e8f0] truncate">
                  Google Диск: <strong className="text-white">{authUser?.email || authUser?.displayName || 'Подключено'}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={handleDisconnect}
                className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer shrink-0"
              >
                Отключить
              </button>
            </div>

            {/* Save World & Screenshot Panel */}
            <div className="bg-[#23262e] border-2 border-black/60 p-3 mb-4 flex flex-col gap-2.5">
              <div className="font-pixel text-xs text-[#4ade80]">
                Сохранить текущий мир в «Minecraft Миры»
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={worldNameInput}
                  onChange={(e) => setWorldNameInput(e.target.value)}
                  maxLength={60}
                  placeholder="Название сохранения мира..."
                  aria-label="Название сохранения мира"
                  className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#4ade80]"
                />
                <button
                  type="button"
                  data-testid="gdrive-save-world-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleSaveNewWorld()}
                  className="mc-btn-primary px-3.5 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {busyAction === 'save' ? 'Сохранение...' : 'Сохранить в Диск'}
                </button>
              </div>
              {isPlayingWorld && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                  <span className="text-[11px] text-[#cbd5e1]">
                    Также можно сохранить текущий кадр 3D-мира в PNG на ваш Google Диск:
                  </span>
                  <button
                    type="button"
                    data-testid="gdrive-screenshot-btn"
                    disabled={busyAction !== null}
                    onClick={() => void handleUploadScreenshot()}
                    className="mc-btn px-3 py-1.5 font-pixel text-[11px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {busyAction === 'screenshot' ? 'Загрузка...' : 'Скриншот → Диск'}
                  </button>
                </div>
              )}
            </div>

            {/* Search & Scope Controls */}
            <div className="flex flex-col sm:flex-row gap-2 mb-3">
              <div className="flex gap-1.5 flex-1">
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && accessToken) {
                      void refreshFiles(accessToken, folderId, searchText, scopeAll);
                    }
                  }}
                  placeholder="Поиск файлов на Google Диске..."
                  aria-label="Поиск файлов на Google Диске"
                  className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#38bdf8]"
                />
                <button
                  type="button"
                  disabled={loadingList}
                  onClick={() => void refreshFiles(accessToken, folderId, searchText, scopeAll)}
                  className="mc-btn px-3 py-1.5 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                >
                  {loadingList ? '...' : 'Найти'}
                </button>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setScopeAll(false)}
                  className={`${!scopeAll ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  Миры
                </button>
                <button
                  type="button"
                  onClick={() => setScopeAll(true)}
                  className={`${scopeAll ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap`}
                >
                  Весь Диск
                </button>
              </div>
            </div>

            {/* Files List */}
            <div className="bg-[#23262e] border-2 border-black/60 p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="font-pixel text-xs text-[#38bdf8]">
                  {scopeAll ? 'Файлы Google Диска' : 'Папка «Minecraft Миры»'} ({files.length})
                </span>
                <button
                  type="button"
                  onClick={() => void refreshFiles(accessToken, folderId, searchText, scopeAll)}
                  className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer"
                >
                  {loadingList ? 'Загрузка...' : 'Обновить'}
                </button>
              </div>

              {loadingList && files.length === 0 ? (
                <p className="text-xs text-[#94a3b8] py-4 text-center">Загрузка списка файлов...</p>
              ) : files.length === 0 ? (
                <p className="text-xs text-[#94a3b8] py-4 text-center">
                  {scopeAll
                    ? 'Файлы по запросу не найдены.'
                    : 'В папке «Minecraft Миры» пока пусто — нажмите «Сохранить в Диск» выше!'}
                </p>
              ) : (
                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                  {files.map((file) => {
                    const isWorld = isMinecraftWorldFile(file);
                    const isImage = isScreenshotImageFile(file);
                    const isRowBusy = busyAction === `load:${file.id}` || busyAction === `confirm:${file.id}`;
                    return (
                      <div
                        key={file.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-black/35 border border-white/10 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 text-[10px] font-pixel shrink-0 ${
                                isWorld
                                  ? 'bg-[#166534] text-[#bbf7d0]'
                                  : isImage
                                    ? 'bg-[#1e3a8a] text-[#bfdbfe]'
                                    : 'bg-[#334155] text-[#e2e8f0]'
                              }`}
                            >
                              {isWorld ? 'МИР' : isImage ? 'PNG' : 'ФАЙЛ'}
                            </span>
                            <span className="text-white font-semibold truncate">
                              {isWorld ? stripWorldFileExtension(file.name) : file.name}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#94a3b8] mt-0.5 font-mono-num">
                            {formatDriveFileSize(file.size)}
                            {file.modifiedTime ? ` · ${formatModifiedDate(file.modifiedTime)}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                          {isWorld && (
                            <>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => void handleLoadWorld(file)}
                                className="mc-btn-primary px-2.5 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                              >
                                {isRowBusy ? '...' : 'Загрузить'}
                              </button>
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => setPendingConfirm({ kind: 'overwrite', file })}
                                className="mc-btn px-2 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                                title="Перезаписать этот файл текущим миром"
                              >
                                Обновить
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              setPendingConfirm({
                                kind: 'rename',
                                file,
                                nextName: isWorld ? stripWorldFileExtension(file.name) : file.name,
                              })
                            }
                            className="mc-btn px-2 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                            title="Переименовать файл"
                          >
                            Имя
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setPendingConfirm({ kind: 'delete', file })}
                            className="bg-[#991b1b] hover:bg-[#b91c1c] px-2 py-1 font-pixel text-[10px] text-white cursor-pointer disabled:opacity-60"
                            title="Удалить файл с Google Диска"
                          >
                            Удалить
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* Explicit User Confirmation Dialog for all destructive / mutating Drive operations */}
        {pendingConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="Подтверждение действия на Google Диске"
            data-testid="drive-confirm-dialog"
          >
            <div className="mc-panel-dark w-full max-w-[440px] p-4 border-2 border-[#facc15] flex flex-col gap-3">
              <h3 className="font-pixel text-sm text-[#fde047]">
                {pendingConfirm.kind === 'delete'
                  ? 'Удалить файл из Google Диска?'
                  : pendingConfirm.kind === 'overwrite'
                    ? 'Перезаписать сохранение на Google Диске?'
                    : 'Переименовать файл на Google Диске?'}
              </h3>

              <p className="text-xs text-[#e2e8f0] leading-relaxed">
                {pendingConfirm.kind === 'delete' && (
                  <>
                    Вы уверены, что хотите безвозвратно удалить файл{' '}
                    <strong className="text-white">«{pendingConfirm.file.name}»</strong> с вашего Google Диска? Это действие нельзя отменить.
                  </>
                )}
                {pendingConfirm.kind === 'overwrite' && (
                  <>
                    Файл <strong className="text-white">«{pendingConfirm.file.name}»</strong> на вашем Google Диске будет перезаписан текущим состоянием мира (сид: {currentSeed}). Предыдущая версия файла будет заменена.
                  </>
                )}
                {pendingConfirm.kind === 'rename' && (
                  <>
                    Введите новое имя для файла{' '}
                    <strong className="text-white">«{pendingConfirm.file.name}»</strong> на Google Диске:
                  </>
                )}
              </p>

              {pendingConfirm.kind === 'rename' && (
                <input
                  type="text"
                  value={pendingConfirm.nextName}
                  onChange={(e) =>
                    setPendingConfirm({ ...pendingConfirm, nextName: e.target.value })
                  }
                  maxLength={70}
                  autoFocus
                  className="w-full bg-[#111318] border border-white/25 px-2.5 py-2 text-xs text-white outline-none focus:border-[#4ade80]"
                />
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="mc-btn px-3.5 py-2 font-pixel text-xs cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  data-testid="drive-confirm-proceed-btn"
                  onClick={() => void executeConfirmedAction()}
                  className={`${
                    pendingConfirm.kind === 'delete'
                      ? 'bg-[#b91c1c] hover:bg-[#dc2626] text-white'
                      : 'mc-btn-primary'
                  } px-3.5 py-2 font-pixel text-xs cursor-pointer`}
                >
                  {pendingConfirm.kind === 'delete'
                    ? 'Удалить навсегда'
                    : pendingConfirm.kind === 'overwrite'
                      ? 'Перезаписать'
                      : 'Переименовать'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
