import test from 'node:test';
import assert from 'node:assert/strict';
import { ARRIVAL_SHOTS, TOUR_SHOTS, shotsSeconds, openSide, STEPS, SKIP_NOTE, TALK_GOAL } from '../src/game/firstTutorialScript.js';

test('첫 튜토리얼 컷신: 장면마다 카메라 이동 3~6초 · 전체 이동 시간 1분 30초 이내', () => {
  for (const s of [...ARRIVAL_SHOTS, ...TOUR_SHOTS]) {
    assert.ok(s.secs >= 3 && s.secs <= 6, `${s.id} ${s.secs}초`);
    assert.ok(s.line && s.line.length <= 90, `${s.id} 자막`);
  }
  assert.ok(shotsSeconds(ARRIVAL_SHOTS) + shotsSeconds(TOUR_SHOTS) <= 90);
});

test('첫 튜토리얼 장면 순서: 도착 → 인사 → (말 걸기) → 지도 별 · 낚시 · 농사 · 팔기 · 꾸미기 · 로또 · 집 · 수상택시 → 다시 역', () => {
  assert.deepEqual(ARRIVAL_SHOTS.map((s) => s.id), ['arrive', 'greet']);
  assert.deepEqual(TOUR_SHOTS.map((s) => s.id), ['hello', 'map', 'fish', 'farm', 'sellFish', 'sellCrop', 'market', 'salon', 'boutique', 'lotto', 'realty', 'loan', 'taxi', 'back']);
  assert.deepEqual(STEPS, ['ARRIVAL', 'TALK', 'TOUR', 'DONE']); // 서버 TutorialService.STEPS 와 같음
  // 로또 대사는 실제 규칙(매일 오후 5시 · 1등 4,000냥 · 은행에서 받기)과 같게
  const lotto = TOUR_SHOTS.find((s) => s.id === 'lotto').line;
  for (const word of ['100냥', '오후 5시', '1등이 꼭', '4,000냥', '은행에 와서 받아']) assert.ok(lotto.includes(word), word);
  assert.match(SKIP_NOTE, /튜토리얼 다시 보기/);
  assert.ok(TALK_GOAL.pc.includes('E') && TALK_GOAL.touch.includes('말 걸기'));
});

test('가게 문 앞 바깥 방향: 걸을 수 있는 쪽', () => {
  const south = openSide((x, z) => z > 0, 0, 0); // 남쪽(+z)만 트임
  assert.ok(south.z > 0.9, JSON.stringify(south));
  const west = openSide((x) => x < 0, 0, 0);
  assert.ok(west.x < -0.9, JSON.stringify(west));
});
