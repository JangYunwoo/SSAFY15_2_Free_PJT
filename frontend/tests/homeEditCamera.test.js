import test from 'node:test';
import assert from 'node:assert/strict';
import { angledEditFit, screenSpan, roomPoints, EDIT_FIT } from '../src/game/editCamera.js';

// 집 꾸미기 · 놓아 보기 시점: 앞 위 45도 · 방(바닥 + 벽)이 화면에 꽉 차게 (여백 적게) · 위아래 가운데
const A = Math.PI / 4, WALL_H = 3.4;
const fitted = (aspect, halfX, halfZ, inset = 0, fov = 40) => {
  const f = angledEditFit({ aspect, fov, angle: A, halfX, halfZ, wallH: WALL_H, inset });
  return { f, s: screenSpan({ aspect, fov, angle: A, ...f }, roomPoints(halfX, halfZ, WALL_H)) };
};
const inside = (s, limX = EDIT_FIT.x) => s.x0 >= -limX - 0.01 && s.x1 <= limX + 0.01 && (s.y1 - s.y0) / 2 <= EDIT_FIT.y + 0.01;

test('넓은 화면: 방 전체가 화면 안 · 한쪽은 꽉 참 · 위아래 가운데', () => {
  for (const [hx, hz] of [[5, 3.6], [7, 4.6], [9, 6]]) {
    const { s } = fitted(2000 / 888, hx, hz);
    assert.ok(inside(s), JSON.stringify(s));
    assert.ok((s.y1 - s.y0) / 2 > EDIT_FIT.y - 0.02 || Math.max(-s.x0, s.x1) > EDIT_FIT.x - 0.02, '여백 적게');
    assert.ok(Math.abs((s.y0 + s.y1) / 2) < 0.03, '위아래 가운데');
  }
});

test('폰 세로 화면: 가로에 맞춰 방 전체가 보임', () => {
  const { s } = fitted(390 / 844, 5, 3.6, 0, 58);
  assert.ok(inside(s));
  assert.ok(Math.max(-s.x0, s.x1) > EDIT_FIT.x - 0.02);
});

test('왼쪽 판이 가리면(놓아 보기) 남은 가로에 맞춰 더 멀리', () => {
  const full = fitted(16 / 9, 7, 4.6), half = fitted(16 / 9, 7, 4.6, 0.4);
  assert.ok(half.f.d >= full.f.d);
  assert.ok(inside(half.s, EDIT_FIT.x * 0.6));
});

test('예전 위에서 보던 높이보다 가까움 (빈 곳이 줄어듦)', () => {
  const fov = 40, aspect = 2000 / 888, hx = 7, hz = 4.6, halfFov = (fov / 2) * Math.PI / 180;
  const old = Math.max(9, (hz * 2 + 0.5) / (2 * Math.tan(halfFov)), (hx * 2 + 0.5) / (2 * aspect * Math.tan(halfFov))) * 1.35 * 1.5;
  assert.ok(fitted(aspect, hx, hz).f.d < old * 0.85);
});
