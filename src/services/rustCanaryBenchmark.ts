import type { RustCanaryKernel, RustCanaryMeshStats } from './rustCanaryWasm';

export interface RustCanaryBenchmarkRow {
  id: 'greedy' | 'streaming' | 'mobs' | 'audio' | 'engine';
  label: string;
  resultText: string;
  durationMs: number;
}

export interface RustCanaryBenchmarkReport {
  seed: string;
  chunkX: number;
  chunkZ: number;
  version: number;
  totalMs: number;
  mesh: RustCanaryMeshStats;
  disk512Count: number;
  mobsSurvived: number;
  audioRms: number;
  audioIr192kSamples: number;
  engineTicks: number;
  engineChunks: number;
  rows: RustCanaryBenchmarkRow[];
}

export interface RustCanaryTerrainGrid {
  size: number;
  values: Float32Array;
  min: number;
  max: number;
  durationMs: number;
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

export function runRustCanaryBenchmarkSuite(
  kernel: RustCanaryKernel,
  seed: string,
  chunkX = 0,
  chunkZ = 0,
): RustCanaryBenchmarkReport {
  const totalStart = nowMs();

  const t0 = nowMs();
  const mesh = kernel.binaryGreedyMeshChunk(seed, chunkX, chunkZ);
  const greedyMs = nowMs() - t0;

  const t1 = nowMs();
  const disk512Count = kernel.concentricDiskCount(512);
  const streamingMs = nowMs() - t1;

  const t2 = nowMs();
  const mobsSurvived = kernel.mobSoaStep(128, 30);
  const mobsMs = nowMs() - t2;

  const t3 = nowMs();
  const audioRms = kernel.audioRender71(4096);
  const audioIr192kSamples = kernel.audioIr192kLen();
  const audioMs = nowMs() - t3;

  const t4 = nowMs();
  const prevTicks = kernel.ticks();
  for (let i = 0; i < 60; i += 1) {
    kernel.step(1 / 60);
  }
  const engineMs = nowMs() - t4;
  const engineTicks = kernel.ticks() - prevTicks;
  const engineChunks = kernel.renderedChunks();

  const totalMs = nowMs() - totalStart;

  const rows: RustCanaryBenchmarkRow[] = [
    {
      id: 'greedy',
      label: 'u64 Binary Greedy Mesher (−64..319)',
      resultText: `${mesh.rawQuads.toLocaleString('ru-RU')} → ${mesh.mergedQuads.toLocaleString('ru-RU')} квадов (${mesh.reductionRatio.toFixed(2)}×)`,
      durationMs: greedyMs,
    },
    {
      id: 'streaming',
      label: 'Круговой стриминг 512 чанков',
      resultText: `${disk512Count.toLocaleString('ru-RU')} чанков`,
      durationMs: streamingMs,
    },
    {
      id: 'mobs',
      label: 'SoA ИИ и физика мобов (128 × 30 тиков)',
      resultText: `${mobsSurvived} активных мобов`,
      durationMs: mobsMs,
    },
    {
      id: 'audio',
      label: '7.1 DSP 655.35 кГц + 192 кГц Cave IR',
      resultText: `RMS ${audioRms.toFixed(4)} · IR ${audioIr192kSamples.toLocaleString('ru-RU')} сэмплов`,
      durationMs: audioMs,
    },
    {
      id: 'engine',
      label: 'Ядро MinecraftEngine (60 тиков)',
      resultText: `${engineTicks} тиков · ${engineChunks} чанков`,
      durationMs: engineMs,
    },
  ];

  return {
    seed,
    chunkX,
    chunkZ,
    version: kernel.version(),
    totalMs,
    mesh,
    disk512Count,
    mobsSurvived,
    audioRms,
    audioIr192kSamples,
    engineTicks,
    engineChunks,
    rows,
  };
}

export function sampleRustCanaryTerrainGrid(
  kernel: RustCanaryKernel,
  seed: string,
  chunkX: number,
  chunkZ: number,
  size = 32,
): RustCanaryTerrainGrid {
  const start = nowMs();
  const clampedSize = Math.max(8, Math.min(64, Math.round(size)));
  const values = new Float32Array(clampedSize * clampedSize);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const originX = chunkX * 16;
  const originZ = chunkZ * 16;

  for (let z = 0; z < clampedSize; z += 1) {
    for (let x = 0; x < clampedSize; x += 1) {
      const wx = (originX + x * 2) * 0.018;
      const wz = (originZ + z * 2) * 0.018;
      const h = kernel.noiseFbm2d(seed, wx, wz, 4);
      values[z * clampedSize + x] = h;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }

  return {
    size: clampedSize,
    values,
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : 1,
    durationMs: nowMs() - start,
  };
}
