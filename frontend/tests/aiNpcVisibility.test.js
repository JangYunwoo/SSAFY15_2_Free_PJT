import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_NPCS_VISIBLE, AI_NPC_CODES, shouldRenderAiNpc } from '../src/game/aiNpcVisibility.js';
import { LLM_NPCS } from '../src/game/llmNpc.js';
import { buildVillagers } from '../src/game/npcs.js';

test('temporarily hides all sixteen MBTI AI residents', () => {
  assert.equal(AI_NPCS_VISIBLE, false);
  assert.equal(AI_NPC_CODES.length, 16);
  assert.equal(new Set(AI_NPC_CODES).size, 16);
  for (const code of AI_NPC_CODES) assert.equal(shouldRenderAiNpc(code), false, code);
  assert.deepEqual(LLM_NPCS.map(({ code }) => code), ['rangi', 'mongsil']);

  const hiddenHost = { kind: 'minigame', game: 'fruit' };
  buildVillagers({ interactables: [hiddenHost] });
  assert.equal(hiddenHost.villager, undefined);
});

test('keeps existing and non-AI residents visible', () => {
  for (const code of ['rangi', 'mongsil', 'bug', 'runner']) {
    assert.equal(shouldRenderAiNpc(code), true, code);
  }
});
