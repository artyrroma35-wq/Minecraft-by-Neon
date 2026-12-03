import React, { useEffect, useState } from 'react';
import { Dices, Play, RotateCcw, Shield, Sparkles } from 'lucide-react';
import { HERO_CLASS_ORDER, HERO_CLASSES, type HeroClassId } from '../core/classes';
import {
  WORLD_ARCHETYPE_ORDER,
  WORLD_ARCHETYPES,
  type WorldArchetypeId,
} from '../core/worldGen';
import { hasSavedWorld } from '../engine/storage/worldStorage';
import type { GameMode, StartWorldOptions } from '../engine/VNeonEngine';

interface TitleScreenProps {
  onStartWorld: (opts: StartWorldOptions) => void;
  onContinueWorld: () => void;
}

const RANDOM_SEEDS = [
  'AETHER-500',
  'NEON-SPIRE',
  'CRYSTAL-77',
  'CITADEL-9',
  'AURORA-42',
  'OBSIDIAN-X',
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  onStartWorld,
  onContinueWorld,
}) => {
  const [heroClass, setHeroClass] = useState<HeroClassId>('vanguard');
  const [archetype, setArchetype] = useState<WorldArchetypeId>('aether_archipelago');
  const [mode, setMode] = useState<GameMode>('survival');
  const [seed, setSeed] = useState('VNEON-500');
  const savedExists = hasSavedWorld();

  const handleLaunch = () => {
    onStartWorld({ seed: seed.trim() || 'VNEON-500', archetype, mode, heroClass });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleLaunch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const activeClass = HERO_CLASSES[heroClass];
  const activeArch = WORLD_ARCHETYPES[archetype];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Directional left scrim leaving right 65%+ live 3D Aether Spire flyover unobstructed */}
      <div className="title-left-scrim pointer-events-none absolute inset-0" />

      {/* Left-Rail Command Stage */}
      <div className="pointer-events-auto relative z-10 flex h-full w-full max-w-[432px] flex-col justify-between px-7 py-6">
        <div className="flex flex-col gap-4">
          {/* Bespoke SVG Crystalline Beveled Brand Lockup */}
          <div className="flex items-center gap-3.5 pt-1">
            <svg
              viewBox="0 0 48 48"
              className="h-12 w-12 shrink-0 drop-shadow-[0_4px_14px_rgba(34,211,238,0.45)]"
              aria-hidden="true"
            >
              <polygon points="24,3 44,14 24,25 4,14" fill="#2dd4bf" stroke="#080d16" strokeWidth="1.8" />
              <polygon points="4,14 24,25 24,45 4,34" fill="#0e7490" stroke="#080d16" strokeWidth="1.8" />
              <polygon points="44,14 24,25 24,45 44,34" fill="#1e293b" stroke="#080d16" strokeWidth="1.8" />
              <polygon points="24,9 35,15 24,21 13,15" fill="#ecfeff" fillOpacity="0.82" />
              <polygon points="24,27 33,32 24,38 15,32" fill="#c084fc" fillOpacity="0.8" />
            </svg>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono-num text-[11px] font-bold tracking-[0.24em] text-cyan-300 uppercase">
                  BY NEON · VNEON 5.0 REMAKE
                </span>
              </div>
              <h1 className="font-display text-3xl font-extrabold tracking-wide text-white leading-none mt-0.5">
                MINECRAFT
              </h1>
            </div>
          </div>

          {/* Primary Play Action */}
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={handleLaunch}
              className="bevel-primary flex w-full cursor-pointer items-center justify-center gap-2.5 rounded-sm px-5 py-3.5 font-display text-lg font-bold tracking-wider text-slate-950 uppercase"
            >
              <Play className="h-5 w-5 fill-slate-950" />
              Войти в мир
            </button>

            {savedExists && (
              <button
                type="button"
                onClick={onContinueWorld}
                className="bevel-btn flex w-full cursor-pointer items-center justify-center gap-2 rounded-sm px-4 py-2 text-sm font-semibold text-cyan-200"
              >
                <RotateCcw className="h-4 w-4" />
                Продолжить сохранённый мир
              </button>
            )}
          </div>

          {/* Compact World & Hero Configuration */}
          <div className="obsidian-panel flex flex-col gap-3.5 rounded-sm p-4">
            {/* Hero RPG Class Selector */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <span className="flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-cyan-400" />
                  Класс героя
                </span>
                <span style={{ color: activeClass.accentHex }}>{activeClass.roleRu}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {HERO_CLASS_ORDER.map((id) => {
                  const spec = HERO_CLASSES[id];
                  const selected = heroClass === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setHeroClass(id)}
                      className={`cursor-pointer rounded-sm border px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-slate-800/95 text-white'
                          : 'border-slate-700/70 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                      }`}
                      style={selected ? { borderColor: spec.accentHex } : undefined}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display text-xs font-bold tracking-wide">
                          {spec.nameRu}
                        </span>
                        <span
                          className="h-2 w-2 rounded-xs"
                          style={{ backgroundColor: spec.accentHex }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
                {activeClass.summaryRu}
              </p>
            </div>

            {/* World Archetype Selector */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <span className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Архетип мира
                </span>
                <span style={{ color: activeArch.accentColor }}>{activeArch.shortRu}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {WORLD_ARCHETYPE_ORDER.map((id) => {
                  const arch = WORLD_ARCHETYPES[id];
                  const selected = archetype === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setArchetype(id)}
                      className={`cursor-pointer rounded-sm border px-2.5 py-1.5 text-center text-[11px] font-semibold transition-colors ${
                        selected
                          ? 'bg-slate-800 text-white'
                          : 'border-slate-700/70 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                      style={selected ? { borderColor: arch.accentColor } : undefined}
                      title={arch.labelRu}
                    >
                      {arch.shortRu}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
                {activeArch.descriptionRu}
              </p>
            </div>

            {/* Mode + Seed Row */}
            <div className="grid grid-cols-2 gap-2">
              <div className="flex overflow-hidden rounded-sm border border-slate-700/80 bg-slate-900/80">
                <button
                  type="button"
                  onClick={() => setMode('survival')}
                  className={`flex-1 cursor-pointer py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'survival'
                      ? 'bg-emerald-600 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Выживание
                </button>
                <button
                  type="button"
                  onClick={() => setMode('creative')}
                  className={`flex-1 cursor-pointer py-1.5 text-xs font-semibold transition-colors ${
                    mode === 'creative'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  Творческий
                </button>
              </div>

              <div className="flex items-center overflow-hidden rounded-sm border border-slate-700/80 bg-slate-900/90">
                <input
                  type="text"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value.toUpperCase().slice(0, 16))}
                  aria-label="Сид мира"
                  className="font-mono-num w-full bg-transparent px-2.5 py-1.5 text-xs text-cyan-200 outline-none"
                  placeholder="VNEON-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    setSeed(RANDOM_SEEDS[Math.floor(Math.random() * RANDOM_SEEDS.length)])
                  }
                  title="Случайный сид"
                  className="cursor-pointer border-l border-slate-700/80 px-2 py-1.5 text-slate-400 hover:text-cyan-300"
                >
                  <Dices className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Quiet Single-Line Borderless Controls Hint */}
        <p className="whitespace-nowrap text-[11px] font-medium tracking-wide text-slate-300/85">
          WASD — движение · V/C/X/R — навыки · E — инвентарь · J — герой · M — карта · T — чат
        </p>
      </div>
    </div>
  );
};
