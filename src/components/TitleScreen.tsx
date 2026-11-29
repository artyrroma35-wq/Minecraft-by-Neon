import { memo, useState } from 'react';
import { GameMode } from '../engine/MinecraftEngine';
import { pickTitleSplash } from '../game/gameplayPolish';

interface TitleScreenProps {
  initialMode: GameMode;
  initialSeed: string;
  hasSave: boolean;
  onStart: (mode: GameMode, seed: string) => void;
  onContinue: () => void;
  onOpenWorlds?: () => void;
  onOpenMultiplayer?: () => void;
  onOpenGoogleDrive?: () => void;
  onOpenIntegrations?: () => void;
}

const PRESET_SEEDS = ['MINECRAFT-42', 'EMERALD-VALLEY', 'FROST-PEAKS', 'DESERT-OASIS'];

export const TitleScreen = memo(function TitleScreen({
  initialMode,
  initialSeed,
  hasSave,
  onStart,
  onContinue,
  onOpenWorlds,
  onOpenMultiplayer,
  onOpenGoogleDrive,
  onOpenIntegrations,
}: TitleScreenProps) {
  const [mode, setMode] = useState<GameMode>(initialMode);
  const [seed, setSeed] = useState(initialSeed);
  const [seedIdx, setSeedIdx] = useState(0);

  const cycleSeed = () => {
    const nextIdx = (seedIdx + 1) % PRESET_SEEDS.length;
    setSeedIdx(nextIdx);
    setSeed(PRESET_SEEDS[nextIdx]);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col items-center justify-between px-6 py-8 pointer-events-none">
      {/* Subtle dark top/bottom scrims for crisp readability without blurring the live 3D voxel world */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(12,18,28,0.42) 0%, rgba(12,18,28,0.08) 45%, rgba(12,18,28,0.52) 100%)',
        }}
      />

      {/* Upper negative-space title lockup */}
      <div className="relative z-10 flex flex-col items-center mt-4 md:mt-8">
        <div className="relative">
          {/* Custom inline SVG 3D-extruded blocky stone & grass title emblem */}
          <svg
            viewBox="0 0 640 128"
            className="w-[310px] max-w-[90vw] sm:w-[480px] md:w-[600px] h-auto drop-shadow-[0_10px_0_rgba(0,0,0,0.48)]"
            role="img"
            aria-label="Minecraft"
          >
            <defs>
              <pattern id="stoneTile" width="16" height="16" patternUnits="userSpaceOnUse">
                <rect width="16" height="16" fill="#9a9a9a" />
                <rect x="0" y="0" width="8" height="4" fill="#a8a8a8" />
                <rect x="8" y="4" width="8" height="4" fill="#8b8b8b" />
                <rect x="2" y="8" width="6" height="4" fill="#7d7d7d" />
                <rect x="10" y="12" width="6" height="4" fill="#b4b4b4" />
              </pattern>
              <pattern id="grassTopCap" width="16" height="16" patternUnits="userSpaceOnUse">
                <rect width="16" height="16" fill="#5da13c" />
                <rect x="0" y="0" width="8" height="6" fill="#6fb848" />
                <rect x="8" y="6" width="8" height="6" fill="#4c872f" />
              </pattern>
            </defs>

            {/* Deep 3D block extrusion shadow */}
            <text
              x="320"
              y="98"
              textAnchor="middle"
              fontFamily="Silkscreen, monospace"
              fontWeight="700"
              fontSize="76"
              letterSpacing="5"
              fill="#2b2b2b"
              stroke="#141414"
              strokeWidth="12"
              strokeLinejoin="miter"
            >
              MINECRAFT
            </text>
            <text
              x="320"
              y="92"
              textAnchor="middle"
              fontFamily="Silkscreen, monospace"
              fontWeight="700"
              fontSize="76"
              letterSpacing="5"
              fill="#4d4d4d"
              stroke="#1b1b1b"
              strokeWidth="9"
              strokeLinejoin="miter"
            >
              MINECRAFT
            </text>
            {/* Stone face fill */}
            <text
              x="320"
              y="84"
              textAnchor="middle"
              fontFamily="Silkscreen, monospace"
              fontWeight="700"
              fontSize="76"
              letterSpacing="5"
              fill="url(#stoneTile)"
              stroke="#1c1c1c"
              strokeWidth="4"
              strokeLinejoin="miter"
            >
              MINECRAFT
            </text>
            {/* Grass cap highlight clipped to upper band of letters */}
            <clipPath id="topGrassClip">
              <rect x="0" y="18" width="640" height="25" />
            </clipPath>
            <text
              x="320"
              y="84"
              textAnchor="middle"
              fontFamily="Silkscreen, monospace"
              fontWeight="700"
              fontSize="76"
              letterSpacing="5"
              fill="url(#grassTopCap)"
              clipPath="url(#topGrassClip)"
            >
              MINECRAFT
            </text>
          </svg>

          {/* Iconic tilted yellow splash text */}
          <span
            className="mc-splash font-pixel text-[11px] sm:text-sm md:text-base text-[#ffff44] mc-text-shadow absolute right-1 sm:-right-8 -bottom-5 whitespace-nowrap"
            aria-hidden="true"
          >
            {pickTitleSplash(seedIdx)}
          </span>
        </div>
      </div>

      {/* Center-lower classic Minecraft stone button stack */}
      <div className="relative z-10 flex flex-col items-center gap-3 w-full max-w-[420px] pointer-events-auto my-auto pt-8">
        <button
          type="button"
          data-start="true"
          onClick={() => onStart(mode, seed)}
          className="mc-btn-primary w-full py-3.5 px-6 font-pixel text-base sm:text-lg tracking-wide cursor-pointer whitespace-nowrap"
        >
          Играть в мир
        </button>

        {hasSave && (
          <button
            type="button"
            onClick={onContinue}
            className="mc-btn w-full py-3 px-6 font-pixel text-sm sm:text-base tracking-wide cursor-pointer whitespace-nowrap"
          >
            Продолжить сохранённый мир
          </button>
        )}

        {(onOpenWorlds || onOpenMultiplayer) && (
          <div className="grid grid-cols-2 gap-3 w-full">
            {onOpenWorlds && (
              <button
                type="button"
                data-testid="title-worlds-btn"
                onClick={onOpenWorlds}
                className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
              >
                Мои миры
              </button>
            )}
            {onOpenMultiplayer && (
              <button
                type="button"
                data-testid="title-multiplayer-btn"
                onClick={onOpenMultiplayer}
                className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
              >
                Сетевая игра
              </button>
            )}
          </div>
        )}

        {(onOpenGoogleDrive || onOpenIntegrations) && (
          <div className="grid grid-cols-2 gap-3 w-full">
            {onOpenGoogleDrive && (
              <button
                type="button"
                data-testid="title-gdrive-btn"
                onClick={onOpenGoogleDrive}
                className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
              >
                Google Диск
              </button>
            )}
            {onOpenIntegrations && (
              <button
                type="button"
                data-testid="title-integrations-btn"
                onClick={onOpenIntegrations}
                className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
              >
                Интеграции
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 w-full">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'survival' ? 'creative' : 'survival'))}
            className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm cursor-pointer whitespace-nowrap"
            aria-label={`Режим игры: ${mode === 'survival' ? 'Выживание' : 'Творческий'}`}
          >
            Режим: {mode === 'survival' ? 'Выживание' : 'Творческий'}
          </button>

          <button
            type="button"
            onClick={cycleSeed}
            className="mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm cursor-pointer truncate"
            aria-label={`Сменить сид мира, текущий: ${seed}`}
          >
            Сид: {seed.split('-')[0]}
          </button>
        </div>
      </div>

      {/* Flat, borderless control hint in bottom safe margin */}
      <p className="relative z-10 text-xs sm:text-sm text-white font-semibold tracking-wide text-center mc-text-shadow">
        <span className="sm:hidden">
          Крестовина — ходьба · Свайп — обзор · Копать / Ставить / Прыжок
        </span>
        <span className="hidden sm:inline">
          WASD Ходьба (2×W Бег) · Пробел Прыжок · ЛКМ/ПКМ Действия · Z Зум · E Инвентарь · M Карта · Esc Пауза
        </span>
      </p>
    </div>
  );
});
