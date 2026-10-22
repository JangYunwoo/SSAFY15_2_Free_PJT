// 6단계: 모든 차종의 색상 · 재질 (색 영역 · 보호 영역 · 인스턴스 격리 · 마감 · 야간 등 · 원격 · 저장 복원)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { CHASSIS_CLASSES, makeChassisBody } from '../src/game/vehicleChassis.js';
import { buildChassisColoredBody, disposeCustomizedBody, paintMaterial } from '../src/vehicle/vehicleAppearance.js';
import { FINISH_STYLE } from '../src/vehicle/drawing3d/finish.js';
import { RemoteCar, ModelCache, readLook } from '../src/game/remoteCars.js';
import { loadProceduralBody } from '../src/vehicle/proceduralVehicle.js';
import { defaultCustomization, FINISHES } from '../src/vehicle/customization.js';

const TAGS = new Set(['body', 'secondary', 'protected-glass', 'protected-wheel', 'protected-light', 'interior']); // 스펙 §5.3 (좌석 = interior)
const PROTECTED = (m) => m.userData.meshTag !== 'body' && m.userData.meshTag !== 'secondary';
const meshes = (g) => { const out = []; g.traverse((o) => { if (o.isMesh) out.push(o); }); return out; };
const byTag = (g, tag) => meshes(g).filter((m) => m.userData.meshTag === tag);
const hexOf = (m) => `#${m.color.getHexString()}`;
const same = (hex) => `#${new THREE.Color(hex).getHexString()}`;
const look = (bodyColor, secondaryColor, finish = 'matte') => ({ bodyColor, secondaryColor, finish });

test('every class paints body and secondary regions only, with the chosen colors', () => {
  for (const cls of CHASSIS_CLASSES) {
    const g = buildChassisColoredBody(cls, 'COMMON', look('#2266CC', '#FFCC00'));
    const body = byTag(g, 'body'), sec = byTag(g, 'secondary');
    assert.ok(body.length > 0 && sec.length > 0, `${cls} has body and secondary regions`);
    for (const m of body) assert.equal(hexOf(m.material), same('#2266CC'), cls);
    for (const m of sec) assert.equal(hexOf(m.material), same('#FFCC00'), cls);
    for (const m of meshes(g)) assert.ok(TAGS.has(m.userData.meshTag), `${cls} untagged mesh ${m.userData.meshTag}`);
  }
});

test('protected glass, wheel trim, lights and seat never change with the paint', () => {
  for (const cls of CHASSIS_CLASSES) for (const grade of ['COMMON', 'ELITE']) {
    const prot = (g) => meshes(g).filter(PROTECTED).map((m) => `${m.userData.meshTag}:${hexOf(m.material)}:${m.material.type}`);
    const a = buildChassisColoredBody(cls, grade, look('#111111', '#222222', 'matte'));
    const b = buildChassisColoredBody(cls, grade, look('#EEEEEE', '#00FF88', 'metallic'));
    assert.deepEqual(prot(a), prot(b), `${cls} ${grade}`);
    assert.ok(prot(a).length > 0, `${cls} has protected parts`);
    // 신규 4차종의 보호 재질은 공유 (차마다 복제하지 않음) — 같은 객체. OPEN 은 기존 makeBody 그대로(차마다 만듦)
    if (cls === 'OPEN') continue;
    const pa = meshes(a).filter(PROTECTED), pb = meshes(b).filter(PROTECTED);
    pa.forEach((m, i) => assert.equal(m.material, pb[i].material, `${cls} ${m.userData.meshTag}`));
  }
});

test('two cars of the same color own separate paint; disposing one leaves the other and shared parts intact', () => {
  for (const cls of CHASSIS_CLASSES) {
    const a = buildChassisColoredBody(cls, 'RARE', look('#FF8FA3', '#FFFFFF'));
    const b = buildChassisColoredBody(cls, 'RARE', look('#FF8FA3', '#FFFFFF'));
    const disposed = new Set();
    for (const m of meshes(b)) m.material.addEventListener('dispose', () => disposed.add(m.material));
    assert.notEqual(byTag(a, 'body')[0].material, byTag(b, 'body')[0].material);
    disposeCustomizedBody(a);
    assert.equal(disposed.size, 0, `${cls}: disposing car a touched car b`);
    // a 의 보호 재질 · geometry 는 공유라 살아 있다 (b 와 같은 객체이고 dispose 되지 않음)
    disposeCustomizedBody(b);
    for (const m of meshes(b)) {
      const owned = m.userData.meshTag === 'body' || m.userData.meshTag === 'secondary';
      assert.equal(disposed.has(m.material), owned, `${cls} ${m.userData.meshTag}`);
    }
  }
  // 칠 바꾸기는 다른 차 색을 바꾸지 않음
  const a = buildChassisColoredBody('SUV', 'COMMON', look('#000000', '#FFFFFF'));
  const b = buildChassisColoredBody('SUV', 'COMMON', look('#000000', '#FFFFFF'));
  byTag(a, 'body')[0].material.color.set('#FF0000');
  assert.equal(hexOf(byTag(b, 'body')[0].material), '#000000');
});

test('finish is a toon difference (ramp + rim light), never PBR', () => {
  const ramps = new Set();
  for (const f of FINISHES) {
    const m = paintMaterial('#88AAFF', f);
    assert.equal(m.type, 'MeshToonMaterial');
    assert.equal(m.metalness, undefined); assert.equal(m.roughness, undefined); assert.equal(m.envMap, undefined);
    assert.equal(m.userData.finish, f);
    assert.equal(m.userData.finishUniforms.uRim.value, FINISH_STYLE[f].rim);
    ramps.add(m.gradientMap);
  }
  assert.equal(ramps.size, FINISHES.length);
  const g = buildChassisColoredBody('SPORTS', 'COMMON', look('#88AAFF', '#FFFFFF', 'glossy'));
  for (const m of [...byTag(g, 'body'), ...byTag(g, 'secondary')]) assert.equal(m.material.userData.finish, 'glossy');
});

test('at night every class shows unlit headlights at the front and tail lights at the back', () => {
  for (const cls of CHASSIS_CLASSES) {
    const g = buildChassisColoredBody(cls, 'COMMON', look('#333333', '#333333'));
    g.updateMatrixWorld(true);
    const lights = byTag(g, 'protected-light');
    const front = lights.filter((m) => m.getWorldPosition(new THREE.Vector3()).z > 0);
    const back = lights.filter((m) => m.getWorldPosition(new THREE.Vector3()).z < 0);
    assert.ok(front.length >= 2 && back.length >= 2, cls);
    for (const m of lights) assert.equal(m.material.type, 'MeshBasicMaterial', `${cls} lamp is lit by the scene`);
    assert.notEqual(hexOf(front[0].material), hexOf(back[0].material), `${cls} front/back lamps look the same`);
  }
});

test('remote cars show the owner equipped colors and redraw only when the look changes', () => {
  assert.equal(readLook({ b: 'red', s: '#FFFFFF' }), null);
  assert.equal(readLook({ b: '#FF0000', s: '#FFFFFF', f: 'chrome' }).finish, 'matte');
  const scene = new THREE.Scene();
  const car = new RemoteCar(scene, new ModelCache(() => Promise.reject(new Error('no glb'))));
  const v = (k, b) => ({ vehicleAssetId: 'v1', glb: null, tpl: { bodyClass: 'KEI', grade: 'PREMIUM', look: { b, s: '#FFEE00', f: 'glossy', k } } });
  car.setVehicle(v('p1@1', '#3355FF'));
  const first = car.body;
  assert.equal(hexOf(byTag(first, 'body')[0].material), same('#3355FF'));
  assert.equal(hexOf(byTag(first, 'secondary')[0].material), same('#FFEE00'));
  assert.equal(first.userData.chassis.bodyClass, 'KEI');
  car.setVehicle(v('p1@1', '#3355FF'));
  assert.equal(car.body, first, 'same look → same body');
  const disposed = []; byTag(first, 'body')[0].material.addEventListener('dispose', () => disposed.push(1)); // 차체 mesh 들이 칠 재질 하나를 같이 씀
  car.setVehicle(v('p1@2', '#00AA44'));
  assert.notEqual(car.body, first);
  assert.equal(hexOf(byTag(car.body, 'body')[0].material), same('#00AA44'));
  assert.equal(disposed.length, 1, 'old paint released');
  // 색이 없는 카드 → 다른 주민 기본색
  car.setVehicle({ vehicleAssetId: 'v2', glb: null, tpl: { bodyClass: 'SEDAN', grade: 'COMMON' } });
  assert.equal(car.body.userData.customization, undefined);
  car.dispose();
});

test('reconnect: the saved (server) customization rebuilds the same chassis colors', async () => {
  const doc = { ...defaultCustomization('11111111-1111-4111-8111-111111111111'), bodyColor: '#0A7B83', secondaryColor: '#F4D35E', finish: 'metallic' };
  const detail = (version) => ({
    vehicleAssetId: '11111111-1111-4111-8111-111111111111',
    activeCustomization: { customizationId: '22222222-2222-4222-8222-222222222222', version, data: doc, decalFiles: [] },
    vehicleTemplate: { model: { bodyClass: 'SUV', grade: { code: 'ELITE' } } },
  });
  const a = await loadProceduralBody(detail(3));
  assert.equal(a.userData.chassis.bodyClass, 'SUV');
  assert.equal(hexOf(byTag(a, 'body')[0].material), same('#0A7B83'));
  assert.equal(hexOf(byTag(a, 'secondary')[0].material), same('#F4D35E'));
  assert.equal(byTag(a, 'body')[0].material.userData.finish, 'metallic');
  // 새로고침 뒤 같은 정본 → 같은 결과 (캐시 열쇠가 id@version · 차종 · 등급)
  assert.equal(await loadProceduralBody(detail(3)), a);
  assert.notEqual(await loadProceduralBody(detail(4)), a);
  // 기본 차체(꾸미기 없음)와 모양이 같다: 색만 다르다
  const plain = makeChassisBody('SUV', '#0A7B83', { grade: 'ELITE' });
  assert.equal(meshes(plain).length, meshes(a).length);
});
