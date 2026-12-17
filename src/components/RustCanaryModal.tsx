import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type RustCanaryBenchmarkReport,
  type RustCanaryTerrainGrid,
  runRustCanaryBenchmarkSuite,
  sampleRustCanaryTerrainGrid,
} from '../services/rustCanaryBenchmark';
import {
  getRustCanaryKernel,
  loadRustCanaryWasm,
  type RustCanaryKernel,
  type RustCanaryStatus,
} from '../services/rustCanaryWasm';

interface RustCanaryModalProps {
  initialSeed: string;
  isPlaying: boolean;
  onLaunchWithSeed?: (seed: string) => void;
  onClose: () => void;
}

function heightToTerrainRgb(normalized: number): [number, number, number] {
  if (normalized < 0.24) return [42, 92, 168]; // Deep water
  if (normalized < 0.34) return [72, 134, 198]; // Shallow water
  if (normalized < 0.4) return [214, 200, 144]; // Sand beach
  if (normalized < 0.66) return [96, 158, 66]; // Plains grass
  if (normalized < 0.8) return [64, 118, 52]; // Forest hills
  if (normalized < 0.91) return [124, 128, 132]; // Mountain stone
  return [238, 242, 246]; // Snow peak
}

export function RustCanaryModal({
  initialSeed,
  isPlaying,
  onLaunchWithSeed,
  onClose,
}: RustCanaryModalProps) {
  const [seed, setSeed] = useState(initialSeed || '482917304');
  const [chunkX, setChunkX] = useState(0);
  const [chunkZ, setChunkZ] = useState(0);
  const [loading, setLoading] = useState(() => !getRustCanaryKernel());
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<RustCanaryStatus | null>(() => getRustCanaryKernel()?.getStatus() ?? null);
  const [report, setReport] = useState<RustCanaryBenchmarkReport | null>(null);
  const [terrain, setTerrain] = useState<RustCanaryTerrainGrid | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const runLiveInspection = useCallback((kernel: RustCanaryKernel, targetSeed: string, cx: number, cz: number) => {
    const cleanSeed = targetSeed.trim() || '482917304';
    const nextReport = runRustCanaryBenchmarkSuite(kernel, cleanSeed, cx, cz);
    const nextTerrain = sampleRustCanaryTerrainGrid(kernel, cleanSeed, cx, cz, 32);
    setReport(nextReport);
    setTerrain(nextTerrain);
    setStatus(kernel.getStatus());
  }, []);

  useEffect(() => {
    let active = true;
    const existing = getRustCanaryKernel();
    if (existing) {
      setLoading(false);
      runLiveInspection(existing, seed, chunkX, chunkZ);
      return;
    }
    setLoading(true);
    void loadRustCanaryWasm().then((kernel) => {
      if (!active) return;
      setLoading(false);
      if (!kernel) {
        setError('Не удалось загрузить mc_canary.wasm');
        return;
      }
      setError(null);
      runLiveInspection(kernel, seed, chunkX, chunkZ);
    });
    return () => {
      active = false;
    };
    // Initial auto-run on modal mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!terrain || !canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    const { size, values, min, max } = terrain;
    const span = Math.max(0.0001, max - min);
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < values.length; i += 1) {
      const t = (values[i] - min) / span;
      const [r, g, b] = heightToTerrainRgb(t);
      const idx = i * 4;
      image.data[idx] = r;
      image.data[idx + 1] = g;
      image.data[idx + 2] = b;
      image.data[idx + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [terrain]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleRunBenchmark = () => {
    const kernel = getRustCanaryKernel();
    if (!kernel) return;
    runLiveInspection(kernel, seed, chunkX, chunkZ);
  };

  const handleRandomChunk = () => {
    const nextX = Math.floor(Math.random() * 64) - 32;
    const nextZ = Math.floor(Math.random() * 64) - 32;
    setChunkX(nextX);
    setChunkZ(nextZ);
    const kernel = getRustCanaryKernel();
    if (kernel) {
      runLiveInspection(kernel, seed, nextX, nextZ);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="R Beta Rust WebAssembly Stable"
      data-testid="rust-canary-modal"
    >
      <div className="mc-panel w-full max-w-[680px] p-4 sm:p-5 flex flex-col gap-3.5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-pixel text-base sm:text-lg text-[#1f1f1f]">R Beta · Rust WASM (Stable)</h2>
            <p className="text-xs text-[#424242] font-mono-num">
              {status?.ready
                ? `mc_canary.wasm · ABI ${status.version} · тиков: ${status.ticks} · чанков: ${status.renderedChunks}`
                : loading
                  ? 'Загрузка скомпилированного WASM-ядра…'
                  : error ?? 'Ядро не инициализировано'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="rust-canary-close-btn"
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            Закрыть
          </button>
        </div>

        {/* Interactive Seed + Chunk Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2 items-center">
          <input
            type="text"
            value={seed}
            maxLength={28}
            onChange={(e) => setSeed(e.target.value)}
            aria-label="Сид мира для Rust WASM"
            data-testid="rust-canary-seed-input"
            className="px-2.5 py-2 font-mono text-xs text-white border-2 border-[#1e1e1e] outline-none focus:border-[#ffffff]"
            style={{ backgroundColor: '#1d1f24' }}
          />
          <div className="flex items-center gap-1.5 text-xs font-mono-num text-[#242424]">
            <label htmlFor="canary-cx" className="font-semibold">
              X
            </label>
            <input
              id="canary-cx"
              type="number"
              value={chunkX}
              onChange={(e) => setChunkX(Number.parseInt(e.target.value, 10) || 0)}
              className="w-16 px-2 py-1.5 font-mono text-xs text-white border-2 border-[#1e1e1e]"
              style={{ backgroundColor: '#1d1f24' }}
            />
            <label htmlFor="canary-cz" className="font-semibold">
              Z
            </label>
            <input
              id="canary-cz"
              type="number"
              value={chunkZ}
              onChange={(e) => setChunkZ(Number.parseInt(e.target.value, 10) || 0)}
              className="w-16 px-2 py-1.5 font-mono text-xs text-white border-2 border-[#1e1e1e]"
              style={{ backgroundColor: '#1d1f24' }}
            />
          </div>
          <button
            type="button"
            onClick={handleRandomChunk}
            data-testid="rust-canary-random-chunk-btn"
            className="mc-btn px-3 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
          >
            Чанк ↻
          </button>
          <button
            type="button"
            onClick={handleRunBenchmark}
            disabled={loading || Boolean(error)}
            data-testid="rust-canary-run-btn"
            className="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            Запустить WASM
          </button>
        </div>

        {/* Live Terrain Sample + Live WASM Measurements */}
        {report && (
          <div className="grid grid-cols-1 md:grid-cols-[176px_1fr] gap-3.5 items-stretch">
            <div className="flex flex-col items-center justify-between gap-2 p-2.5 bg-[#a8a8a8] border-2 border-[#6e6e6e]">
              <canvas
                ref={canvasRef}
                width={32}
                height={32}
                data-testid="rust-canary-terrain-canvas"
                className="w-[144px] h-[144px] border-2 border-[#1a1a1a]"
                style={{ imageRendering: 'pixelated' }}
              />
              <div className="text-[11px] font-mono-num text-[#1f1f1f] text-center leading-tight">
                <div>Карта высот FBM (WASM)</div>
                <div className="text-[#424242]">
                  Чанк {report.chunkX}, {report.chunkZ} · {terrain ? `${terrain.durationMs.toFixed(2)} мс` : '—'}
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-1.5 bg-[#b2b2b2] border-2 border-[#6e6e6e] p-2.5">
              <div className="flex items-center justify-between border-b border-[#858585] pb-1.5 text-xs font-semibold text-[#1f1f1f]">
                <span>Живой прогон в браузере</span>
                <span className="font-mono-num" data-testid="rust-canary-total-ms">
                  Всего: {report.totalMs.toFixed(2)} мс
                </span>
              </div>

              <div className="flex flex-col divide-y divide-[#949494]" data-testid="rust-canary-benchmark-rows">
                {report.rows.map((row) => (
                  <div key={row.id} className="py-1.5 flex items-baseline justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1a1a1a] truncate">{row.label}</div>
                      <div className="text-[11px] font-mono-num text-[#3b3b3b]">{row.resultText}</div>
                    </div>
                    <span className="font-mono-num font-semibold text-[#1b4d16] whitespace-nowrap shrink-0">
                      {row.durationMs.toFixed(2)} мс
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-[#454545] font-mono-num">
            Rust 2024 · Stable 1.100.1 + Nightly SIMD · 10 крейтов
          </span>
          {!isPlaying && onLaunchWithSeed && (
            <button
              type="button"
              onClick={() => {
                onLaunchWithSeed(seed.trim() || '482917304');
                onClose();
              }}
              data-testid="rust-canary-play-btn"
              className="mc-btn-primary px-4 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap"
            >
              Играть с этим сидом
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
