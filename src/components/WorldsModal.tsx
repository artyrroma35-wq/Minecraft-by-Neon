import { type ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { GameMode } from '../engine/MinecraftEngine';
import type { SavedWorldData } from '../engine/systems/savePersistence';
import {
  buildExportedWorldFile,
  formatWorldExportFilename,
  multiWorldStorage,
  parseImportedWorldFile,
  type SavedWorldSlotMeta,
} from '../engine/systems/worldStorage';

interface WorldsModalProps {
  isPlayingWorld: boolean;
  currentSeed: string;
  currentMode: GameMode;
  activeWorldId: string | null;
  activeWorldName?: string | null;
  onExportCurrentWorld: () => SavedWorldData | null;
  onStartNewWorld: (mode: GameMode, seed: string, worldName: string) => void;
  onLoadWorldSlot: (id: string, name: string, data: SavedWorldData) => void;
  onWorldSaved?: (meta: SavedWorldSlotMeta) => void;
  onClose: () => void;
}

function formatShortDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function WorldsModal({
  isPlayingWorld,
  currentSeed,
  currentMode,
  activeWorldId,
  activeWorldName,
  onExportCurrentWorld,
  onStartNewWorld,
  onLoadWorldSlot,
  onWorldSaved,
  onClose,
}: WorldsModalProps) {
  const [worlds, setWorlds] = useState<SavedWorldSlotMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create new world form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newSeed, setNewSeed] = useState(() => String(Math.floor(100000000 + Math.random() * 899999999)));
  const [newMode, setNewMode] = useState<GameMode>(currentMode);

  // Save current world form
  const [saveName, setSaveName] = useState(() => activeWorldName?.trim() || `Мир ${currentSeed}`);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const list = await multiWorldStorage.listWorlds();
      setWorlds(list);
      if (activeWorldId) {
        const current = list.find((w) => w.id === activeWorldId);
        if (current) setSaveName(current.name);
      }
    } finally {
      setLoading(false);
    }
  }, [activeWorldId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleSaveCurrent = async (overwriteId: string | null) => {
    setErrorMsg(null);
    const snapshot = onExportCurrentWorld();
    if (!snapshot) {
      setErrorMsg('Не удалось получить данные текущего мира.');
      return;
    }
    const meta = await multiWorldStorage.saveWorldSlot({
      id: overwriteId,
      name: saveName.trim() || `Мир ${snapshot.seed}`,
      data: snapshot,
    });
    onWorldSaved?.(meta);
    setStatusMsg(`Мир «${meta.name}» сохранён в слот!`);
    await refresh();
  };

  const handleLoad = async (id: string) => {
    setErrorMsg(null);
    const record = await multiWorldStorage.loadWorldSlot(id);
    if (!record) {
      setErrorMsg('Сохранение не найдено.');
      return;
    }
    onLoadWorldSlot(record.meta.id, record.meta.name, record.data);
  };

  const handleExportSlot = async (id: string) => {
    setErrorMsg(null);
    const record = await multiWorldStorage.loadWorldSlot(id);
    if (!record) {
      setErrorMsg('Не удалось прочитать слот для экспорта.');
      return;
    }
    const payload = buildExportedWorldFile(record.meta, record.data);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = formatWorldExportFilename(record.meta.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatusMsg(`Экспортирован файл: ${a.download}`);
  };

  const handleDelete = async (id: string) => {
    await multiWorldStorage.deleteWorldSlot(id);
    setConfirmDeleteId(null);
    setStatusMsg('Слот мира удалён.');
    await refresh();
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const imported = parseImportedWorldFile(text);
      const saved = await multiWorldStorage.saveWorldSlot({
        name: imported.name,
        data: imported.data,
      });
      setStatusMsg(`Импортирован мир «${saved.name}» (${saved.seed})`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта файла.');
    }
  };

  const handleCreateSubmit = () => {
    const cleanSeed = newSeed.trim().toUpperCase() || 'MINECRAFT-42';
    const cleanName = newName.trim() || `Мир ${cleanSeed}`;
    onStartNewWorld(newMode, cleanSeed, cleanName);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Мои миры"
      data-testid="worlds-modal"
    >
      <div className="mc-panel w-full max-w-[660px] p-3.5 sm:p-4 flex flex-col gap-3 max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#242424]">Мои миры</h2>
            <p className="text-[11px] text-[#4a4a4a]">
              Локальные слоты IndexedDB + экспорт и импорт файлов .mcworld.json
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
          >
            Закрыть
          </button>
        </div>

        {/* Save current world bar (when in active gameplay) */}
        {isPlayingWorld && (
          <div className="p-2.5 bg-[#b2b2b2] border-2 border-[#757575] flex flex-col gap-2">
            <div className="text-[11px] font-bold text-[#242424]">
              Сохранить текущий мир (Сид: {currentSeed})
            </div>
            <div className="flex flex-wrap gap-1.5">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                maxLength={36}
                placeholder="Название слота..."
                aria-label="Название сохранения"
                className="flex-1 min-w-[160px] bg-white/90 border-2 border-[#5a5a5a] px-2 py-1 text-xs text-[#1a1a1a] outline-none"
              />
              {activeWorldId && (
                <button
                  type="button"
                  onClick={() => void handleSaveCurrent(activeWorldId)}
                  className="mc-btn-primary px-3 py-1 font-pixel text-[11px] cursor-pointer"
                >
                  Обновить слот
                </button>
              )}
              <button
                type="button"
                data-testid="worlds-save-new-btn"
                onClick={() => void handleSaveCurrent(null)}
                className="mc-btn px-3 py-1 font-pixel text-[11px] cursor-pointer"
              >
                + Новый слот
              </button>
            </div>
          </div>
        )}

        {/* Action toolbar */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            data-testid="worlds-toggle-create-btn"
            onClick={() => setShowCreateForm((v) => !v)}
            className={`${showCreateForm ? 'mc-btn-primary' : 'mc-btn'} px-3 py-1.5 font-pixel text-xs cursor-pointer`}
          >
            {showCreateForm ? 'Скрыть создание' : '+ Создать новый мир'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
          >
            Импорт .mcworld.json
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.mcworld.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>

        {/* Create new world collapsible form */}
        {showCreateForm && (
          <div className="p-2.5 bg-[#b8c7b4] border-2 border-[#4d6b4f] flex flex-col gap-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="flex flex-col gap-0.5 text-[11px] font-semibold text-[#1f2937]">
                Название мира
                <input
                  type="text"
                  data-testid="worlds-new-name-input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={36}
                  placeholder="Например: Долина Неона"
                  className="bg-white/95 border-2 border-[#5a5a5a] px-2 py-1 text-xs text-[#1a1a1a] outline-none"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[11px] font-semibold text-[#1f2937]">
                Сид генерации
                <input
                  type="text"
                  data-testid="worlds-new-seed-input"
                  value={newSeed}
                  onChange={(e) => setNewSeed(e.target.value)}
                  maxLength={24}
                  placeholder="MINECRAFT-42"
                  className="bg-white/95 border-2 border-[#5a5a5a] px-2 py-1 text-xs font-mono text-[#1a1a1a] outline-none"
                />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewMode('survival')}
                  className={`${newMode === 'survival' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[11px] cursor-pointer`}
                >
                  Выживание
                </button>
                <button
                  type="button"
                  onClick={() => setNewMode('creative')}
                  className={`${newMode === 'creative' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[11px] cursor-pointer`}
                >
                  Творчество
                </button>
              </div>
              <button
                type="button"
                data-testid="worlds-create-submit-btn"
                onClick={handleCreateSubmit}
                className="mc-btn-primary px-4 py-1.5 font-pixel text-xs cursor-pointer"
              >
                Создать и играть
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="px-2.5 py-1.5 bg-[#d4edd1] border border-[#3b7a3d] text-xs text-[#14532d]">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="px-2.5 py-1.5 bg-[#fee2e2] border border-[#b91c1c] text-xs text-[#7f1d1d]">
            {errorMsg}
          </div>
        )}

        {/* Saved world slots list */}
        <div className="flex flex-col gap-2 overflow-y-auto pr-1 min-h-[160px] flex-1">
          {loading ? (
            <div className="py-8 text-center text-xs text-[#4a4a4a]">Загрузка списка миров...</div>
          ) : worlds.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#4a4a4a] bg-[#b2b2b2] border-2 border-dashed border-[#757575]">
              Сохранённых слотов пока нет. Создайте новый мир, сохраните текущий или импортируйте файл .mcworld.json.
            </div>
          ) : (
            worlds.map((w) => {
              const isCurrent = activeWorldId === w.id;
              return (
                <div
                  key={w.id}
                  data-testid="world-slot-card"
                  className="flex flex-wrap items-center justify-between gap-2 p-2.5 border-2"
                  style={{
                    backgroundColor: isCurrent ? '#d6ebd2' : '#bdbdbd',
                    borderColor: isCurrent ? '#3b7a3d' : '#737373',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-pixel text-xs sm:text-sm text-[#1a1a1a] truncate">
                        {w.name}
                      </span>
                      {isCurrent && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 bg-[#3b7a3d] text-white">
                          Текущий
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#374151] font-mono-num mt-0.5">
                      {w.mode === 'creative' ? 'Творчество' : 'Выживание'} · Сид: {w.seed} · День {w.dayCount} · Добыто {w.blocksMined} · {formatShortDate(w.updatedAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleLoad(w.id)}
                      className="mc-btn-primary px-2.5 py-1 font-pixel text-[11px] cursor-pointer"
                    >
                      Играть
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportSlot(w.id)}
                      className="mc-btn px-2 py-1 font-pixel text-[11px] cursor-pointer"
                      title="Скачать .mcworld.json"
                    >
                      Экспорт
                    </button>
                    {confirmDeleteId === w.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDelete(w.id)}
                        className="px-2 py-1 font-pixel text-[11px] bg-[#b91c1c] text-white border-2 border-[#7f1d1d] cursor-pointer"
                      >
                        Точно?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(w.id)}
                        className="mc-btn px-2 py-1 font-pixel text-[11px] cursor-pointer"
                        title="Удалить слот"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
