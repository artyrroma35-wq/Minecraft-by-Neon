import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFrameSparklineSummary,
  classifyFrameFpsColor,
  pushFrameTimeSample,
} from './perfSparkline';

test('pushFrameTimeSample clamps outliers and enforces rolling capacity', () => {
  let hist: number[] = [];
  for (let i = 0; i < 6; i++) {
    hist = pushFrameTimeSample(hist, 16 + i, 4);
  }
  assert.deepEqual(hist, [18, 19, 20, 21]);
  assert.deepEqual(pushFrameTimeSample([], 9999, 4), [250]);
  assert.deepEqual(pushFrameTimeSample([], -5, 4), [1]);
});

test('buildFrameSparklineSummary computes average, 1%-low FPS, and color-coded bars', () => {
  const empty = buildFrameSparklineSummary([]);
  assert.equal(empty.avgFps, 0);
  assert.equal(empty.bars.length, 0);

  const summary = buildFrameSparklineSummary([16.6, 16.7, 16.5, 33.3, 50.0]);
  assert.equal(summary.bars.length, 5);
  assert.equal(summary.maxFrameMs, 50);
  assert.equal(summary.low1PctFps, 20);
  assert.ok(summary.avgFps >= 35 && summary.avgFps <= 40);
  assert.equal(summary.bars[0].color, '#4ade80');
  assert.equal(summary.bars[3].color, '#facc15');
  assert.equal(summary.bars[4].color, '#f87171');
  assert.equal(classifyFrameFpsColor(60), '#4ade80');
});
