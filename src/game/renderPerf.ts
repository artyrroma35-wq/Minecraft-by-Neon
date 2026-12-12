export type RenderBackendKind = 'WebGPU' | 'WebGL2';

export interface RenderBackendInfo {
  kind: RenderBackendKind;
  isWebGPU: boolean;
  isSoftware: boolean;
  adapterLabel: string;
  badgeLabel: string;
}

export interface TruthfulPerfSample {
  fps: number;
  frameTimeMs: number;
  sampleCount: number;
}

export interface HudLayoutProfile {
  isMobile: boolean;
  compactTopBar: boolean;
  showVerboseWorldMeta: boolean;
  showCornerMinimapByDefault: boolean;
  showInlineChatHistory: boolean;
}

/**
 * Resolves the truthful active rendering backend directly from the initialized
 * Three.js WebGPURenderer backend state — never spoofs WebGPU when running on WebGL2 fallback.
 */
export function resolveRenderBackendInfo(input: {
  isWebGPUBackend: boolean;
  isSoftware: boolean;
  adapterDescription?: string | null;
}): RenderBackendInfo {
  const isWebGPU = Boolean(input.isWebGPUBackend);
  const kind: RenderBackendKind = isWebGPU ? 'WebGPU' : 'WebGL2';
  const cleanedAdapter = (input.adapterDescription ?? '').trim();
  const adapterLabel =
    cleanedAdapter.length > 0
      ? cleanedAdapter
      : isWebGPU
        ? 'WebGPU Hardware Adapter'
        : input.isSoftware
          ? 'WebGL2 Software (SwiftShader)'
          : 'WebGL2 Fallback';
  const badgeLabel = input.isSoftware && !isWebGPU ? 'WebGL2 SW' : kind;

  return {
    kind,
    isWebGPU,
    isSoftware: Boolean(input.isSoftware),
    adapterLabel,
    badgeLabel,
  };
}

/**
 * Truthful sliding-window FPS & frame-time meter.
 * Counts actual rendered frames over a configurable time window (default 500ms)
 * without artificial inflation, smoothing bias, or minimum clamping.
 */
export class TruthfulFpsTracker {
  private readonly windowMs: number;
  private readonly timestamps: number[] = [];
  private lastSample: TruthfulPerfSample = {
    fps: 0,
    frameTimeMs: 0,
    sampleCount: 0,
  };

  constructor(windowMs = 500) {
    this.windowMs = Math.max(200, windowMs);
  }

  /**
   * Records a rendered frame timestamp (in ms, e.g. performance.now()).
   * Resets cleanly on non-monotonic jumps or huge tab-switch gaps (> 2000ms).
   */
  recordFrame(nowMs: number): TruthfulPerfSample {
    if (!Number.isFinite(nowMs)) return this.lastSample;

    const len = this.timestamps.length;
    if (len > 0) {
      const prev = this.timestamps[len - 1];
      const delta = nowMs - prev;
      if (delta <= 0 || delta > 4500) {
        this.timestamps.length = 0;
        this.timestamps.push(nowMs);
        this.lastSample = { fps: 0, frameTimeMs: 0, sampleCount: 1 };
        return this.lastSample;
      }
    }

    this.timestamps.push(nowMs);

    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 2 && this.timestamps[0] < cutoff) {
      this.timestamps.shift();
    }

    const count = this.timestamps.length;
    if (count < 2) {
      this.lastSample = { fps: 0, frameTimeMs: 0, sampleCount: count };
      return this.lastSample;
    }

    const elapsedMs = this.timestamps[count - 1] - this.timestamps[0];
    const intervals = count - 1;
    if (elapsedMs <= 0) {
      this.lastSample = { fps: 0, frameTimeMs: 0, sampleCount: count };
      return this.lastSample;
    }

    const avgFrameMs = elapsedMs / intervals;
    const rawFps = (intervals * 1000) / elapsedMs;

    this.lastSample = {
      fps: Math.max(0, Math.round(rawFps)),
      frameTimeMs: Math.round(avgFrameMs * 10) / 10,
      sampleCount: count,
    };
    return this.lastSample;
  }

  getSnapshot(): TruthfulPerfSample {
    return this.lastSample;
  }

  reset(): void {
    this.timestamps.length = 0;
    this.lastSample = { fps: 0, frameTimeMs: 0, sampleCount: 0 };
  }
}

/**
 * Computes responsive HUD layout density so mobile devices never suffer button overload.
 */
export function resolveHudLayoutProfile(viewportWidth: number, isTouchDevice: boolean): HudLayoutProfile {
  const isMobile = viewportWidth < 640 || (isTouchDevice && viewportWidth < 820);
  return {
    isMobile,
    compactTopBar: isMobile,
    showVerboseWorldMeta: !isMobile,
    showCornerMinimapByDefault: !isMobile,
    showInlineChatHistory: !isMobile,
  };
}

/**
 * Formats the truthful compact HUD performance readout, e.g. "60 FPS · WebGPU".
 */
export function formatPerfBadgeText(fps: number, backend: RenderBackendInfo): string {
  const fpsPart = fps > 0 ? `${Math.round(fps)} FPS` : '— FPS';
  return `${fpsPart} · ${backend.kind}`;
}
