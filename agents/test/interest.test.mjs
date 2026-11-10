// 관심 변화 (로드맵 7단계): 빠졌다가 질리고, 시간이 지나면 돌아온다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Interest } from '../interest.mjs';

test('잘 되면 조금 빠지고, 같은 걸 연달아 하면 질리고, 6시간이면 반쯤 돌아온다', () => {
  let t = 0;
  const i = new Interest({ now: () => t });
  i.record('fishing', true);
  assert.ok(i.multiplier('fishing') > 1, '빠짐');
  i.record('fishing', true);
  for (let k = 0; k < 3; k++) i.record('fishing', true);
  assert.ok(i.multiplier('fishing') < 0.8, `질림 ${i.multiplier('fishing')}`);
  assert.equal(i.multiplier('farming'), 1);
  const bored = i.value('fishing');
  t += 6 * 60 * 60_000;
  assert.ok(Math.abs(i.value('fishing') - bored / 2) < 1e-9, '반감기');
  i.record('farming', true);
  i.record('fishing', true);
  assert.equal(i.streak.n, 1, '다른 활동을 하면 연속이 끊긴다');
  const saved = JSON.parse(JSON.stringify(i.export()));
  const again = new Interest({ now: () => t });
  again.import(saved);
  assert.ok(Math.abs(again.multiplier('fishing') - i.multiplier('fishing')) < 0.01, '재시작 복원');
  assert.ok(i.multiplier('x') >= 0.4 && i.multiplier('x') <= 1.6);
});
