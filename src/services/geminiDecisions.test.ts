import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDecisionSpec,
  normalizeDecisionResponse,
  parseDecisionEvaluateBody,
} from './geminiDecisions';

test('parseDecisionEvaluateBody validates all 6 modes, telemetry, image resolutions, and base64 image data URLs', () => {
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
    mode: 'world_architect',
    screenshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    telemetry: {
      seed: '777',
      creative: true,
      pos: { x: 12.34, y: 74.2, z: -4.8 },
      health: 20,
      hunger: 18,
      armorDefense: 14,
      dayCount: 5,
      shaderMode: 'vibrant',
      colorGrade: 'golden',
      blocksMined: 5,
      blocksPlaced: 24,
      renderedChunks: 512,
      mobCount: 12,
      timeOfDay: 0.25,
      selectedBlock: 'Кирпичи',
    },
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.image?.mimeType, 'image/jpeg');
    assert.equal(valid.value.image?.base64Data, '/9j/4AAQSkZJRg==');
    assert.equal(valid.value.image?.resolution, 'medium');
    assert.equal(valid.value.telemetry.blocksPlaced, 24);
    assert.equal(valid.value.telemetry.armorDefense, 14);
    assert.equal(valid.value.telemetry.dayCount, 5);
  }

  const fastPulse = parseDecisionEvaluateBody({
    mode: 'combat_tactics',
    screenshotDataUrl: 'data:image/jpeg;base64,AAAA',
  });
  assert.equal(fastPulse.ok, true);
  if (fastPulse.ok) {
    assert.equal(fastPulse.value.image?.resolution, 'low');
  }
});

test('buildDecisionSpec creates valid batched gemini-decision-2 requests for all 6 modes', () => {
  const modes = [
    { mode: 'scene_critic' as const, screenshotDataUrl: 'data:image/jpeg;base64,AAAA' },
    { mode: 'world_director' as const },
    { mode: 'combat_tactics' as const, screenshotDataUrl: 'data:image/jpeg;base64,AAAA' },
    { mode: 'world_architect' as const, screenshotDataUrl: 'data:image/jpeg;base64,AAAA' },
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

test('normalizeDecisionResponse formats world_director, combat_tactics, world_architect, and scene_critic actions accurately', () => {
  // 1. world_director
  const directorReq = parseDecisionEvaluateBody({ mode: 'world_director' });
  assert.equal(directorReq.ok, true);
  if (!directorReq.ok) return;
  const directorSpec = buildDecisionSpec(directorReq.value);
  const directorNorm = normalizeDecisionResponse(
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
    directorSpec,
    142.4,
    0,
  );
  assert.equal(directorNorm.model, 'gemini-decision-2');
  assert.equal(directorNorm.totalOutputTokens, 0);
  assert.equal(directorNorm.elapsedMs, 142);
  assert.equal(directorNorm.directorAction?.actionId, 'sunset_atmosphere');
  assert.equal(directorNorm.directorAction?.timeOfDay, 0.72);
  assert.equal(directorNorm.directorAction?.colorGrade, 'golden');

  // 2. combat_tactics -> emergency_supply_drop
  const combatReq = parseDecisionEvaluateBody({ mode: 'combat_tactics', telemetry: { health: 6, hunger: 5 } });
  assert.equal(combatReq.ok, true);
  if (!combatReq.ok) return;
  const combatSpec = buildDecisionSpec(combatReq.value);
  const combatNorm = normalizeDecisionResponse(
    'combat_tactics',
    {
      tactical_order: {
        type: 'choice',
        choice: 'emergency_supply_drop',
        confidence: 0.91,
        probabilities: { emergency_supply_drop: 0.91, summon_golem_ally: 0.09 },
      },
      survival_threat_level: {
        type: 'score',
        score: 3.8,
        confidence: 0.88,
        probabilities: { '3': 0.2, '4': 0.8 },
      },
      should_retreat_or_heal: { type: 'noul', noul: 0.95, confidence: 0.95 },
    },
    combatSpec,
    98.2,
    0,
  );
  assert.equal(combatNorm.directorAction?.actionId, 'emergency_supply_drop');
  assert.equal(combatNorm.directorAction?.healPlayer, true);
  assert.equal(combatNorm.directorAction?.grantSupplyKit, 'emergency_survival');

  // 3. world_architect -> combines blueprint + lighting preset
  const archReq = parseDecisionEvaluateBody({ mode: 'world_architect' });
  assert.equal(archReq.ok, true);
  if (!archReq.ok) return;
  const archSpec = buildDecisionSpec(archReq.value);
  const archNorm = normalizeDecisionResponse(
    'world_architect',
    {
      recommended_blueprint: {
        type: 'choice',
        choice: 'pagoda',
        confidence: 0.79,
        probabilities: { pagoda: 0.79, observatory: 0.21 },
      },
      recommended_lighting: {
        type: 'choice',
        choice: 'sunset_golden',
        confidence: 0.86,
        probabilities: { sunset_golden: 0.86, day_neo: 0.14 },
      },
    },
    archSpec,
    115,
    0,
  );
  assert.equal(archNorm.directorAction?.blueprintId, 'pagoda');
  assert.equal(archNorm.directorAction?.colorGrade, 'golden');
  assert.equal(archNorm.directorAction?.shaderMode, 'vibrant');
  assert.equal(archNorm.directorAction?.timeOfDay, 0.72);

  // 4. scene_critic -> maps recommended_build to executable BlueprintId
  const criticReq = parseDecisionEvaluateBody({ mode: 'scene_critic' });
  assert.equal(criticReq.ok, true);
  if (!criticReq.ok) return;
  const criticSpec = buildDecisionSpec(criticReq.value);
  const criticNorm = normalizeDecisionResponse(
    'scene_critic',
    {
      recommended_build: {
        type: 'choice',
        choice: 'fortress',
        confidence: 0.82,
        probabilities: { fortress: 0.82, watchtower: 0.18 },
      },
    },
    criticSpec,
    120,
    0,
  );
  assert.equal(criticNorm.directorAction?.blueprintId, 'castle');
});
