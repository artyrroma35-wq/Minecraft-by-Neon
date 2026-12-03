import { performance } from 'node:perf_hooks';
import { buildChunkMesh } from '../src/core/mesher';
import { VoxelWorldGenerator, WORLD_ARCHETYPE_ORDER } from '../src/core/worldGen';

console.log('=== Minecraft by Neon — vNeon 5.0 Engine Benchmark ===');

const gen = new VoxelWorldGenerator('BENCH-500', 'aether_archipelago');

// Warm-up
const warmBlocks = gen.generateChunk(0, 0);
buildChunkMesh(warmBlocks, { px: null, nx: null, pz: null, nz: null });

// 1. Chunk generation across 25 chunks
const t0 = performance.now();
const generated: Uint8Array[] = [];
for (let cz = -2; cz <= 2; cz++) {
  for (let cx = -2; cx <= 2; cx++) {
    generated.push(gen.generateChunk(cx, cz));
  }
}
const genMs = performance.now() - t0;

// 2. Smooth-AO + 3D BFS Light meshing across 25 chunks
const t1 = performance.now();
let totalTris = 0;
for (const blocks of generated) {
  const mesh = buildChunkMesh(blocks, { px: null, nx: null, pz: null, nz: null });
  totalTris +=
    (mesh.opaque.indices.length + mesh.water.indices.length + mesh.emissive.indices.length) / 3;
}
const meshMs = performance.now() - t1;

// 3. Archetype sanity sweep
const t2 = performance.now();
for (const arch of WORLD_ARCHETYPE_ORDER) {
  const g = new VoxelWorldGenerator('ARCH-500', arch);
  g.generateChunk(0, -1);
}
const archMs = performance.now() - t2;

console.log(
  `Generate 25 chunks : ${genMs.toFixed(1)} ms (${(genMs / 25).toFixed(2)} ms/chunk)`,
);
console.log(
  `Mesh 25 chunks (AO): ${meshMs.toFixed(1)} ms (${(meshMs / 25).toFixed(2)} ms/chunk, ${Math.round(totalTris).toLocaleString()} tris)`,
);
console.log(`5 Archetypes sweep : ${archMs.toFixed(1)} ms`);
