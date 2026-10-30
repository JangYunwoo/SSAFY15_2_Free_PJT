import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, LANDMARKS, T } from '../src/game/seoulMap.js';
import { CITY_HALL } from '../src/game/cityHall.js';

const site = (id) => LANDMARKS.find((l) => l.id === id);
const hexHsl = (h) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), M = Math.max(r, g, b), m = Math.min(r, g, b), d = M - m, l = (M + m) / 2;
  const hue = d ? (M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 : 0;
  return [hue, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
};

test('서울시청 부지는 광화문광장 바로 서쪽 (1칸 띄움) · 북쪽 · 남쪽 끝이 광장과 같음', () => {
  const c = site('cityhall'), g = site('gwanghwamun');
  assert.equal(c.z - c.hd, g.z - g.hd, '북쪽 끝');
  assert.equal(c.z + c.hd, g.z + g.hd, '남쪽 끝');
  assert.equal(g.x - g.hw - (c.x + c.hw), 1, '광장 서쪽 담장과 1칸');
  assert.deepEqual([c.x - c.hw, c.x + c.hw, c.z - c.hd, c.z + c.hd], [-17, -7, -19, -2]);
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

test('건물은 부지 북쪽에 남쪽을 보고 서고 현관 · 게시판 · 깃대 · 가로등 · 벤치가 부지 안', () => {
  const c = site('cityhall'), P = CITY_HALL, inSite = (x, z, r = 0) => Math.abs(x) + r <= c.hw && Math.abs(z) + r <= c.hd;
  assert.ok(P.body.z0 > -c.hd && P.body.z1 < 0, '건물은 북쪽 절반');
  assert.ok(P.porch.z1 > P.body.z1, '현관은 앞(남쪽)으로 튀어나옴');
  assert.deepEqual(c.door, [0, -2], '출입구(지도 핀 · 살펴보기)는 현관 앞');
  for (const [x, z] of [P.board, P.flag, ...P.lamps]) assert.ok(inSite(x, z, 0.3), `${x},${z}`);
  for (const z of P.benches.z) assert.ok(inSite(P.benches.x, z, 0.3));
  for (const [x] of P.lamps) for (const wx of P.windows) assert.ok(Math.abs(x - wx) > 0.5, '가로등이 창 앞을 가리지 않음');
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
