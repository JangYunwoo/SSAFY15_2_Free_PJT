import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, LANDMARKS, T } from '../src/game/seoulMap.js';
import { CITY_HALL, hallToSite } from '../src/game/cityHall.js';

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

test('건물은 부지 서쪽에 남북으로 길게 서서 동쪽 광화문광장을 보고 현관 · 게시판 · 깃대 · 가로등 · 벤치가 부지 안', () => {
  const c = site('cityhall'), P = CITY_HALL, inSite = ([x, z], r = 0) => Math.abs(x) + r <= c.hw && Math.abs(z) + r <= c.hd;
  const B = P.body, corners = [[B.x0, B.z0], [B.x1, B.z1]].map(([x, z]) => hallToSite(x, z));
  const [x0, x1] = [Math.min(corners[0][0], corners[1][0]), Math.max(corners[0][0], corners[1][0])], [z0, z1] = [Math.min(corners[0][1], corners[1][1]), Math.max(corners[0][1], corners[1][1])];
  assert.ok(x0 >= -c.hw && x1 < 0, `건물은 부지 서쪽 절반 (x ${x0} ~ ${x1})`);
  assert.ok(z1 - z0 > x1 - x0, '남북으로 김');
  assert.equal(Math.sin(P.turn), 1, '정면(건물 기준 +z)이 동쪽(+x, 광장)');
  const porch = hallToSite(0, P.porch.z1), door = hallToSite(0, B.z1);
  assert.ok(porch[0] > door[0] && Math.abs(porch[1]) < 1e-9, '현관은 동쪽으로 튀어나옴 · 부지 남북 가운데');
  assert.ok(c.door[0] > porch[0] && c.door[0] - porch[0] < 1.2 && c.door[1] === 0, '출입구(지도 핀 · 살펴보기)는 현관 계단 바로 앞');
  for (const p of [hallToSite(...P.board), hallToSite(...P.flag)]) assert.ok(inSite(p, 0.3), `${p}`);
  for (const p of P.lamps) assert.ok(inSite(p, 0.3) && p[0] > x1, `가로등 ${p} 은 건물 앞(동쪽) 마당`);
  for (const x of P.benches.x) for (const s of [-1, 1]) assert.ok(inSite([x, s * P.benches.z], 0.9) && x > porch[0], '벤치는 현관 앞 길 양옆');
  for (const [, z] of P.lamps) for (const wx of P.windows) assert.ok(Math.abs(z - hallToSite(wx, 0)[1]) > 0.5, '가로등이 창 앞을 가리지 않음');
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
