import assert from 'node:assert/strict';
import test from 'node:test';
import { FILM_DURATION, FILM_SAVEPOINTS, filmPose, filmSavepointTime } from '../src/game/filmingTimeline.js';

test('촬영 저장 지점은 시간 순서로 이동하며 알 수 없는 값은 처음부터 시작한다', () => {
  assert.deepEqual(FILM_SAVEPOINTS.map((point) => filmSavepointTime(point.id)), [0, 9, 17]);
  assert.equal(FILM_SAVEPOINTS[2].label, '시청역 도착');
  assert.equal(filmSavepointTime('unknown'), 0);
});

test('창밖을 본 다음 휴대폰을 올리고 역에 도착하면 끝난다', () => {
  assert.equal(filmPose(0).phone, 0);
  assert.equal(filmPose(8).phone, 0);
  assert.ok(filmPose(11).phone > 0 && filmPose(11).phone < 1);
  assert.equal(filmPose(12).phone, 1);
  assert.equal(filmPose(15).station, 0);
  assert.equal(filmPose(22).speed, 0);
  assert.equal(filmPose(FILM_DURATION - 0.1).done, false);
  assert.equal(filmPose(FILM_DURATION).done, true);
  assert.equal(filmPose(-2).time, 0);
});
