import { HudSnapshot } from '../engine/MinecraftEngine';
import { tDimension } from '../game/i18n';

interface GameOverModalProps {
  hud: HudSnapshot;
  onRespawn: () => void;
  onRespawnWithDeathPin?: () => void;
  onReturnToTitle: () => void;
}

export function GameOverModal({
  hud,
  onRespawn,
  onRespawnWithDeathPin,
  onReturnToTitle,
}: GameOverModalProps) {
  const deathPos = hud.lastDeathPos;
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(92, 16, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Вы погибли"
      data-testid="gameover-modal"
    >
      <div className="w-full max-w-[430px] flex flex-col items-center gap-4 text-center">
        <h2 className="font-pixel text-3xl sm:text-4xl text-white mc-text-shadow">Вы погибли!</h2>

        {deathPos && (
          <div
            className="w-full px-3 py-2 text-xs text-white flex flex-col gap-1"
            style={{ backgroundColor: 'rgba(20, 12, 12, 0.78)', border: '1px solid rgba(248, 113, 113, 0.45)' }}
            data-testid="gameover-death-coords"
          >
            <div className="font-mono-num text-[#fecaca]">
              Место гибели: X {deathPos.x} · Y {deathPos.y} · Z {deathPos.z} ({tDimension(deathPos.dimension)})
            </div>
            <div className="text-[11px] text-white/75">
              {hud.gameRules.keepInventory
                ? 'Правило keepInventory активно — инвентарь и опыт сохранены'
                : 'Предметы рюкзака выпали на месте гибели'}
            </div>
          </div>
        )}

        <div
          className="w-full grid grid-cols-3 gap-3 p-3.5 text-white"
          style={{ backgroundColor: 'rgba(20, 12, 12, 0.7)', border: '2px solid rgba(255,255,255,0.2)' }}
        >
          <div>
            <div className="font-pixel text-lg font-mono-num text-[#ffff88]">{hud.blocksMined}</div>
            <div className="text-xs text-white/75">Добыто</div>
          </div>
          <div>
            <div className="font-pixel text-lg font-mono-num text-[#ffff88]">{hud.blocksPlaced}</div>
            <div className="text-xs text-white/75">Построено</div>
          </div>
          <div>
            <div className="font-pixel text-lg font-mono-num text-[#ffff88]">День {hud.dayCount}</div>
            <div className="text-xs text-white/75">Прожито</div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 w-full">
          {deathPos && onRespawnWithDeathPin && (
            <button
              type="button"
              onClick={onRespawnWithDeathPin}
              data-testid="respawn-with-death-pin-btn"
              className="mc-btn-primary w-full py-3 font-pixel text-xs sm:text-sm cursor-pointer"
            >
              Возродиться + Метка смерти
            </button>
          )}
          <button
            type="button"
            data-start="true"
            onClick={onRespawn}
            className={`${deathPos && onRespawnWithDeathPin ? 'mc-btn' : 'mc-btn-primary'} w-full py-2.5 font-pixel text-xs sm:text-sm cursor-pointer`}
          >
            Возродиться
          </button>
          <button
            type="button"
            onClick={onReturnToTitle}
            className="mc-btn w-full py-2.5 font-pixel text-xs cursor-pointer"
          >
            Главное меню
          </button>
        </div>
      </div>
    </div>
  );
}
