import { HudSnapshot } from '../engine/MinecraftEngine';

interface GameOverModalProps {
  hud: HudSnapshot;
  onRespawn: () => void;
  onReturnToTitle: () => void;
}

export function GameOverModal({ hud, onRespawn, onReturnToTitle }: GameOverModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(92, 16, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Вы погибли"
    >
      <div className="w-full max-w-[400px] flex flex-col items-center gap-5 text-center">
        <h2 className="font-pixel text-3xl sm:text-4xl text-white mc-text-shadow">Вы погибли!</h2>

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
          <button
            type="button"
            data-start="true"
            onClick={onRespawn}
            className="mc-btn-primary w-full py-3 font-pixel text-sm cursor-pointer"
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
