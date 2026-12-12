import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatPerfBadgeText,
  resolveHudLayoutProfile,
  resolveRenderBackendInfo,
  TruthfulFpsTracker,
} from './renderPerf';

test('TruthfulFpsTracker reports real 60 FPS and 12 FPS without artificial inflation', () => {
  const tracker = new TruthfulFpsTracker(500);
  let t = 1000;
  for (let i = 0; i < 31; i++) {
    tracker.recordFrame(t);
    t += 1000 / 60;
  }
  const fast = tracker.getSnapshot();
  assert.equal(fast.fps, 60);
  assert.ok(fast.frameTimeMs >= 16.5 && fast.frameTimeMs <= 16.8);

  // Drop to genuine 12 FPS (83.33ms per frame)
  for (let i = 0; i < 10; i++) {
    tracker.recordFrame(t);
    t += 83.333;
  }
  const slow = tracker.getSnapshot();
  assert.equal(slow.fps, 12);
  assert.ok(slow.frameTimeMs >= 82.5 && slow.frameTimeMs <= 84.5);
});

test('TruthfulFpsTracker resets cleanly after tab suspension gaps > 2000ms', () => {
  const tracker = new TruthfulFpsTracker(500);
  tracker.recordFrame(100);
  tracker.recordFrame(116.67);
  assert.equal(tracker.getSnapshot().fps, 60);

  // Huge 5-second sleep
  const afterGap = tracker.recordFrame(5200);
  assert.equal(afterGap.fps, 0);
  assert.equal(afterGap.sampleCount, 1);

  const resumed = tracker.recordFrame(5233.33);
  assert.equal(resumed.fps, 30);
});

test('resolveRenderBackendInfo never spoofs WebGPU when running on WebGL2 fallback', () => {
  const gpu = resolveRenderBackendInfo({
    isWebGPUBackend: true,
    isSoftware: false,
    adapterDescription: 'Apple M3 Pro',
  });
  assert.equal(gpu.kind, 'WebGPU');
  assert.equal(gpu.isWebGPU, true);
  assert.equal(gpu.adapterLabel, 'Apple M3 Pro');
  assert.equal(formatPerfBadgeText(120, gpu), '120 FPS · WebGPU');

  const swFallback = resolveRenderBackendInfo({
    isWebGPUBackend: false,
    isSoftware: true,
  });
  assert.equal(swFallback.kind, 'WebGL2');
  assert.equal(swFallback.isWebGPU, false);
  assert.equal(swFallback.badgeLabel, 'WebGL2 SW');
  assert.equal(formatPerfBadgeText(0, swFallback), '— FPS · WebGL2');
});

test('resolveHudLayoutProfile declutters narrow mobile screens while preserving desktop detail', () => {
  const phone = resolveHudLayoutProfile(390, true);
  assert.equal(phone.isMobile, true);
  assert.equal(phone.compactTopBar, true);
  assert.equal(phone.showCornerMinimapByDefault, false);
  assert.equal(phone.showInlineChatHistory, false);

  const desktop = resolveHudLayoutProfile(1440, false);
  assert.equal(desktop.isMobile, false);
  assert.equal(desktop.compactTopBar, false);
  assert.equal(desktop.showCornerMinimapByDefault, true);
  assert.equal(desktop.showInlineChatHistory, true);
});
