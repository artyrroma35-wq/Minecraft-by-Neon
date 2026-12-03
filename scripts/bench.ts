import { performance } from 'node:perf_hooks';
import { BlockId } from '../src/game/blocks';
import {
  buildChunkMeshBuffersFromSnapshot,
  extractChunkMeshSnapshot,
} from '../src/game/chunkMesherCore';
import { VoxelWorld } from '../src/game/world';
import { MinimapSampler } from '../src/engine/systems/mapSampler';

interface BenchRow {
  label: string;
  units: number;
  unitName: string;
  totalMs: number;
  extra?: string;
}

function measure(label: string, units: number, unitName: string, fn: () => string | void): BenchRow {
  const start = performance.now();
  const extra = fn() ?? undefined;
  const totalMs = performance.now() - start;
  return { label, units, unitName, totalMs, extra };
}

function runBenchmarks(): void {
  const rows: BenchRow[] = [];

  // 1. Overworld terrain generation (5x5 = 25 chunks)
  const overworld = new VoxelWorld('BENCH-OVERWORLD-42', 'overworld');
  rows.push(
    measure('Overworld Terrain Gen (5×5)', 25, 'chunks', () => {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          overworld.getChunk(dx, dz);
        }
      }
    }),
  );

  // Place light/water/glass mix to exercise all 3 mesh layers + 3D BFS light
  const surfY = overworld.getSurfaceHeightAt(8, 8);
  overworld.setBlock(8, surfY + 1, 8, BlockId.Torch);
  overworld.setBlock(9, surfY + 1, 8, BlockId.Glass);
  overworld.setBlock(10, surfY + 1, 8, BlockId.Water);

  // 2. Worker Snapshot + Greedy Meshing + 3D BFS Lighting (3x3 = 9 inner chunks)
  let totalTriangles = 0;
  rows.push(
    measure('Worker Greedy Mesh + 3D BFS Light', 9, 'chunks', () => {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const snap = extractChunkMeshSnapshot(overworld, dx, dz);
          const meshes = buildChunkMeshBuffersFromSnapshot(snap);
          if (meshes.opaque) totalTriangles += meshes.opaque.indices.length / 3;
          if (meshes.cutout) totalTriangles += meshes.cutout.indices.length / 3;
          if (meshes.water) totalTriangles += meshes.water.indices.length / 3;
        }
      }
      return `${Math.round(totalTriangles / 9)} tris/chunk avg`;
    }),
  );

  // 3. Nether terrain generation (3x3 = 9 chunks)
  const nether = new VoxelWorld('BENCH-NETHER-42', 'nether');
  rows.push(
    measure('Nether Terrain Gen (3×3)', 9, 'chunks', () => {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          nether.getChunk(dx, dz);
        }
      }
    }),
  );

  // 4. End terrain generation (3x3 = 9 chunks)
  const endWorld = new VoxelWorld('BENCH-END-42', 'end');
  rows.push(
    measure('End Island Terrain Gen (3×3)', 9, 'chunks', () => {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          endWorld.getChunk(dx, dz);
        }
      }
    }),
  );

  // 5. Minimap Sampler (200 samples with caching)
  const minimap = new MinimapSampler(21, 2);
  rows.push(
    measure('Minimap Sampler (21×21 cached)', 200, 'samples', () => {
      for (let i = 0; i < 200; i++) {
        minimap.sample(overworld, 'overworld', 8 + (i % 16) * 0.25, 8 + (i % 16) * 0.25, i * 0.1, [], []);
      }
    }),
  );

  console.log('\n## Minecraft by Neon — Voxel Engine Benchmarks\n');
  console.log('| Benchmark | Total | Avg / Unit | Throughput | Notes |');
  console.log('| --- | ---: | ---: | ---: | --- |');
  for (const r of rows) {
    const avgMs = r.totalMs / r.units;
    const perSec = Math.round((r.units / Math.max(0.001, r.totalMs)) * 1000);
    console.log(
      `| ${r.label} | ${r.totalMs.toFixed(1)} ms | ${avgMs.toFixed(2)} ms | ${perSec.toLocaleString('en-US')} ${r.unitName}/s | ${r.extra ?? '—'} |`,
    );
  }
  console.log('');
}

runBenchmarks();
