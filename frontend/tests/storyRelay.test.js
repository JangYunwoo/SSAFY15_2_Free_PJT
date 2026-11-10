import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [engine, quest, farm, llm] = await Promise.all([
  readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/quest.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/farm.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/llmNpc.js', import.meta.url), 'utf8'),
]);

test('market and farm Bori keep their existing actions and offer one shared LLM conversation', () => {
  assert.match(quest, /resident: 'bori'/);
  assert.match(quest, /할게요!.*다음에.*이야기하기/s);
  assert.match(farm, /resident: 'bori'/);
  assert.match(farm, /텃밭 분양받기.*폰으로 내 텃밭 보기.*이야기하기/s);
  assert.match(llm, /export const BORI = \{[\s\S]*code: 'bori'/);
  assert.match(engine, /npcTalks\.bori = new NpcTalk\(BORI/);
  assert.match(engine, /it\.resident === BORI\.code[\s\S]*openDialog\(\{ \.\.\.BORI, \.\.\.\(it\.hostSpot \|\| \{ x: it\.x, z: it\.z \}\), llm: BORI\.code \}\)/);
});
