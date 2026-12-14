import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ULTRA_ASSET_PREFS,
  MOB_GLB_MODEL_MAP,
  parseUltraAssetPrefs,
  planSpawnUltraProps,
  serializeUltraAssetPrefs,
  ULTRA_3D_MODELS,
  ULTRA_4K_ATLAS_URLS,
  ULTRA_FLAC_SOUNDS,
} from './ultraAssets';

test('Ultra V2 catalogs define 4K PBR+Height textures, 26 authentic Minecraft .glb models, and 44 lossless FLAC tracks', () => {
  assert.ok(ULTRA_4K_ATLAS_URLS.diffuse.endsWith('.webp'));
  assert.ok(ULTRA_4K_ATLAS_URLS.normal.endsWith('.webp'));
  assert.ok(ULTRA_4K_ATLAS_URLS.arm.endsWith('.webp'));
  assert.ok(ULTRA_4K_ATLAS_URLS.height.endsWith('.webp'));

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
