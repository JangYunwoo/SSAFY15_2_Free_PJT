import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

// 간판 글씨 · 얼굴 그림은 캔버스로 그림 → node 에서는 아무 일도 안 하는 2D 캔버스로 대신
const ctx2d = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 10 }) : k === 'getImageData' ? () => ({ data: new Uint8ClampedArray(4) }) : () => ctx2d), set: () => true });
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {} }) };

const { ITAEWON_FESTIVAL_PLAN: P } = await import('../src/game/itaewonFestivalPlan.js');
const { buildItaewonFestival } = await import('../src/game/itaewonFestival.js');
const { Merger } = await import('../src/game/city.js');
const { LANDMARKS } = await import('../src/game/seoulMap.js');

const SITE = LANDMARKS.find((l) => l.id === 'itaewon');
const rect = (r) => ({ x0: Math.min(r.x0, r.x1), x1: Math.max(r.x0, r.x1), z0: Math.min(r.z0, r.z1), z1: Math.max(r.z0, r.z1) });
const overlap = (a, b, eps = 0) => a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.z0 < b.z1 - eps && b.z0 < a.z1 - eps;

// 빌더를 가짜 세계에서 돌려 조각(도형 하나하나의 경계 상자) · 충돌체 · 상호작용을 모음
function build({ extra } = {}) {
  const pieces = [], cols = [], g = new THREE.Group();
  const M = new Merger(), add = M.add.bind(M);
  M.add = (geom, color, matrix) => {
    geom.boundingBox || geom.computeBoundingBox();
    pieces.push({ box: geom.boundingBox.clone().applyMatrix4(matrix), color, kind: 'merged' });
    return add(geom, color, matrix);
  };
  const world = { interactables: [], landmarkTicks: [], glowSpots: [], villagers: [], scene: new THREE.Scene(), addCollider: (c) => cols.push(c), groundY: () => 0 };
  const l = { ...SITE, x: 0, z: 0 }; // 부지 가운데를 원점에 (모델 좌표 = 세계 좌표)
  const ctx = {
    l, g, M, world, s: 1,
    col: (x0, x1, z0, z1) => cols.push({ type: 'r', ...rect({ x0, x1, z0, z1 }) }),
    colC: (x, z, r) => cols.push({ type: 'c', x, z, r }),
    sign: () => {}, marker: () => {},
    mini: (game, label, x, z, rx, rz, r) => world.interactables.push({ x, z, r, label, kind: 'minigame', game, ret: [rx, rz] }),
    add: (o) => { g.add(o); return o; },
  };
  buildItaewonFestival(ctx);
  extra?.(M);
  g.updateMatrixWorld(true);
  for (const o of g.children) if (!o.isInstancedMesh) pieces.push({ box: new THREE.Box3().setFromObject(o), kind: o.material?.map ? 'board' : 'light' });
  return { pieces, cols, world, g };
}

// 떠 있음 · 파묻힘 검사 (경동시장 진열품 검사와 같은 뜻): 서로 닿은 조각을 한 덩어리로 묶어
//  - 덩어리마다 적어도 한 조각은 바닥(판석 위)에 닿아야 함 → 아니면 떠 있음
//  - 바닥 밑으로 2 cm 넘게 들어간 조각 · 통째로 땅 밑인 조각 → 파묻힘
const FLOOR = 0.035, TOUCH = 0.012;
function floatCheck(pieces) {
  const n = pieces.length, parent = pieces.map((_, i) => i), find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const grown = pieces.map((p) => p.box.clone().expandByScalar(TOUCH));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (grown[i].intersectsBox(pieces[j].box)) parent[find(i)] = find(j);
  const grounded = new Set(pieces.map((p, i) => (p.box.min.y <= FLOOR ? find(i) : -1)));
  const float = [], buried = [];
  pieces.forEach((p, i) => {
    if (!grounded.has(find(i))) float.push(i);
    if (p.box.max.y <= 0.001 || p.box.min.y < -0.02) buried.push(i);
  });
  const at = (i) => { const c = pieces[i].box.getCenter(new THREE.Vector3()); return `${pieces[i].color ?? pieces[i].kind}@${c.x.toFixed(2)},${c.y.toFixed(2)},${c.z.toFixed(2)}`; };
  return { float: float.map(at), buried: buried.map(at) };
}

test('이태원 축제 마당은 15×8칸 · 배율 1 · 남쪽 면 가운데 입구 (예전 자리 북동쪽)', () => {
  const sites = readFileSync(new URL('../src/data/landmarkSites.js', import.meta.url), 'utf8');
  assert.match(sites, /itaewon: \{[^\n]+scale: 1\.0, size: \[7\.5, 4\], door: \[0, 2\]/);
  assert.deepEqual([SITE.x, SITE.z, SITE.hw, SITE.hd, SITE.scale], [22.5, 23, 7.5, 4, 1]);
  assert.deepEqual(SITE.door, [0, 4.3], '출입구는 남쪽 면 바로 밖');
  assert.deepEqual(P.half, [SITE.hw, SITE.hd]);
  assert.ok(Math.abs(P.arch.z - P.half[1]) < 0.3 && P.path.z1 === P.half[1], '입구 아치 · 통로가 남쪽 경계');
});

test('무대 · 관객 공간 · 입구 통로가 일직선이고 비어 있음 (부스 · 테이블 · 화단 · 충돌체가 안 들어옴)', () => {
  const { cols } = build();
  const stage = rect(P.stage), aud = rect(P.audience), path = rect(P.path);
  assert.ok(stage.z1 <= aud.z0 + 0.25 && aud.z1 <= path.z0 + 0.01, '무대 → 관객 → 통로 (북 → 남)');
  assert.ok(Math.abs((stage.x0 + stage.x1) / 2) < 1e-9 && Math.abs((path.x0 + path.x1) / 2) < 1e-9, '가운데 줄');
  const crowd = new Set(P.crowd.map(([x, z]) => `${x},${z}`));
  for (const c of cols) {
    const r = c.type === 'r' ? c : { x0: c.x - c.r, x1: c.x + c.r, z0: c.z - c.r, z1: c.z + c.r };
    if (c.type === 'c' && crowd.has(`${c.x},${c.z}`)) continue; // 관객 NPC 는 관객 공간에 섬
    if (rect(r).z1 <= stage.z1 + 1e-6) continue; // 무대 · 무대 위 소품
    assert.ok(!overlap(rect(r), aud, 0.01) && !overlap(rect(r), path, 0.01), `관객 공간 · 통로에 충돌체 ${JSON.stringify(r)}`);
  }
});

test('먹거리: 서쪽 줄 케밥 · 타코 트럭 · 쌀국수, 동쪽 줄 츄러스 · 커리 · 버블티 — 줄 맞춤 · 겹침 없음 · 부지 안 · 안쪽을 봄', () => {
  const byZ = (side) => [...P.booths.filter((b) => Math.sign(b.x) === side).map((b) => [b.z, b.id]), ...(side < 0 ? [[P.taco.z, 'taco']] : [])].sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  assert.deepEqual(byZ(-1), ['kebab', 'taco', 'pho']);
  assert.deepEqual(byZ(1), ['churros', 'curry', 'bubbletea']);
  assert.ok(P.booths.every((b) => Math.abs(Math.abs(b.x) - Math.abs(P.taco.x)) < 1e-9), '양쪽 줄 x 가 같음');
  const [W, D] = P.boothSize;
  const spans = [...P.booths.map((b) => ({ id: b.id, x: b.x, z0: b.z - W / 2, z1: b.z + W / 2, d: D })), { id: 'taco', x: P.taco.x, z0: P.taco.z - P.taco.len / 2, z1: P.taco.z + P.taco.len / 2, d: P.taco.wid }];
  for (const a of spans) {
    assert.ok(Math.abs(a.x) + a.d / 2 <= P.half[0] && a.z0 >= -P.half[1] && a.z1 <= P.half[1], `${a.id} 부지 안`);
    for (const b of spans) if (a !== b && Math.sign(a.x) === Math.sign(b.x)) assert.ok(a.z1 <= b.z0 + 1e-9 || b.z1 <= a.z0 + 1e-9, `${a.id} · ${b.id} 겹침`);
  }
  for (const b of [...P.booths, P.taco]) assert.ok(Math.sin(b.rot) * -b.x > 0, `${b.id ?? 'taco'} 앞이 광장 쪽`);
  assert.equal(new Set(P.booths.map((b) => b.id)).size, 5);
});

test('떠 있거나 파묻힌 소품이 없음 (무대 · 부스 · 트럭 · 아치 · 열기구 · 깃발 줄 · 간판 · 밤 조명)', () => {
  const { pieces } = build();
  assert.ok(pieces.length > 1000, `조각 ${pieces.length}`);
  const { float, buried } = floatCheck(pieces);
  assert.deepEqual(float.slice(0, 12), [], `떠 있음 ${float.length}`);
  assert.deepEqual(buried.slice(0, 12), [], `파묻힘 ${buried.length}`);
});

test('검사는 일부러 만든 문제를 찾아냄 (공중에 뜬 공 · 땅에 박힌 상자)', () => {
  const floating = build({ extra: (M) => M.ball?.(0.1, '#ff0000', 0, 3.2, 2.0) ?? M.sphere(0.1, '#ff0000', 0, 3.2, 2.0) });
  assert.ok(floatCheck(floating.pieces).float.some((s) => s.startsWith('#ff0000')), '뜬 공');
  const sunk = build({ extra: (M) => M.box(0.3, 0.3, 0.3, '#00ff00', 0, -0.1, 2.0) });
  assert.ok(floatCheck(sunk.pieces).buried.some((s) => s.startsWith('#00ff00')), '박힌 상자');
});

test('다람쥐 삼바는 무대 위 러그 가운데에서 춤추고 주인 라온은 무대 앞 땅에 · 의자 넷은 앉기', () => {
  const { world } = build();
  const parade = world.interactables.find((i) => i.game === 'parade');
  assert.equal(parade.hostAt, undefined, '주인 라온은 정해 둔 무대 자리 없이 입구 옆 땅 위에 섬');
  const { x, z, y } = parade.stageDancer.base;
  assert.deepEqual([x, z], [P.rugs[0].x, P.rugs[0].z], '러그 한가운데');
  assert.ok(y > P.stage.h && y < P.stage.h + 0.05, '무대 위 높이');
  assert.equal(parade.stageDancer.av.look.type, 'squirrel', '예전 다람쥐 모습');
  assert.ok(parade.z > P.stage.z1 && parade.z - parade.r < P.stage.z1 && Math.hypot(parade.x - x, parade.z - z) < 2.2, '무대 앞에서 닿음');
  const aud = rect(P.audience);
  assert.ok(parade.ret[0] > aud.x0 && parade.ret[0] < aud.x1 && parade.ret[1] > aud.z0 && parade.ret[1] < aud.z1, '돌아오는 자리는 관객 공간');
  const seats = world.interactables.filter((i) => i.kind === 'bench');
  assert.equal(seats.length, P.tables.length * 2);
  assert.ok(seats.every((s) => s.label === '의자에 앉기' && s.table && s.seats.length === 1));
});

test('색종이는 인스턴싱 한 메시에 개수 제한 · 밤 조명 · 축제 전용 소품 (사원 · 장터 소품 없음)', () => {
  const { g, world } = build();
  const inst = g.children.filter((o) => o.isInstancedMesh);
  assert.equal(inst.length, 1);
  assert.equal(inst[0].count, P.confetti.count);
  assert.ok(P.confetti.count <= 150 && P.confetti.burst * P.cannons.length <= P.confetti.count);
  const lights = g.children.filter((o) => o.material?.isMeshBasicMaterial && o.material.vertexColors && !o.isInstancedMesh);
  assert.equal(lights.length, 1, '밤 조명은 한 메시');
  const before = lights[0].material.color.r; world.landmarkTicks[0](0.016, 0, { x: 0, z: 0 });
  assert.ok(lights[0].material.color.r >= 0.8 && lights[0].material.color.r <= 1.15 && Number.isFinite(before), '노을에 따라 밝기');
  assert.equal(world.landmarkTicks.length, 1);
  const src = readFileSync(new URL('../src/game/itaewonFestival.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /gyeongdong|stripeTexture|plankTexture|bulbMat/, '농부의마켓 소품을 다시 쓰지 않음');
  assert.doesNotMatch(readFileSync(new URL('../src/game/landmarkDetails.js', import.meta.url), 'utf8'), /itaewonStreet|서울중앙성원/, '사원 · 옛 푸드트럭 모델 지움');
});
