import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORY_QUESTS,
  addDynamicQuest,
  claimQuestReward,
  createDynamicContract,
  createInitialQuestState,
  deserializeQuestState,
  getActiveQuestSummary,
  recordQuestEvent,
} from './quests';

test('story quest progression tracks events, advances active quest, and claims rewards once', () => {
  let state = createInitialQuestState();
  assert.equal(state.activeQuestId, STORY_QUESTS[0].id);

  const step1 = recordQuestEvent(state, 'discover_crypt', 1);
  assert.equal(step1.newlyCompleted.length, 1);
  assert.equal(step1.newlyCompleted[0].id, 'q_first_crypt');
  state = step1.state;
  assert.equal(state.entries['q_first_crypt'].completed, true);
  assert.equal(state.activeQuestId, 'q_alchemy_initiate');

  const claim1 = claimQuestReward(state, 'q_first_crypt');
  assert.ok(claim1.quest);
  assert.equal(claim1.state.entries['q_first_crypt'].claimed, true);
  state = claim1.state;

  // Claiming twice is a safe no-op
  const claimDup = claimQuestReward(state, 'q_first_crypt');
  assert.equal(claimDup.quest, null);
});

test('dynamic contracts and serialization round-trip preserve state', () => {
  let state = createInitialQuestState();
  const contract = createDynamicContract(1, 'Зачистите подземелье по решению Decision 2');
  state = addDynamicQuest(state, contract);
  assert.equal(state.activeQuestId, contract.id);

  const res = recordQuestEvent(state, contract.eventType, contract.targetCount);
  state = res.state;
  assert.equal(state.entries[contract.id].completed, true);

  const summary = getActiveQuestSummary(state);
  assert.equal(summary.unclaimedCount, 2);

  const restored = deserializeQuestState(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.dynamicQuests.length, 1);
  assert.equal(restored.entries[contract.id].completed, true);
});
