import { memo, useState } from 'react';
import { GameMode } from '../engine/MinecraftEngine';
import { cycleDifficulty, type DifficultyId, getDifficultyConfig } from '../game/difficulty';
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
  onOpenRustCanary?: () => void;
  onOpenGeminiDecisions?: () => void;
  onOpenGoogleDrive?: () => void;
  onOpenIntegrations?: () => void;
}

const PRESET_SEEDS = [
  '482917304',
  '-719402815',
  '1904827361',
  '-305819244',
  '847261905',
];

export const TitleScreen = memo(function TitleScreen({
  initialMode,
  initialSeed,
  initialDifficulty,
  initialWorldPreset = 'default',
  hasSave,
  onStart,
  onContinue,
  onOpenWorlds,
  onOpenMultiplayer,
  onOpenRustCanary,
  onOpenGeminiDecisions,
}: TitleScreenProps) {
  const [mode, setMode] = useState<GameMode>(initialMode);
  const [seed, setSeed] = useState(initialSeed);
  const [difficulty, setDifficulty] = useState<DifficultyId>(initialDifficulty);
  const [worldPreset, setWorldPreset] = useState<WorldPresetId>(initialWorldPreset);
  const [seedIdx, setSeedIdx] = useState(0);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const diffCfg = getDifficultyConfig(difficulty);
  const presetCfg = getWorldPresetConfig(worldPreset);

  const cycleSeed = () => {
    const nextIdx = (seedIdx + 1) % PRESET_SEEDS.length;
    setSeedIdx(nextIdx);
    setSeed(PRESET_SEEDS[nextIdx]);
  };

  const normalizedSeed = seed.trim().slice(0, 28) || '482917304';

  return (
    <div className="fixed inset-0 z-20 flex flex-col items-center justify-between px-4 sm:px-8 py-5 sm:py-8 pointer-events-none overflow-y-auto">
      {/* Subtle bottom-weighted vignette so the crisp sky and voxel panorama stay natural */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(180deg, rgba(8,12,18,0.18) 0%, rgba(8,12,18,0.04) 48%, rgba(8,12,18,0.42) 100%)',
        }}
      />

      {/* Classic chiseled stone MINECRAFT monolith emblem */}
      <div className="relative z-10 flex flex-col items-center mt-4 sm:mt-8 md:mt-12 shrink-0">
        <svg
          viewBox="0 0 640 124"
          className="w-[290px] max-w-[90vw] sm:w-[490px] md:w-[590px] h-auto drop-shadow-[0_10px_0_rgba(0,0,0,0.52)]"
          role="img"
          aria-label="Minecraft"
        >
          <defs>
            <pattern id="mcStoneFace" width="16" height="16" patternUnits="userSpaceOnUse">
              <rect width="16" height="16" fill="#9c9c9c" />
              <rect x="0" y="0" width="8" height="4" fill="#b0b0b0" />
              <rect x="8" y="4" width="8" height="4" fill="#898989" />
              <rect x="2" y="8" width="6" height="4" fill="#7c7c7c" />
              <rect x="10" y="12" width="6" height="4" fill="#a8a8a8" />
              <rect x="0" y="12" width="4" height="4" fill="#6f6f6f" />
              <rect x="12" y="0" width="4" height="4" fill="#bebebe" />
            </pattern>
            <linearGradient id="mcStoneShade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.24" />
              <stop offset="45%" stopColor="#ffffff" stopOpacity="0.0" />
              <stop offset="100%" stopColor="#000000" stopOpacity="0.34" />
            </linearGradient>
          </defs>

          {/* Deep carved 3D block extrusion */}
          <text
            x="320"
            y="98"
            textAnchor="middle"
            fontFamily="Silkscreen, monospace"
            fontWeight="700"
            fontSize="74"
            letterSpacing="4"
            fill="#1f1f1f"
            stroke="#0e0e0e"
            strokeWidth="12"
            strokeLinejoin="miter"
          >
            MINECRAFT
          </text>
          <text
            x="320"
            y="91"
            textAnchor="middle"
            fontFamily="Silkscreen, monospace"
            fontWeight="700"
            fontSize="74"
            letterSpacing="4"
            fill="#474747"
            stroke="#161616"
            strokeWidth="9"
            strokeLinejoin="miter"
          >
            MINECRAFT
          </text>
          {/* Chiseled weathered stone face */}
          <text
            x="320"
            y="83"
            textAnchor="middle"
            fontFamily="Silkscreen, monospace"
            fontWeight="700"
            fontSize="74"
            letterSpacing="4"
            fill="url(#mcStoneFace)"
            stroke="#181818"
            strokeWidth="4"
            strokeLinejoin="miter"
          >
            MINECRAFT
          </text>
          <text
            x="320"
            y="83"
            textAnchor="middle"
            fontFamily="Silkscreen, monospace"
            fontWeight="700"
            fontSize="74"
            letterSpacing="4"
            fill="url(#mcStoneShade)"
          >
            MINECRAFT
          </text>
        </svg>
      </div>

      {/* Authentic Java Edition stone button column */}
      <div className="relative z-10 flex flex-col items-center gap-2.5 w-full max-w-[400px] pointer-events-auto my-auto pt-4">
        <button
          type="button"
          data-start="true"
          onClick={() => onStart(mode, normalizedSeed, difficulty, worldPreset)}
          className="mc-btn w-full py-3 sm:py-3.5 px-6 font-pixel text-sm sm:text-base tracking-wide cursor-pointer whitespace-nowrap"
        >
          Одиночная игра
        </button>

        {hasSave && (
          <button
            type="button"
            onClick={onContinue}
            className="mc-btn w-full py-2.5 sm:py-3 px-6 font-pixel text-sm sm:text-base tracking-wide cursor-pointer whitespace-nowrap"
          >
            Продолжить игру
          </button>
        )}

        {onOpenMultiplayer && (
          <button
            type="button"
            data-testid="title-multiplayer-btn"
            onClick={onOpenMultiplayer}
            className="mc-btn w-full py-2.5 sm:py-3 px-6 font-pixel text-sm sm:text-base tracking-wide cursor-pointer whitespace-nowrap"
          >
            Сетевая игра
          </button>
        )}

        <div className="grid grid-cols-2 gap-2.5 w-full">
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
          <button
            type="button"
            data-testid="title-options-btn"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((v) => !v)}
            className={`mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap ${
              onOpenWorlds ? '' : 'col-span-2'
            }`}
          >
            Настройки мира…
          </button>
        </div>

        {(onOpenRustCanary || onOpenGeminiDecisions) && (
          <div className="grid grid-cols-2 gap-2.5 w-full">
            {onOpenGeminiDecisions && (
              <button
                type="button"
                data-testid="title-decisions-btn"
                onClick={onOpenGeminiDecisions}
                className={`mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap ${
                  onOpenRustCanary ? '' : 'col-span-2'
                }`}
              >
                Decision 2…
              </button>
            )}
            {onOpenRustCanary && (
              <button
                type="button"
                data-testid="title-rust-canary-btn"
                onClick={onOpenRustCanary}
                className={`mc-btn py-2.5 px-3 font-pixel text-xs sm:text-sm tracking-wide cursor-pointer whitespace-nowrap ${
                  onOpenGeminiDecisions ? '' : 'col-span-2'
                }`}
              >
                Ultra Canary v1.1
              </button>
            )}
          </div>
        )}

        {/* Collapsible world generation parameters (cleanly tucked away by default like Java Edition) */}
        {optionsOpen && (
          <div
            className="w-full flex flex-col gap-2 p-2.5 border-2 border-[#1a1a1a]"
            style={{ backgroundColor: 'rgba(18, 20, 24, 0.84)' }}
            data-testid="title-world-options"
          >
            <div className="grid grid-cols-3 gap-1.5 w-full">
              <button
                type="button"
                onClick={() => setMode((m) => (m === 'survival' ? 'creative' : 'survival'))}
                className="mc-btn py-2 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                aria-label={`Режим игры: ${mode === 'survival' ? 'Выживание' : 'Творческий'}`}
              >
                {mode === 'survival' ? 'Выживание' : 'Творческий'}
              </button>

              <button
                type="button"
                data-testid="title-difficulty-btn"
                onClick={() => setDifficulty((d) => cycleDifficulty(d))}
                className="mc-btn py-2 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                aria-label={`Сложность: ${diffCfg.labelRu}`}
                title={diffCfg.descriptionRu}
              >
                {diffCfg.shortRu}
              </button>

              <button
                type="button"
                data-testid="title-preset-btn"
                onClick={() => setWorldPreset((p) => cycleWorldPreset(p))}
                className="mc-btn py-2 px-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                aria-label={`Тип мира: ${presetCfg.labelRu}`}
                title={`${presetCfg.labelRu}: ${presetCfg.descriptionRu}`}
              >
                {presetCfg.shortRu}
              </button>
            </div>

            <div className="flex items-stretch gap-1.5 w-full">
              <label htmlFor="title-seed-input" className="sr-only">
                Ключ генерации мира
              </label>
              <input
                id="title-seed-input"
                data-testid="title-seed-input"
                type="text"
                maxLength={28}
                value={seed}
                onChange={(e) => setSeed(e.target.value)}
                placeholder="Ключ генерации"
                className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs text-white border-2 border-[#121212] outline-none focus:border-[#a8a8a8]"
                style={{ backgroundColor: 'rgba(10, 12, 16, 0.9)' }}
              />
              <button
                type="button"
                data-testid="title-seed-cycle-btn"
                onClick={cycleSeed}
                className="mc-btn px-2.5 py-1.5 font-pixel text-[10px] cursor-pointer whitespace-nowrap shrink-0"
                aria-label="Случайный ключ генерации"
                title="Выбрать другой ключ генерации"
              >
                Сид ↻
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Classic Minecraft Java Edition bottom corners */}
      <div className="relative z-10 w-full flex items-center justify-between text-[11px] sm:text-xs text-white/90 font-mono-num mc-text-shadow shrink-0 pt-2">
        <span>Minecraft 1.21 · v4.1.0 R Beta Stable</span>
        <span className="hidden sm:inline text-white/80">
          WASD Ходьба · Пробел Прыжок · E Инвентарь · F3 Отладка · Esc Пауза
        </span>
        <span className="sm:hidden text-white/80">Сенсорное управление</span>
      </div>
    </div>
  );
});
