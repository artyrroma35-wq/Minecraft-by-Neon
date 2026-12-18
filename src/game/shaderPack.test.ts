import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateShaderFallback,
  formatShaderFallbackToast,
  formatStartupToast,
  resolveInitialShaderMode,
} from './shaderPack';

test('resolveInitialShaderMode defaults to off on SwiftShader and v2 on hardware GPU', () => {
  assert.equal(resolveInitialShaderMode(true), 'off');
  assert.equal(resolveInitialShaderMode(false), 'v2');
});

test('evaluateShaderFallback triggers on compile errors, zero draw calls, and software GL v2', () => {
  assert.deepEqual(
    evaluateShaderFallback({
      currentMode: 'v2',
      usingBaseMaterials: false,
      isSoftwareGl: false,
      renderError: true,
      consecutiveZeroDrawFrames: 0,
      loadedChunkMeshes: 10,
    }),
    { shouldFallback: true, reason: 'compile_error' },
  );

  assert.deepEqual(
    evaluateShaderFallback({
      currentMode: 'vibrant',
      usingBaseMaterials: false,
      isSoftwareGl: false,
      renderError: false,
      consecutiveZeroDrawFrames: 2,
      loadedChunkMeshes: 61,
    }),
    { shouldFallback: true, reason: 'zero_draw_calls' },
  );

  assert.deepEqual(
    evaluateShaderFallback({
      currentMode: 'v2',
      usingBaseMaterials: false,
      isSoftwareGl: true,
      renderError: false,
      consecutiveZeroDrawFrames: 0,
      loadedChunkMeshes: 0,
    }),
    { shouldFallback: true, reason: 'software_gl' },
  );

  assert.deepEqual(
    evaluateShaderFallback({
      currentMode: 'off',
      usingBaseMaterials: true,
      isSoftwareGl: true,
      renderError: true,
      consecutiveZeroDrawFrames: 5,
      loadedChunkMeshes: 61,
    }),
    { shouldFallback: false, reason: null },
  );
});

test('formatStartupToast and formatShaderFallbackToast accurately reflect fallback resolution and mode', () => {
  const swToast = formatStartupToast({
    pbrTier: '4K',
    pbrResolution: '4096×4096 (SW)',
    isSoftwareGl: true,
    shaderMode: 'off',
  });
  assert.match(swToast, /4K PBR/);
  assert.match(swToast, /Базовый шейдер/);
  assert.doesNotMatch(swToast, /8K/);

  const hwToast = formatStartupToast({
    pbrTier: '8K',
    pbrResolution: '8192×8192 (8K)',
    isSoftwareGl: false,
    shaderMode: 'v2',
  });
  assert.match(hwToast, /8K PBR/);
  assert.match(hwToast, /Реализм \(8K POM\)/);

  assert.match(formatShaderFallbackToast('compile_error'), /базовый рендер/i);
  assert.match(formatShaderFallbackToast('zero_draw_calls'), /0 Draw Calls/);
  assert.match(formatShaderFallbackToast('software_gl'), /SwiftShader/);
});
