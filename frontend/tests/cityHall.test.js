import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, LANDMARKS, T } from '../src/game/seoulMap.js';
import { CITY_HALL, hallToSite, GARDEN_SPOTS, FUND_DESK } from '../src/game/cityHall.js';
import { plazaLayout, yulgokEdgeZ } from '../src/game/gwanghwamunPlaza.js';

const site = (id) => LANDMARKS.find((l) => l.id === id);
const hexHsl = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2;
  const hue = d ? (M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0;
  return [hue, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
};

test('서울시청 부지는 광화문광장 바로 서쪽 (사이 잔디 띠 없이 붙음) · 북쪽 · 남쪽 끝이 광장과 같음', () => {
  const c = site('cityhall'), g = site('gwanghwamun');
  assert.equal(c.z - c.hd, g.z - g.hd, '북쪽 끝');
  assert.equal(c.z + c.hd, g.z + g.hd, '남쪽 끝');
  assert.equal(g.x - g.hw - (c.x + c.hw), 0, '동쪽 끝 = 광장 부지 서쪽 끝 (벽돌이 이어짐)');
  assert.deepEqual([c.x - c.hw, c.x + c.hw, c.z - c.hd, c.z + c.hd], [-17, -6, -19, -2]);
  assert.equal(c.scale, 1, '모델은 칸 단위 그대로');
});

test('부지 칸은 모두 잔디 (도로 · 물 · 2호선 없음) · 서쪽 큰길은 부지 밖', () => {
  const m = new SeoulMap(), c = site('cityhall');
  for (let z = c.z - c.hd; z < c.z + c.hd; z++) for (let x = c.x - c.hw; x < c.x + c.hw; x++) {
    assert.equal(m.tileAt(x + 0.5, z + 0.5), T.GRASS, `${x},${z}`);
  }
  for (const s of m.transport.railSamples) assert.ok(!(Math.abs(s.x - c.x) < c.hw + 0.5 && Math.abs(s.z - c.z) < c.hd + 0.5), `철길 ${s.x},${s.z}`);
  // 가로수 줄이 설 큰길: 부지 서쪽에 차도가 남북으로 지나감
  for (const z of [-18, -10, -3]) {
    let x = c.x - c.hw; while (x > c.x - c.hw - 8 && m.tileAt(x - 0.5, z) !== T.ROAD) x -= 0.5;
    assert.ok(x > c.x - c.hw - 8, `z ${z}: 서쪽 큰길`);
  }
});

test('건물은 부지 서쪽에 남북으로 길게 서서 동쪽 광화문광장을 보고 · 현관 · 시계탑이 광장 분수와 남북 가운데가 같음 · 꽃밭 · 게시판 · 깃대는 부지 안', () => {
  const c = site('cityhall'), g = site('gwanghwamun'), P = CITY_HALL, inSite = ([x, z], r = 0) => Math.abs(x) + r <= c.hw && Math.abs(z) + r <= c.hd;
  const B = P.body, corners = [[B.x0, B.z0], [B.x1, B.z1]].map(([x, z]) => hallToSite(x, z));
  const [x0, x1] = [Math.min(corners[0][0], corners[1][0]), Math.max(corners[0][0], corners[1][0])], [z0, z1] = [Math.min(corners[0][1], corners[1][1]), Math.max(corners[0][1], corners[1][1])];
  assert.ok(x0 >= -c.hw && x1 < 0 && z0 >= -c.hd && z1 <= c.hd, `건물은 부지 서쪽 절반 (x ${x0} ~ ${x1} · z ${z0} ~ ${z1})`);
  assert.ok(z1 - z0 > x1 - x0, '남북으로 김');
  assert.equal(Math.sin(P.turn), 1, '정면(건물 기준 +z)이 동쪽(+x, 광장)');
  const fountainZ = g.z + plazaLayout(g.hd).fountain[1];
  const porch = hallToSite(0, P.porch.z1), door = hallToSite(0, B.z1), tower = hallToSite(0, P.tower.z);
  assert.ok(porch[0] > door[0], '현관은 동쪽으로 튀어나옴');
  for (const p of [porch, tower]) assert.ok(Math.abs(c.z + p[1] - fountainZ) < 1e-9, `현관 · 시계탑 z ${c.z + p[1]} = 광장 분수 z ${fountainZ}`);
  assert.ok(c.door[0] > porch[0] && c.door[0] - porch[0] < 1.2 && Math.abs(c.door[1] - P.oz) < 1e-9, '출입구(지도 핀 · 살펴보기)는 현관 계단 바로 앞');
  for (const p of [hallToSite(...P.board), hallToSite(...P.flag)]) assert.ok(inSite(p, 0.3), `${p}`);
  assert.equal(GARDEN_SPOTS.length, 2);
  for (const p of GARDEN_SPOTS) {
    assert.ok(inSite(p, P.gardens.r) && p[0] - P.gardens.r > porch[0], `꽃밭 ${p} 은 현관 앞(동쪽) 마당 · 부지 안`);
    for (const q of [hallToSite(...P.board), hallToSite(...P.flag)]) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > P.gardens.r + 0.4, '게시판 · 깃대와 안 겹침');
  }
  assert.ok(Math.abs(GARDEN_SPOTS[0][1] + GARDEN_SPOTS[1][1] - 2 * P.oz) < 1e-9, '꽃밭 둘은 건물 가운데 기준 대칭');
  const src = readFileSync(new URL('../src/game/cityHall.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /benchSpot|kind: 'hall'/, '벤치 · 깃발 가로등 없음');
});

test('바닥 벽돌은 광화문광장과 같은 텍스처 · 예전보다 채도를 낮춘 붉은 갈색', () => {
  const tex = readFileSync(new URL('../src/game/textures.js', import.meta.url), 'utf8');
  const hall = readFileSync(new URL('../src/game/cityHall.js', import.meta.url), 'utf8');
  assert.match(hall, /brickFloor\(add, -hw, hw, -hd, hd\)/, '부지 전체 벽돌 · 광장과 같은 brickFloor');
  const base = tex.match(/BRICK_PAVE = Object\.freeze\(\{ base: '(#[0-9a-f]{6})'/)[1];
  const [h, s] = hexHsl(base), [h0, s0] = hexHsl('#c97a58');
  assert.ok(s < s0 && s > s0 * 0.7, `채도 조금만 낮춤 (${s0.toFixed(2)} → ${s.toFixed(2)})`);
  assert.ok(h >= h0 && h < 30, `붉은 갈색 (색상 ${h.toFixed(1)}°)`);
});

test('시청 · 광화문광장 · 청계광장 북쪽 끝과 율곡로 연석 사이 잔디 띠를 바닥으로 채움 · 광장과 청계광장 사이 틈도 청계광장 돌로', () => {
  const sites = ['cityhall', 'gwanghwamun', 'cheonggye'].map(site);
  // 율곡로 연석(yulgokEdgeZ)은 세 부지 북쪽 끝(z −19) 바로 위 1칸 안 → 띠가 차도를 덮지 않고 잔디만 덮음
  for (const l of sites) for (let x = l.x - l.hw; x <= l.x + l.hw; x += 0.5) {
    const e = yulgokEdgeZ(x);
    assert.ok(e < l.z - l.hd && e > l.z - l.hd - 1, `x ${x}: 연석 z ${e}`);
  }
  const g = site('gwanghwamun'), c = site('cheonggye');
  assert.equal(c.x - c.hw - (g.x + g.hw), 1, '광화문광장과 청계광장 사이 틈은 한 칸 (청계광장 바닥 X0 = −5 가 메움)');
  const src = readFileSync(new URL('../src/game/landmarks.js', import.meta.url), 'utf8');
  assert.match(src, /X0 = -5, X1 = 4/);
  assert.match(src, /northStripGeo\(X0, X1, roadZ, -hd\)/, '청계광장 북쪽 띠');
  const hall = readFileSync(new URL('../src/game/cityHall.js', import.meta.url), 'utf8');
  assert.match(hall, /brickNorthStrip\(add, -hw, hw, roadZ, -hd\)/, '시청 북쪽 벽돌 띠');
});

test('광화문광장 북쪽 나무 줄 마당도 율곡로 연석까지 벽돌 · 나무마다 정사각형 잔디 구덩이 + 펜스', () => {
  const src = readFileSync(new URL('../src/game/gwanghwamunPlaza.js', import.meta.url), 'utf8');
  assert.match(src, /brickFloor\(add, -hw, hw, N, yard\.z0, -yard\.hx, yard\.z1\)/, '북쪽 담장 밖 전체 벽돌 (마당과 줄눈 맞춤)');
  assert.match(src, /brickNorthStrip\(add, -hw, hw, \(x\) => yulgokEdgeZ/, '율곡로 연석까지');
  assert.match(src, /treePit\(M, x, z, P\.pit\)/, '나무 구덩이');
  const P = plazaLayout(site('gwanghwamun').hd);
  for (const [x, z] of P.trees) assert.ok(z - P.pit / 2 > -site('gwanghwamun').hd - 0.4 && z + P.pit / 2 < P.northWall.z0, `나무 ${x} 구덩이는 연석 · 북쪽 담장 사이`);
});

test('민원실 창구 (정착 지원금 받기): 현관 계단 바로 앞 · 부지 안 · 기둥 · 꽃밭과 겹치지 않음 · engine 이 E 키로 받음', () => {
  const c = site('cityhall'), P = CITY_HALL, [x, z] = hallToSite(FUND_DESK.bx, FUND_DESK.bz);
  assert.ok(Math.abs(x) + FUND_DESK.r <= c.hw && Math.abs(z) <= c.hd, '부지 안');
  const [, porchFront] = [0, P.porch.z1], [frontX] = hallToSite(0, porchFront);
  assert.ok(x > frontX && x - frontX < 1.2, '현관 계단 바로 앞 (광장 쪽)');
  assert.ok(Math.abs(z - P.oz) < 0.01, '현관 가운데 줄');
  for (const sx of [-1, 1]) { const [cx, cz] = hallToSite(sx * P.porch.colX, P.porch.colZ); assert.ok(Math.hypot(x - cx, z - cz) > 0.5, '기둥과 떨어짐'); }
  for (const [gx, gz] of GARDEN_SPOTS) assert.ok(Math.hypot(x - gx, z - gz) > P.gardens.r + 0.5, '꽃밭 밖');
  const src = readFileSync(new URL('../src/game/cityHall.js', import.meta.url), 'utf8'), eng = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(src, /kind: 'cityhallFund'/);
  assert.match(eng, /nearest\.kind === 'cityhallFund'/);
});
