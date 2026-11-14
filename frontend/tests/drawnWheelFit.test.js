// 바퀴 자동 맞춤 + 게이지 3개 (그린 탈것 QA 1번): 앞모습 · 앞+옆 몸에 바퀴를 넣으면 몸 지오메트리에 맞춰 놓는다
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { setThickness } from '../src/vehicle/drawing3d/inflate.js';
import { bottomAt, chassisFor, COLLIDER_WIDTH, FRONT_LIFT, MAX_TOP, mountBody, WHEEL_RADIUS } from '../src/vehicle/drawing3d/chassis.js';
import { checkMeshDoc, fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { DEFAULT_WHEEL_FIT, isDefaultFit, WHEEL_FIT, wheelFitOf, wheelFitValid } from '../src/vehicle/drawing3d/wheelFit.js';
import { CHASSIS } from '../src/game/vehicleChassis.js';

function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const YELLOW = [250, 210, 40, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
// 바닥이 둥근 몸: 옆으로 긴 타원 (높이 상한에 안 닿게 낮은 몸)
function roundPic() { const img = canvas(400, 260); img.fill(inE(200, 130, 180, 110), YELLOW); return img; }
// 좁고 짧은 몸: 세로로 긴 타원
function narrowPic() { const img = canvas(240, 400); img.fill(inE(120, 200, 70, 180), YELLOW); return img; }
function sidePic() { const img = canvas(500, 300); img.fill(inE(250, 175, 220, 105), YELLOW); return img; }

const withWheels = (m) => { m.wheels = true; return m; };
const bodyHalfWidth = (m, upTo) => {
  const p = m.mesh.geometry.attributes.position;
  let half = 0;
  for (let i = 0; i < p.count; i++) if (p.getY(i) <= upTo) half = Math.max(half, Math.abs(p.getX(i)));
  return half;
};
// 바퀴 자리 위 몸 바닥과 바퀴 윗면 사이 틈 (몸 밖이면 가운데 쪽으로 가장 가까운 바닥)
const gaps = (m, tpl) => tpl.attachment.wheels.map(([x, z]) => {
  const L = tpl.layout;
  let floor = null;
  for (let t = 1; t > 0.05 && floor === null; t -= 0.1) floor = bottomAt(m.mesh.geometry, x * t, z * t + L.comZ);
  assert.notEqual(floor, null, 'body above every wheel');
  return L.ride + floor - 2 * L.wheelRadius;
});
const insideCollider = (tpl) => {
  const { wheels, wheelRadius: r } = tpl.attachment;
  for (const [x, z] of wheels) {
    assert.ok(Math.abs(x) <= COLLIDER_WIDTH / 2 - r * 0.3 + 1e-9, `x ${x} inside the collider width`);
    assert.ok(Math.abs(z) + r <= tpl.size.length / 2 + 1e-9, `z ${z} + r ${r} inside the collider length ${tpl.size.length}`);
  }
};

test('wheelFit values: defaults, clamping, validation', () => {
  assert.deepEqual(wheelFitOf(null), { sink: 0.4, track: 1, base: 1 });
  assert.deepEqual(wheelFitOf({ sink: 2, track: 0.7, base: 'x' }), { sink: 0.4, track: 0.7, base: 1 });
  assert.ok(isDefaultFit(undefined) && isDefaultFit(DEFAULT_WHEEL_FIT) && !isDefaultFit({ sink: 0.5, track: 1, base: 1 }));
  assert.ok(wheelFitValid(undefined) && wheelFitValid({ sink: 0, track: 0.6, base: 1.3 }));
  for (const bad of [{ sink: 0.4 }, { sink: 1.1, track: 1, base: 1 }, { sink: 0.4, track: 0.5, base: 1 }, { sink: 0.4, track: 1, base: 1.4 }, { sink: 0.4, track: 1, base: 1, x: 1 }, 'auto', [0.4, 1, 1]]) {
    assert.equal(wheelFitValid(bad), false, JSON.stringify(bad));
  }
});

test('front body: wheels fit the body (not the old kart spot) and sit under it', async () => {
  const m = withWheels(await generateVehicle(roundPic(), { view: 'front' }));
  const tpl = chassisFor(m), L = tpl.layout, h = m.size.height;
  assert.equal(tpl.attachment.hideWheels, undefined);
  assert.ok(Math.abs(L.wheelRadius - Math.min(WHEEL_RADIUS[1], Math.max(WHEEL_RADIUS[0], h * 0.25))) < 1e-9, 'radius = height × 0.25');
  const half = bodyHalfWidth(m, h * 0.35);
  for (const [x] of tpl.attachment.wheels) assert.ok(Math.abs(x) <= half * 0.85 + 1e-6, `wheel x ${x} under the body (half ${half})`);
  assert.notDeepEqual(tpl.attachment.wheels[0], [-CHASSIS.OPEN.wheelX, CHASSIS.OPEN.wheelZ[0]]);
  assert.ok(L.ride >= FRONT_LIFT && h + L.ride <= MAX_TOP + 1e-9, `ride ${L.ride}`);
  insideCollider(tpl);
});

test('round-bottomed body: at sink 0.4 there is no gap between body and wheels', async () => {
  for (const view of ['front', 'both']) {
    const m = withWheels(await generateVehicle(roundPic(), { view, sideImage: sidePic() }));
    assert.equal(m.view, view);
    const tpl = chassisFor(m), g = gaps(m, tpl);
    for (const v of g) assert.ok(v <= 1e-9, `${view} gap ${v.toFixed(3)} ≤ 0`);
    // 높이 상한에 안 닿으면 가장 높은 바닥 자리에서 정확히 0.4 r 만큼 묻힌다
    if (tpl.layout.ride + m.size.height < MAX_TOP - 1e-6 && tpl.layout.ride > FRONT_LIFT + 1e-6) {
      assert.ok(Math.abs(Math.max(...g) + 0.4 * tpl.layout.wheelRadius) < 0.01, `${view} sink ${Math.max(...g)}`);
    }
  }
});

test('narrow short body: wheels stay under the body and inside the collider', async () => {
  const m = withWheels(await generateVehicle(narrowPic(), { view: 'front' }));
  const tpl = chassisFor(m), h = m.size.height, half = bodyHalfWidth(m, h * 0.35);
  for (const [x] of tpl.attachment.wheels) assert.ok(Math.abs(x) <= half + 1e-6, `wheel x ${x} inside the body half width ${half}`);
  insideCollider(tpl);
  const bb = new THREE.Box3().setFromObject(mountBody(m, tpl));
  assert.ok(bb.max.y <= MAX_TOP + 1e-6, `top ${bb.max.y}`);
});

test('gauges move the wheels; every end value stays inside the collider and the height limit', async () => {
  for (const view of ['front', 'both']) {
    const m = withWheels(await generateVehicle(roundPic(), { view, sideImage: sidePic() }));
    const at = (fit) => { m.wheelFit = wheelFitOf(fit); return chassisFor(m); };
    const auto = at(null);
    for (const sink of [0, 1]) for (const track of [0.6, 1.3]) for (const base of [0.6, 1.3]) {
      const tpl = at({ sink, track, base });
      insideCollider(tpl);
      assert.ok(tpl.layout.ride >= FRONT_LIFT - 1e-9 && m.size.height + tpl.layout.ride <= MAX_TOP + 1e-9, `${view} ride ${tpl.layout.ride}`);
    }
    const x = (tpl) => tpl.attachment.wheels[1][0], z = (tpl) => tpl.attachment.wheels[0][1];
    assert.ok(x(at({ sink: 0.4, track: 0.6, base: 1 })) < x(auto) && x(auto) <= x(at({ sink: 0.4, track: 1.3, base: 1 })), `${view} track`);
    assert.ok(z(at({ sink: 0.4, track: 1, base: 0.6 })) <= z(auto) && z(auto) < z(at({ sink: 0.4, track: 1, base: 1.3 })), `${view} base`);
    assert.ok(at({ sink: 1, track: 1, base: 1 }).layout.ride <= auto.layout.ride && auto.layout.ride <= at({ sink: 0, track: 1, base: 1 }).layout.ride, `${view} sink`);
    // 두께를 바꾸면 바퀴도 다시 맞춘다
    m.wheelFit = wheelFitOf(null);
    const before = chassisFor(m).attachment.wheels[1][0];
    setThickness(m, 0.3);
    assert.notEqual(chassisFor(m).attachment.wheels[1][0], before, `${view} thickness refits`);
  }
});

test('side body uses the same gauges; default gauges keep the old placement', async () => {
  const m = await generateVehicle(sidePic(), { view: 'side' });
  const auto = chassisFor(m);
  m.wheelFit = { sink: 0.4, track: 1, base: 1 };
  assert.deepEqual(chassisFor(m).attachment, auto.attachment, 'explicit default = auto');
  const r = auto.layout.wheelRadius;
  assert.ok(Math.abs(auto.layout.ride - Math.min(r * 0.55, 0.2)) < 1e-9, 'old ride = r × 0.55');
  m.wheelFit = { sink: 1, track: 0.6, base: 0.6 };
  const tight = chassisFor(m);
  assert.ok(tight.layout.ride < auto.layout.ride);
  assert.ok(tight.attachment.wheels[1][0] < auto.attachment.wheels[1][0]);
  assert.ok(tight.attachment.wheels[0][1] < auto.attachment.wheels[0][1]);
  m.wheelFit = { sink: 0, track: 1.3, base: 1.3 };
  const wide = chassisFor(m);
  for (const [x, z] of wide.attachment.wheels) {
    assert.ok(Math.abs(x) <= Math.max(0.72, COLLIDER_WIDTH / 2) + 1e-9);
    assert.ok(Math.abs(z) + wide.attachment.wheelRadius <= wide.size.length / 2 + 1e-9);
  }
  assert.ok(wide.layout.ride > auto.layout.ride);
});

test('wheelFit saves only when changed, loads back; old docs without it open with the new auto fit', async () => {
  const m = withWheels(await generateVehicle(roundPic(), { view: 'front' }));
  const autoDoc = JSON.parse(JSON.stringify(toMeshDoc(m)));
  assert.equal(autoDoc.wheelFit, undefined, 'default gauges are not written');
  assert.deepEqual(checkMeshDoc(autoDoc), []);
  m.wheelFit = { sink: 0.7, track: 0.8, base: 1.2 };
  const doc = JSON.parse(JSON.stringify(toMeshDoc(m)));
  assert.deepEqual(doc.wheelFit, { sink: 0.7, track: 0.8, base: 1.2 });
  assert.deepEqual(checkMeshDoc(doc), []);
  const back = fromMeshDoc(doc);
  assert.deepEqual(back.wheelFit, doc.wheelFit);
  assert.deepEqual(chassisFor(back).attachment.wheels, chassisFor(m).attachment.wheels);
  assert.ok(checkMeshDoc({ ...doc, wheelFit: { sink: 2, track: 1, base: 1 } }).includes('wheelFit'));
  assert.ok(checkMeshDoc({ ...doc, wheelFit: 'auto' }).includes('wheelFit'));
  // 예전 문서 (wheelFit 없음): 오류 없이 열리고 새 자동 맞춤 (예전 카트 자리 아님)
  const { wheelFit, ...old } = doc;
  assert.deepEqual(checkMeshDoc(old), []);
  const { model, recovered } = await modelFromSaved({ mesh: old, look: null });
  assert.equal(recovered, null);
  assert.deepEqual(model.wheelFit, DEFAULT_WHEEL_FIT);
  const oldTpl = chassisFor(model);
  assert.notEqual(Math.abs(oldTpl.attachment.wheels[0][0]), CHASSIS.OPEN.wheelX);
  for (const v of gaps(model, oldTpl)) assert.ok(v <= 1e-9, `old doc gap ${v}`);
  // 원본 그림으로 다시 만들어도 게이지 값은 문서 그대로
  const again = await modelFromSaved({ mesh: { ...doc, parts: [] }, look: null }, { loadSource: async () => roundPic() });
  assert.equal(again.recovered, 'regenerated');
  assert.deepEqual(again.model.wheelFit, doc.wheelFit);
  // 차체(자동차)는 게이지를 받지 않는다
  const car = await generateVehicle(roundPic(), { category: 'car' });
  const carDoc = JSON.parse(JSON.stringify(toMeshDoc(car)));
  assert.equal(carDoc.wheelFit, undefined);
  assert.ok(checkMeshDoc({ ...carDoc, wheelFit: { sink: 0.4, track: 1, base: 1 } }).includes('wheelFit'));
});

test('hidden wheels on a front body keep the old kart placement (steering only)', async () => {
  const m = await generateVehicle(roundPic(), { view: 'front' });
  const tpl = chassisFor(m);
  assert.equal(tpl.attachment.hideWheels, true);
  assert.deepEqual(tpl.attachment.wheels[0], [-CHASSIS.OPEN.wheelX, CHASSIS.OPEN.wheelZ[0]]);
  assert.equal(tpl.layout.ride, FRONT_LIFT);
});

test('gauge ranges match the server limits', () => {
  assert.deepEqual([WHEEL_FIT.sink.min, WHEEL_FIT.sink.max, WHEEL_FIT.track.min, WHEEL_FIT.track.max, WHEEL_FIT.base.min, WHEEL_FIT.base.max], [0, 1, 0.6, 1.3, 0.6, 1.3]);
});
