import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Car } from '../src/game/car.js';
import { EX, T } from '../src/game/seoulMap.js';
import { applyLook, generateVehicle } from '../src/vehicle/drawing3d/generate.js';
import { backLabels, FRONT_MAX, inflateGeometry, PUFF, setPuff, signedDistance } from '../src/vehicle/drawing3d/inflate.js';
import { chassisFor, FRONT_COLLIDER, MAX_TOP, mountBody } from '../src/vehicle/drawing3d/chassis.js';
import { extractSilhouette } from '../src/vehicle/drawing3d/silhouette.js';
import { CHASSIS } from '../src/game/vehicleChassis.js';
import { composeLook, defaultLook } from '../src/vehicle/drawing3d/look.js';

function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const YELLOW = [250, 210, 40, 255], BLACK = [30, 30, 30, 255], RED = [230, 60, 60, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
// 정면 피카츄 비슷한 것: 노란 동그란 몸 + 귀 두 개(끝 검정) + 눈 · 빨간 볼
function pikachu() {
  const img = canvas(400, 400);
  img.fill(inE(200, 250, 130, 120), YELLOW);
  img.fill(inE(120, 110, 28, 80), YELLOW); img.fill(inE(280, 110, 28, 80), YELLOW);
  img.fill(inE(120, 50, 18, 22), BLACK); img.fill(inE(280, 50, 18, 22), BLACK);
  img.fill(inE(160, 230, 12, 14), BLACK); img.fill(inE(240, 230, 12, 14), BLACK);
  img.fill(inE(120, 280, 20, 16), RED); img.fill(inE(280, 280, 20, 16), RED);
  return img;
}
const ball = () => { const img = canvas(300, 300); img.fill(inE(150, 150, 120, 120), YELLOW); return img; };
const front = (img, puff) => generateVehicle(img, { view: 'front', puff });

// 한 면에만 붙은 모서리 수 (0 = 닫힌 몸)
function openEdges(geometry) {
  const idx = geometry.index.array, count = new Map();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], k = a < b ? `${a},${b}` : `${b},${a}`;
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  let open = 0;
  for (const c of count.values()) if (c !== 2) open++;
  return open;
}

test('signed distance: inside positive, outside negative, distance to the nearest edge', () => {
  const sq = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const d = signedDistance([sq], Float32Array.from([0, 0.5, 2]), Float32Array.from([0]));
  assert.ok(Math.abs(d[0] - 1) < 1e-6);
  assert.ok(Math.abs(d[1] - 0.5) < 1e-6);
  assert.ok(Math.abs(d[2] + 1) < 1e-6);
});

test('front view: closed, rounded body that faces forward, inside the size limits', async () => {
  const model = await front(pikachu());
  assert.equal(model.fallback, false);
  assert.equal(model.kind, 'inflate');
  assert.equal(model.view, 'front');
  const g = model.mesh.geometry;
  assert.equal(openEdges(g), 0, 'body must be closed');
  assert.ok(g.index.count / 3 <= 24000, `triangles ${g.index.count / 3}`);
  g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3());
  assert.ok(s.x <= FRONT_MAX.width + 0.02 && s.y <= FRONT_MAX.height + 0.02 && s.z <= FRONT_MAX.depth + 0.02, `size ${s.x} ${s.y} ${s.z}`);
  assert.ok(s.z > 0.4, `not a flat plate: depth ${s.z}`);
  // 얼굴(그림) 장은 +z, 더 얇게
  assert.ok(g.boundingBox.max.z > 0 && g.boundingBox.max.z < -g.boundingBox.min.z);
  // 귀(가는 곳)는 몸 가운데보다 얇다
  const pos = g.attributes.position;
  let ear = 0, body = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), z = pos.getZ(i);
    if (y > s.y * 0.85) ear = Math.max(ear, z); else if (y < s.y * 0.6) body = Math.max(body, z);
  }
  assert.ok(ear < body * 0.8, `ear ${ear} body ${body}`);
});

test('same drawing, same mesh (deterministic)', async () => {
  const a = await front(pikachu()), b = await front(pikachu());
  assert.deepEqual(Array.from(a.mesh.geometry.attributes.position.array), Array.from(b.mesh.geometry.attributes.position.array));
});

test('puff: flat is thinner than normal, round is the thickest; setPuff rebuilds in place', async () => {
  const depth = {};
  for (const p of Object.keys(PUFF)) depth[p] = (await front(ball(), p)).size.length;
  assert.ok(depth.flat < depth.normal && depth.normal <= depth.round, JSON.stringify(depth));
  const m = await front(ball(), 'normal');
  const geo = m.mesh.geometry, copy = mountBody(m);
  assert.equal(setPuff(m, 'round'), true);
  assert.equal(m.mesh.geometry, geo, 'same geometry object');
  assert.ok(Math.abs(m.size.length - depth.round) < 1e-6);
  assert.equal(copy.children[0].geometry, geo, 'mounted copies follow');
  assert.equal(openEdges(geo), 0);
});

test('back colours: small and dark regions (eyes, cheeks, outline) are gone, body colour stays', async () => {
  const model = await front(pikachu());
  const back = model.back.labels, kept = new Set(back);
  const lum = (hex) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11;
  for (const id of kept) assert.ok(lum(model.paint.regions[id].color) >= 70, 'no dark region on the back');
  assert.ok(![...kept].some((id) => /^#e/.test(model.paint.regions[id].color) && model.paint.regions[id].color.slice(3, 5) < '80'), 'no red cheek');
  // 남길 영역이 없어도 한 색으로 채움
  const one = backLabels({ width: 2, height: 1, labels: Int16Array.from([0, 1]), mask: Uint8Array.from([1, 1]), regions: [{ id: 0, color: '#101010' }, { id: 1, color: '#202020' }] });
  assert.equal(new Set(one).size, 1);
});

test('look: region colour reaches both sides; stickers only on the drawing side', async () => {
  const model = await front(ball());
  const look = { ...defaultLook(model.paint), regions: { 0: '#336699' } };
  applyLook(model, look);
  const px = (t) => Array.from(t.image.data.slice(0, 3));
  assert.deepEqual(px(model.texture), [0x33, 0x66, 0x99]);
  assert.deepEqual(px(model.backTexture), [0x33, 0x66, 0x99]);
  const withSticker = composeLook(model.back, { ...look, stickers: [] });
  assert.deepEqual(Array.from(model.backTexture.image.data), Array.from(withSticker));
});

test('front body is the vehicle itself: no base, hidden wheels, collider follows the body, seat behind', async () => {
  const model = await front(pikachu());
  const tpl = chassisFor(model);
  assert.equal(tpl.attachment.hideWheels, true);
  assert.equal(tpl.attachment.wheels.length, 4, 'steering still uses wheel positions');
  assert.ok(tpl.size.length >= FRONT_COLLIDER[0] && tpl.size.length <= FRONT_COLLIDER[1]);
  assert.ok(tpl.size.length >= model.size.length, 'collider covers the body');
  const body = mountBody(model, tpl);
  assert.equal(body.children.length, 1, 'just the body');
  const bb = new THREE.Box3().setFromObject(body);
  assert.ok(bb.max.y <= MAX_TOP + 1e-6, `top ${bb.max.y}`);
  assert.ok(Math.abs(bb.min.z + bb.max.z) < 0.02, 'centred on the wheels');
  assert.ok(tpl.attachment.seat[2] < bb.min.z, 'seat is behind the body');
});

function world() {
  return {
    scene: new THREE.Scene(), interactables: [],
    map: { expressAt: () => EX.NONE, tileAt: () => T.ROAD, roadSpeedAt: () => true },
    canDrive: () => true, clearOfColliders: () => true, canWalk: () => true, groundY: () => 0,
  };
}

test('front body drives and steers with the real Car', async () => {
  const model = await front(pikachu());
  const car = new Car(world()), tpl = chassisFor(model);
  car.setTemplate(tpl); car.setBody(mountBody(model, tpl)); car.place(0, 0, 0); car.enter();
  const keys = new Set(['KeyW']);
  let seat;
  for (let i = 0; i < 60; i++) seat = car.update(1 / 60, i / 60, keys);
  assert.ok(car.pos.z > 1, `moved forward (${car.pos.z})`);
  keys.add('KeyD');
  const h0 = car.heading;
  for (let i = 0; i < 30; i++) seat = car.update(1 / 60, 1 + i / 60, keys);
  assert.ok(car.heading < h0, 'turned right');
  assert.ok([seat.x, seat.y, seat.z].every(Number.isFinite));
});

test('inflate geometry rejects an empty outline', () => {
  assert.throws(() => inflateGeometry([{ polygon: [[0, 0], [0, 0], [0, 0]] }], { width: 1, height: 1 }));
});

// ---------- 저장 (mesh v2) ----------
import { checkMeshDoc, fromMeshDoc, modelFromSaved, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';
import { shapeOfMesh } from '../src/racing/stats.ts';

test('front body saves as mesh v2 and loads back to the same body, puff and look', async () => {
  const model = await front(pikachu(), 'round');
  const doc = toMeshDoc(model);
  assert.equal(doc.version, 2);
  assert.deepEqual([doc.view, doc.kind, doc.puff, doc.chassisClass], ['front', 'inflate', 'round', null]);
  assert.deepEqual(checkMeshDoc(doc), []);
  const back = fromMeshDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(back.kind, 'inflate');
  assert.equal(back.puff, 'round');
  // 저장 문서는 좌표를 소수 4자리로 줄인다 → 같은 몸(크기 1 mm 안)
  const size = (m) => { m.mesh.geometry.computeBoundingBox(); return m.mesh.geometry.boundingBox.getSize(new THREE.Vector3()).toArray(); };
  size(back).forEach((v, i) => assert.ok(Math.abs(v - size(model)[i]) < 1e-3, `size ${i}`));
  const look = { ...defaultLook(model.paint), regions: { 0: '#112233' } };
  const loaded = await modelFromSaved({ mesh: doc, look });
  assert.equal(loaded.lookKept, true);
  assert.deepEqual(Array.from(loaded.model.backTexture.image.data.slice(0, 3)), [0x11, 0x22, 0x33]);
});

test('v2 doc checks: view, kind and puff must be known; v1 docs still load as the side extrusion', async () => {
  const doc = toMeshDoc(await front(ball()));
  assert.ok(checkMeshDoc({ ...doc, view: 'top' }).includes('view'));
  assert.ok(checkMeshDoc({ ...doc, puff: 'huge' }).includes('puff'));
  assert.ok(checkMeshDoc({ ...doc, version: 3 }).includes('version'));
  const { view, kind, puff, chassisClass, ...rest } = toMeshDoc(await generateVehicle(ball()));
  const v1 = { ...rest, version: 1 };
  assert.deepEqual(checkMeshDoc(v1), []);
  const old = fromMeshDoc(v1);
  assert.equal(old.kind, 'extrude');
  assert.equal(toMeshDoc(old).version, 1, 'an old vehicle stays v1 when saved again');
});

test('racing: front drawings have no side profile, so stats stay balanced', async () => {
  const doc = toMeshDoc(await front(pikachu()));
  assert.equal(shapeOfMesh(doc), null);
  assert.notEqual(shapeOfMesh(toMeshDoc(await generateVehicle(ball()))), null);
});

// ---------- 옆모습 부풀리기 (3단계) ----------
const sideCar = () => {
  const img = canvas(600, 300);
  img.fill((x, y) => x > 60 && x < 540 && y > 140 && y < 240, RED);
  img.fill((x, y) => x > 200 && x < 420 && y > 70 && y <= 140, RED);
  return img;
};

test('side view: new drawings are inflated across the width, front on the left, inside the 1판 size limits', async () => {
  const model = await generateVehicle(sideCar());
  assert.equal(model.kind, 'inflate');
  assert.equal(model.view, 'side');
  assert.notEqual(chassisFor(model).attachment.hideWheels, true, 'side bodies keep their wheels');
  const g = model.mesh.geometry;
  assert.equal(openEdges(g), 0);
  g.computeBoundingBox();
  const bb = g.boundingBox, s = bb.getSize(new THREE.Vector3());
  assert.ok(Math.abs(bb.min.y) < 1e-6, 'floor at y=0');
  assert.ok(s.x <= 1.40 + 1e-6 && s.x > 0.3, `width ${s.x}`);
  assert.ok(s.z <= 2.6 + 0.02 && s.z > s.x, `length ${s.z}`);
  // 지붕(그림 가운데 위)은 그림 왼쪽 = 앞(+z) 쪽 반이 아니라 가운데 → 앞뒤 대칭에 가까움, 앞 끝은 +z
  assert.ok(Math.abs(bb.min.z + bb.max.z) < 0.05, 'centred along the length');
  // 그림 쪽(+x)은 그림 텍스처가 보이고 반대쪽은 뒷면 색
  const n = g.attributes.normal, f = g.attributes.aFront;
  let right = 0, left = 0;
  for (let i = 0; i < n.count; i++) { if (n.getX(i) > 0.9) right = Math.max(right, f.getX(i)); if (n.getX(i) < -0.9) left = Math.max(left, f.getX(i)); }
  assert.ok(right > 0.9 && left === 0, `right ${right} left ${left}`);
});

test('side view: wheels follow a narrow body, chassis stays inside the safe ranges and drives', async () => {
  const thin = canvas(600, 300);
  thin.fill((x, y) => x > 40 && x < 560 && y > 200 && y < 230, RED);   // 가늘고 긴 판
  thin.fill((x, y) => x > 40 && x < 120 && y > 120 && y <= 200, RED);
  const model = await generateVehicle(thin, { puff: 'flat' });
  const tpl = chassisFor(model);
  const xs = tpl.attachment.wheels.map(([x]) => Math.abs(x));
  assert.ok(xs.every((x) => x >= 0.45 && x < 0.72), `track ${xs}`);
  assert.ok(tpl.size.length >= 2.22 && tpl.size.length <= 2.6);
  const car = new Car(world());
  car.setTemplate(tpl); car.setBody(mountBody(model, tpl)); car.place(0, 0, 0); car.enter();
  for (let i = 0; i < 60; i++) car.update(1 / 60, i / 60, new Set(['KeyW']));
  assert.ok(car.pos.z > 1);
});

test('side view saves as v2 side and reloads the same body; puff changes rebuild in place', async () => {
  const model = await generateVehicle(sideCar());
  const doc = toMeshDoc(model);
  assert.deepEqual([doc.version, doc.view, doc.kind], [2, 'side', 'inflate']);
  const again = fromMeshDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(again.view, 'side');
  assert.ok(Math.abs(again.size.width - model.size.width) < 1e-3);
  const w = model.size.width;
  assert.equal(setPuff(model, 'flat'), true);
  assert.ok(model.size.width < w, 'flat is thinner');
  assert.ok(Math.abs(model.mesh.geometry.boundingBox.min.y) < 1e-6);
});

// ---------- 자동차 = 차체 + 그림 색 (4단계) ----------
import { carSlots } from '../src/vehicle/drawing3d/carBody.js';
import { disposeModel } from '../src/vehicle/drawing3d/generate.js';
import { chassisTemplate } from '../src/game/vehicleChassis.js';

const BLUE = [60, 110, 230, 255], WHITE_STRIPE = [250, 250, 250, 255];
function blueCar() {
  const img = sideCar();                                   // 빨간 차 옆모습
  img.fill((x, y) => x > 60 && x < 540 && y > 140 && y < 240, BLUE);
  img.fill((x, y) => x > 200 && x < 420 && y > 70 && y <= 140, RED);   // 지붕 = 보조
  img.fill(inE(160, 245, 30, 30), BLACK); img.fill(inE(440, 245, 30, 30), BLACK);   // 바퀴
  return img;
}
const carOf = (img, chassisClass = 'OPEN') => generateVehicle(img, { category: 'car', chassisClass });

test('car: the drawing paints a kart body — body = widest light colour, secondary = next, black wheels ignored', async () => {
  const model = await carOf(blueCar());
  assert.equal(model.kind, 'chassis');
  assert.equal(model.chassisClass, 'OPEN');
  const { body, secondary } = model.slots;
  const hex = (id) => model.paint.regions[id].color;
  assert.ok(parseInt(hex(body).slice(5, 7), 16) > 150, `body is the blue ${hex(body)}`);
  assert.ok(parseInt(hex(secondary).slice(1, 3), 16) > 150, `secondary is the red roof ${hex(secondary)}`);
  const tags = [];
  model.body.traverse((o) => { if (o.isMesh) tags.push([o.userData.meshTag, o.material]); });
  assert.ok(tags.filter(([t]) => t === 'body').every(([, m]) => m === model.mats.body));
  assert.ok(tags.filter(([t]) => t === 'secondary').every(([, m]) => m === model.mats.sec));
  // 꾸미기: 차체 색이 칠 재질로, 다른 차와 같이 쓰는 툰 재질 캐시는 그대로
  applyLook(model, { ...model.look, regions: { ...model.look.regions, [body]: '#123456' } });
  assert.equal(model.mats.body.color.getHexString(), '123456');
  // 섀시 = 카트 템플릿 그대로
  const tpl = chassisFor(model), K = chassisTemplate('OPEN');
  assert.deepEqual(tpl.attachment.wheels, K.attachment.wheels);
  assert.deepEqual(tpl.size, K.size);
  const mounted = mountBody(model, tpl);
  assert.equal(mounted.children[0].children.length, model.body.children.length);
  disposeModel(model);
});

test('car: slot picking skips dark and paper-white regions', () => {
  const regions = [{ id: 0, color: '#101010' }, { id: 1, color: '#fafafa' }, { id: 2, color: '#3366cc' }];
  assert.deepEqual(carSlots({ regions }), { body: 2, secondary: null });
});

test('car: supercar body saves as v2 chassis and reloads; unknown bodies are rejected', async () => {
  const model = await carOf(blueCar(), 'SPORTS');
  assert.equal(model.chassisClass, 'SPORTS');
  const doc = toMeshDoc(model);
  assert.deepEqual([doc.version, doc.kind, doc.chassisClass, doc.puff], [2, 'chassis', 'SPORTS', null]);
  assert.deepEqual(checkMeshDoc(doc), []);
  assert.ok(checkMeshDoc({ ...doc, chassisClass: 'SUV' }).includes('chassisClass'));
  const again = fromMeshDoc(JSON.parse(JSON.stringify(doc)));
  assert.equal(again.kind, 'chassis');
  assert.equal(again.chassisClass, 'SPORTS');
  assert.deepEqual(again.slots, model.slots);
});

test('car: an empty drawing still makes a car (one colour), not the fallback silhouette', async () => {
  const model = await carOf(canvas(200, 100));
  assert.equal(model.kind, 'chassis');
  assert.equal(model.fallback, false);
  assert.ok(model.notice);
});

test('car drives with the real Car', async () => {
  const model = await carOf(blueCar());
  const car = new Car(world()), tpl = chassisFor(model);
  car.setTemplate(tpl); car.setBody(mountBody(model, tpl)); car.place(0, 0, 0); car.enter();
  for (let i = 0; i < 60; i++) car.update(1 / 60, i / 60, new Set(['KeyW']));
  assert.ok(car.pos.z > 1);
});

// 윤곽선만 그린 그림(흰 몸 · 선 사이 틈): 선만 남은 철사 몸이 아니라 속이 찬 몸 (사용자 보고 2026-10-24)
function outlineBlob() {
  const img = canvas(300, 300);
  for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) {
    const r = Math.hypot(x - 150, y - 160), a = Math.atan2(y - 160, x - 150);
    const gap = Math.abs(a - Math.PI / 2) < 0.05 || Math.abs(a) < 0.04;   // 아래 · 오른쪽에 틈 (선 끊김 정도)
    if (r > 98 && r < 110 && !gap) img.data.set(BLACK, (y * 300 + x) * 4);
  }
  img.fill(inE(120, 140, 6, 8), BLACK); img.fill(inE(180, 140, 6, 8), BLACK);   // 눈
  return img;
}

test('outline-only drawing with gaps becomes a solid, thick body', async () => {
  const sil = extractSilhouette(outlineBlob());
  assert.ok(sil.ok);
  assert.ok(sil.fill > 0.6, `filled inside (fill ${sil.fill})`);
  const model = await front(outlineBlob());
  assert.ok(model.size.length > 0.5, `thick, not a wire (${model.size.length})`);
});

test('a solid drawing is not changed by the line-art fill', () => {
  const sil = extractSilhouette(pikachu());
  assert.ok(sil.ok && sil.parts.length >= 1);
  assert.ok(sil.fill < 0.95);
});

// ---- 1025 #2: 꾸미기 모양 탭 — 두께 − / + · 바퀴 넣기 / 빼기 ----
import { setThickness } from '../src/vehicle/drawing3d/inflate.js';
import { stepThickness, THICKNESS, thicknessOf } from '../src/vehicle/drawing3d/thickness.js';
import { FRONT_LIFT } from '../src/vehicle/drawing3d/chassis.js';

test('thickness steps: 0.1 a click between 0.3 and 1.5, stops at the ends, bad values are 1', () => {
  let t = 1, up = 0, down = 0;
  while (stepThickness(t, 1) !== t) { t = stepThickness(t, 1); up++; }
  assert.equal(t, THICKNESS.max);
  while (stepThickness(t, -1) !== t) { t = stepThickness(t, -1); down++; }
  assert.equal(t, THICKNESS.min);
  assert.equal(up, 5); assert.equal(down, 12, 'about ten steps over the whole range');
  for (const bad of [undefined, null, 'x', 0, 2, NaN]) assert.equal(thicknessOf(bad), 1);
});

test('thickness: + makes the front body deeper and wider, − thinner and narrower, rebuilt in place and closed', async () => {
  const m = await front(ball());
  assert.equal(m.thickness, 1);
  const base = { ...m.size }, geo = m.mesh.geometry, copy = mountBody(m);
  assert.equal(setThickness(m, 1.5), true);
  assert.ok(m.size.length > base.length * 1.2 && m.size.width > base.width, `thick ${JSON.stringify(m.size)} vs ${JSON.stringify(base)}`);
  assert.ok(m.size.width <= FRONT_MAX.width + 0.02, 'still inside the width limit');
  assert.equal(m.mesh.geometry, geo, 'same geometry object');
  assert.equal(copy.children[0].geometry, geo, 'mounted copies follow');
  assert.equal(openEdges(geo), 0);
  assert.equal(setThickness(m, 1.5), false, 'same value = no rebuild');
  setThickness(m, 0.3);
  assert.ok(m.size.length < base.length * 0.6 && m.size.width < base.width, `thin ${JSON.stringify(m.size)}`);
  assert.ok(Math.abs(m.size.height - base.height) < 0.02, 'height stays');
});

test('wheels: shown under the front body (lifted, still under the height limit); hidden when off', async () => {
  const m = await front(pikachu());
  assert.equal(m.wheels, false);
  m.wheels = true;
  const tpl = chassisFor(m);
  assert.equal(tpl.attachment.hideWheels, undefined, 'wheels are visible');
  assert.ok(tpl.layout.ride > FRONT_LIFT, `body lifted ${tpl.layout.ride}`);
  const bb = new THREE.Box3().setFromObject(mountBody(m, tpl));
  assert.ok(bb.max.y <= MAX_TOP + 1e-6, `top ${bb.max.y}`);
  m.wheels = false;
  assert.equal(chassisFor(m).attachment.hideWheels, true);
});

test('thickness and wheels save in mesh v2 and load back; old docs without them load as 1 and no wheels', async () => {
  const m = await front(pikachu());
  setThickness(m, 1.3); m.wheels = true;
  const doc = JSON.parse(JSON.stringify(toMeshDoc(m)));
  assert.equal(doc.thickness, 1.3); assert.equal(doc.wheels, true);
  assert.deepEqual(checkMeshDoc(doc), []);
  const back = fromMeshDoc(doc);
  assert.equal(back.thickness, 1.3); assert.equal(back.wheels, true);
  assert.ok(Math.abs(back.size.length - m.size.length) < 1e-3);
  assert.equal(chassisFor(back).attachment.hideWheels, undefined);
  const { thickness, wheels, ...old } = doc;
  assert.deepEqual(checkMeshDoc(old), []);
  const oldModel = fromMeshDoc(old);
  assert.equal(oldModel.thickness, 1); assert.equal(oldModel.wheels, false);
  assert.ok(checkMeshDoc({ ...doc, thickness: 3 }).includes('thickness'));
  assert.ok(checkMeshDoc({ ...doc, wheels: 'yes' }).includes('wheels'));
  // 저장본이 깨져 원본 그림으로 다시 만들어도 두께 · 바퀴는 문서 값 그대로
  const again = await modelFromSaved({ mesh: { ...doc, parts: [] }, look: null }, { loadSource: async () => pikachu() });
  assert.equal(again.recovered, 'regenerated');
  assert.equal(again.model.thickness, 1.3); assert.equal(again.model.wheels, true);
});

test('side body: wheels stay by default; 바퀴 빼기 hides them, sits lower, saves as noWheels and loads back (1102)', async () => {
  const m = await generateVehicle(ball(), { view: 'side' });
  assert.equal(m.view, 'side');
  const on = chassisFor(m);
  assert.notEqual(on.attachment.hideWheels, true, 'old side bodies keep their wheels');
  assert.equal(JSON.parse(JSON.stringify(toMeshDoc(m))).noWheels, undefined, 'docs only mark removal');
  m.noWheels = true;
  const off = chassisFor(m);
  assert.equal(off.attachment.hideWheels, true);
  assert.equal(off.attachment.wheels.length, 4, 'steering still uses wheel positions');
  assert.ok(off.layout.ride < on.layout.ride, 'body sits lower without wheels');
  const doc = JSON.parse(JSON.stringify(toMeshDoc(m)));
  assert.equal(doc.noWheels, true);
  assert.deepEqual(checkMeshDoc(doc), []);
  assert.equal(chassisFor(fromMeshDoc(doc)).attachment.hideWheels, true);
  assert.ok(checkMeshDoc({ ...doc, noWheels: 'yes' }).includes('noWheels'));
});
