// 🚕 면허 시험 노란 연습차: 늦게 끝난 내 차 끼우기가 노란 차를 덮어쓰지 않음 (1103 회귀)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLicenseRental } from '../src/game/licenseRental.js';
import { makeChassisBody } from '../src/game/vehicleChassis.js';
import { RemoteCar, ModelCache } from '../src/game/remoteCars.js';
import { LICENSE_RENTAL_COLOR } from '../src/game/licenseTest.js';

const MY_CAR = '#3366cc';
const primaryPaint = (root) => {
  const out = new Set();
  root?.traverse((o) => { if (o.userData?.seoulislandPaintSlot === 'primary') out.add(`#${o.material.color.getHexString()}`); });
  return [...out];
};

function rig() {
  const car = { body: makeChassisBody('KEI', MY_CAR) }, sent = [];
  let pending = null; // 반납 때 시작한 내 차 끼우기 (네트워크라 늦게 끝남)
  const rental = createLicenseRental({
    wear: () => { car.body = makeChassisBody('KEI', LICENSE_RENTAL_COLOR, { grade: 'COMMON' }); },
    restore: () => { pending = () => { car.body = makeChassisBody('KEI', MY_CAR); rental.keep(); }; }, // engine equipMyCar finally → keep
    announce: (on) => sent.push(on),
  });
  return { car, sent, rental, finishRestore: () => { const f = pending; pending = null; f?.(); } };
}

// Value: protects=1103 yellow license car after [다시 도전]; fails_when=a late equipMyCar from the previous give-back repaints the rented car; why_new=regression; seam=licenseRental keep; no_claim=GLB models
test('a late car re-equip after give-back does not repaint the re-rented yellow car', () => {
  const { car, sent, rental, finishRestore } = rig();
  assert.ok(rental.use());
  assert.deepEqual(primaryPaint(car.body), [LICENSE_RENTAL_COLOR]);
  assert.notDeepEqual(primaryPaint(makeChassisBody('KEI', MY_CAR)), [LICENSE_RENTAL_COLOR]);
  rental.giveBack(); // 불합격 → [다시 도전]: 반납 (내 차 받기 시작)
  rental.use();      // 바로 다시 빌림
  finishRestore();   // 그 뒤에 내 차 끼우기가 끝남
  assert.deepEqual(primaryPaint(car.body), [LICENSE_RENTAL_COLOR], '시험 중에는 노란 연습차 그대로');
  assert.deepEqual(sent, [true, false, true], '다른 주민에게 빌림 · 반납 · 다시 빌림을 알림');
  assert.equal(rental.active, true);
});

test('after the test ends the car goes back to my own car', () => {
  const { car, rental, finishRestore } = rig();
  rental.use(); rental.giveBack(); finishRestore();
  assert.deepEqual(primaryPaint(car.body), primaryPaint(makeChassisBody('KEI', MY_CAR)));
  assert.equal(rental.active, false);
  assert.equal(rental.keep(), false);
  assert.equal(rental.use(), true); assert.equal(rental.use(), false, '두 번 빌리지 않음');
});

// 다른 주민 화면: 노란 연습차를 탄 주민의 차 알림(vehicle)이 와도 노란색 · 다시 빌리면 다시 노란색
test('other players keep seeing the yellow car through vehicle updates and a retry', () => {
  const remote = new RemoteCar(new THREE.Scene(), new ModelCache());
  remote.setRental(true);
  remote.setVehicle(null);
  assert.deepEqual(primaryPaint(remote.body), [LICENSE_RENTAL_COLOR]);
  remote.setRental(false); remote.setRental(true);
  remote.setVehicle(null);
  assert.deepEqual(primaryPaint(remote.body), [LICENSE_RENTAL_COLOR]);
});
