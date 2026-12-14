import { memo } from 'react';
import { formatPhotoClock, PHOTO_MAX_FOV, PHOTO_MIN_FOV } from '../game/photoMode';
import { COLOR_GRADE_ORDER, COLOR_GRADE_PROFILES, type ColorGradeId } from '../game/neoRemaster';
import type { ShaderMode } from '../game/shaderPack';
import type { WeatherType } from '../engine/sky';

interface PhotoModeOverlayProps {
  timeOfDay: number;
  weather: WeatherType;
  fov: number;
  cameraView: 'first' | 'third';
  shaderMode: ShaderMode;
  colorGrade: ColorGradeId;
  onChangeTime: (timeOfDay: number) => void;
  onChangeWeather: (weather: WeatherType) => void;
  onChangeFov: (fov: number) => void;
  onChangeShaderMode: (mode: ShaderMode) => void;
  onChangeColorGrade: (grade: ColorGradeId) => void;
  onToggleCameraView: () => void;
  onCapturePhoto: () => void;
  onClose: () => void;
}

const SHADER_BUTTONS: ReadonlyArray<readonly [ShaderMode, string]> = [
  ['off', 'Выкл'],
  ['standard', 'BSL'],
  ['vibrant', 'Улучш.'],
  ['neo', 'Кино'],
  ['v2', 'Реализм'],
];

export const PhotoModeOverlay = memo(function PhotoModeOverlay({
  timeOfDay,
  weather,
  fov,
  cameraView,
  shaderMode,
  colorGrade,
  onChangeTime,
  onChangeWeather,
  onChangeFov,
  onChangeShaderMode,
  onChangeColorGrade,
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
      aria-label="Режим камеры"
    >
      <div
        className="pointer-events-auto w-full max-w-[820px] mc-panel-dark px-4 py-3 text-white"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 pb-2 border-b border-white/15">
          <div className="flex items-center gap-2">
            <span className="font-pixel text-xs sm:text-sm text-[#f0f0f0] mc-text-shadow">
              Режим камеры
            </span>
            <span className="text-[11px] text-[#a8a8a8] hidden sm:inline">
              HUD скрыт · Солнце, цветокоррекция и шейдеры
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
              <span className="text-[#c6c6c6] font-pixel">Солнце</span>
              <span className="font-mono text-[#ffdf6b] tabular-nums">
                {clock} ({phaseRu})
              </span>
            </div>
            <input
              type="range"
              aria-label="Время суток в режиме камеры"
              data-testid="photo-time-slider"
              min={0}
              max={0.99}
              step={0.01}
              value={Number(timeOfDay.toFixed(2))}
              onChange={(e) => onChangeTime(Number(e.target.value))}
              className="w-full accent-[#558c3e] cursor-pointer"
            />
          </div>

          {/* FOV slider */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#c6c6c6] font-pixel">Объектив (FOV)</span>
              <span className="font-mono text-[#e6e6e6] tabular-nums">{Math.round(fov)}°</span>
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
              className="w-full accent-[#558c3e] cursor-pointer"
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
                  className={`${weather === w ? 'mc-btn-primary' : 'mc-btn'} px-1.5 py-1 font-pixel text-[10px] cursor-pointer`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onToggleCameraView}
              className="mc-btn w-full px-2 py-1 font-pixel text-[10px] cursor-pointer"
            >
              Камера: {cameraView === 'first' ? 'От 1-го лица [F5]' : 'От 3-го лица [F5]'}
            </button>
          </div>
        </div>

        {/* Color Grading LUTs & 5-Tier Shaders Row */}
        <div className="mt-2.5 pt-2 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-pixel text-[10px] text-[#c6c6c6]">Цветокоррекция (LUT)</span>
            <div className="grid grid-cols-4 gap-1">
              {COLOR_GRADE_ORDER.map((gid) => {
                const cfg = COLOR_GRADE_PROFILES[gid];
                const active = colorGrade === gid;
                return (
                  <button
                    key={gid}
                    type="button"
                    data-testid={`photo-grade-${gid}`}
                    aria-pressed={active}
                    onClick={() => onChangeColorGrade(gid)}
                    className={`${active ? 'mc-btn-primary' : 'mc-btn'} px-1.5 py-1 font-pixel text-[10px] cursor-pointer`}
                  >
                    {cfg.shortRu}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-pixel text-[10px] text-[#c6c6c6]">Режим шейдеров</span>
            <div className="grid grid-cols-5 gap-1">
              {SHADER_BUTTONS.map(([sid, label]) => {
                const active = shaderMode === sid;
                return (
                  <button
                    key={sid}
                    type="button"
                    data-testid={`photo-shader-${sid}`}
                    aria-pressed={active}
                    onClick={() => onChangeShaderMode(sid)}
                    className={`${active ? 'mc-btn-primary' : 'mc-btn'} px-1 py-1 font-pixel text-[9px] sm:text-[10px] cursor-pointer truncate`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
