// 운전면허 시험 무작위 사건 소품 (licenseTestRun.js): 횡단보도를 건너는 동물 · 돌발 정지로 길을 건너는 강아지 / 고양이 / 아기 오리
//  기본 도형 몇 개로만 (싸게) · 앞 = +z · 발 = y 0
import * as THREE from 'three';
import { toonMat } from './toon.js';

const ball = (r, color, x, y, z, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), toonMat(color));
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); return m;
};
const box = (w, h, d, color, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(color)); m.position.set(x, y, z); return m; };
const eyes = (g, y, z, dx = 0.045, r = 0.018) => { for (const s of [-1, 1]) g.add(ball(r, '#1f2226', s * dx, y, z)); };

function duck(g, k = 1, body = '#ffffff') {
  g.add(ball(0.13 * k, body, 0, 0.13 * k, 0, 1, 0.85, 1.25));
  g.add(ball(0.085 * k, body, 0, 0.29 * k, 0.09 * k));
  g.add(box(0.07 * k, 0.025 * k, 0.07 * k, '#f29a2e', 0, 0.28 * k, 0.18 * k));
  eyes(g, 0.31 * k, 0.16 * k, 0.04 * k, 0.014 * k);
  for (const s of [-1, 1]) g.add(box(0.05 * k, 0.02 * k, 0.07 * k, '#f29a2e', s * 0.05 * k, 0.01, 0.02 * k));
}
function rabbit(g) {
  g.add(ball(0.13, '#f6f3ee', 0, 0.15, 0, 1, 1.05, 1));
  g.add(ball(0.1, '#f6f3ee', 0, 0.34, 0.03));
  for (const s of [-1, 1]) { const e = box(0.04, 0.17, 0.025, '#f6f3ee', s * 0.04, 0.5, 0.01); e.rotation.z = -s * 0.15; g.add(e); g.add(box(0.02, 0.12, 0.01, '#f4a7b9', s * 0.04, 0.5, 0.025)); }
  g.add(ball(0.018, '#f4a7b9', 0, 0.33, 0.13));
  eyes(g, 0.36, 0.11, 0.04);
  g.add(ball(0.045, '#ffffff', 0, 0.12, -0.13));
}
function bear(g) {
  g.add(ball(0.15, '#a0703f', 0, 0.17, 0, 1, 1.1, 0.9));
  g.add(ball(0.11, '#a0703f', 0, 0.38, 0.02));
  for (const s of [-1, 1]) g.add(ball(0.04, '#7c5430', s * 0.08, 0.47, 0));
  g.add(ball(0.05, '#e8cfa6', 0, 0.36, 0.1, 1, 0.8, 0.8));
  g.add(ball(0.018, '#2b1d10', 0, 0.38, 0.14));
  eyes(g, 0.41, 0.1, 0.045);
  g.add(box(0.2, 0.03, 0.02, '#e8413a', 0, 0.28, 0.1)); // 빨간 목도리
}
function cat(g) {
  g.add(ball(0.11, '#f2a65a', 0, 0.12, 0, 0.9, 0.85, 1.4));
  g.add(ball(0.085, '#f2a65a', 0, 0.22, 0.15));
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.06, 4), toonMat('#e08a3c')); e.position.set(s * 0.045, 0.3, 0.14); g.add(e); }
  eyes(g, 0.24, 0.225, 0.035, 0.013);
  const tail = box(0.03, 0.03, 0.18, '#e08a3c', 0, 0.2, -0.2); tail.rotation.x = -0.7; g.add(tail);
}
function dog(g) {
  g.add(ball(0.12, '#c98b4f', 0, 0.14, 0, 0.9, 0.85, 1.35));
  g.add(ball(0.09, '#c98b4f', 0, 0.27, 0.15));
  g.add(ball(0.045, '#f3e2c7', 0, 0.25, 0.23, 1, 0.8, 1)); // 주둥이
  g.add(ball(0.016, '#2b1d10', 0, 0.27, 0.27));
  for (const s of [-1, 1]) { const e = box(0.04, 0.09, 0.025, '#7c5430', s * 0.08, 0.27, 0.13); e.rotation.z = s * 0.35; g.add(e); }
  eyes(g, 0.3, 0.215, 0.035, 0.014);
  for (const [x, z] of [[-0.05, 0.08], [0.05, 0.08], [-0.05, -0.08], [0.05, -0.08]]) g.add(box(0.035, 0.08, 0.035, '#a0703f', x, 0.04, z));
  const tail = box(0.025, 0.025, 0.12, '#a0703f', 0, 0.22, -0.17); tail.rotation.x = 0.8; g.add(tail);
  g.add(box(0.15, 0.025, 0.02, '#3a7bd5', 0, 0.22, 0.09)); // 파란 목줄
}
function soccer(g) {
  g.add(ball(0.12, '#ffffff', 0, 0, 0)); // 가운데 = 원점 (굴러가게) · 높이는 animateCritter 가 올림
  for (const [x, y, z] of [[0, 0.12, 0], [0.11, 0.02, 0.03], [-0.07, -0.02, 0.09], [0.02, -0.04, -0.11], [-0.09, 0.05, -0.05]]) g.add(ball(0.035, '#1f2226', x, y, z));
}

const BUILD = { duck: (g) => duck(g), rabbit, bear, cat, dog, ball: soccer, duckling: (g) => duck(g, 0.75, '#ffd84a') };

/** 소품 하나 (THREE.Group · userData.kind) — 모르는 kind 는 오리 */
export function buildCritter(kind) {
  const g = new THREE.Group(), body = new THREE.Group();
  (BUILD[kind] ?? BUILD.duck)(body);
  g.add(body); g.userData.kind = kind; g.userData.body = body;
  return g;
}
/** 걷는 흔들림 (공은 굴러감): t 초 · moving 이면 흔듦 */
export function animateCritter(g, t, moving) {
  const b = g.userData.body;
  if (!b) return;
  if (g.userData.kind === 'ball') { if (moving) b.rotation.x = t * 9; b.position.y = 0.12; return; }
  b.rotation.z = moving ? Math.sin(t * 12) * 0.18 : 0;
  b.position.y = moving ? Math.abs(Math.sin(t * 12)) * 0.03 : 0;
}
