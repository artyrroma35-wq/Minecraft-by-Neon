import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ULTRA_ASSET_PREFS,
  MOB_GLB_MODEL_MAP,
  parseUltraAssetPrefs,
  planSpawnUltraProps,
  resolveTargetPbrAtlasSize,
  serializeUltraAssetPrefs,
  ULTRA_3D_MODELS,
  ULTRA_4K_ATLAS_URLS,
  ULTRA_8K_ATLAS_URLS,
  ULTRA_FLAC_SOUNDS,
} from './ultraAssets';

function countGlbTriangles(filePath: string): number {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.readUInt32LE(0), 0x46546c67, `Invalid GLB magic in ${filePath}`);
  assert.equal(buf.readUInt32LE(4), 2, `Expected glTF 2.0 in ${filePath}`);
  const jsonLen = buf.readUInt32LE(12);
  assert.equal(buf.readUInt32LE(16), 0x4e4f534a, `Missing JSON chunk in ${filePath}`);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    accessors: Array<{ count: number }>;
    meshes: Array<{ primitives: Array<{ indices?: number; attributes?: { POSITION?: number } }> }>;
  };
  let tris = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (typeof prim.indices === 'number') {
        tris += Math.floor((gltf.accessors[prim.indices]?.count ?? 0) / 3);
      } else if (typeof prim.attributes?.POSITION === 'number') {
        tris += Math.floor((gltf.accessors[prim.attributes.POSITION]?.count ?? 0) / 3);
      }
    }
  }
  return tris;
}

test('Ultra V2 catalogs define 8K PBR+Height textures, 26 authentic Minecraft .glb models, and 44 lossless FLAC tracks', () => {
  assert.deepEqual(ULTRA_4K_ATLAS_URLS, ULTRA_8K_ATLAS_URLS);
  assert.ok(ULTRA_8K_ATLAS_URLS.diffuse.includes('/assets/textures/8k/') && ULTRA_8K_ATLAS_URLS.diffuse.endsWith('.webp'));
  assert.ok(ULTRA_8K_ATLAS_URLS.normal.includes('/assets/textures/8k/') && ULTRA_8K_ATLAS_URLS.normal.endsWith('.webp'));
  assert.ok(ULTRA_8K_ATLAS_URLS.arm.includes('/assets/textures/8k/') && ULTRA_8K_ATLAS_URLS.arm.endsWith('.webp'));
  assert.ok(ULTRA_8K_ATLAS_URLS.height.includes('/assets/textures/8k/') && ULTRA_8K_ATLAS_URLS.height.endsWith('.webp'));
  assert.ok(ULTRA_8K_ATLAS_URLS.manifest.endsWith('/8k/manifest.json'));

  // GPU capability negotiation: true 8K on 8192+ hardware GPUs, safe fallback on 4096-capped or software renderers
  const hw8k = resolveTargetPbrAtlasSize({ sourceWidth: 8192, gpuMaxTextureSize: 16384, isSoftwareGl: false });
  assert.equal(hw8k.targetSize, 8192);
  assert.equal(hw8k.tierLabel, '8K');
  assert.equal(hw8k.cappedByGpu, false);
  assert.equal(hw8k.resolutionLabel, '8192×8192 (8K)');

  const hw4kCap = resolveTargetPbrAtlasSize({ sourceWidth: 8192, gpuMaxTextureSize: 4096, isSoftwareGl: false });
  assert.equal(hw4kCap.targetSize, 4096);
  assert.equal(hw4kCap.tierLabel, '4K');
  assert.equal(hw4kCap.cappedByGpu, true);
  assert.equal(hw4kCap.resolutionLabel, '4096×4096 (GPU)');

  const swGl = resolveTargetPbrAtlasSize({ sourceWidth: 8192, gpuMaxTextureSize: 8192, isSoftwareGl: true });
  assert.equal(swGl.targetSize, 4096);
  assert.equal(swGl.tierLabel, '4K');
  assert.equal(swGl.cappedByGpu, true);
  assert.equal(swGl.resolutionLabel, '4096×4096 (SW)');

  const legacy2k = resolveTargetPbrAtlasSize({ sourceWidth: 8192, gpuMaxTextureSize: 2048, isSoftwareGl: false });
  assert.equal(legacy2k.targetSize, 2048);
  assert.equal(legacy2k.tierLabel, '2K');
  assert.equal(legacy2k.cappedByGpu, true);

  assert.equal(ULTRA_3D_MODELS.length, 26);
  const modelIds = new Set(ULTRA_3D_MODELS.map((m) => m.id));
  assert.equal(modelIds.size, 26);
  for (const m of ULTRA_3D_MODELS) {
    assert.ok(m.url.startsWith('/assets/models/minecraft/'), `Expected minecraft GLB path for ${m.id}`);
    assert.ok(m.url.endsWith('.glb'), `Expected Blender-compatible .glb model for ${m.id}, got ${m.url}`);
    assert.ok(m.targetHeightBlocks > 0.5 && m.targetHeightBlocks <= 4.0);
  }

  // Verify ALL 21 Minecraft mob kinds map 1:1 to their own dedicated .glb rig
  const mobEntries = Object.entries(MOB_GLB_MODEL_MAP);
  assert.equal(mobEntries.length, 21);
  for (const [mobKind, glbId] of mobEntries) {
    assert.equal(mobKind, glbId, `Mob ${mobKind} should map 1:1 to its own .glb (${glbId})`);
    assert.ok(modelIds.has(glbId), `Mob ${mobKind} maps to unknown GLB model ${glbId}`);
  }

  assert.equal(ULTRA_FLAC_SOUNDS.length, 44);
  const flacIds = new Set(ULTRA_FLAC_SOUNDS.map((s) => s.id));
  assert.equal(flacIds.size, 44);
  for (const s of ULTRA_FLAC_SOUNDS) {
    assert.ok(s.url.startsWith('/assets/audio/'));
    assert.ok(s.url.endsWith('.flac'));
    assert.ok(s.gainScale > 0 && s.gainScale <= 1);
  }
});

test('All 26 bundled Minecraft .glb models deliver >= 150,000 triangles total while staying compact', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  let totalTriangles = 0;
  let totalBytes = 0;
  for (const spec of ULTRA_3D_MODELS) {
    const filePath = path.join(publicDir, spec.url.replace(/^\//, ''));
    assert.ok(fs.existsSync(filePath), `Missing bundled GLB file: ${filePath}`);
    const stat = fs.statSync(filePath);
    totalBytes += stat.size;
    const tris = countGlbTriangles(filePath);
    assert.ok(tris > 1500, `Expected high-detail mesh (>1500 tris) for ${spec.id}, got ${tris}`);
    totalTriangles += tris;
  }
  assert.ok(
    totalTriangles >= 150000,
    `Expected >= 150,000 total triangles across 26 GLB models, got ${totalTriangles}`,
  );
  assert.ok(
    totalBytes < 16 * 1024 * 1024,
    `Expected GLB pack under 16 MB for fast web load, got ${(totalBytes / (1024 * 1024)).toFixed(2)} MB`,
  );
});

test('Ultra asset preferences parse and serialize safely with defaults enabled', () => {
  assert.deepEqual(parseUltraAssetPrefs(null), DEFAULT_ULTRA_ASSET_PREFS);
  assert.deepEqual(parseUltraAssetPrefs('not-json'), DEFAULT_ULTRA_ASSET_PREFS);

  const custom = {
    enable4kTextures: true,
    enableUltraModels: false,
    enableFlacAudio: true,
  };
  const roundtrip = parseUltraAssetPrefs(serializeUltraAssetPrefs(custom));
  assert.deepEqual(roundtrip, custom);
});

test('planSpawnUltraProps places only the 5 authentic Minecraft 3D props clear of player spawn origin', () => {
  const props = planSpawnUltraProps();
  assert.equal(props.length, 5);
  const validIds = new Set(ULTRA_3D_MODELS.filter((m) => m.kind === 'prop').map((m) => m.id));
  for (const p of props) {
    assert.ok(validIds.has(p.modelId), `Expected authentic Minecraft prop modelId, got ${p.modelId}`);
    const distFromOrigin = Math.hypot(p.offsetX, p.offsetZ);
    assert.ok(distFromOrigin >= 4.0, `${p.key} is too close to player spawn (${distFromOrigin})`);
  }
});
