import React, { useState } from 'react';
import {
  Award,
  Castle,
  CloudRain,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import { BLUEPRINTS } from '../core/blueprints';
import { HERO_CLASS_ORDER, HERO_CLASSES } from '../core/classes';
import { getWorldEventConfig, TRIGGERABLE_EVENTS } from '../core/worldEvents';
import type { WeatherId } from '../engine/world/SkyAtmosphere';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

interface HeroHubModalProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  onClose: () => void;
}

export const HeroHubModal: React.FC<HeroHubModalProps> = ({
  snap,
  engineRef,
  onClose,
}) => {
  const [tab, setTab] = useState<'classes' | 'mastery' | 'world' | 'architect'>('classes');

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="obsidian-panel-solid flex max-h-[88vh] w-full max-w-[900px] flex-col rounded-sm">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-lg font-bold tracking-wider text-white uppercase">
              Центр Героя · vNeon 5.0
            </h2>
            <span className="font-mono-num rounded-xs border border-emerald-500/50 bg-emerald-950/60 px-2 py-0.5 text-xs font-bold text-emerald-300">
              {snap.mastery.rankRu} · {snap.mastery.pct}%
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bevel-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-slate-300 hover:text-white"
            aria-label="Закрыть"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Strip */}
        <div className="grid grid-cols-4 border-b border-slate-800 bg-slate-950/70">
          {[
            { id: 'classes' as const, label: 'Классы (4)', icon: Shield },
            {
              id: 'mastery' as const,
              label: `Мастерство (${snap.mastery.completedCount}/${snap.mastery.totalCount})`,
              icon: Award,
            },
            { id: 'world' as const, label: 'События и Мир', icon: Sparkles },
            { id: 'architect' as const, label: 'Чертежи (8)', icon: Castle },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex cursor-pointer items-center justify-center gap-2 border-b-2 px-3 py-2.5 text-xs font-bold tracking-wide transition-colors ${
                tab === id
                  ? 'border-cyan-400 bg-slate-900 text-cyan-200'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="overflow-y-auto p-5">
          {tab === 'classes' && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {HERO_CLASS_ORDER.map((id) => {
                const spec = HERO_CLASSES[id];
                const active = snap.heroClass === id;
                return (
                  <div
                    key={id}
                    className={`flex flex-col justify-between gap-3 rounded-xs border p-4 ${
                      active ? 'bg-slate-900' : 'border-slate-800 bg-slate-950/80'
                    }`}
                    style={active ? { borderColor: spec.accentHex } : undefined}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h3 className="font-display text-base font-bold text-white">
                          {spec.nameRu}
                        </h3>
                        <span
                          className="font-mono-num text-[11px] font-bold"
                          style={{ color: spec.accentHex }}
                        >
                          {spec.roleRu}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                        {spec.summaryRu}
                      </p>
                      <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                        <div className="rounded-xs bg-slate-900/90 px-2 py-1">
                          <div className="text-slate-400">Дальность</div>
                          <div className="font-mono-num font-bold text-cyan-200">
                            {spec.reachMeters.toFixed(1)} м
                          </div>
                        </div>
                        <div className="rounded-xs bg-slate-900/90 px-2 py-1">
                          <div className="text-slate-400">Урон</div>
                          <div className="font-mono-num font-bold text-rose-300">
                            ×{spec.damageMult.toFixed(2)}
                          </div>
                        </div>
                        <div className="rounded-xs bg-slate-900/90 px-2 py-1">
                          <div className="text-slate-400">Добыча</div>
                          <div className="font-mono-num font-bold text-amber-300">
                            ×{spec.miningMult.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => engineRef.current?.setHeroClass(id)}
                      className={`w-full cursor-pointer rounded-xs py-2 text-xs font-bold uppercase ${
                        active ? 'bevel-primary text-slate-950' : 'bevel-btn text-slate-200'
                      }`}
                    >
                      {active ? 'Активный класс' : 'Активировать класс'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'mastery' && (
            <div className="flex flex-col gap-4">
              <div className="rounded-xs border border-slate-800 bg-slate-900/80 p-3.5">
                <div className="mb-1.5 flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-200">
                    Ранг героя: <span className="text-emerald-300">{snap.mastery.rankRu}</span>
                  </span>
                  <span className="font-mono-num text-cyan-300">
                    {snap.mastery.completedCount} / {snap.mastery.totalCount} испытаний
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden bg-slate-950">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all"
                    style={{ width: `${snap.mastery.pct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {snap.mastery.challenges.map((ch) => (
                  <div
                    key={ch.id}
                    className={`rounded-xs border p-3 ${
                      ch.completed
                        ? 'border-emerald-500/60 bg-emerald-950/25'
                        : 'border-slate-800 bg-slate-900/75'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-display text-xs font-bold text-white">
                        {ch.titleRu}
                      </span>
                      <span
                        className="font-mono-num text-xs font-bold"
                        style={{ color: ch.completed ? '#34d399' : ch.accentHex }}
                      >
                        {ch.current}/{ch.target}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">{ch.descRu}</p>
                    <div className="mt-2 h-1.5 w-full overflow-hidden bg-slate-950">
                      <div
                        className="h-full transition-all"
                        style={{
                          width: `${Math.min(100, Math.round((ch.current / ch.target) * 100))}%`,
                          backgroundColor: ch.completed ? '#34d399' : ch.accentHex,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'world' && (
            <div className="flex flex-col gap-5">
              <div>
                <h3 className="mb-2.5 font-display text-xs font-bold tracking-wider text-slate-400 uppercase">
                  События живого мира
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {TRIGGERABLE_EVENTS.map((evId) => {
                    const cfg = getWorldEventConfig(evId);
                    const active = snap.worldEvent === evId;
                    return (
                      <button
                        key={evId}
                        type="button"
                        onClick={() => engineRef.current?.triggerWorldEvent(evId)}
                        className="flex cursor-pointer flex-col gap-1 rounded-xs border bg-slate-900/90 p-3 text-left transition-colors hover:bg-slate-800"
                        style={{ borderColor: active ? cfg.accentHex : '#1e293b' }}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className="font-display text-sm font-bold"
                            style={{ color: cfg.accentHex }}
                          >
                            {cfg.labelRu}
                          </span>
                          {active && (
                            <span className="font-mono-num text-xs text-white">
                              {snap.worldEventRemaining}с
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300">{cfg.descriptionRu}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="rounded-xs border border-slate-800 bg-slate-900/80 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-300">
                    <Sun className="h-3.5 w-3.5" />
                    Время суток
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['dawn', 'Рассвет'],
                        ['day', 'День'],
                        ['sunset', 'Закат'],
                        ['night', 'Ночь'],
                      ] as const
                    ).map(([preset, lbl]) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => engineRef.current?.setTimePreset(preset)}
                        className="bevel-btn cursor-pointer rounded-xs py-1.5 text-xs font-semibold text-slate-200"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xs border border-slate-800 bg-slate-900/80 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                    <CloudRain className="h-3.5 w-3.5" />
                    Погода
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['clear', 'Ясно'],
                        ['rain', 'Дождь'],
                        ['snow', 'Снег'],
                        ['storm', 'Гроза'],
                      ] as [WeatherId, string][]
                    ).map(([w, lbl]) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => engineRef.current?.setWeather(w)}
                        className={`bevel-btn cursor-pointer rounded-xs py-1.5 text-xs font-semibold ${
                          snap.weather === w ? 'border-cyan-400 text-cyan-200' : 'text-slate-200'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xs border border-rose-900/70 bg-rose-950/25 p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-rose-300">
                    <Skull className="h-3.5 w-3.5" />
                    Босс-битва
                  </div>
                  <p className="mb-2.5 text-[11px] text-slate-300">
                    Призвать парящего Хранителя Эфира (160 HP) прямо перед собой.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      engineRef.current?.submitChatOrCommand('/summon boss');
                      onClose();
                    }}
                    className="w-full cursor-pointer rounded-xs border border-rose-500 bg-rose-600/85 py-1.5 text-xs font-bold text-white hover:bg-rose-500"
                  >
                    Призвать босса
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'architect' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-300">
                  Мгновенное строительство 3D-сооружений перед игроком с поддержкой отмены (/undo).
                </p>
                <button
                  type="button"
                  disabled={snap.undoCount === 0}
                  onClick={() => engineRef.current?.undoLastBuild()}
                  className={`flex items-center gap-1.5 rounded-xs px-3 py-1.5 text-xs font-bold ${
                    snap.undoCount > 0
                      ? 'bevel-btn cursor-pointer text-cyan-200'
                      : 'cursor-not-allowed border border-slate-800 bg-slate-950 text-slate-600'
                  }`}
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Отменить ({snap.undoCount})
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {BLUEPRINTS.map((bp) => (
                  <div
                    key={bp.id}
                    className="flex items-center justify-between gap-3 rounded-xs border border-slate-800 bg-slate-900/90 p-3"
                  >
                    <div>
                      <div className="font-display text-sm font-bold text-white">{bp.nameRu}</div>
                      <div className="mt-0.5 text-[11px] text-slate-400">{bp.descRu}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        engineRef.current?.buildBlueprintInFront(bp.id);
                        onClose();
                      }}
                      className="bevel-primary shrink-0 cursor-pointer rounded-xs px-3 py-1.5 text-xs font-bold text-slate-950"
                    >
                      Построить
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
