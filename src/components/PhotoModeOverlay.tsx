import { memo } from 'react';
import { formatPhotoClock, PHOTO_MAX_FOV, PHOTO_MIN_FOV } from '../game/photoMode';
import type { WeatherType } from '../engine/sky';

interface PhotoModeOverlayProps {
  timeOfDay: number;
  weather: WeatherType;
  fov: number;
  cameraView: 'first' | 'third';
  onChangeTime: (timeOfDay: number) => void;
  onChangeWeather: (weather: WeatherType) => void;
  onChangeFov: (fov: number) => void;
  onToggleCameraView: () => void;
  onCapturePhoto: () => void;
  onClose: () => void;
}

export const PhotoModeOverlay = memo(function PhotoModeOverlay({
  timeOfDay,
  weather,
  fov,
  cameraView,
  onChangeTime,
  onChangeWeather,
  onChangeFov,
  onToggleCameraView,
  onCapturePhoto,
  onClose,
}: PhotoModeOverlayProps) {
  const { clock, phaseRu } = formatPhotoClock(timeOfDay);

  return (
    <div
      className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-3 pointer-events-none"
      data-testid="photo-mode-overlay"
      role="region"
      aria-label="Фоторежим v2.0"
    >
      <div
        className="pointer-events-auto w-full max-w-[780px] border-2 border-[#1c1c1c] px-4 py-3 text-white shadow-[0_10px_28px_rgba(0,0,0,0.65)]"
        style={{ backgroundColor: 'rgba(16, 20, 26, 0.9)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-white/15">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 bg-[#38bdf8] border border-black/70" aria-hidden="true" />
            <span className="font-pixel text-xs sm:text-sm text-[#fde68a] mc-text-shadow">
              Фоторежим v2.0
            </span>
            <span className="text-[11px] text-slate-300 hidden sm:inline">
              HUD скрыт · Крутите солнце, погоду и FOV
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="photo-capture-btn"
              onClick={onCapturePhoto}
              className="mc-btn-primary px-3 py-1 font-pixel text-xs cursor-pointer"
            >
              Снять фото [F2]
            </button>
            <button
              type="button"
              data-testid="photo-close-btn"
              onClick={onClose}
              className="mc-btn px-3 py-1 font-pixel text-xs cursor-pointer"
            >
              Выйти [F4]
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
          {/* Time-of-day scrubber */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-pixel">Солнце</span>
              <span className="font-mono text-[#fde68a]">
                {clock} ({phaseRu})
              </span>
            </div>
            <input
              type="range"
              aria-label="Время суток в фоторежиме"
              data-testid="photo-time-slider"
              min={0}
              max={0.99}
              step={0.01}
              value={Number(timeOfDay.toFixed(2))}
              onChange={(e) => onChangeTime(Number(e.target.value))}
              className="w-full accent-[#70b84c] cursor-pointer"
            />
          </div>

          {/* FOV slider */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-300 font-pixel">Объектив (FOV)</span>
              <span className="font-mono text-[#7dd3fc]">{Math.round(fov)}°</span>
            </div>
            <input
              type="range"
              aria-label="Угол обзора FOV"
              data-testid="photo-fov-slider"
              min={PHOTO_MIN_FOV}
              max={PHOTO_MAX_FOV}
              step={1}
              value={Math.round(fov)}
              onChange={(e) => onChangeFov(Number(e.target.value))}
              className="w-full accent-[#38bdf8] cursor-pointer"
            />
          </div>

          {/* Weather & Camera toggles */}
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['clear', 'Ясно'],
                  ['rain', 'Дождь'],
                  ['snow', 'Снег'],
                ] as const
              ).map(([w, label]) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChangeWeather(w)}
                  className={`px-1.5 py-1 font-pixel text-[10px] border cursor-pointer ${
                    weather === w
                      ? 'bg-[#3d8b37] border-[#70b84c] text-white'
                      : 'bg-black/50 border-white/20 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleCameraView}
              className="w-full px-2 py-1 font-pixel text-[10px] bg-black/55 border border-white/20 text-slate-100 hover:bg-white/15 cursor-pointer"
            >
              Камера: {cameraView === 'first' ? 'От 1-го лица [F5]' : 'От 3-го лица [F5]'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
