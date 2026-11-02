import test from 'node:test';
import assert from 'node:assert/strict';
import { ui, questCompleted } from '../src/game/ui.js';

// Value: protects=a mission finished during a minigame (e.g. 유나 댄스 챌린지) still shows its complete card after the player returns to the island; fails_when=the card is set and expires while the minigame/result screen hides it; why_new=1102 QA; seam=ui.questCompleted; no_claim=animation timing
test('quest-complete card waits until the minigame and result screen are closed', async () => {
  ui.set({ mode: 'mini', result: null, questDone: null });
  questCompleted({ title: '먹고살기 2/4 · 미니게임', heading: '미션 완료!', kicker: 'MAIN MISSION' });
  assert.equal(ui.get().questDone, null, '미니게임 중엔 띄우지 않음');

  ui.set({ mode: 'world', result: { id: 1, title: '결과' } });
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(ui.get().questDone, null, '결과 창이 떠 있으면 아직');

  ui.set({ result: null });
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(ui.get().questDone?.title, '먹고살기 2/4 · 미니게임', '섬으로 돌아오면 띄움');
  assert.equal(ui.get().questDone?.heading, '미션 완료!');

  questCompleted({ title: '바로 보이는 퀘스트' });
  assert.equal(ui.get().questDone?.title, '바로 보이는 퀘스트', '섬에 있으면 바로');
  ui.set({ questDone: null, mode: 'loading' });
});
