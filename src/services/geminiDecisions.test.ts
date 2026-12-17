import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDecisionSpec,
  normalizeDecisionResponse,
  parseDecisionEvaluateBody,
} from './geminiDecisions';

test('parseDecisionEvaluateBody validates modes, telemetry, and base64 image data URLs', () => {
  const badMode = parseDecisionEvaluateBody({ mode: 'unknown_mode' });
  assert.equal(badMode.ok, false);

  const missingText = parseDecisionEvaluateBody({ mode: 'seed_triage', textInput: '   ' });
  assert.equal(missingText.ok, false);

  const badImg = parseDecisionEvaluateBody({
    mode: 'scene_critic',
    screenshotDataUrl: 'javascript:alert(1)',
  });
  assert.equal(badImg.ok, false);

  const valid = parseDecisionEvaluateBody({
    mode: 'scene_critic',
    screenshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    telemetry: {
      seed: '777',
      creative: true,
      pos: { x: 12.34, y: 74.2, z: -4.8 },
      health: 20,
      hunger: 18,
      blocksMined: 5,
      blocksPlaced: 24,
      renderedChunks: 25,
      mobCount: 12,
      timeOfDay: 0.25,
      selectedBlock: 'Кирпичи',
    },
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.image?.mimeType, 'image/jpeg');
    assert.equal(valid.value.image?.base64Data, '/9j/4AAQSkZJRg==');
    assert.equal(valid.value.telemetry.blocksPlaced, 24);
  }
});

test('buildDecisionSpec creates valid batched gemini-decision-2 requests for all 4 modes', () => {
  const modes = [
    { mode: 'scene_critic' as const, screenshotDataUrl: 'data:image/jpeg;base64,AAAA' },
    { mode: 'world_director' as const },
    { mode: 'seed_triage' as const, textInput: 'Построить каменную крепость на острове' },
    { mode: 'chat_moderation' as const, textInput: 'Пойдём вместе искать алмазы на y=12!' },
  ];

  for (const payload of modes) {
    const parsed = parseDecisionEvaluateBody(payload);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;

    const spec = buildDecisionSpec(parsed.value);
    assert.equal(spec.model, 'gemini-decision-2');
    assert.ok(spec.input.length >= 1);
    const qKeys = Object.keys(spec.questions);
    assert.ok(qKeys.length >= 3);
    for (const key of qKeys) {
      assert.match(key, /^[A-Za-z0-9_-]{1,64}$/);
      const q = spec.questions[key];
      assert.ok(q.instructions.length > 10);
      if (q.type === 'choice') {
        assert.ok(Object.keys(q.criteria).length >= 2);
      } else if (q.type === 'score') {
        assert.ok(q.criteria.length >= 2);
      }
    }
  }
});

test('normalizeDecisionResponse formats noul, choice, score, and director actions accurately', () => {
  const parsed = parseDecisionEvaluateBody({ mode: 'world_director' });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const spec = buildDecisionSpec(parsed.value);
  const normalized = normalizeDecisionResponse(
    'world_director',
    {
      director_event: {
        type: 'choice',
        choice: 'sunset_atmosphere',
        confidence: 0.84,
        probabilities: { sunset_atmosphere: 0.84, golden_morning: 0.11, rain_storm: 0.05 },
      },
      exploration_intensity: {
        type: 'score',
        score: 2.1,
        confidence: 0.77,
        probabilities: { '0': 0.05, '1': 0.15, '2': 0.65, '3': 0.15 },
        legend: { '2': 'Active building or resource extraction' },
      },
      should_shift_weather: {
        type: 'noul',
        noul: 0.81,
        confidence: 0.81,
      },
    },
    spec,
    142.4,
    0,
  );

  assert.equal(normalized.model, 'gemini-decision-2');
  assert.equal(normalized.totalOutputTokens, 0);
  assert.equal(normalized.elapsedMs, 142);
  assert.equal(normalized.answers.length, 3);
  assert.equal(normalized.directorAction?.actionId, 'sunset_atmosphere');
  assert.equal(normalized.directorAction?.timeOfDay, 0.72);
});
