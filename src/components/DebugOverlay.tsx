import { memo, useEffect, useMemo, useState } from 'react';
import type { HudSnapshot } from '../engine/MinecraftEngine';
import { countCircularChunksInRadius } from '../game/chunkStreaming';
import { computeChunkCoords } from '../game/debugHud';
import { getDifficultyConfig } from '../game/difficulty';
import { listNonDefaultGameRules } from '../game/gamerules';
import { tBiome, tDimension, tTime } from '../game/i18n';
import { buildFrameSparklineSummary, pushFrameTimeSample } from '../game/perfSparkline';
import { getWorldPresetConfig } from '../game/worldPresets';

interface PerfStats {
  avgFrameMs: number;
  fps: number;
  drawCalls: number;
  triangles: number;
  nearChunks: number;
  lodRings: number;
  lodDrawCalls: number;
  lodTriangles: number;
  workerPoolSize: number;
  workerPending: number;
  workerQueued: number;
  renderDistance: number;
  graphicsQuality: string;
  shaderMode: string;
  pixelRatio: number;
  isSoftwareGl: boolean;
  renderBackend?: string;
  renderBackendLabel?: string;
}

interface DebugOverlayProps {
  hud: HudSnapshot;
  hasTrackedWaypoint?: boolean;
  hasStatusEffects?: boolean;
}

function readLivePerf(): PerfStats | null {
  const api = (window as unknown as { __BLOCKCRAFT_PERF__?: { getStats?: () => PerfStats } }).__BLOCKCRAFT_PERF__;
  try {
    return api?.getStats?.() ?? null;
  } catch {
    return null;
  }
}

const WEATHER_RU: Record<HudSnapshot['weather'], string> = {
  clear: 'Ясно',
  rain: 'Дождь',
  snow: 'Снег',
};

/**
 * Authentic Minecraft Java-style F3 Debug Overlay with live frame-time sparkline.
 * Uses crisp semi-transparent dark strips with zero CSS backdrop-blur to stay GPU-friendly.
 */
export const DebugOverlay = memo(function DebugOverlay({
  hud,
  hasTrackedWaypoint = false,
  hasStatusEffects = false,
}: DebugOverlayProps) {
  const [perf, setPerf] = useState<PerfStats | null>(() => readLivePerf());
  const [frameSamples, setFrameSamples] = useState<number[]>(() => {
    const initial = readLivePerf();
    return initial && initial.avgFrameMs > 0 ? [initial.avgFrameMs] : [];
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const next = readLivePerf();
      setPerf(next);
      if (next && next.avgFrameMs > 0) {
        setFrameSamples((prev) => pushFrameTimeSample(prev, next.avgFrameMs));
      }
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const sparkline = useMemo(() => buildFrameSparklineSummary(frameSamples), [frameSamples]);

  const chunk = computeChunkCoords(hud.x, hud.z);
  const bx = Math.floor(hud.x);
  const by = Math.floor(hud.y);
  const bz = Math.floor(hud.z);

  const diffCfg = getDifficultyConfig(hud.difficulty);
  const presetCfg = getWorldPresetConfig(hud.worldPreset);
  const customRules = listNonDefaultGameRules(hud.gameRules);
  const liveFps = hud.fps > 0 ? hud.fps : perf ? Math.round(perf.fps) : 0;
  const liveMs = hud.frameTimeMs > 0 ? hud.frameTimeMs : perf ? perf.avgFrameMs : 0;
  const backendBadge = `${hud.renderBackend}${hud.isSoftwareRenderer ? ' · SW' : ''}`;
  const canaryStatus =
    typeof window !== 'undefined' ? window.__RUST_CANARY__?.getStatus() ?? null : null;
  const leftLines: string[] = [
    `Minecraft v4.0.0 R Beta Stable (${hud.mode === 'creative' ? 'Творческий' : 'Выживание'} · ${diffCfg.labelRu})`,
    liveFps > 0
      ? `${liveFps} FPS (${liveMs.toFixed(1)} ms) · ${backendBadge}${perf ? ` · DPR ${perf.pixelRatio.toFixed(2)}` : ''}`
      : `FPS: измерение... · ${backendBadge}`,
    canaryStatus?.ready
      ? `R Beta Rust WASM (Stable): ABI ${canaryStatus.version} · тиков: ${canaryStatus.ticks} · чанков: ${canaryStatus.renderedChunks}`
      : 'R Beta Rust WASM: загрузка…',
    `XYZ: ${hud.x.toFixed(1)} / ${hud.y.toFixed(1)} / ${hud.z.toFixed(1)}`,
    `Блок: ${bx} ${by} ${bz} · Чанк: ${chunk.cx}, ${chunk.cz} [${chunk.localX} ${chunk.localZ}]`,
    `Направление: ${hud.facing} (${Math.round(hud.headingDeg)}°) · Камера: ${hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'} · FOV ${hud.playerSettings.fov}°`,
    `Измерение: ${tDimension(hud.dimension)} · Тип: ${presetCfg.labelRu} · Биом: ${tBiome(hud.biome)}`,
    `Время: День ${hud.dayCount} (${tTime(hud.timeLabel)}) · Погода: ${WEATHER_RU[hud.weather]}`,
    `Сид: ${hud.seed}${hud.undoDepth > 0 ? ` · Undo: ${hud.undoDepth}` : ''}${customRules.length > 0 ? ` · Правила: ${customRules.join(', ')}` : ''}`,
  ];

  const rightLines: string[] = [
    `${hud.renderBackendLabel} · Качество: ${hud.graphicsQuality.toUpperCase()} · Шейдеры: ${hud.shaderMode} · LUT: ${hud.colorGrade}`,
    `Текстуры PBR: ${hud.ultraAssets.textures4kResolution} · 3D GLB: ${hud.ultraAssets.modelsLoaded}/${hud.ultraAssets.modelsTotal}${hud.ultraAssets.modelsTriangles > 0 ? ` (${(hud.ultraAssets.modelsTriangles / 1000).toFixed(1)}K tris)` : ''} · FLAC: ${hud.ultraAssets.flacLoaded}/${hud.ultraAssets.flacTotal}`,
    `Звук v1 Beta: ${hud.audioQualityLabel} · ${hud.acousticZoneLabel}`,
    perf
      ? `Draw Calls: ${perf.drawCalls} · Треугольники: ${perf.triangles.toLocaleString('ru-RU')}`
      : 'Draw Calls: —',
    perf
      ? perf.lodRings > 0
        ? `Чанки: ${perf.nearChunks} + ${perf.lodRings} LOD · Горизонт: ${perf.renderDistance} ч. (${((perf.renderDistance * 16) / 1000).toFixed(1)} км · ${countCircularChunksInRadius(perf.renderDistance).toLocaleString('ru-RU')} ч.)`
        : `Чанки: ${perf.nearChunks} · Дальность: ${perf.renderDistance} (100% чистые)`
      : `Дальность прорисовки: ${hud.renderDistance}`,
    perf
      ? `Web Workers: ${perf.workerPoolSize} · В работе: ${perf.workerPending} · Очередь: ${perf.workerQueued}`
      : 'Web Workers: —',
    hud.targetBlockName
      ? `Блок в прицеле: ${hud.targetBlockName}${hud.targetBlockPos ? ` (${hud.targetBlockPos.x}, ${hud.targetBlockPos.y}, ${hud.targetBlockPos.z})` : ''}`
      : 'Блок в прицеле: Воздух',
    hud.targetMob
      ? `Существо: ${hud.targetMob.name} (${Math.ceil(hud.targetMob.hp)}/${Math.ceil(hud.targetMob.maxHp)} HP · ${hud.targetMob.distance.toFixed(1)}м)`
      : `Цели: ${hud.advancementsUnlocked}/${hud.advancementsTotal} · Добыто: ${hud.blocksMined} · Построено: ${hud.blocksPlaced}`,
    'J Журнал · K Команды · F4 Камера · F1 HUD · F2 Снимок · F3 Отладка · L Цели',
  ];

  const topOffsetClass =
    hasTrackedWaypoint && hasStatusEffects
      ? 'top-[138px]'
      : hasTrackedWaypoint || hasStatusEffects
        ? 'top-[108px]'
        : 'top-20';

  return (
    <div
      data-testid="f3-debug-overlay"
      className={`fixed inset-x-2 ${topOffsetClass} z-25 pointer-events-none select-none flex justify-between items-start gap-4 font-mono text-[11px] leading-[1.35] text-[#f8fafc]`}
      style={{ fontVariantNumeric: 'tabular-nums' }}
      aria-live="off"
    >
      <div className="flex flex-col items-start gap-0.5 max-w-[48vw]">
        {leftLines.map((line, i) => (
          <div
            key={i}
            className="px-1.5 py-0.5 truncate max-w-full"
            style={{
              backgroundColor: 'rgba(16, 16, 16, 0.72)',
              textShadow: '1px 1px 0 rgba(0, 0, 0, 0.9)',
            }}
          >
            {line}
          </div>
        ))}
      </div>

      <div className="hidden md:flex flex-col items-end gap-0.5 max-w-[46vw]">
        {rightLines.map((line, i) => (
          <div
            key={i}
            className="px-1.5 py-0.5 truncate max-w-full text-right"
            style={{
              backgroundColor: 'rgba(16, 16, 16, 0.72)',
              textShadow: '1px 1px 0 rgba(0, 0, 0, 0.9)',
            }}
          >
            {line}
          </div>
        ))}

        {/* Rolling Frame-Time Sparkline (Minecraft Java F3-style perf graph) */}
        {sparkline.bars.length > 0 && (
          <div
            data-testid="f3-fps-sparkline"
            className="mt-1 px-2 py-1.5 flex flex-col gap-1 border border-[#3d3d3d]"
            style={{ backgroundColor: 'rgba(16, 16, 16, 0.78)' }}
          >
            <div className="flex items-center justify-between gap-3 text-[10px] text-[#d4d4d4]">
              <span>Кадр (ms)</span>
              <span>
                Ср: <strong className="text-[#7ec850]">{sparkline.avgFps}</strong> · 1%:{' '}
                <strong className="text-[#ffdf6b]">{sparkline.low1PctFps}</strong> · пик{' '}
                {sparkline.maxFrameMs}ms
              </span>
            </div>
            <svg
              viewBox="0 0 160 28"
              className="w-[180px] h-[28px] block"
              aria-hidden="true"
            >
              {/* 60 FPS reference line (16.7ms / 50ms = 33% from bottom -> y = 18.6) */}
              <line x1="0" y1="18.6" x2="160" y2="18.6" stroke="rgba(74,222,128,0.3)" strokeWidth="1" strokeDasharray="2 2" />
              {sparkline.bars.map((bar, idx) => {
                const barH = Math.max(3, Math.round((bar.heightPct / 100) * 26));
                const x = idx * 4;
                return (
                  <rect
                    key={idx}
                    x={x}
                    y={28 - barH}
                    width="3"
                    height={barH}
                    fill={bar.color}
                  />
                );
              })}
            </svg>
          </div>
        )}
      </div>
    </div>
  );
});
