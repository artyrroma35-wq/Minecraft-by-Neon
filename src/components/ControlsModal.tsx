import { memo } from 'react';

interface ControlsModalProps {
  onClose: () => void;
}

interface ControlGroup {
  title: string;
  accent: string;
  entries: ReadonlyArray<{ key: string; label: string }>;
}

const CONTROL_GROUPS: readonly ControlGroup[] = [
  {
    title: 'Движение и мир',
    accent: '#4ade80',
    entries: [
      { key: 'W A S D', label: 'Ходьба и стрейф' },
      { key: '2×W / Ctrl', label: 'Бег (спринт)' },
      { key: 'Пробел', label: 'Прыжок / Всплытие / 2× Полёт (Творч.)' },
      { key: 'Shift', label: 'Присесть / Не падать с края' },
      { key: 'Q', label: 'Выбросить предмет в руке' },
      { key: 'F', label: 'Поменять главную и левую руку' },
    ],
  },
  {
    title: 'Добыча, бой и крафт',
    accent: '#facc15',
    entries: [
      { key: 'ЛКМ', label: 'Добывать блок / Атаковать' },
      { key: 'ПКМ', label: 'Ставить блок / Использовать / Щит / Лук' },
      { key: 'СКМ / X', label: 'Взять блок под прицелом (Выжив. и Творч.)' },
      { key: 'Ctrl+Z', label: 'Отменить последнюю постройку /build' },
      { key: '1–9 / Колесо', label: 'Выбор слота на панели' },
      { key: 'E', label: 'Инвентарь, броня и книга рецептов' },
    ],
  },
  {
    title: 'Камера и интерфейс',
    accent: '#38bdf8',
    entries: [
      { key: 'V / F5', label: 'Вид от 1-го / 3-го лица' },
      { key: 'K / Ctrl+K', label: 'Командная палитра v2.0 (поиск действий)' },
      { key: 'F4', label: 'Кинематографичный Фоторежим (солнце, FOV)' },
      { key: 'M / B / Z', label: 'Карта мира / Миникарта / Зум' },
      { key: 'L / H', label: 'Достижения / Справка клавиш' },
      { key: 'F1 / F2 / F3', label: 'Скрыть HUD / Скриншот / Отладка' },
    ],
  },
  {
    title: 'Чат и слэш-команды (27)',
    accent: '#c084fc',
    entries: [
      { key: 'T или /', label: 'Открыть чат (Tab — автодополнение)' },
      { key: '/build · /undo', label: '8 построек: house, castle, mansion, lighthouse...' },
      { key: '/fill · /sphere', label: 'WorldEdit: площадки, расчистка и сферы/купола' },
      { key: '/kit · /worldinfo', label: 'Наборы (miner/builder/knight/redstone) и сводка' },
      { key: '/effect · /xp', label: 'Баффы (nightvision, jump, speed...) и опыт' },
      { key: '/gamerule · /tp', label: 'Правила мира, сложность и телепортация' },
    ],
  },
];

export const ControlsModal = memo(function ControlsModal({ onClose }: ControlsModalProps) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Справка по управлению и командам"
      data-testid="controls-modal"
    >
      <div className="mc-panel w-full max-w-[760px] p-4 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#242424]">Управление и команды</h2>
            <p className="text-[11px] text-[#4a4a4a]">
              Полный справочник клавиш Minecraft by Neon v2.0.0
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-controls-btn"
            className="mc-btn px-3 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap"
          >
            Закрыть [H]
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {CONTROL_GROUPS.map((group) => (
            <section
              key={group.title}
              className="flex flex-col gap-2 p-3 border-2 border-[#6a6a6a]"
              style={{ backgroundColor: '#b4b4b4' }}
            >
              <div className="flex items-center gap-2 border-b border-[#7a7a7a] pb-1.5">
                <span
                  className="w-2.5 h-2.5 shrink-0 border border-black/60"
                  style={{ backgroundColor: group.accent }}
                  aria-hidden="true"
                />
                <h3 className="font-pixel text-xs text-[#222222]">{group.title}</h3>
              </div>

              <dl className="flex flex-col gap-1.5 text-xs">
                {group.entries.map((entry) => (
                  <div key={entry.key} className="flex items-center justify-between gap-2">
                    <dt
                      className="px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#f8fafc] shrink-0 border border-black/70"
                      style={{ backgroundColor: '#262930' }}
                    >
                      {entry.key}
                    </dt>
                    <dd className="text-[11px] text-[#262626] text-right leading-tight">
                      {entry.label}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
});
