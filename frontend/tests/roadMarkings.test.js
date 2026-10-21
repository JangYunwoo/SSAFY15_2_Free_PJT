import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paintRoadMarkings, LANE_COLORS } from '../src/game/roadMarkings.js';

const P = 8;
// W×H 땅 그림에 차도 띠를 그리고 차선을 칠한 결과
function canvas(W, H, isRoad, lanes) {
  const road = new Uint8Array(W * H), rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) road[y * W + x] = isRoad(x, y) ? 1 : 0;
  const count = paintRoadMarkings(rgba, W, H, P, road, () => lanes);
  const color = (x, y) => { const o = (y * W + x) * 4; return [rgba[o], rgba[o + 1], rgba[o + 2]]; };
  const rows = (x, c) => { const out = []; for (let y = 0; y < H; y++) if (color(x, y).join() === c.join()) out.push(y); return out; };
  return { count, color, rows };
}

test('a straight 2-lane road gets one yellow centre line and nothing at the edges', () => {
  // 가로 도로: 폭 19px (2칸 + 땅 그림 경계 여유), y 20..38
  const c = canvas(160, 60, (x, y) => y >= 20 && y <= 38, 2);
  const yellow = c.rows(80, LANE_COLORS.center);
  assert.ok(yellow.length >= 1 && yellow.length <= 2, `centre line rows ${yellow}`);
  assert.ok(yellow.every((y) => Math.abs(y - 29) <= 1), `centre line off the middle: ${yellow}`);
  assert.equal(c.rows(80, LANE_COLORS.lane).length, 0, '2-lane road has no white lane lines');
  assert.ok(c.count.center > 100);
});

test('a 4-lane road gets a yellow centre and dashed white lines one lane in from each edge', () => {
  // 폭 35px (4칸 + 여유), y 10..44
  const c = canvas(200, 56, (x, y) => y >= 10 && y <= 44, 4);
  const yellow = c.rows(100, LANE_COLORS.center);
  assert.ok(yellow.length >= 1 && yellow.every((y) => Math.abs(y - 27) <= 1), `centre ${yellow}`);
  // 흰 점선: 가장자리에서 1칸(8px)쯤 안쪽 양쪽, 끊겨 있음
  let white = new Set();
  for (let x = 20; x < 180; x++) for (const y of c.rows(x, LANE_COLORS.lane)) white.add(y);
  white = [...white].sort((a, b) => a - b);
  assert.ok(white.some((y) => y > 10 && y < 27) && white.some((y) => y > 27 && y < 44), `lane lines ${white}`);
  const dashes = []; for (let x = 20; x < 180; x++) dashes.push(c.rows(x, LANE_COLORS.lane).length > 0);
  assert.ok(dashes.includes(true) && dashes.includes(false), 'white lane line is dashed');
});

test('no centre line inside a crossroads or past the end of a road', () => {
  // 십자 교차로: 가로 y 40..58, 세로 x 90..108, 가로 도로는 x 10 에서 끝남
  const c = canvas(200, 100, (x, y) => (y >= 40 && y <= 58 && x >= 10) || (x >= 90 && x <= 108), 2);
  for (let y = 44; y <= 54; y++) for (let x = 94; x <= 104; x++) assert.notDeepEqual(c.color(x, y), LANE_COLORS.center, `line in the junction at ${x},${y}`);
  // 교차로에서 떨어진 곳은 중앙선이 있음
  assert.ok(c.rows(150, LANE_COLORS.center).length >= 1);
  // 길 끝(x 10)에서 반 칸 안에는 선이 없음
  for (let x = 10; x <= 13; x++) assert.equal(c.rows(x, LANE_COLORS.center).length, 0, `line at the dead end x ${x}`);
});
