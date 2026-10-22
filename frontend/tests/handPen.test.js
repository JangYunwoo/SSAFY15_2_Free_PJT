import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HandPen, PEN_BOX, isPointing, tipPoint } from '../src/game/minigames/handPen.js';
import { buildCircuit, normalizeStroke } from '../src/game/minigames/kartCircuit.js';

// 손 랜드마크 21개 흉내: 손목(0) 아래, 손가락마다 MCP·PIP·DIP·TIP. 편 손가락은 끝이 PIP 보다 멀리, 접은 손가락은 손바닥 쪽
//  (tx, ty): 검지 끝이 올 카메라 좌표 (원본 = 좌우 반전 전)
function hand({ index = true, middle = false, ring = false, pinky = false }, tx = 0.5, ty = 0.4) {
  const lm = Array.from({ length: 21 }, () => ({ x: tx, y: ty + 0.3 }));
  lm[0] = { x: tx, y: ty + 0.3 }; // 손목
  const fingers = [[5, index], [9, middle], [13, ring], [17, pinky]];
  fingers.forEach(([base, open], f) => {
    const x = tx + (f - 1) * 0.03;
    lm[base] = { x, y: ty + 0.18 }; // MCP
    lm[base + 1] = { x, y: ty + 0.12 }; // PIP
    lm[base + 2] = { x, y: open ? ty + 0.06 : ty + 0.16 };
    lm[base + 3] = open ? { x, y: ty } : { x, y: ty + 0.2 }; // TIP: 폄 = 멀리, 접음 = 손목 쪽
  });
  lm[8] = index ? { x: tx, y: ty } : lm[8];
  return lm;
}
const pointing = (tx, ty) => hand({ index: true }, tx, ty);
const openHand = (tx, ty) => hand({ index: true, middle: true, ring: true, pinky: true }, tx, ty);
const fist = (tx, ty) => hand({ index: false }, tx, ty);

test('pointing = only the index finger out; open hand and fist are not', () => {
  assert.equal(isPointing(pointing(0.5, 0.4)), true);
  assert.equal(isPointing(openHand(0.5, 0.4)), false);
  assert.equal(isPointing(fist(0.5, 0.4)), false);
  assert.equal(isPointing(hand({ index: true, middle: true }, 0.5, 0.4)), false, 'V sign is not a pen');
});

test('fingertip maps the centre box of the camera onto the whole board, mirrored like a selfie', () => {
  const mid = tipPoint(pointing(0.5, (PEN_BOX.y0 + PEN_BOX.y1) / 2));
  assert.ok(Math.abs(mid.x - 0.5) < 1e-9 && Math.abs(mid.y - 0.5) < 1e-9);
  // 카메라 원본 왼쪽(x 작음) = 내 오른손 쪽 = 그림판 오른쪽
  assert.equal(tipPoint(pointing(1 - PEN_BOX.x1, PEN_BOX.y0)).x, 1);
  assert.equal(tipPoint(pointing(0.99, 0.99)).x, 0, 'clamped to the board');
  assert.equal(tipPoint(pointing(0.99, 0.99)).y, 1);
});

test('pen goes down / up only after 3 steady frames, so a one-frame flicker does not break the line', () => {
  const pen = new HandPen();
  let t = 0;
  const step = (lm) => pen.update(lm, (t += 33));
  assert.equal(step(openHand(0.5, 0.4)).type, 'hover');
  assert.equal(step(pointing(0.5, 0.4)).type, 'hover');
  assert.equal(step(pointing(0.5, 0.4)).type, 'hover');
  assert.equal(step(pointing(0.5, 0.4)).type, 'start');
  assert.equal(step(pointing(0.51, 0.4)).type, 'move');
  assert.equal(step(openHand(0.52, 0.4)).type, 'move', 'one open frame: still drawing');
  assert.equal(step(pointing(0.53, 0.4)).type, 'move');
  step(fist(0.5, 0.4)); step(fist(0.5, 0.4));
  assert.equal(step(fist(0.5, 0.4)).type, 'end');
});

test('losing the hand ends the stroke only after a short grace time', () => {
  const pen = new HandPen({ lostMs: 350 });
  for (let i = 1; i <= 3; i++) pen.update(pointing(0.5, 0.4), i * 33);
  assert.equal(pen.down, true);
  assert.equal(pen.update(null, 200), null, 'briefly lost: keep the pen down');
  assert.equal(pen.down, true);
  const ev = pen.update(null, 99 + 400);
  assert.equal(ev.type, 'end'); assert.equal(pen.down, false);
});

test('drawing a loop in the air with the index finger makes a circuit', () => {
  const pen = new HandPen(), stroke = [];
  let t = 0;
  const feed = (lm) => { const ev = pen.update(lm, (t += 33)); if (ev && (ev.type === 'start' || ev.type === 'move')) stroke.push([ev.x * 520, ev.y * 360]); return ev; };
  for (let i = 0; i < 3; i++) feed(openHand(0.5, 0.3));
  // 검지로 타원 한 바퀴 (+손 떨림), 카메라 좌표
  for (let i = 0; i <= 150; i++) {
    const a = (i / 140) * Math.PI * 2, jitter = Math.sin(i * 7.3) * 0.004;
    feed(pointing(0.5 + 0.24 * Math.cos(a) + jitter, 0.47 + 0.2 * Math.sin(a) - jitter));
  }
  for (let i = 0; i < 3; i++) feed(openHand(0.5, 0.3));
  assert.equal(pen.down, false);
  assert.ok(stroke.length > 100);
  const r = buildCircuit(normalizeStroke(stroke));
  assert.equal(r.ok, true, r.message);
});
