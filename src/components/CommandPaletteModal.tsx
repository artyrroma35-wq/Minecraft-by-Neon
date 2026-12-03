import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  type CommandPaletteAction,
  filterPaletteActions,
  PALETTE_CATEGORIES,
  type PaletteCategoryId,
} from '../game/commandPalette';

interface CommandPaletteModalProps {
  undoDepth: number;
  onExecute: (action: CommandPaletteAction) => void;
  onClose: () => void;
}

export const CommandPaletteModal = memo(function CommandPaletteModal({
  undoDepth,
  onExecute,
  onClose,
}: CommandPaletteModalProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PaletteCategoryId>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const actions = useMemo(() => filterPaletteActions(query, category), [query, category]);
  const safeIdx = actions.length > 0 ? Math.min(activeIdx, actions.length - 1) : 0;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.code === 'ArrowDown') {
        e.preventDefault();
        if (actions.length > 0) setActiveIdx((prev) => (prev + 1) % actions.length);
        return;
      }
      if (e.code === 'ArrowUp') {
        e.preventDefault();
        if (actions.length > 0) setActiveIdx((prev) => (prev - 1 + actions.length) % actions.length);
        return;
      }
      if (e.code === 'Enter') {
        e.preventDefault();
        const picked = actions[safeIdx];
        if (picked) {
          onExecute(picked);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [actions, safeIdx, onExecute, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-12 sm:pt-16 px-4 bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Командная палитра Neo v2.1"
      data-testid="command-palette-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel w-full max-w-[660px] max-h-[82vh] flex flex-col p-4 sm:p-5 text-[#1f1f1f]">
        <div className="flex items-center justify-between gap-3 mb-3">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#1f1f1f] leading-tight">
              Командная палитра Neo v2.1
            </h2>
            <p className="text-[11px] text-[#454545]">
              10 чертежей, пирамиды, шейдеры Neo, 4 LUT, журнал и фотостудия · /undo: {undoDepth}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Search input */}
        <div className="mb-3">
          <label htmlFor="palette-search-input" className="sr-only">
            Поиск команд и действий
          </label>
          <input
            ref={inputRef}
            id="palette-search-input"
            data-testid="command-palette-search"
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Поиск: пагода, обсерватория, пирамида, золотой, дневник, фото..."
            className="w-full px-3 py-2 font-mono text-xs sm:text-sm text-white border-2 border-[#1c1c1c] outline-none focus:border-[#70b84c]"
            style={{ backgroundColor: 'rgba(18, 22, 28, 0.92)' }}
          />
        </div>

        {/* Category tabs */}
        <div className="flex flex-wrap items-center gap-1.5 mb-3">
          {PALETTE_CATEGORIES.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`palette-tab-${tab.id}`}
                onClick={() => {
                  setCategory(tab.id);
                  setActiveIdx(0);
                }}
                className={`px-2.5 py-1 font-pixel text-[11px] cursor-pointer border-2 transition-colors ${
                  active
                    ? 'bg-[#3d8b37] text-white border-[#1f4d1c]'
                    : 'bg-[#a9a9a9] text-[#1f1f1f] border-[#555555] hover:bg-[#bcbcbc]'
                }`}
              >
                {tab.labelRu}
              </button>
            );
          })}
        </div>

        {/* Results list */}
        <div className="flex-1 overflow-y-auto border-2 border-[#555555] bg-[#181c22] divide-y divide-white/10">
          {actions.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-300 font-pixel">
              Ничего не найдено по запросу «{query}»
            </div>
          ) : (
            actions.map((action, idx) => {
              const selected = idx === safeIdx;
              return (
                <button
                  key={action.id}
                  type="button"
                  data-testid={`palette-action-${action.id}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => onExecute(action)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    selected ? 'bg-[#2c5228] text-white' : 'text-slate-100 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 mt-1 shrink-0 border border-black/70"
                      style={{ backgroundColor: action.accentColor }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="font-pixel text-xs sm:text-[13px] truncate">{action.titleRu}</div>
                      <div className="text-[11px] text-slate-300 truncate">{action.subtitleRu}</div>
                    </div>
                  </div>
                  <span className="shrink-0 px-2 py-0.5 font-mono text-[10px] bg-black/50 text-[#fde68a] border border-white/15">
                    {action.badge}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#3d3d3d]">
          <span>↑/↓ — выбор · Enter — выполнить · Esc — закрыть</span>
          <span className="font-mono">Найдено: {actions.length}</span>
        </div>
      </div>
    </div>
  );
});
