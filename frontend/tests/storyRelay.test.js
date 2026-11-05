import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [engine, quest, farm, llm, story] = await Promise.all([
  readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/quest.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/farm.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/llmNpc.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/game/mainStory.js', import.meta.url), 'utf8'),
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

test('relay copy names the current guide without adding future story stages', () => {
  assert.match(story, /홍대 코인노래방 앞 레미/);
  assert.match(story, /농부의 마켓 청과부스 보리/);
  assert.match(story, /유나의 댄스 \[k-팝 포즈 챌린지\]/);
  assert.match(story, /노량진 한강 낚시터 마도윤/); // 설계 ai-npc-world S4: 첨벙(곰) → 마도윤
  assert.match(story, /두 발 레이스/);
  assert.match(story, /도봉 레이싱 센터에서 카트 한 판/);
  assert.match(story, /몽실 사장은 광화문 근처에 있어/);
  assert.match(story, /동글서울 부동산 너구리에게 대출을 100냥 이상/);
  // AI 창작은 필수 단계가 아니라 선택 콘텐츠로만 안내한다.
  assert.match(story, /이제 완전 동글서울 사람이네! 주민에게 말을 걸고 \[🙋 부탁 있어\?\]를 눌러 부탁을 하나 받아 완료해 보자\./);
  assert.doesNotMatch(story, /AI 3D 작품으로 완성|부릉도 완성작/);
  assert.doesNotMatch(story, /TRY_KART|중고차 거래소|오리배 1판|추억 조각/);
});
