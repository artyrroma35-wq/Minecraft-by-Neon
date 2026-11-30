import { memo, useEffect, useState } from 'react';
import type { HudSnapshot } from '../engine/MinecraftEngine';
import { computeChunkCoords } from '../game/debugHud';
import { getDifficultyConfig } from '../game/difficulty';
import { listNonDefaultGameRules } from '../game/gamerules';
import { tBiome, tDimension, tTime } from '../game/i18n';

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
}

interface DebugOverlayProps {
  hud: HudSnapshot;
  hasTrackedWaypoint?: boolean;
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
 * Authentic Minecraft Java-style F3 Debug Overlay.
 * Uses crisp semi-transparent dark strips with zero CSS backdrop-blur to stay WebGL-friendly.
 */
export const DebugOverlay = memo(function DebugOverlay({
  hud,
  hasTrackedWaypoint = false,
}: DebugOverlayProps) {
  const [perf, setPerf] = useState<PerfStats | null>(() => readLivePerf());

  useEffect(() => {
    const id = window.setInterval(() => {
      setPerf(readLivePerf());
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const chunk = computeChunkCoords(hud.x, hud.z);
  const bx = Math.floor(hud.x);
  const by = Math.floor(hud.y);
  const bz = Math.floor(hud.z);

  const diffCfg = getDifficultyConfig(hud.difficulty);
  const customRules = listNonDefaultGameRules(hud.gameRules);
  const leftLines: string[] = [
    `Minecraft by Neon v1.7.0 (${hud.mode === 'creative' ? 'Творческий' : 'Выживание'} · ${diffCfg.labelRu})`,
    perf
      ? `${Math.round(perf.fps)} FPS (${perf.avgFrameMs.toFixed(1)} ms) · DPR ${perf.pixelRatio.toFixed(2)}${perf.isSoftwareGl ? ' · SwiftShader' : ''}`
      : 'FPS: измерение...',
    `XYZ: ${hud.x.toFixed(1)} / ${hud.y.toFixed(1)} / ${hud.z.toFixed(1)}`,
    `Блок: ${bx} ${by} ${bz} · Чанк: ${chunk.cx}, ${chunk.cz} [${chunk.localX} ${chunk.localZ}]`,
    `Направление: ${hud.facing} (${Math.round(hud.headingDeg)}°) · Камера: ${hud.cameraView === 'third' ? '3-е лицо' : '1-е лицо'} · FOV ${hud.playerSettings.fov}°`,
    `Измерение: ${tDimension(hud.dimension)} · Биом: ${tBiome(hud.biome)}`,
    `Время: День ${hud.dayCount} (${tTime(hud.timeLabel)}) · Погода: ${WEATHER_RU[hud.weather]}`,
    `Сид: ${hud.seed}${customRules.length > 0 ? ` · Правила: ${customRules.join(', ')}` : ''}`,
  ];

  const rightLines: string[] = [
    `WebGL2 · Качество: ${hud.graphicsQuality.toUpperCase()} · Шейдеры: ${hud.shaderMode}`,
    perf
      ? `Draw Calls: ${perf.drawCalls} · Треугольники: ${perf.triangles.toLocaleString('ru-RU')}`
      : 'Draw Calls: —',
    perf
      ? `Ближние чанки: ${perf.nearChunks} · Дальность: ${perf.renderDistance} (LOD колец: ${perf.lodRings})`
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
    'F1 Скрыть HUD · F2 Скриншот · F3 Отладка · L Цели · H Клавиши',
  ];

  return (
    <div
      data-testid="f3-debug-overlay"
      className={`fixed inset-x-2 ${hasTrackedWaypoint ? 'top-[108px]' : 'top-20'} z-25 pointer-events-none select-none flex justify-between items-start gap-4 font-mono text-[11px] leading-[1.35] text-[#f8fafc]`}
      style={{ fontVariantNumeric: 'tabular-nums' }}
      aria-live="off"
    >
      <div className="flex flex-col items-start gap-0.5 max-w-[48vw]">
        {leftLines.map((line, i) => (
          <div
            key={i}
            className="px-1.5 py-0.5 truncate max-w-full"
            style={{
              backgroundColor: 'rgba(12, 16, 22, 0.72)',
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
              backgroundColor: 'rgba(12, 16, 22, 0.72)',
              textShadow: '1px 1px 0 rgba(0, 0, 0, 0.9)',
            }}
          >
            {line}
          </div>
        ))}
      </div>
    </div>
  );
});
