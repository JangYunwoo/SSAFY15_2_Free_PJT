import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';

// 깃발 글씨 · 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { buildGangwonPool, GANGWON_POOL, POOL_WATER_Y, inPoolWater } = await import('../src/game/gangwonPool.js');
const { buildGangwonSpa, GANGWON_SPAS } = await import('../src/game/gangwonSpa.js');
const { SWIM_PITCH, SWIM_DEPTH, SWIM_SPEED, swimStep, swimTransform, swimExit, waterAt, insidePolygon } = await import('../src/game/swim.js');
const { Avatar, defaultLook } = await import('../src/game/character.js');

const fakeWorld = () => ({ scene: new THREE.Scene(), interactables: [], colliders: [], glowSpots: [], landmarkPins: [], landmarkTicks: [], addCollider() {} });
const waters = () => {
  const pool = fakeWorld(), spa = fakeWorld();
  buildGangwonPool(pool, { bulbs: [], flames: [] }); buildGangwonSpa(spa, { bulbs: [], flames: [] });
  return [...pool.interactables, ...spa.interactables].filter((it) => it.kind === 'pool');
};
const src = (f) => readFileSync(new URL(`../src/game/${f}`, import.meta.url), 'utf8');

test('수영장 · 온탕 물 영역: 물속 자리는 모두 헤엄칠 수 있는 곳 · 물 밖 · 테두리 가까이는 아님 · 수면 높이', () => {
  const list = waters();
  assert.equal(list.length, 4 + GANGWON_SPAS.length);
  for (const { water } of list) {
    assert.equal(typeof water.inside, 'function');
    assert.ok(water.surfaceY > water.seatH, '수면이 엉덩이보다 위');
    for (const [x, z] of water.seats) assert.ok(water.inside(x, z), '물속 자리에서 헤엄 시작');
    assert.equal(waterAt(list, ...water.seats[0]), water);
  }
  const { x, z, water: W } = GANGWON_POOL;
  assert.equal(list[0].water.surfaceY, POOL_WATER_Y);
  assert.ok(!list[0].water.inside(x - W.dz, z + W.hw - 0.1), '긴 변 끝 테두리 바로 안쪽은 못 감 (몸이 테두리를 뚫음)');
  assert.ok(!list[0].water.inside(x + 10, z), '데크는 물 밖');
  assert.ok(inPoolWater(x - W.dz, z + W.hw - 0.1), '물 자체는 거기까지');
  const spa = list.at(-1).water, S = GANGWON_SPAS.at(-1);
  assert.ok(spa.inside(S.x, S.z) && !spa.inside(S.x + 3, S.z) && !spa.inside(S.x, S.z + 1.6), '온탕은 강낭콩 안만');
  assert.ok(insidePolygon([[0, 0], [1, 0], [1, 1], [0, 1]], 0.5, 0.5) && !insidePolygon([[0, 0], [1, 0], [1, 1], [0, 1]], 1.5, 0.5));
});

test('헤엄: 아무리 저어도 물 밖으로 안 나감 · 가장자리에서는 막힌 축만 멈추고 미끄러짐 · 걷기보다 느림', () => {
  for (const { water } of waters()) {
    let [x, z] = water.seats[0];
    for (let i = 0; i < 3000; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453;
      [x, z] = swimStep(water.inside, x, z, Math.cos(a) * 0.12, Math.sin(a) * 0.12);
      assert.ok(water.inside(x, z));
    }
  }
  const inside = (x, z) => Math.abs(x) < 1 && Math.abs(z) < 1;
  assert.deepEqual(swimStep(inside, 0.95, 0, 0.1, 0.1), [0.95, 0.1], '벽 쪽은 막히고 옆으로는 감');
  assert.ok(SWIM_SPEED > 0 && SWIM_SPEED < 1);
});

test('헤엄 자세 놓기: 무게 0 이면 담가 앉은 자리 그대로 · 1 이면 앞으로 엎드려 몸 가운데가 자리 위 · 수면 바로 아래', () => {
  const seat = { x: 5, z: -3, yaw: 0.7, surfaceY: 0.2, seatY: -0.4 }, H = 3, s = 0.8;
  assert.deepEqual(swimTransform(seat, H, s, 0), { x: 5, y: -0.4, z: -3, pitch: 0 });
  const t = swimTransform(seat, H, s, 1), half = (H * s) / 2;
  assert.equal(t.pitch, SWIM_PITCH);
  assert.ok(SWIM_PITCH > 1 && SWIM_PITCH < Math.PI / 2, '거의 엎드리되 얼굴은 물 위');
  // 발끝(root) 에서 몸 가운데 = 앞으로 half·sin · 위로 half·cos
  const cx = t.x + Math.sin(seat.yaw) * half * Math.sin(t.pitch), cz = t.z + Math.cos(seat.yaw) * half * Math.sin(t.pitch), cy = t.y + half * Math.cos(t.pitch);
  assert.ok(Math.abs(cx - 5) < 1e-9 && Math.abs(cz + 3) < 1e-9, '몸 가운데가 헤엄치는 자리');
  assert.ok(Math.abs(cy - (seat.surfaceY - SWIM_DEPTH * s)) < 1e-9, '몸 가운데가 수면 바로 아래');
});

test('물에서 나오기: 헤엄쳐 온 자리에서 가장 가까운 물 밖 (들어온 물가로 되돌아가지 않음)', () => {
  const { x, z, water: W } = GANGWON_POOL, cx = x - W.dz;
  const free = (px, pz) => !inPoolWater(px, pz, -0.5); // 물 + 테두리 밖이면 섬
  const near = [cx, z + W.hw - 1]; // 남쪽 끝 가까이
  const [ox, oz] = swimExit(...near, free);
  assert.ok(free(ox, oz));
  assert.ok(Math.hypot(ox - near[0], oz - near[1]) < 2.5, '가까운 남쪽 테두리 밖');
  assert.equal(swimExit(0, 0, () => false, 2), null);
});

test('아바타 헤엄 자세: 팔은 자유형으로 번갈아 돌고 · 다리는 펴서 물장구 · 끄면 사라짐', () => {
  const av = new Avatar({ ...defaultLook(), gender: 'f', hairStyle: 'bob' }), J = av.joints;
  let w = 0;
  const seen = new Set();
  for (let i = 0; i < 90; i++) {
    av.animate(1 / 30, i / 30, {});
    w = av.swimPose(1 / 30, i / 30, true);
    seen.add(Math.round(J.armL.rotation.x));
    if (i > 60) {
      const d = Math.abs(Math.atan2(Math.sin(J.armL.rotation.x - J.armR.rotation.x), Math.cos(J.armL.rotation.x - J.armR.rotation.x)));
      assert.ok(d > 2.5, '두 팔은 반 바퀴 엇갈림');
      assert.ok(Math.abs(J.legL.rotation.x) < 0.5 && Math.abs(J.legR.rotation.x) < 0.5, '다리는 앉을 때처럼 굽히지 않음');
    }
  }
  assert.ok(w > 0.99);
  assert.ok(seen.size >= 5, '팔이 한 바퀴 돎');
  const blob = av.root.children.find((c) => c.userData.blobShadow);
  assert.ok(blob && !blob.visible, '발밑 동그란 그림자는 엎드리면 세로로 서니 숨김');
  for (let i = 0; i < 120; i++) w = av.swimPose(1 / 30, 3 + i / 30, false);
  assert.equal(w, 0);
  assert.ok(blob.visible, '물에서 나오면 그림자 다시');
  const cat = new Avatar({ ...defaultLook(), type: 'cat' });
  cat.animate(1 / 30, 0, {}); assert.ok(cat.swimPose(1 / 30, 0, true) > 0, '동물 캐릭터도 (팔꿈치 없이)');
});

test('엔진 · 다른 주민: 물 안에서 WASD 는 일어나지 않고 헤엄 · E 로 나옴 · 다른 화면엔 물 안 walk 를 헤엄으로', () => {
  const engine = src('engine.js'), others = src('others.js');
  assert.match(engine, /if \(seated\?\.swim && mv\.lengthSq\(\) && !autoStep\) \{[^\n]*\n[^\n]*SWIM_SPEED[^\n]*\n\s*\[seated\.x, seated\.z\] = swimStep\(seated\.swim\.inside/);
  assert.match(engine, /\} else if \(seated\) \{ if \(mv\.lengthSq\(\) && !autoStep\) standUp\(\); else mv\.set\(0, 0, 0\); \}/, '벤치는 그대로 걸으면 일어남');
  assert.match(engine, /swim: it\.inside \? \{ inside: it\.inside, surfaceY: it\.surfaceY \} : null/);
  assert.match(engine, /seated \? \(swimming \? 'walk' : 'bench'\)/);
  assert.match(engine, /avatar\.seatPose\(dt, \(!!seated && !seated\.lie && !swimming\) \|\| inCar\)/);
  assert.match(engine, /applySwim\(player, swimTransform\(/);
  assert.match(engine, /swimExit\(seated\.x, seated\.z, roomy\)/);
  assert.match(engine, /label: seated\.water \? '물에서 나오기' : '일어나기'/);
  assert.match(others, /waterAt\(this\.poolList\(\), s\.x, s\.z\)/);
  assert.match(others, /applySwim\(root, swimTransform\(/);
});

test('머리 숨기기 기준(머리 가운데)은 엎드려도 머리를 따라감: 헤엄 자세에서 머리 속이면 숨김 · 서 있을 때 눈자리와 같음', async () => {
  const { FP_FWD, fpEye } = await import('../src/game/firstPerson.js');
  const { sizeOf } = await import('../src/game/driverSeat.js');
  const { applySwim } = await import('../src/game/swim.js');
  const S = 0.8, av = new Avatar({ ...defaultLook(), gender: 'm', hairStyle: 'short' }), root = av.root;
  root.scale.setScalar(S);
  for (let i = 0; i < 60; i++) { av.animate(1 / 30, i / 30, { yaw: 0.6 }); av.swimPose(1 / 30, i / 30, true); }
  root.rotation.y = 0.6;
  applySwim(root, swimTransform({ x: 3, z: 4, yaw: 0.6, surfaceY: 0.2, seatY: -0.4 }, sizeOf(av).top, S, 1));
  root.updateMatrixWorld(true);
  const stand = fpEye(root.position, 0.6 + Math.PI, 0, S);
  av.hideHeadNear(new THREE.Vector3(stand.x, stand.y, stand.z), true);
  assert.equal(av.joints.head.visible, true, '고치기 전 눈자리: 머리가 멀어 안 숨겨짐 (눈앞에 보임)');
  const eye = av.headCenter(new THREE.Vector3(), FP_FWD);
  av.hideHeadNear(eye, true);
  assert.equal(av.joints.head.visible, false, '머리 속 눈자리: 숨김');
  assert.ok(eye.y > 0.2 + 0.1, '눈은 물 위 (고개를 든 머리를 따라)');
  // 서 있을 때는 머리 가운데 + 얼굴 쪽 = 원래 1인칭 눈자리와 거의 같음
  const me = new Avatar({ ...defaultLook(), gender: 'm', hairStyle: 'short' }); me.root.scale.setScalar(S); me.root.updateMatrixWorld(true);
  const e0 = fpEye(me.root.position, Math.PI, 0, S), c0 = me.headCenter(new THREE.Vector3(), FP_FWD);
  assert.ok(c0.distanceTo(new THREE.Vector3(e0.x, e0.y, e0.z)) < 0.12, `서 있을 때 눈자리와 비슷 (${c0.distanceTo(new THREE.Vector3(e0.x, e0.y, e0.z)).toFixed(3)})`);
});

test('1인칭으로 물에 들어가 있으면 내 몸 전체를 숨김 · 몸은 헤엄치는 쪽 그대로 (앞을 보며 S 로 뒤로) · 눈은 헤엄치는 자리 가운데 물 위', async () => {
  const { SWIM_EYE } = await import('../src/game/swim.js');
  const engine = src('engine.js');
  assert.match(engine, /avatar\.hideHeadNear\(camera\.position, cam\.fpT >= 0\.5\);[^\n]*\n\s*if \(seated\?\.swim && cam\.fpT >= 0\.5\) player\.visible = false;/);
  assert.match(engine, /seated\.yaw = Math\.atan2\(mv\.x, mv\.z\); swimming = true;/, '몸은 헤엄치는 쪽 (보는 쪽에 묶지 않음)');
  assert.doesNotMatch(engine, /seated\.yaw = fpOn\(\)/);
  assert.match(engine, /if \(sw > 0\.001 && seated\?\.swim\) \{[^\n]*\n\s*const p = _fpSwim\.set\(seated\.x, seated\.swim\.surfaceY \+ SWIM_EYE \* PERSON, seated\.z\)/, '몸이 돌아도 눈이 튀지 않게 자리 가운데');
  assert.ok(SWIM_EYE > 0.1 && SWIM_EYE < 0.6, '눈은 물 위 조금');
  // 몸은 매 프레임 다시 켜짐 (물에서 나오면 바로 보임): 다시 켜기(이동 · 높이 계산) 다음에 숨김
  const show = engine.indexOf('      player.visible = true;\n    }\n    const dressing'.replace(/\n/g, engine.includes('\r\n') ? '\r\n' : '\n'));
  assert.ok(show > 0 && show < engine.indexOf('if (seated?.swim && cam.fpT >= 0.5) player.visible = false;'));
});
