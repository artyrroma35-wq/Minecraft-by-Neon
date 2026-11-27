import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import type { WorldWaypoint } from '../game/expansions';
import {
  clearServiceAccessToken,
  signInToGoogleService,
} from '../firebase';
import {
  appendSheetRows,
  buildInventoryRows,
  buildWaypointsRows,
  buildWorldStatsRow,
  createMinecraftSpreadsheet,
  getSpreadsheetMetadata,
  INVENTORY_SHEET_TITLE,
  listUserSpreadsheets,
  parseSpreadsheetIdFromInput,
  parseWaypointsFromSheetRows,
  readSheetValues,
  replaceSheetValues,
  SheetsAuthError,
  STATS_SHEET_TITLE,
  WAYPOINTS_SHEET_TITLE,
  type SheetInventorySlotLike,
  type SheetWorldStatsInput,
  type SpreadsheetMetadata,
  type SpreadsheetSummary,
} from '../services/googleSheets';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleSheetsModalProps {
  authUser: User | null;
  accessToken: string | null;
  worldStats: SheetWorldStatsInput;
  inventory: ReadonlyArray<SheetInventorySlotLike | null>;
  offhandSlot: SheetInventorySlotLike | null;
  waypoints: ReadonlyArray<WorldWaypoint>;
  onImportWaypoints: (waypoints: WorldWaypoint[]) => number;
  onBackToIntegrations?: () => void;
  onClose: () => void;
}

type PendingSheetsAction =
  | { kind: 'append_stats'; spreadsheetTitle: string; sheetTitle: string }
  | { kind: 'export_inventory'; spreadsheetTitle: string; sheetTitle: string; itemCount: number }
  | { kind: 'export_waypoints'; spreadsheetTitle: string; sheetTitle: string; waypointCount: number };

function formatDateRu(iso?: string): string {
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

export function GoogleSheetsModal({
  authUser,
  accessToken,
  worldStats,
  inventory,
  offhandSlot,
  waypoints,
  onImportWaypoints,
  onBackToIntegrations,
  onClose,
}: GoogleSheetsModalProps) {
  const [spreadsheets, setSpreadsheets] = useState<SpreadsheetSummary[]>([]);
  const [searchText, setSearchText] = useState('');
  const [newSheetTitle, setNewSheetTitle] = useState(`Minecraft Журнал (${worldStats.seed})`);
  const [urlInput, setUrlInput] = useState('');
  const [activeSpreadsheet, setActiveSpreadsheet] = useState<SpreadsheetMetadata | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('');
  const [previewRows, setPreviewRows] = useState<string[][]>([]);

  const [signingIn, setSigningIn] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingSheetsAction | null>(null);

  const handleApiError = useCallback((err: unknown) => {
    if (err instanceof SheetsAuthError) {
      clearServiceAccessToken('sheets');
      setErrorMessage(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    setErrorMessage(msg || 'Произошла ошибка при обращении к Google Таблицам.');
  }, []);

  const refreshSpreadsheets = useCallback(
    async (token: string, query = searchText) => {
      setLoadingList(true);
      setErrorMessage(null);
      try {
        const list = await listUserSpreadsheets(token, query);
        setSpreadsheets(list);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingList(false);
      }
    },
    [handleApiError, searchText],
  );

  const loadTabPreview = useCallback(
    async (token: string, spreadsheetId: string, tabTitle: string) => {
      if (!tabTitle) return;
      setLoadingSheet(true);
      setErrorMessage(null);
      try {
        const rows = await readSheetValues(token, spreadsheetId, tabTitle, 'A1:L60');
        setPreviewRows(rows);
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingSheet(false);
      }
    },
    [handleApiError],
  );

  const openSpreadsheet = useCallback(
    async (token: string, spreadsheetId: string, preferredTab?: string) => {
      setLoadingSheet(true);
      setErrorMessage(null);
      try {
        const meta = await getSpreadsheetMetadata(token, spreadsheetId);
        setActiveSpreadsheet(meta);
        const targetTab =
          (preferredTab && meta.sheets.some((s) => s.title === preferredTab) && preferredTab) ||
          meta.sheets[0]?.title ||
          '';
        setSelectedTab(targetTab);
        if (targetTab) {
          const rows = await readSheetValues(token, meta.spreadsheetId, targetTab, 'A1:L60');
          setPreviewRows(rows);
        } else {
          setPreviewRows([]);
        }
      } catch (err) {
        handleApiError(err);
      } finally {
        setLoadingSheet(false);
      }
    },
    [handleApiError],
  );

  useEffect(() => {
    if (accessToken) {
      void refreshSpreadsheets(accessToken, '');
    } else {
      setSpreadsheets([]);
      setActiveSpreadsheet(null);
      setSelectedTab('');
      setPreviewRows([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInToGoogleService('sheets');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMessage('Не удалось войти в Google Таблицы. Разрешите всплывающие окна и попробуйте снова.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = () => {
    clearServiceAccessToken('sheets');
    setActiveSpreadsheet(null);
    setSpreadsheets([]);
    setPreviewRows([]);
    setStatusMessage(null);
  };

  const handleCreateMinecraftJournal = async () => {
    if (!accessToken) return;
    setBusyAction('create');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const created = await createMinecraftSpreadsheet(accessToken, newSheetTitle);
      setActiveSpreadsheet(created);
      const firstTab = created.sheets[0]?.title || STATS_SHEET_TITLE;
      setSelectedTab(firstTab);
      setStatusMessage(`Таблица «${created.title}» создана в Google Таблицах.`);
      await Promise.all([
        refreshSpreadsheets(accessToken, searchText),
        loadTabPreview(accessToken, created.spreadsheetId, firstTab),
      ]);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenByUrl = async () => {
    if (!accessToken) return;
    const id = parseSpreadsheetIdFromInput(urlInput);
    if (!id) {
      setErrorMessage('Вставьте корректную ссылку Google Таблиц или её идентификатор.');
      return;
    }
    await openSpreadsheet(accessToken, id);
  };

  const handleTabChange = async (tabTitle: string) => {
    setSelectedTab(tabTitle);
    if (accessToken && activeSpreadsheet) {
      await loadTabPreview(accessToken, activeSpreadsheet.spreadsheetId, tabTitle);
    }
  };

  const resolvePreferredTab = (preferredName: string): string => {
    if (!activeSpreadsheet) return selectedTab;
    const exact = activeSpreadsheet.sheets.find((s) => s.title === preferredName);
    return exact ? exact.title : selectedTab || activeSpreadsheet.sheets[0]?.title || '';
  };

  const requestAppendStats = () => {
    if (!activeSpreadsheet) return;
    const targetTab = resolvePreferredTab(STATS_SHEET_TITLE);
    if (!targetTab) return;
    setPendingConfirm({
      kind: 'append_stats',
      spreadsheetTitle: activeSpreadsheet.title,
      sheetTitle: targetTab,
    });
  };

  const requestExportInventory = () => {
    if (!activeSpreadsheet) return;
    const targetTab = resolvePreferredTab(INVENTORY_SHEET_TITLE);
    if (!targetTab) return;
    const nonEmptyCount =
      inventory.filter((s) => s && s.count > 0).length + (offhandSlot && offhandSlot.count > 0 ? 1 : 0);
    setPendingConfirm({
      kind: 'export_inventory',
      spreadsheetTitle: activeSpreadsheet.title,
      sheetTitle: targetTab,
      itemCount: nonEmptyCount,
    });
  };

  const requestExportWaypoints = () => {
    if (!activeSpreadsheet) return;
    const targetTab = resolvePreferredTab(WAYPOINTS_SHEET_TITLE);
    if (!targetTab) return;
    setPendingConfirm({
      kind: 'export_waypoints',
      spreadsheetTitle: activeSpreadsheet.title,
      sheetTitle: targetTab,
      waypointCount: waypoints.length,
    });
  };

  const handleImportWaypointsClick = async () => {
    if (!accessToken || !activeSpreadsheet || !selectedTab) return;
    setBusyAction('import_waypoints');
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const targetTab = resolvePreferredTab(WAYPOINTS_SHEET_TITLE);
      const rows = await readSheetValues(accessToken, activeSpreadsheet.spreadsheetId, targetTab, 'A1:F200');
      const parsed = parseWaypointsFromSheetRows(rows);
      if (parsed.length === 0) {
        setErrorMessage(
          `На листе «${targetTab}» не найдено корректных меток (ожидаются столбцы: Название, X, Y, Z, Измерение, Цвет).`,
        );
        return;
      }
      const addedCount = onImportWaypoints(parsed);
      setStatusMessage(
        addedCount > 0
          ? `Импортировано меток в мир: ${addedCount} (из листа «${targetTab}»).`
          : `Все найденные метки (${parsed.length}) уже есть в вашем мире.`,
      );
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm || !accessToken || !activeSpreadsheet) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    setBusyAction(action.kind);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (action.kind === 'append_stats') {
        const row = buildWorldStatsRow(worldStats);
        await appendSheetRows(accessToken, activeSpreadsheet.spreadsheetId, action.sheetTitle, [row]);
        setStatusMessage(`Статистика мира добавлена на лист «${action.sheetTitle}».`);
      } else if (action.kind === 'export_inventory') {
        const rows = buildInventoryRows(inventory, offhandSlot);
        await replaceSheetValues(accessToken, activeSpreadsheet.spreadsheetId, action.sheetTitle, rows);
        setStatusMessage(`Инвентарь (${action.itemCount} слотов) записан на лист «${action.sheetTitle}».`);
      } else if (action.kind === 'export_waypoints') {
        const rows = buildWaypointsRows(waypoints);
        await replaceSheetValues(accessToken, activeSpreadsheet.spreadsheetId, action.sheetTitle, rows);
        setStatusMessage(`Метки мира (${action.waypointCount}) записаны на лист «${action.sheetTitle}».`);
      }
      setSelectedTab(action.sheetTitle);
      await loadTabPreview(accessToken, activeSpreadsheet.spreadsheetId, action.sheetTitle);
    } catch (err) {
      handleApiError(err);
    } finally {
      setBusyAction(null);
    }
  };

  const maxCols = previewRows.reduce((acc, row) => Math.max(acc, row.length), 0);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !pendingConfirm) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Google Таблицы — Журнал мира"
    >
      <div
        className="mc-panel-dark relative w-full max-w-[740px] max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-white"
        data-testid="gsheets-modal"
      >
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4 gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
              Google Таблицы · Журнал мира
            </h2>
            <p className="text-[11px] text-[#cbd5e1]">
              Ведите статистику сессий, выгружайте инвентарь и синхронизируйте метки координат с Google Таблицами
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onBackToIntegrations && (
              <button
                type="button"
                data-testid="gsheets-back-integrations-btn"
                onClick={onBackToIntegrations}
                className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
              >
                ← Интеграции
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
            >
              Закрыть
            </button>
          </div>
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
          <div className="bg-[#1e293b]/90 border-2 border-[#22c55e]/60 p-4 flex flex-col items-center gap-3.5 text-center">
            <div className="text-xs text-[#e2e8f0] leading-relaxed max-w-[500px]">
              Войдите отдельно в <strong>Google Таблицы</strong>, чтобы создавать таблицы «Minecraft Журнал», записывать статистику и инвентарь, а также обмениваться метками координат. Запрашиваются только права этого сервиса.
            </div>
            <GoogleSignInButton
              testId="gsheets-google-signin-btn"
              label="Войти в Google Таблицы"
              loading={signingIn}
              onClick={() => void handleGoogleSignIn()}
            />
          </div>
        ) : (
          <>
            {/* Account Bar */}
            <div className="mb-3 bg-[#1e293b]/80 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 bg-[#22c55e] shrink-0" />
                <span className="text-[#e2e8f0] truncate">
                  Google Таблицы:{' '}
                  <strong className="text-white">{authUser?.email || authUser?.displayName || 'Подключено'}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="text-[11px] text-[#94a3b8] hover:text-white underline cursor-pointer shrink-0"
              >
                Выйти
              </button>
            </div>

            {/* Create new or open by URL */}
            <div className="bg-[#23262e] border-2 border-black/60 p-3 mb-4 flex flex-col gap-2.5">
              <div className="font-pixel text-xs text-[#4ade80]">
                Создать новый журнал или открыть таблицу по ссылке
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Название новой таблицы..."
                  aria-label="Название новой таблицы"
                  className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-2 text-xs text-white outline-none focus:border-[#4ade80]"
                />
                <button
                  type="button"
                  data-testid="gsheets-create-btn"
                  disabled={busyAction !== null}
                  onClick={() => void handleCreateMinecraftJournal()}
                  className="mc-btn-primary px-3.5 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  {busyAction === 'create' ? 'Создание...' : 'Создать журнал'}
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1 border-t border-white/10">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Вставьте ссылку docs.google.com/spreadsheets/d/... или ID"
                  aria-label="Ссылка или ID Google Таблицы"
                  className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#38bdf8]"
                />
                <button
                  type="button"
                  disabled={loadingSheet || !urlInput.trim()}
                  onClick={() => void handleOpenByUrl()}
                  className="mc-btn px-3 py-1.5 font-pixel text-[11px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                >
                  Открыть по ID
                </button>
              </div>
            </div>

            {/* Active Spreadsheet Workspace */}
            {activeSpreadsheet && (
              <div className="bg-[#1b2230] border-2 border-[#22c55e]/50 p-3 mb-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="min-w-0">
                    <div className="font-pixel text-xs text-white truncate">
                      {activeSpreadsheet.title}
                    </div>
                    <div className="text-[11px] text-[#94a3b8]">
                      Листов: {activeSpreadsheet.sheets.length} · Сид: {worldStats.seed} · День {worldStats.dayCount}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-[#cbd5e1] flex items-center gap-1.5">
                      Лист:
                      <select
                        value={selectedTab}
                        onChange={(e) => void handleTabChange(e.target.value)}
                        aria-label="Выбор листа таблицы"
                        className="bg-[#0f172a] border border-white/25 px-2 py-1 text-xs text-white outline-none focus:border-[#4ade80]"
                      >
                        {activeSpreadsheet.sheets.map((s) => (
                          <option key={s.sheetId} value={s.title}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      disabled={loadingSheet}
                      onClick={() => void loadTabPreview(accessToken, activeSpreadsheet.spreadsheetId, selectedTab)}
                      className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                    >
                      Обновить
                    </button>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    data-testid="gsheets-append-stats-btn"
                    disabled={busyAction !== null}
                    onClick={requestAppendStats}
                    className="mc-btn-primary px-2.5 py-2 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                  >
                    + Статистика
                  </button>
                  <button
                    type="button"
                    data-testid="gsheets-export-inv-btn"
                    disabled={busyAction !== null}
                    onClick={requestExportInventory}
                    className="mc-btn px-2.5 py-2 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                  >
                    Инвентарь → Лист
                  </button>
                  <button
                    type="button"
                    data-testid="gsheets-export-wp-btn"
                    disabled={busyAction !== null}
                    onClick={requestExportWaypoints}
                    className="mc-btn px-2.5 py-2 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                  >
                    Метки → Лист
                  </button>
                  <button
                    type="button"
                    data-testid="gsheets-import-wp-btn"
                    disabled={busyAction !== null}
                    onClick={() => void handleImportWaypointsClick()}
                    className="mc-btn px-2.5 py-2 font-pixel text-[10px] cursor-pointer disabled:opacity-60"
                  >
                    Метки ← Лист
                  </button>
                </div>

                {/* Live Table Preview */}
                <div className="bg-[#0f131a] border border-white/15 max-h-[210px] overflow-auto">
                  {loadingSheet ? (
                    <div className="p-4 text-center text-xs text-[#94a3b8]">Загрузка ячеек листа...</div>
                  ) : previewRows.length === 0 ? (
                    <div className="p-4 text-center text-xs text-[#94a3b8]">
                      Лист «{selectedTab}» пока пуст. Запишите статистику, инвентарь или метки кнопками выше.
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-[11px]">
                      <tbody>
                        {previewRows.slice(0, 40).map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-[#1e293b] text-[#4ade80] font-semibold sticky top-0'
                                : 'border-t border-white/10 text-[#e2e8f0] hover:bg-white/5'
                            }
                          >
                            {Array.from({ length: Math.max(maxCols, row.length) }).map((_, cIdx) => (
                              <td key={cIdx} className="px-2 py-1 whitespace-nowrap border-r border-white/5">
                                {row[cIdx] ?? ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {/* User's Drive Spreadsheets Picker */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void refreshSpreadsheets(accessToken, searchText);
                  }}
                  placeholder="Поиск ваших Google Таблиц..."
                  aria-label="Поиск Google Таблиц"
                  className="flex-1 bg-[#111318] border border-white/20 px-2.5 py-1.5 text-xs text-white outline-none focus:border-[#4ade80]"
                />
                <button
                  type="button"
                  disabled={loadingList}
                  onClick={() => void refreshSpreadsheets(accessToken, searchText)}
                  className="mc-btn px-3 py-1.5 font-pixel text-[11px] cursor-pointer disabled:opacity-60"
                >
                  {loadingList ? 'Поиск...' : 'Найти'}
                </button>
              </div>

              <div className="max-h-[200px] overflow-y-auto flex flex-col gap-1.5 pr-1">
                {loadingList && spreadsheets.length === 0 ? (
                  <div className="text-center py-4 text-xs text-[#94a3b8]">Загрузка списка таблиц...</div>
                ) : spreadsheets.length === 0 ? (
                  <div className="text-center py-4 text-xs text-[#94a3b8] bg-[#161920] border border-white/10">
                    Таблицы не найдены. Нажмите «Создать журнал» выше, чтобы создать новую таблицу Minecraft.
                  </div>
                ) : (
                  spreadsheets.map((sheet) => {
                    const isSelected = activeSpreadsheet?.spreadsheetId === sheet.id;
                    return (
                      <div
                        key={sheet.id}
                        className={`px-3 py-2 border flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-[#14532d]/40 border-[#4ade80]/70'
                            : 'bg-[#1a1d24] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{sheet.name}</div>
                          <div className="text-[10px] text-[#94a3b8]">
                            Изменена: {formatDateRu(sheet.modifiedTime) || 'недавно'}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={loadingSheet}
                          onClick={() => void openSpreadsheet(accessToken, sheet.id)}
                          className="mc-btn px-3 py-1 font-pixel text-[10px] cursor-pointer shrink-0 disabled:opacity-60"
                        >
                          {isSelected ? 'Открыта' : 'Выбрать'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </>
        )}

        {/* Mandatory Explicit Confirmation Dialog before ANY mutating Google Sheets write/overwrite */}
        {pendingConfirm && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="Подтверждение записи в Google Таблицы"
            data-testid="sheets-confirm-dialog"
          >
            <div className="mc-panel-dark w-full max-w-[440px] p-4 border-2 border-[#f59e0b] text-white">
              <h3 className="font-pixel text-sm text-[#fde047] mb-2">
                Подтвердите изменение таблицы
              </h3>
              <p className="text-xs text-[#e2e8f0] leading-relaxed mb-4">
                {pendingConfirm.kind === 'append_stats' && (
                  <>
                    Добавить строку с текущей статистикой мира (сид <strong>{worldStats.seed}</strong>, день{' '}
                    <strong>{worldStats.dayCount}</strong>) в таблицу{' '}
                    <strong>«{pendingConfirm.spreadsheetTitle}»</strong> на лист{' '}
                    <strong>«{pendingConfirm.sheetTitle}»</strong>?
                  </>
                )}
                {pendingConfirm.kind === 'export_inventory' && (
                  <>
                    Перезаписать содержимое листа <strong>«{pendingConfirm.sheetTitle}»</strong> в таблице{' '}
                    <strong>«{pendingConfirm.spreadsheetTitle}»</strong> текущим инвентарём (
                    <strong>{pendingConfirm.itemCount}</strong> слотов)? Предыдущие данные на этом листе будут заменены.
                  </>
                )}
                {pendingConfirm.kind === 'export_waypoints' && (
                  <>
                    Перезаписать содержимое листа <strong>«{pendingConfirm.sheetTitle}»</strong> в таблице{' '}
                    <strong>«{pendingConfirm.spreadsheetTitle}»</strong> метками мира (
                    <strong>{pendingConfirm.waypointCount}</strong> шт.)? Предыдущие данные на этом листе будут заменены.
                  </>
                )}
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="button"
                  data-testid="sheets-confirm-accept-btn"
                  onClick={() => void executeConfirmedAction()}
                  className="mc-btn-primary px-3.5 py-1.5 font-pixel text-xs cursor-pointer"
                >
                  Подтвердить запись
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
