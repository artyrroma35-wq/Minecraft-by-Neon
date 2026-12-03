export interface FrameSparklineBar {
  heightPct: number;
  color: string;
  fps: number;
  frameMs: number;
}

export interface FrameSparklineSummary {
  avgFps: number;
  low1PctFps: number;
  maxFrameMs: number;
  bars: FrameSparklineBar[];
}

export const DEFAULT_SPARKLINE_CAPACITY = 40;

export function pushFrameTimeSample(
  history: readonly number[],
  frameMs: number,
  capacity = DEFAULT_SPARKLINE_CAPACITY,
): number[] {
  const clamped = Number.isFinite(frameMs) ? Math.max(1, Math.min(250, frameMs)) : 16.7;
  const next = history.length >= capacity ? history.slice(history.length - capacity + 1) : [...history];
  next.push(clamped);
  return next;
}

export function classifyFrameFpsColor(fps: number): string {
  if (fps >= 50) return '#4ade80';
  if (fps >= 28) return '#facc15';
  return '#f87171';
}

/**
 * Summarizes rolling frame-time samples into average FPS, 1%-low FPS,
 * and normalized SVG sparkline bar metrics (target ceiling = 50 ms / 20 FPS).
 */
export function buildFrameSparklineSummary(samples: readonly number[]): FrameSparklineSummary {
  if (samples.length === 0) {
    return { avgFps: 0, low1PctFps: 0, maxFrameMs: 0, bars: [] };
  }
  let sumMs = 0;
  let maxMs = 0;
  for (const ms of samples) {
    sumMs += ms;
    if (ms > maxMs) maxMs = ms;
  }
  const avgMs = sumMs / samples.length;
  const sortedDesc = [...samples].sort((a, b) => b - a);
  const lowSampleIdx = Math.min(sortedDesc.length - 1, Math.max(0, Math.floor(sortedDesc.length * 0.05)));
  const lowMs = sortedDesc[lowSampleIdx] || avgMs;

  const bars: FrameSparklineBar[] = samples.map((ms) => {
    const fps = Math.round(1000 / Math.max(1, ms));
    const heightPct = Math.max(12, Math.min(100, Math.round((ms / 50) * 100)));
    return {
      heightPct,
      color: classifyFrameFpsColor(fps),
      fps,
      frameMs: Number(ms.toFixed(1)),
    };
  });

  return {
    avgFps: Math.round(1000 / Math.max(1, avgMs)),
    low1PctFps: Math.round(1000 / Math.max(1, lowMs)),
    maxFrameMs: Number(maxMs.toFixed(1)),
    bars,
  };
}
