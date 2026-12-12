import { memo, useState } from 'react';
import { GameMode } from '../engine/MinecraftEngine';
import { cycleDifficulty, type DifficultyId, getDifficultyConfig } from '../game/difficulty';
import { pickTitleSplash } from '../game/gameplayPolish';
import { cycleWorldPreset, getWorldPresetConfig, type WorldPresetId } from '../game/worldPresets';

interface TitleScreenProps {
  initialMode: GameMode;
  initialSeed: string;
  initialDifficulty: DifficultyId;
  initialWorldPreset?: WorldPresetId;
  hasSave: boolean;
  onStart: (mode: GameMode, seed: string, difficulty: DifficultyId, worldPreset: WorldPresetId) => void;
  onContinue: () => void;
  onStartGeoDemo?: () => void;
  onOpenWorlds?: () => void;
  onOpenMultiplayer?: () => void;
  onOpenGoogleDrive?: () => void;
  onOpenIntegrations?: () => void;
}

const PRESET_SEEDS = ['MINECRAFT-42', 'EMERALD-VALLEY', 'FROST-PEAKS', 'DESERT-OASIS', 'CRIMSON-CLIFFS'];

export const TitleScreen = memo(function TitleScreen({
  initialMode,
  initialSeed,
  initialDifficulty,
  initialWorldPreset = 'default',
  hasSave,
  onStart,
  onContinue,
  onStartGeoDemo,
  onOpenWorlds,
  onOpenMultiplayer,
  onOpenGoogleDrive,
  onOpenIntegrations,
}: TitleScreenProps) {
  const [mode, setMode] = useState<GameMode>(initialMode);
  const [seed, setSeed] = useState(initialSeed);
  const [difficulty, setDifficulty] = useState<DifficultyId>(initialDifficulty);
  const [worldPreset, setWorldPreset] = useState<WorldPresetId>(initialWorldPreset);
  const [seedIdx, setSeedIdx] = useState(0);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const diffCfg = getDifficultyConfig(difficulty);
  const presetCfg = getWorldPresetConfig(worldPreset);

  const cycleSeed = () => {
    const nextIdx = (seedIdx + 1) % PRESET_SEEDS.length;
    setSeedIdx(nextIdx);
    setSeed(PRESET_SEEDS[nextIdx]);
  };

  const normalizedSeed = seed.trim().slice(0, 28) || 'MINECRAFT-42';

  return (
    <div className="fixed inset-0 z-20 flex flex-col items-center justify-between px-4 sm:px-6 py-4 sm:py-8 pointer-events-none overflow-y-auto">
      {/* Subtle dark top/bottom scrims for crisp readability without blurring the live 3D voxel world */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(12,18,28,0.42) 0%, rgba(12,18,28,0.08) 45%, rgba(12,18,28,0.52) 100%)',
        }}
      />

      {/* Upper negative-space title lockup */}
      <div className="relative z-10 flex flex-col items-center mt-2 sm:mt-4 md:mt-8 shrink-0">
        <div className="relative">
          {/* Custom inline SVG 3D-extruded blocky stone & grass title emblem */}
          <svg
            viewBox="0 0 640 128"
            className="w-[290px] max-w-[90vw] sm:w-[480px] md:w-[600px] h-auto drop-shadow-[0_10px_0_rgba(0,0,0,0.48)]"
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

          <span
            className="mc-splash font-pixel text-[10px] sm:text-sm md:text-base text-[#ffff44] mc-text-shadow absolute right-1 sm:-right-8 -bottom-5 whitespace-nowrap"
            aria-hidden="true"
          >
            {pickTitleSplash(seedIdx)}
          </span>
          <span
            data-testid="title-v2-badge"
            className="font-pixel text-[10px] sm:text-xs text-[#bae6fd] px-2 py-0.5 border border-[#38bdf8] mc-text-shadow absolute left-1 sm:left-0 -bottom-5 whitespace-nowrap"
            style={{ backgroundColor: 'rgba(12, 20, 32, 0.88)' }}
          >
            BY NEON · WEBGPU
          </span>
        </div>
      </div>

      {/* Center-lower classic Minecraft stone button stack */}
      <div className="relative z-10 flex flex-col items-center gap-2 sm:gap-2.5 w-full max-w-[440px] pointer-events-auto my-auto pt-6">
        <button
          type="button"
          data-start="true"
          onClick={() => onStart(mode, normalizedSeed, difficulty, worldPreset)}
          className="mc-btn-primary w-full py-3 sm:py-3.5 px-6 font-pixel text-base sm:text-lg tracking-wide cursor-pointer whitespace-nowrap"
        >
          Играть в мир
        </button>

        {hasSave && (
          <button
            type="button"
            onClick={onContinue}
            className="mc-btn w-full py-2.5 px-6 font-pixel text-sm sm:text-base tracking-wide cursor-pointer whitespace-nowrap"
          >
            Продолжить сохранённый мир
          </button>
        )}

        {onStartGeoDemo && (
          <button
            type="button"
            data-testid="title-geodemo-btn"
            onClick={onStartGeoDemo}
            className="mc-btn w-full py-2.5 px-4 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
          >
            3D-мир по реальному месту (Париж)
          </button>
        )}

        <div className="grid grid-cols-3 gap-2 w-full">
          <button
            type="button"
            onClick={() => setMode((m) => (m === 'survival' ? 'creative' : 'survival'))}
            className="mc-btn py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
            aria-label={`Режим игры: ${mode === 'survival' ? 'Выживание' : 'Творческий'}`}
          >
            {mode === 'survival' ? 'Выживание' : 'Творческий'}
          </button>

          <button
            type="button"
            data-testid="title-difficulty-btn"
            onClick={() => setDifficulty((d) => cycleDifficulty(d))}
            className="mc-btn py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5"
            aria-label={`Сложность: ${diffCfg.labelRu}`}
            title={diffCfg.descriptionRu}
          >
            <span
              className="w-2 h-2 shrink-0 border border-black/70"
              style={{ backgroundColor: diffCfg.accentColor }}
              aria-hidden="true"
            />
            <span>{diffCfg.shortRu}</span>
          </button>

          <button
            type="button"
            data-testid="title-preset-btn"
            onClick={() => setWorldPreset((p) => cycleWorldPreset(p))}
            className="mc-btn py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap flex items-center justify-center gap-1.5"
            aria-label={`Тип мира: ${presetCfg.labelRu}`}
            title={`${presetCfg.labelRu}: ${presetCfg.descriptionRu}`}
          >
            <span
              className="w-2 h-2 shrink-0 border border-black/70"
              style={{ backgroundColor: presetCfg.accentColor }}
              aria-hidden="true"
            />
            <span>{presetCfg.shortRu}</span>
          </button>
        </div>

        {/* Mobile compact toggle to keep phone title screen uncluttered */}
        <button
          type="button"
          onClick={() => setMobileMoreOpen((v) => !v)}
          className="sm:hidden mc-btn w-full py-2 px-3 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
          aria-expanded={mobileMoreOpen}
          data-testid="title-mobile-more-btn"
        >
          {mobileMoreOpen ? 'Скрыть миры, сеть и сид ▴' : 'Миры, сеть, облако и сид ▾'}
        </button>

        {/* Secondary Actions & Seed (always visible on desktop sm+, collapsible on narrow mobile) */}
        <div
          className={`${
            mobileMoreOpen ? 'flex' : 'hidden sm:flex'
          } flex-col items-center gap-2 w-full`}
        >
          {(onOpenWorlds || onOpenMultiplayer) && (
            <div className="grid grid-cols-2 gap-2 w-full">
              {onOpenWorlds && (
                <button
                  type="button"
                  data-testid="title-worlds-btn"
                  onClick={onOpenWorlds}
                  className="mc-btn py-2 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
                >
                  Мои миры
                </button>
              )}
              {onOpenMultiplayer && (
                <button
                  type="button"
                  data-testid="title-multiplayer-btn"
                  onClick={onOpenMultiplayer}
                  className="mc-btn py-2 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
                >
                  Сетевая игра
                </button>
              )}
            </div>
          )}

          {(onOpenGoogleDrive || onOpenIntegrations) && (
            <div className="grid grid-cols-2 gap-2 w-full">
              {onOpenGoogleDrive && (
                <button
                  type="button"
                  data-testid="title-gdrive-btn"
                  onClick={onOpenGoogleDrive}
                  className="mc-btn py-2 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
                >
                  Google Диск
                </button>
              )}
              {onOpenIntegrations && (
                <button
                  type="button"
                  data-testid="title-integrations-btn"
                  onClick={onOpenIntegrations}
                  className="mc-btn py-2 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap"
                >
                  Интеграции
                </button>
              )}
            </div>
          )}

          <p
            data-testid="title-preset-desc"
            className="text-[11px] text-white/90 text-center mc-text-shadow leading-tight px-2"
          >
            {presetCfg.labelRu}: {presetCfg.descriptionRu}
          </p>

          <div className="flex items-stretch gap-2 w-full">
            <label htmlFor="title-seed-input" className="sr-only">
              Сид мира
            </label>
            <input
              id="title-seed-input"
              data-testid="title-seed-input"
              type="text"
              maxLength={28}
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              placeholder="Сид мира (напр. MINECRAFT-42)"
              className="flex-1 min-w-0 px-3 py-2 font-mono text-xs text-white border-2 border-[#1c1c1c] outline-none focus:border-[#70b84c]"
              style={{ backgroundColor: 'rgba(18, 22, 28, 0.86)' }}
            />
            <button
              type="button"
              data-testid="title-seed-cycle-btn"
              onClick={cycleSeed}
              className="mc-btn px-3 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap shrink-0"
              aria-label="Выбрать готовый сид"
              title="Переключить готовый сид мира"
            >
              Сид ↻
            </button>
          </div>
        </div>
      </div>

      {/* Flat, borderless control hint in bottom safe margin */}
      <p className="relative z-10 text-[11px] sm:text-sm text-white font-semibold tracking-wide text-center mc-text-shadow shrink-0 pt-2">
        <span className="sm:hidden">
          Крестовина — ходьба · Свайп — обзор · Копать / Ставить
        </span>
        <span className="hidden sm:inline">
          WASD Ходьба · Пробел Прыжок · E Инвентарь · M Карта · F3 Отладка · Esc Пауза
        </span>
      </p>
    </div>
  );
});
