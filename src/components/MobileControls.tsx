import { memo, useRef, useState } from 'react';

interface MobileControlsProps {
  flying: boolean;
  creative: boolean;
  onMoveChange: (forward: number, strafe: number) => void;
  onJumpChange: (held: boolean) => void;
  onSprintToggle: (active: boolean) => void;
  onSneakChange: (active: boolean) => void;
  onMineChange: (held: boolean) => void;
  onPlaceUse: () => void;
}

type DirKey = 'up' | 'down' | 'left' | 'right';

export const MobileControls = memo(function MobileControls({
  flying,
  creative,
  onMoveChange,
  onJumpChange,
  onSprintToggle,
  onSneakChange,
  onMineChange,
  onPlaceUse,
}: MobileControlsProps) {
  const dirsRef = useRef<Record<DirKey, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [activeDirs, setActiveDirs] = useState<Record<DirKey, boolean>>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [sprintLocked, setSprintLocked] = useState(false);
  const [sneakActive, setSneakActive] = useState(false);
  const [miningActive, setMiningActive] = useState(false);
  const [jumpActive, setJumpActive] = useState(false);

  const emitMove = () => {
    const d = dirsRef.current;
    const forward = (d.up ? 1 : 0) - (d.down ? 1 : 0);
    const strafe = (d.right ? 1 : 0) - (d.left ? 1 : 0);
    onMoveChange(forward, strafe);
  };

  const setDir = (dir: DirKey, pressed: boolean) => {
    if (dirsRef.current[dir] === pressed) return;
    dirsRef.current[dir] = pressed;
    setActiveDirs({ ...dirsRef.current });
    emitMove();
  };

  const toggleSprint = () => {
    const next = !sprintLocked;
    setSprintLocked(next);
    if (next && sneakActive) {
      setSneakActive(false);
      onSneakChange(false);
    }
    onSprintToggle(next);
  };

  const toggleSneak = () => {
    const next = !sneakActive;
    setSneakActive(next);
    if (next && sprintLocked) {
      setSprintLocked(false);
      onSprintToggle(false);
    }
    onSneakChange(next);
  };

  const bindHold = (onChange: (held: boolean) => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      onChange(true);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      onChange(false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onChange(false);
    },
    onLostPointerCapture: () => {
      onChange(false);
    },
  });

  return (
    <div
      className="fixed inset-x-0 bottom-[116px] sm:bottom-[124px] z-20 px-2.5 sm:px-5 flex items-end justify-between pointer-events-none touch-game-surface"
      data-testid="mobile-controls"
      aria-label="Touch Controls"
    >
      {/* Left Thumb Zone: Sprint toggle + Compact Minecraft D-Pad + Sneak center */}
      <div className="flex flex-col items-start gap-1.5 pointer-events-auto opacity-90">
        <button
          type="button"
          onClick={toggleSprint}
          aria-pressed={sprintLocked}
          aria-label={sprintLocked ? 'Выключить бег' : 'Включить бег'}
          className={`min-h-[36px] px-2.5 font-pixel text-[9px] tracking-wide cursor-pointer ${
            sprintLocked ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
          }`}
        >
          {sprintLocked ? 'БЕГ ВКЛ' : 'БЕГ'}
        </button>

        <div className="grid grid-cols-3 grid-rows-3 gap-1 w-[144px] h-[144px]">
          <div />
          {/* Forward */}
          <button
            type="button"
            aria-label="Move Forward"
            className={`w-[46px] h-[46px] flex items-center justify-center cursor-pointer ${
              activeDirs.up ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
            }`}
            {...bindHold((held) => setDir('up', held))}
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M10 4l7 10H3l7-10z" />
            </svg>
          </button>
          <div />

          {/* Left */}
          <button
            type="button"
            aria-label="Move Left"
            className={`w-[46px] h-[46px] flex items-center justify-center cursor-pointer ${
              activeDirs.left ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
            }`}
            {...bindHold((held) => setDir('left', held))}
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M4 10l10-7v14L4 10z" />
            </svg>
          </button>

          {/* Center: Sneak / Crouch toggle (or Descend while flying) */}
          {flying ? (
            <button
              type="button"
              aria-label="Снизиться"
              className="mc-touch-btn w-[46px] h-[46px] flex items-center justify-center font-pixel text-[8px] cursor-pointer"
              {...bindHold((held) => onSneakChange(held))}
            >
              ВНИЗ
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleSneak}
              aria-pressed={sneakActive}
              aria-label={sneakActive ? 'Stand Up' : 'Sneak'}
              className={`w-[46px] h-[46px] flex items-center justify-center cursor-pointer ${
                sneakActive ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
              }`}
            >
              <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor" aria-hidden="true">
                <rect x="5" y="5" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.2" />
              </svg>
            </button>
          )}

          {/* Right */}
          <button
            type="button"
            aria-label="Move Right"
            className={`w-[46px] h-[46px] flex items-center justify-center cursor-pointer ${
              activeDirs.right ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
            }`}
            {...bindHold((held) => setDir('right', held))}
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M16 10L6 3v14l10-7z" />
            </svg>
          </button>

          <div />
          {/* Backward */}
          <button
            type="button"
            aria-label="Move Backward"
            className={`w-[46px] h-[46px] flex items-center justify-center cursor-pointer ${
              activeDirs.down ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
            }`}
            {...bindHold((held) => setDir('down', held))}
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M10 16L3 6h14l-7 10z" />
            </svg>
          </button>
          <div />
        </div>
      </div>

      {/* Right Thumb Zone: Mine (hold), Place/Use (tap), Jump / Fly (hold) */}
      <div className="flex flex-col items-end gap-2 pointer-events-auto opacity-90">
        <div className="flex items-center gap-2">
          {/* Mine / Attack button */}
          <button
            type="button"
            aria-label="Mine or Attack"
            className={`w-[54px] h-[54px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              miningActive ? 'mc-touch-action-mine scale-95 ring-2 ring-white/80' : 'mc-touch-action-mine'
            }`}
            {...bindHold((held) => {
              setMiningActive(held);
              onMineChange(held);
            })}
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M4 15l8-8 1.8 1.8-8 8L4 15zm5.5-11h6v6h-2.2V6.2H9.5V4z" />
            </svg>
            <span className="font-pixel text-[8px] leading-none">ДОБЫТЬ</span>
          </button>

          {/* Place / Use button */}
          <button
            type="button"
            aria-label="Поставить блок или использовать"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onPlaceUse();
            }}
            className="mc-touch-action-place active:scale-95 w-[54px] h-[54px] flex flex-col items-center justify-center gap-0.5 cursor-pointer"
          >
            <svg viewBox="0 0 20 20" className="w-5 h-5" fill="currentColor" aria-hidden="true">
              <path d="M10 2l7 4v8l-7 4-7-4V6l7-4zm0 2.3L5.2 7 10 9.7 14.8 7 10 4.3zM5 8.8v4.1l4 2.3v-4.1L5 8.8zm10 0l-4 2.3v4.1l4-2.3V8.8z" />
            </svg>
            <span className="font-pixel text-[8px] leading-none">СТАВИТЬ</span>
          </button>
        </div>

        {/* Jump / Swim / Fly Up button */}
        <button
          type="button"
          aria-label={flying ? 'Взлететь вверх' : creative ? 'Прыжок (двойное нажатие — полёт)' : 'Прыжок'}
          className={`w-[116px] h-[48px] flex items-center justify-center gap-1.5 cursor-pointer ${
            jumpActive ? 'mc-touch-btn mc-touch-btn-active' : 'mc-touch-btn'
          }`}
          {...bindHold((held) => {
            setJumpActive(held);
            onJumpChange(held);
          })}
        >
          <svg viewBox="0 0 20 20" className="w-4 h-4" fill="currentColor" aria-hidden="true">
            <path d="M10 4l6 7h-4v5H8v-5H4l6-7z" />
          </svg>
          <span className="font-pixel text-[11px]">{flying ? 'ВВЕРХ' : 'ПРЫЖОК'}</span>
        </button>
      </div>
    </div>
  );
});
