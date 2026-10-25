import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { generateVehicle, fallbackModel } from '../src/vehicle/drawing3d/generate.js';
import { bodySize, fitBody, BODY_LENGTH, BODY_MAX_HEIGHT, MIN_LENGTH, MAX_DEPTH, STRETCH } from '../src/vehicle/drawing3d/extrude.js';
import { chassisFor, COLLIDER_WIDTH, MAX_TOP, mountBody } from '../src/vehicle/drawing3d/chassis.js';
import { fromMeshDoc, toMeshDoc } from '../src/vehicle/drawing3d/meshDoc.js';

// 그림 탈것 자동 확대: 높이 상한에 막혀 짧아진 몸통(공·피카츄)만 앞뒤·두께로 늘리고, 자동차는 그대로
// (1판 압출 몸통 = 저장된 v1 문서가 계속 쓰는 길. 새 그림은 2판 부풀리기라 v1 문서로 바꿔 압출로 다시 만든다)
function canvas(w, h) {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const img = { width: w, height: h, data };
  img.fill = (inside, c) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside(x, y)) data.set(c, (y * w + x) * 4); };
  return img;
}
const YELLOW = [250, 210, 60, 255];
const inE = (cx, cy, rx, ry) => (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const asV1 = ({ view, kind, puff, chassisClass, ...doc }) => ({ ...doc, version: 1 });
const draw = async (w, h, ...shapes) => { const img = canvas(w, h); for (const s of shapes) img.fill(s, YELLOW); return fromMeshDoc(asV1(toMeshDoc(await generateVehicle(img)))); };
const box = (o) => new THREE.Box3().setFromObject(o);
const legacy = (aspect) => bodySize(aspect).length;   // 자동 확대 전 길이

const SHAPES = {
  car: () => draw(600, 300, (x, y) => x > 60 && x < 540 && y > 140 && y < 240, (x, y) => x > 200 && x < 420 && y > 70 && y <= 140),
  ball: () => draw(400, 400, inE(200, 200, 150, 150)),
  // 피카츄: 둥근 몸 + 머리 + 뾰족한 귀 두 개 (세로로 길고 성김)
  pikachu: () => draw(400, 520,
    inE(200, 360, 120, 130), inE(200, 190, 95, 85),
    (x, y) => y > 40 && y < 150 && Math.abs(x - (145 - (150 - y) * 0.25)) < 18,
    (x, y) => y > 40 && y < 150 && Math.abs(x - (255 + (150 - y) * 0.25)) < 18),
};

test('fitBody: long (car) bodies are untouched, short ones stretch within the safe range', () => {
  for (const a of [2.2, 2.6, 4, 8]) {
    const f = fitBody([{ polygon: [[0, 0], [1, 0], [1, 1], [0, 1]] }], a);
    assert.equal(f.stretch, 1, `aspect ${a}`);
    assert.deepEqual([f.length, f.height], [bodySize(a).length, bodySize(a).height]);
  }
  for (const a of [1, 0.75, 0.3, 0.05]) {
    const f = fitBody([{ polygon: [[0, 0], [1, 0], [1, 1], [0, 1]] }], a);
    assert.ok(f.stretch > 1 && f.stretch <= STRETCH[1] + 1e-9, `aspect ${a} stretch ${f.stretch}`);
    assert.equal(f.height, BODY_MAX_HEIGHT);   // 높이는 그대로 (고가 상한)
    assert.ok(f.length <= BODY_LENGTH + 1e-9 && f.length <= MIN_LENGTH + 1e-9);
    assert.ok(f.depth <= MAX_DEPTH + 1e-9);
  }
});

test('fitBody: NaN, empty and broken outlines never produce NaN sizes', () => {
  for (const [parts, aspect] of [[[], 1], [null, 1], [[{ polygon: [[NaN, 0], [1, 0], [0, 1]] }], 1], [[{ polygon: [[0, 0]] }], NaN], [undefined, 0], [[{ polygon: [[0, 0], [1, 0], [0.5, 0.0001]] }], 0.5]]) {
    const f = fitBody(parts, aspect);
    for (const v of [f.length, f.height, f.depth, f.stretch]) assert.ok(Number.isFinite(v) && v > 0, JSON.stringify({ parts, aspect, f }));
    assert.ok(f.stretch >= STRETCH[0] && f.stretch <= STRETCH[1]);
  }
});

test('a sparse drawing (low fill) is stretched more than a solid one of the same aspect', () => {
  const solid = fitBody([{ polygon: [[0, 0], [1, 0], [1, 1], [0, 1]] }], 1.5);
  const sparse = fitBody([{ polygon: [[0, 0], [1, 0], [0.5, 1]] }], 1.5);
  assert.ok(sparse.stretch > solid.stretch, `${sparse.stretch} > ${solid.stretch}`);
});

test('regression: car keeps its size, ball and pikachu grow noticeably', async () => {
  const m = {};
  for (const [k, make] of Object.entries(SHAPES)) { m[k] = await make(); assert.equal(m[k].fallback, false, k); }
  const ratio = (k) => m[k].size.length / (legacy(m[k].aspect) + 0.02);   // +둥근 모서리 대략
  assert.ok(Math.abs(fitBody(m.car.parts, m.car.aspect).stretch - 1) < 1e-9, 'car not stretched');
  assert.ok(ratio('car') > 0.97 && ratio('car') < 1.03, `car ${ratio('car')}`);
  for (const k of ['ball', 'pikachu']) {
    const f = fitBody(m[k].parts, m[k].aspect);
    assert.ok(f.stretch >= 1.3, `${k} stretch ${f.stretch}`);
    assert.ok(m[k].size.length > legacy(m[k].aspect) * 1.3, `${k} length ${m[k].size.length}`);
    assert.ok(m[k].size.width > m.car.size.width, `${k} is thicker than the car`);
    assert.ok(m[k].size.width < COLLIDER_WIDTH, `${k} within collider width`);
  }
  // 크기 순서는 그대로: 자동차가 여전히 가장 길다
  assert.ok(m.car.size.length > m.ball.size.length && m.car.size.length > m.pikachu.size.length);
});

test('padding around the object does not shrink it (normalised to the foreground box)', async () => {
  const tight = await draw(320, 320, inE(160, 160, 150, 150));
  const padded = await draw(1000, 900, inE(500, 450, 150, 150));
  assert.ok(Math.abs(tight.aspect - padded.aspect) < 0.05);
  assert.ok(Math.abs(tight.size.length - padded.size.length) < 0.06, `${tight.size.length} vs ${padded.size.length}`);
  assert.ok(Math.abs(tight.size.height - padded.size.height) < 0.06);
});

test('a small foreground on a big canvas becomes the same size as a large one', async () => {
  const small = await draw(800, 800, inE(400, 400, 60, 60));
  const large = await draw(800, 800, inE(400, 400, 360, 360));
  assert.ok(Math.abs(small.size.length - large.size.length) < 0.08, `${small.size.length} vs ${large.size.length}`);
});

test('a tall, thin image stays rideable: grown, floored, under the clearance', async () => {
  const model = await draw(200, 800, (x, y) => x > 70 && x < 130 && y > 60 && y < 740);
  assert.equal(model.fallback, false);
  assert.ok(model.size.length > legacy(model.aspect) * 1.3);
  const tpl = chassisFor(model), b = box(mountBody(model, tpl));
  assert.ok(b.min.y >= -1e-6 && b.max.y <= MAX_TOP + 1e-6, `y ${b.min.y}..${b.max.y}`);
});

for (const name of Object.keys(SHAPES)) {
  test(`${name}: wheels, seat and collider follow the grown body`, async () => {
    const model = await SHAPES[name]();
    const tpl = chassisFor(model), g = tpl.layout, b = box(mountBody(model, tpl));
    assert.ok(b.min.y >= -1e-6, 'body not below ground');
    assert.ok(b.max.y <= MAX_TOP + 1e-6, `top ${b.max.y}`);
    assert.ok(b.max.x - b.min.x <= COLLIDER_WIDTH, 'body within collider width');
    // 바퀴가 몸통 앞뒤 끝에서 크게 벗어나지 않음 (바퀴 반지름 이내)
    for (const [, z] of tpl.attachment.wheels) assert.ok(z >= b.min.z - g.wheelRadius && z <= b.max.z + g.wheelRadius, `${name} wheel z ${z} body ${b.min.z}..${b.max.z}`);
    // 충돌 길이와 몸통 길이 차이가 크지 않음
    const oldGap = Math.abs(tpl.size.length - legacy(model.aspect));
    const gap = Math.abs(tpl.size.length - (b.max.z - b.min.z));
    assert.ok(gap < 0.75 || gap < oldGap * 0.85, `${name} collider ${tpl.size.length} body ${b.max.z - b.min.z}`);
    // 좌석은 몸통 윗면 아래쪽 (몸통 안에 파묻힘)
    assert.ok(tpl.attachment.seat[1] <= b.max.y && tpl.attachment.seat[2] >= b.min.z && tpl.attachment.seat[2] <= b.max.z);
  });
}

test('saved documents keep their format and reload at the new size', async () => {
  const ball = await SHAPES.ball();
  const doc = toMeshDoc(ball);
  assert.deepEqual(Object.keys(doc).sort(), ['aspect', 'paint', 'parts', 'reason', 'source', 'version']);
  const again = fromMeshDoc(JSON.parse(JSON.stringify(doc)));
  assert.ok(Math.abs(again.size.length - ball.size.length) < 0.02);
  assert.ok(Math.abs(again.size.width - ball.size.width) < 0.02);
});

test('the default fallback silhouette is unchanged (already car-length)', () => {
  const m = fallbackModel('empty');
  assert.equal(fitBody(m.parts, m.aspect).stretch, 1);
});
