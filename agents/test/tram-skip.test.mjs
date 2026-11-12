// 열차 자리(tram)는 기다리거나 탈 때만 받는다 (hello.skip) — 실행기가 그 밖에서 열차 자리를 쓰지 않는지
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TramRider } from '../tram.mjs';

const TRAINS = [[10, 8, null], [120, 8, 'cityhall']];

test('타고 있지 않으면 열차 자리를 쓰지 않는다 (받았든 안 받았든 position 은 null)', () => {
  const withData = new TramRider({ send: () => {}, now: () => 1000 });
  withData.onMessage({ t: 'tram', tr: TRAINS });
  const without = new TramRider({ send: () => {}, now: () => 1000 });
  assert.equal(withData.position(), null);
  assert.equal(without.position(), null);
  withData.ride = { phase: 'waiting', from: 'a', to: 'b', train: -1 };
  without.ride = { phase: 'waiting', from: 'a', to: 'b', train: -1 };
  assert.equal(withData.position(), null);
  assert.equal(without.position(), null);
});

test('기다리는 동안 받은 열차 자리로, 탄 뒤 자리를 예전과 같이 계산한다', () => {
  let t = 1000;
  const rider = new TramRider({ send: () => {}, now: () => t });
  rider.ride = { phase: 'waiting', from: 'a', to: 'b', train: -1 };
  rider.onMessage({ t: 'tram', tr: TRAINS }); // 서버는 tram.wait 뒤로 보낸다
  rider.onMessage({ t: 'tram.board', train: 1 });
  assert.equal(rider.phase, 'riding');
  t += 100;
  const p = rider.position();
  assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.z));
  assert.deepEqual(p, rider.track.car(120)); // 역에 서 있음: 받은 거리 그대로
});
