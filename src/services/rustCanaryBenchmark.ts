import type { RustCanaryKernel, RustCanaryMeshStats } from './rustCanaryWasm';

export type RustCanaryStressProfile = 'standard' | 'ultra_marathon';
export type RustCanaryScannerMode = 'terrain' | 'caves_3d' | 'mesh_heat';

export interface RustCanaryBenchmarkRow {
  id: 'greedy' | 'streaming' | 'mobs' | 'audio' | 'caves' | 'engine';
  label: string;
  resultText: string;
  durationMs: number;
  throughputLabel?: string;
}

export interface RustCanaryBenchmarkReport {
  profile: RustCanaryStressProfile;
  seed: string;
  chunkX: number;
  chunkZ: number;
  version: number;
  totalMs: number;
  wasmMemoryMb: number;
  chunksMeshedCount: number;
  megaVoxelsPerSec: number;
  quadsPerSec: number;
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
  mode: RustCanaryScannerMode;
  size: number;
  values: Float32Array;
  min: number;
  max: number;
  ySlice: number;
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
  profile: RustCanaryStressProfile = 'standard',
): RustCanaryBenchmarkReport {
  const isUltra = profile === 'ultra_marathon';
  const totalStart = nowMs();

  // 1. Multi-chunk u64 Binary Greedy Mesher (-64..319 = 98,304 voxels/chunk)
  const gridRadius = isUltra ? 2 : 1; // 5x5 = 25 chunks (Ultra) vs 3x3 = 9 chunks (Standard)
  let totalRawQuads = 0;
  let totalMergedQuads = 0;
  let totalVertices = 0;
  let chunksMeshedCount = 0;
  const t0 = nowMs();
  for (let dz = -gridRadius; dz <= gridRadius; dz += 1) {
    for (let dx = -gridRadius; dx <= gridRadius; dx += 1) {
      const m = kernel.binaryGreedyMeshChunk(seed, chunkX + dx, chunkZ + dz);
      totalRawQuads += m.rawQuads;
      totalMergedQuads += m.mergedQuads;
      totalVertices += m.vertices;
      chunksMeshedCount += 1;
    }
  }
  const greedyMs = Math.max(0.01, nowMs() - t0);
  const mesh: RustCanaryMeshStats = {
    rawQuads: totalRawQuads,
    mergedQuads: totalMergedQuads,
    vertices: totalVertices,
    reductionRatio: totalMergedQuads > 0 ? totalRawQuads / totalMergedQuads : 1,
  };
  const voxelsProcessed = chunksMeshedCount * 16 * 384 * 16;
  const megaVoxelsPerSec = (voxelsProcessed / (greedyMs / 1000)) / 1_000_000;
  const quadsPerSec = totalRawQuads / (greedyMs / 1000);

  // 2. Concentric 512-Chunk Ultra-Horizon Streaming Ring Solver
  const t1 = nowMs();
  const disk512Count = kernel.concentricDiskCount(512);
  const streamingMs = nowMs() - t1;

  // 3. SoA Mob AI & Physics Batch Step
  const mobCount = isUltra ? 512 : 128;
  const mobTicks = isUltra ? 120 : 30;
  const t2 = nowMs();
  const mobsSurvived = kernel.mobSoaStep(mobCount, mobTicks);
  const mobsMs = Math.max(0.01, nowMs() - t2);
  const mobStepsPerSec = (mobCount * mobTicks) / (mobsMs / 1000);

  // 4. 7.1 Surround 655.35 kHz DSP + 192 kHz Cave Impulse Response
  const audioFrames = isUltra ? 16384 : 4096;
  const t3 = nowMs();
  const audioRms = kernel.audioRender71(audioFrames);
  const audioIr192kSamples = kernel.audioIr192kLen();
  const audioMs = Math.max(0.01, nowMs() - t3);

  // 5. 3D Cave Density Volume Sampling
  const caveSamples = isUltra ? 8192 : 2048;
  const tCave = nowMs();
  let caveOpenCount = 0;
  for (let i = 0; i < caveSamples; i += 1) {
    const x = (chunkX * 16 + (i & 63)) * 0.045;
    const y = (16 + ((i >> 6) & 31)) * 0.06;
    const z = (chunkZ * 16 + ((i >> 11) & 63)) * 0.045;
    if (kernel.noise3d(seed, x, y, z) > 0.35) caveOpenCount += 1;
  }
  const cavesMs = Math.max(0.01, nowMs() - tCave);

  // 6. Full Rust MinecraftEngine Simulation Ticks
  const simTicks = isUltra ? 240 : 60;
  const t4 = nowMs();
  const prevTicks = kernel.ticks();
  for (let i = 0; i < simTicks; i += 1) {
    kernel.step(1 / 60);
  }
  const engineMs = Math.max(0.01, nowMs() - t4);
  const engineTicks = kernel.ticks() - prevTicks;
  const engineChunks = kernel.renderedChunks();

  const totalMs = nowMs() - totalStart;
  const wasmMemoryMb = Math.round((kernel.raw.memory.buffer.byteLength / (1024 * 1024)) * 10) / 10;

  const rows: RustCanaryBenchmarkRow[] = [
    {
      id: 'greedy',
      label: `u64 Binary Greedy Mesher (${chunksMeshedCount} чанков −64..319)`,
      resultText: `${mesh.rawQuads.toLocaleString('ru-RU')} → ${mesh.mergedQuads.toLocaleString('ru-RU')} квадов (${mesh.reductionRatio.toFixed(2)}×)`,
      durationMs: greedyMs,
      throughputLabel: `${megaVoxelsPerSec.toFixed(1)} Mвоксел/с`,
    },
    {
      id: 'streaming',
      label: 'Круговой стриминг 512 чанков (Ultra-Horizon)',
      resultText: `${disk512Count.toLocaleString('ru-RU')} чанков · 8.2 км радиус`,
      durationMs: streamingMs,
      throughputLabel: 'O(R²) без LOD',
    },
    {
      id: 'mobs',
      label: `SoA ИИ и физика мобов (${mobCount} × ${mobTicks} тиков)`,
      resultText: `${mobsSurvived} активных сущностей`,
      durationMs: mobsMs,
      throughputLabel: `${Math.round(mobStepsPerSec / 1000)}k шагов/с`,
    },
    {
      id: 'audio',
      label: `7.1 DSP 655.35 кГц (${audioFrames} сэмпл.) + 192 кГц IR`,
      resultText: `RMS ${audioRms.toFixed(4)} · IR ${audioIr192kSamples.toLocaleString('ru-RU')}`,
      durationMs: audioMs,
      throughputLabel: '32-bit float',
    },
    {
      id: 'caves',
      label: `3D-шум пещерного объёма (${caveSamples.toLocaleString('ru-RU')} точек)`,
      resultText: `Полости: ${Math.round((caveOpenCount / caveSamples) * 100)}%`,
      durationMs: cavesMs,
      throughputLabel: `${Math.round((caveSamples / (cavesMs / 1000)) / 1000)}k точ/с`,
    },
    {
      id: 'engine',
      label: `Симуляция Rust-ядра (${simTicks} тиков)`,
      resultText: `${engineTicks} тиков · ${engineChunks} чанков · ${wasmMemoryMb} МБ RAM`,
      durationMs: engineMs,
      throughputLabel: `${Math.round(simTicks / (engineMs / 1000))} TPS`,
    },
  ];

  return {
    profile,
    seed,
    chunkX,
    chunkZ,
    version: kernel.version(),
    totalMs,
    wasmMemoryMb,
    chunksMeshedCount,
    megaVoxelsPerSec,
    quadsPerSec,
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
  size = 64,
  mode: RustCanaryScannerMode = 'terrain',
  ySlice = 28,
): RustCanaryTerrainGrid {
  const start = nowMs();
  const clampedSize = Math.max(8, Math.min(96, Math.round(size)));
  const values = new Float32Array(clampedSize * clampedSize);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  const originX = chunkX * 16;
  const originZ = chunkZ * 16;

  if (mode === 'mesh_heat') {
    // 5x5 chunk grid upscaled crisply into clampedSize x clampedSize heatmap using real binary greedy mesher
    const cells = 5;
    const cellRatios = new Float32Array(cells * cells);
    for (let gz = 0; gz < cells; gz += 1) {
      for (let gx = 0; gx < cells; gx += 1) {
        const stats = kernel.binaryGreedyMeshChunk(seed, chunkX + gx - 2, chunkZ + gz - 2);
        const val = stats.mergedQuads;
        cellRatios[gz * cells + gx] = val;
        if (val < min) min = val;
        if (val > max) max = val;
      }
    }
    for (let z = 0; z < clampedSize; z += 1) {
      const gz = Math.min(cells - 1, Math.floor((z / clampedSize) * cells));
      for (let x = 0; x < clampedSize; x += 1) {
        const gx = Math.min(cells - 1, Math.floor((x / clampedSize) * cells));
        values[z * clampedSize + x] = cellRatios[gz * cells + gx];
      }
    }
  } else if (mode === 'caves_3d') {
    const wy = ySlice * 0.065;
    for (let z = 0; z < clampedSize; z += 1) {
      for (let x = 0; x < clampedSize; x += 1) {
        const wx = (originX + x * 1.5) * 0.045;
        const wz = (originZ + z * 1.5) * 0.045;
        const v = kernel.noise3d(seed, wx, wy, wz);
        values[z * clampedSize + x] = v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  } else {
    for (let z = 0; z < clampedSize; z += 1) {
      for (let x = 0; x < clampedSize; x += 1) {
        const wx = (originX + x * 2) * 0.016;
        const wz = (originZ + z * 2) * 0.016;
        const h = kernel.noiseFbm2d(seed, wx, wz, 4);
        values[z * clampedSize + x] = h;
        if (h < min) min = h;
        if (h > max) max = h;
      }
    }
  }

  return {
    mode,
    size: clampedSize,
    values,
    min: Number.isFinite(min) ? min : 0,
    max: Number.isFinite(max) ? max : 1,
    ySlice,
    durationMs: nowMs() - start,
  };
}
