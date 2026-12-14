import { BlockId } from '../game/blocks';
import {
  BEACON_EFFECTS,
  BeaconEffectId,
  getBeaconRadius,
  isBeaconEffectUnlocked,
} from '../game/beacon';
import { tBeaconEffect } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

interface BeaconModalProps {
  x: number;
  y: number;
  z: number;
  tier: number;
  skyClear: boolean;
  currentEffect: BeaconEffectId | null;
  onSelectEffect: (effect: BeaconEffectId | null) => void;
  onClose: () => void;
}

const RU_BEACON_DESC: Record<BeaconEffectId, string> = {
  speed: 'Постоянная Скорость передвижения рядом с маяком',
  haste: 'Ускоренная добыча всех блоков в радиусе луча',
  jump_boost: 'Увеличенная высота прыжка для лёгкого подъёма',
  regeneration: 'Постоянное восстановление здоровья рядом с маяком',
};

export function BeaconModal({
  x,
  y,
  z,
  tier,
  skyClear,
  currentEffect,
  onSelectEffect,
  onClose,
}: BeaconModalProps) {
  const radius = getBeaconRadius(tier);
  const beamReady = tier >= 1 && skyClear;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(12, 12, 12, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Алтарь Маяка"
    >
      <div className="mc-panel w-full max-w-[560px] p-4 sm:p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 mc-slot flex items-center justify-center shrink-0">
              <ItemIcon id={BlockId.Beacon} count={1} size={30} showCount={false} />
            </div>
            <div>
              <h2 className="font-pixel text-sm sm:text-base text-[#242424]">Алтарь Маяка</h2>
              <p className="text-[11px] text-[#4a4a4a] font-mono-num">
                Коорд. ({x}, {y}, {z}) · Уровень пирамиды {tier}/4
                {radius > 0 ? ` · Радиус ${radius}м` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-2 font-pixel text-xs cursor-pointer shrink-0"
            aria-label="Закрыть маяк"
          >
            Готово [Esc]
          </button>
        </div>

        {/* Status Banner */}
        <div
          className={`px-3 py-2 border-2 text-xs ${
            beamReady
              ? 'bg-[#d8f3dc] border-[#2d6a4f] text-[#1b4332]'
              : 'bg-[#fde2e4] border-[#9d0208] text-[#6a040f]'
          }`}
        >
          {beamReady ? (
            <span className="font-pixel text-[11px]">
              Небесный луч активен! Выберите постоянную ауру в радиусе {radius} блоков.
            </span>
          ) : !skyClear ? (
            <span className="font-pixel text-[11px]">
              Небо перекрыто: уберите непрозрачные блоки прямо над маяком.
            </span>
          ) : (
            <span className="font-pixel text-[11px]">
              Нужно основание: поставьте железные, золотые, алмазные или изумрудные блоки под маяк (от 1 блока для 1 ур., 3×3 для 2 ур., 5×5 для 3 ур.).
            </span>
          )}
        </div>

        {/* Effect Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {BEACON_EFFECTS.map((eff) => {
            const unlocked = beamReady && isBeaconEffectUnlocked(eff.id, tier);
            const active = currentEffect === eff.id;
            return (
              <button
                key={eff.id}
                type="button"
                disabled={!unlocked}
                onClick={() => onSelectEffect(active ? null : eff.id)}
                aria-pressed={active}
                className={`p-3 text-left border-2 transition-colors flex flex-col gap-1 ${
                  active
                    ? 'bg-[#cfe3c8] border-[#3f6d34] text-[#1b3a16] cursor-pointer'
                    : unlocked
                      ? 'bg-[#b8b8b8] border-[#555555] hover:bg-[#c8c8c8] text-[#1f1f1f] cursor-pointer'
                      : 'bg-[#a0a0a0] border-[#666666] opacity-65 text-[#454545] cursor-not-allowed'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 inline-block border border-black/40 shrink-0"
                      style={{ backgroundColor: eff.accent }}
                    />
                    <span className="font-pixel text-xs">{tBeaconEffect(eff.id)}</span>
                  </div>
                  <span className="font-pixel text-[10px] opacity-80">
                    {active ? 'АКТИВНО' : `Ур. ${eff.minTier}+`}
                  </span>
                </div>
                <p className="text-[11px] leading-snug opacity-85">{RU_BEACON_DESC[eff.id] ?? eff.description}</p>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] text-[#454545] pt-1 border-t border-[#8a8a8a]">
          <span>Пирамида: железный, золотой, алмазный или изумрудный блок</span>
          {currentEffect && (
            <button
              type="button"
              onClick={() => onSelectEffect(null)}
              className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
            >
              Сбросить ауру
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
