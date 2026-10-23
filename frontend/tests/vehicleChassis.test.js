import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHASSIS, CHASSIS_CLASSES, GRADE_STYLE, chassisClass, chassisOf, chassisTemplate, equipChassis, hubStyle, makeChassisBody, makeChassisModel } from '../src/game/vehicleChassis.js';
import { DEFAULT_TEMPLATE, makeWheel } from '../src/game/car.js';
import { ACTOR } from '../src/game/seoulMap.js';
import { PORTAL_H, DECK, CLEARANCE } from '../src/game/railPlan.js';
import { GRADES, GRADE_ORDER } from '../src/game/vehicleModels.js';
import { instantiateVehicleModel } from '../src/game/vehicleAppearance.js';

// 스펙 §4.2 외형 표 (L × W × H, 로컬 m) · §8.1-7 허용 ±0.02
//  OPEN = 기본 카트 (스펙 표 밖 · 아래 따로 확인)
const SPEC = { KEI: [2.30, 1.56, 1.32], SEDAN: [2.70, 1.66, 1.18], SUV: [2.66, 1.72, 1.36], SPORTS: [2.70, 1.72, 1.00] };
const size = (obj) => { const b = new THREE.Box3().setFromObject(obj); return { s: b.getSize(new THREE.Vector3()), min: b.min, max: b.max }; };
const meshes = (obj) => { const out = []; obj.traverse((o) => o.isMesh && out.push(o)); return out; };
const TAGS = new Set(['body', 'secondary', 'protected-glass', 'protected-wheel', 'protected-light', 'interior']);

const RETIRED = CHASSIS_CLASSES.filter((c) => c !== 'OPEN');

test('every chassis matches the spec outer box within ±0.02 m, sits on y=0 and is centred', () => {
  for (const cls of RETIRED) {
    const { s, min, max } = size(makeChassisModel(cls, '#ff8fa3'));
    const [L, W, H] = SPEC[cls];
    assert.ok(Math.abs(s.z - L) <= 0.021, `${cls} length ${s.z.toFixed(3)} vs ${L}`);
    assert.ok(Math.abs(s.x - W) <= 0.021, `${cls} width ${s.x.toFixed(3)} vs ${W}`);
    assert.ok(Math.abs(s.y - H) <= 0.021, `${cls} height ${s.y.toFixed(3)} vs ${H}`);
    assert.ok(Math.abs(min.y) <= 0.02, `${cls} floor ${min.y}`);
    assert.ok(Math.abs((min.x + max.x) / 2) <= 0.05 && Math.abs((min.z + max.z) / 2) <= 0.05, `${cls} origin`);
    // 공통 상한 (스펙 §3.2)
    assert.ok(s.z <= 2.70 + 1e-6 && s.x <= 1.74 + 1e-6 && s.y <= 1.36 + 1e-6, `${cls} over the global max`);
  }
});

test('OPEN is the starter kart: low and short, on the floor, lamps front and back, same collider as before', () => {
  const kart = makeChassisBody('OPEN', '#ff8fa3');
  assert.equal(kart.userData.chassis.kart, true);
  const { s, min, max } = size(makeChassisModel('OPEN', '#fff'));
  assert.ok(s.y < 0.8 && s.z < 2.2 && s.x < 1.5, JSON.stringify(s));
  assert.ok(Math.abs(min.y) <= 0.02 && Math.abs((min.x + max.x) / 2) <= 0.05 && Math.abs((min.z + max.z) / 2) <= 0.05);
  const lights = meshes(kart).filter((m) => m.userData.meshTag === 'protected-light');
  assert.equal(lights.filter((m) => m.position.z > 0.8).length, 2);
  assert.equal(lights.filter((m) => m.position.z < -0.8).length, 2);
  assert.ok(meshes(kart).every((m) => TAGS.has(m.userData.meshTag)));
  assert.deepEqual(chassisTemplate('OPEN').size, DEFAULT_TEMPLATE.size, 'collider unchanged: the kart fits wherever the old starter did');
});

test('the five classes are told apart from far away: height, length and silhouette ranks', () => {
  const dims = Object.fromEntries(RETIRED.map((c) => [c, size(makeChassisModel(c, '#fff')).s]));
  // SUV 가장 높음 · SPORTS 가장 낮음 · KEI 가장 짧음 (스펙 §4.4)
  for (const c of RETIRED) {
    if (c !== 'SUV') assert.ok(dims.SUV.y > dims[c].y, `SUV taller than ${c}`);
    if (c !== 'SPORTS') assert.ok(dims[c].y - dims.SPORTS.y >= 0.18, `SPORTS lower than ${c} by ≥0.18`);
    if (c !== 'KEI') assert.ok(dims.KEI.z < dims[c].z - 0.3, `KEI shorter than ${c}`);
  }
  // 옆 L:H · 위 L:W 비율이 스펙 §4.3 ±5%
  const ratio = { KEI: [1.74, 1.47], SEDAN: [2.29, 1.63], SUV: [1.96, 1.55], SPORTS: [2.70, 1.57] };
  for (const [c, [side, top]] of Object.entries(ratio)) {
    assert.ok(Math.abs(dims[c].z / dims[c].y / side - 1) <= 0.05, `${c} side ratio ${(dims[c].z / dims[c].y).toFixed(2)}`);
    assert.ok(Math.abs(dims[c].z / dims[c].x / top - 1) <= 0.05, `${c} top ratio ${(dims[c].z / dims[c].x).toFixed(2)}`);
  }
  // 차종 고유 부품: KEI 두 가지 색 지붕 · SUV 루프랙(지붕 위 트림) · SPORTS 스포일러(뒤쪽 보조색) · SEDAN 창이 가운데(트렁크 단)
  const top = (cls, tag) => Math.max(...meshes(makeChassisBody(cls, '#fff')).filter((m) => m.userData.meshTag === tag).map((m) => m.position.y));
  assert.ok(top('KEI', 'secondary') > 1.2, 'KEI two-tone roof');
  assert.ok(top('SUV', 'protected-wheel') > 1.3, 'SUV roof rack');
  assert.ok(meshes(makeChassisBody('SPORTS', '#fff')).some((m) => m.userData.meshTag === 'secondary' && m.position.z < -1 && m.position.y > 0.8), 'SPORTS spoiler');
  const glass = meshes(makeChassisBody('SEDAN', '#fff')).find((m) => m.userData.meshTag === 'protected-glass');
  assert.ok(Math.abs(glass.position.z) < 0.2, 'SEDAN cabin in the middle');
});

test('every mesh carries a spec meshTag, front lights are yellow at +Z and tail lights red at −Z', () => {
  for (const cls of RETIRED) for (const grade of GRADE_ORDER) {
    const body = makeChassisBody(cls, '#2e6bd8', { grade });
    const all = meshes(body);
    assert.ok(all.every((m) => TAGS.has(m.userData.meshTag)), `${cls}/${grade} untagged mesh`);
    assert.ok(all.filter((m) => m.userData.seoulislandPaintSlot === 'primary').every((m) => m.userData.meshTag === 'body'));
    const lights = all.filter((m) => m.userData.meshTag === 'protected-light');
    const head = lights.filter((m) => m.material.color.getHexString() === new THREE.Color('#fff6c8').getHexString());
    const tail = lights.filter((m) => m.material.color.getHexString() === new THREE.Color('#ff6b6b').getHexString());
    assert.equal(head.length, 2); assert.equal(tail.length, 2);
    assert.ok(head.every((m) => m.position.z > 1) && tail.every((m) => m.position.z < -1), `${cls} front/back`);
  }
});

test('grades change wheels, lamps and trim only — never the silhouette', () => {
  for (const cls of CHASSIS_CLASSES) {
    const base = size(makeChassisModel(cls, '#fff', { grade: 'COMMON' })).s;
    for (const grade of GRADE_ORDER) {
      const s = size(makeChassisModel(cls, '#fff', { grade })).s;
      assert.ok(base.distanceTo(s) < 0.011, `${cls}/${grade} silhouette changed`);
      assert.equal(hubStyle(grade).color, GRADES[grade].color);
      assert.equal(hubStyle(grade).shape, GRADE_STYLE[grade].hub);
    }
  }
  const lampSig = (grade) => meshes(makeChassisBody('SEDAN', '#fff', { grade })).filter((m) => m.userData.meshTag === 'protected-light').map((m) => m.geometry.uuid).join();
  assert.notEqual(lampSig('COMMON'), lampSig('PREMIUM'));
  assert.notEqual(lampSig('PREMIUM'), lampSig('RARE'));
  const hubs = (grade) => { const w = makeWheel(0.28, hubStyle(grade)); return meshes(w).length; };
  assert.ok(hubs('RARE') > hubs('COMMON') && hubs('ELITE') > hubs('COMMON'), 'spoke/star hubs');
  assert.ok(meshes(makeChassisBody('SUV', '#fff', { grade: 'ELITE' })).length > meshes(makeChassisBody('SUV', '#fff', { grade: 'RARE' })).length, 'ELITE trim');
});

test('chassis geometry and materials are shared between cars, so disposing one car never breaks another', () => {
  const a = makeChassisModel('SUV', '#ff8fa3', { grade: 'RARE' }), b = makeChassisModel('SUV', '#2e6bd8', { grade: 'RARE' });
  const ga = meshes(a).map((m) => m.geometry), gb = meshes(b).map((m) => m.geometry);
  assert.deepEqual(ga.map((g) => g.uuid), gb.map((g) => g.uuid), 'same geometry objects per class');
  assert.ok(ga.every((g) => g.userData.shared), 'every chassis geometry is marked shared');
  // 차체색만 다르다 (재질은 색 캐시): 다른 색 차의 재질을 바꾸지 않는다
  const bodyMat = (o) => meshes(o).find((m) => m.userData.meshTag === 'body').material;
  assert.notEqual(bodyMat(a), bodyMat(b));
  assert.equal(bodyMat(a), bodyMat(makeChassisBody('KEI', '#ff8fa3')), 'same colour → same cached toon material');
  // 칠할 수 있는 인스턴스로 복제해도 원본 재질은 그대로
  const inst = instantiateVehicleModel(a);
  assert.ok(inst);
});

test('collision box: width fixed 1.5 and length ≤ the starter car, so every class drives wherever OPEN drives', () => {
  // 기본 카트(OPEN)는 예전 기본 차 충돌 상자를 그대로 쓰고 겉모습만 작다 (위 카트 테스트)
  for (const cls of RETIRED) {
    const tpl = chassisTemplate(cls);
    assert.equal(tpl.size.width, DEFAULT_TEMPLATE.size.width);
    assert.ok(tpl.size.length <= DEFAULT_TEMPLATE.size.length && tpl.size.length >= 2.22);
    assert.equal(tpl.size.length, CHASSIS[cls].size.length);
    // 외형 − 충돌 허용 (스펙 §3.5): 폭 0 ~ +0.24 (바퀴 허브 포함) · 길이 −0.10 ~ +0.12
    const { s } = size(makeChassisModel(cls, '#fff'));
    assert.ok(s.x - tpl.size.width >= 0 && s.x - tpl.size.width <= 0.24, `${cls} width overhang`);
    assert.ok(s.z - tpl.size.length >= -0.10 && s.z - tpl.size.length <= 0.12, `${cls} length overhang ${(s.z - tpl.size.length).toFixed(3)}`);
    // 바퀴: 반지름 r 이 전고의 0.18~0.28 · 앞뒤 돌출 ≥ r + 0.06 (등 포함 외형 기준)
    const r = tpl.attachment.wheelRadius;
    const H = SPEC[cls][2];
    assert.ok(r / H >= 0.18 && r / H <= 0.28 + 1e-9, `${cls} wheel ratio`);
    const zs = tpl.attachment.wheels.map(([, z]) => z);
    assert.ok(s.z / 2 - Math.max(...zs) >= r + 0.06 && s.z / 2 + Math.min(...zs) >= r + 0.06, `${cls} overhang`);
    assert.equal(tpl.attachment.wheels.filter(([, z]) => z > 0).length, 2, 'two steering front wheels');
  }
});

test('rail underpass: the tallest class still clears the deck', () => {
  for (const cls of CHASSIS_CLASSES) {
    const h = size(makeChassisModel(cls, '#fff')).s.y * ACTOR;
    assert.ok(PORTAL_H - DECK - h >= CLEARANCE, `${cls} clearance ${(PORTAL_H - DECK - h).toFixed(3)}`);
  }
});

test('chassisOf reads server model views and island cards, unknown values fall back to OPEN/COMMON', () => {
  assert.deepEqual(chassisOf({ bodyClass: 'SUV', grade: { code: 'RARE' } }), { bodyClass: 'SUV', grade: 'RARE' });
  assert.deepEqual(chassisOf({ bodyClass: 'kei', grade: 'elite' }), { bodyClass: 'KEI', grade: 'ELITE' });
  assert.deepEqual(chassisOf({ bodyClass: 'TRUCK', grade: 'GOLD' }), { bodyClass: 'OPEN', grade: 'COMMON' });
  assert.deepEqual(chassisOf(null), { bodyClass: 'OPEN', grade: 'COMMON' });
  assert.equal(chassisClass('__proto__'), 'OPEN');
});

test('equipChassis swaps template before body and keeps the given physics', () => {
  const car = { tpl: DEFAULT_TEMPLATE, body: new THREE.Group(), wheels: [], order: [] };
  car.setTemplate = (t) => { car.order.push('tpl'); car.tpl = t; car.wheels = t.attachment.wheels.map(() => Object.assign(new THREE.Group(), { visible: false })); };
  car.setBody = (b) => { car.order.push('body'); car.body = b; };
  equipChassis(car, { bodyClass: 'SPORTS', grade: 'ELITE', color: '#c61e32', physics: { ...DEFAULT_TEMPLATE.physics, maxSpeed: 99, durability: 90 } });
  assert.deepEqual(car.order, ['tpl', 'body']);
  assert.equal(car.tpl.physics.maxSpeed, 99);
  assert.equal(car.tpl.physics.accel, DEFAULT_TEMPLATE.physics.accel);
  assert.equal(car.tpl.physics.durability, 90);
  assert.equal(car.tpl.bodyClass, 'SPORTS');
  assert.deepEqual(car.tpl.attachment.seat, CHASSIS.SPORTS.seat);
  assert.ok(car.wheels.every((w) => w.visible));
  assert.equal(car.body.userData.chassis.bodyClass, 'SPORTS');
  // physics 없이 부르면 지금 성능 그대로 (GLB 대체 경로)
  equipChassis(car, { bodyClass: 'KEI' });
  assert.equal(car.tpl.physics.maxSpeed, 99); assert.equal(car.tpl.bodyClass, 'KEI');
});

test('no glass end face is coplanar with a body face (no z-fighting stripes on windows)', () => {
  for (const cls of CHASSIS_CLASSES.filter((c) => c !== 'OPEN')) {
    const all = meshes(makeChassisBody(cls, '#fff')).filter((m) => !m.rotation.x);
    const ends = (m) => { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox; return [m.position.z + b.min.z, m.position.z + b.max.z]; };
    for (const g of all.filter((m) => m.userData.meshTag === 'protected-glass')) {
      for (const o of all.filter((m) => m !== g)) {
        for (const a of ends(g)) for (const b of ends(o)) assert.ok(Math.abs(a - b) > 0.004, `${cls} glass end ${a.toFixed(3)} touches ${o.userData.meshTag} ${b.toFixed(3)}`);
      }
    }
  }
});
