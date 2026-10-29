import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { REAL_CAR_MODELS, realChassis, registerRealCar, resetRealCars } from '../src/game/realCars.js';
import { makeChassisBody } from '../src/game/vehicleChassis.js';
import { currentVehicleAppearance } from '../src/game/vehicleAppearance.js';
import { GOLD_LIVERY_HEX, goldLiveryOwned, resetGoldLivery, withGoldLivery, withRewardF1Livery } from '../src/game/racingF1.js';
import { artRect } from '../src/racing/vehicle/cars/Livery.ts';

// 레이싱 리그 6b: 다이아 보상 F1 을 섬 차체(realModel f1)로 · 황금 리버리 · 그린 차 옆면 그림 자리
const parse = (file) => {
  const buf = fs.readFileSync(new URL(`../public/${file}`, import.meta.url));
  return new Promise((resolve, reject) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', (g) => resolve(g.scene), reject));
};

test('F1 차체 GLB: 섬 차 상한 안 · 바퀴 네 자리 · 차체색 자리', async () => {
  resetRealCars();
  registerRealCar('f1', await parse(REAL_CAR_MODELS.f1.file));
  const c = realChassis('SPORTS', 'f1');
  assert.ok(c.look.length <= 2.7 && c.look.width <= 1.74, JSON.stringify(c.look));
  assert.ok(c.wheelRadius > 0.15 && c.wheelX > 0.3 && c.wheelZ[0] > 0 && c.wheelZ[1] < 0, JSON.stringify(c));
  const body = makeChassisBody('SPORTS', '#ff8fa3', { grade: 'ELITE', realModel: 'f1' });
  let paint = 0;
  body.traverse((o) => { if (o.userData?.seoulislandPaintSlot === 'primary') paint++; });
  assert.ok(paint > 0, '차체색 조각');
  resetRealCars();
});

test('황금 리버리: F1 차체 + 보유일 때만 금색 인스턴스 (원본은 그대로)', async () => {
  resetRealCars();
  registerRealCar('f1', await parse(REAL_CAR_MODELS.f1.file));
  const body = makeChassisBody('SPORTS', '#ff8fa3', { grade: 'ELITE', realModel: 'f1' });
  const f1 = { bodyClass: 'SPORTS', grade: 'ELITE', realModel: 'f1' };
  const gold = await withGoldLivery(body, f1, async () => true);
  assert.notEqual(gold, body);
  assert.equal(currentVehicleAppearance(gold).paint.primary, GOLD_LIVERY_HEX);
  assert.equal(await withGoldLivery(body, f1, async () => false), body, '없으면 그대로');
  assert.equal(await withGoldLivery(body, { ...f1, realModel: 'italia' }, async () => true), body, 'F1 이 아니면 그대로');
  resetRealCars();
});

test('섬 F1은 차고 색을 유지해 운전자와 동승자에게 같은 색으로 보인다', async () => {
  resetRealCars();
  registerRealCar('f1', await parse(REAL_CAR_MODELS.f1.file));
  const body = makeChassisBody('SPORTS', '#ff8fa3', { grade: 'ELITE', realModel: 'f1' });
  const f1 = { bodyClass: 'SPORTS', grade: 'ELITE', realModel: 'f1' };

  assert.equal(await withRewardF1Livery(body, f1, async () => false), body);
  assert.equal(await withRewardF1Livery(body, f1, async () => true), body);
  resetRealCars();
});

test('황금 리버리 보유: 보상함 livery:gold · 오류 = 없음 · 한 번만 묻는다', async () => {
  let calls = 0;
  resetGoldLivery();
  assert.equal(await goldLiveryOwned({ rewards: async () => { calls++; return { items: [{ kind: 'livery', ref: 'gold' }] }; } }), true);
  assert.equal(await goldLiveryOwned({ rewards: async () => { calls++; return { items: [] }; } }), true, '캐시');
  assert.equal(calls, 1);
  resetGoldLivery();
  assert.equal(await goldLiveryOwned({ rewards: async () => { throw new Error('401'); } }), false);
  resetGoldLivery();
});

test('옆면 그림 자리: 틀 옆면 안에 비율을 지켜 (긴 그림은 길이에 · 높은 그림은 높이에 맞춤)', () => {
  const box = new THREE.Box3(new THREE.Vector3(-0.8, 0, -2), new THREE.Vector3(0.8, 1, 2));
  const wide = artRect(box, 6);  // 6:1
  assert.ok(Math.abs(wide.z - 3.68) < 1e-6 && Math.abs(wide.w - 3.68 / 6) < 1e-6);
  assert.ok(wide.x >= -2 && wide.x + wide.z <= 2 && wide.y >= 0.12 - 1e-9 && wide.y + wide.w <= 0.92 + 1e-9);
  const tall = artRect(box, 1);
  assert.ok(Math.abs(tall.w - 0.8) < 1e-6 && Math.abs(tall.z - 0.8) < 1e-6 && Math.abs(tall.x + 0.4) < 1e-6);
});
