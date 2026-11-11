// 집 붙박이: 옷장 (뒷벽 왼쪽 · E 로 옷 갈아입기) · 기본 나무 계단 (2층집) · 계단 구멍 난간
//  좌표: interior.js 와 같음 (방 가운데 원점 · 정면 +z · 단위 m)
import * as THREE from 'three';
import { box } from './world.js';
import { toonMat } from './toon.js';

const WOOD = { body: '#e9b98f', side: '#dca777', door: '#f2caa0', panel: '#e3b483', trim: '#c99468', seam: '#a8743f', brass: '#d9a441' };

// 옷장 (폭 1.4 · 높이 2.1 · 깊이 0.7 — 걷기 막는 칸은 interior.js 그대로): 받침 · 위 몰딩 · 문 두 짝(속 판 두 칸) · 놋쇠 손잡이 · 위에 상자 둘
export function homeCloset(S, cx, cz) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  const W = 1.4, H = 2.1, D = 0.7, front = D / 2;
  box(W - 0.04, H - 0.16, D - 0.02, WOOD.body, 0, 0.1 + (H - 0.16) / 2, 0, g); // 몸통
  for (const sx of [-1, 1]) box(0.05, H - 0.1, D, WOOD.side, sx * (W / 2 - 0.025), 0.05 + (H - 0.1) / 2, 0, g); // 옆판
  box(W + 0.02, 0.1, D + 0.02, WOOD.trim, 0, 0.05, 0.005, g); // 받침
  box(W - 0.2, 0.03, 0.02, WOOD.seam, 0, 0.06, front + 0.012, g); // 받침 앞 그늘 줄
  box(W + 0.1, 0.06, D + 0.08, WOOD.trim, 0, H - 0.03, 0.02, g); // 위 몰딩 (두 단)
  box(W + 0.02, 0.05, D + 0.03, WOOD.side, 0, H - 0.085, 0.01, g);
  // 문 두 짝: 가운데 틈 · 속 판 위(크게) · 아래(작게)
  const dw = (W - 0.14) / 2, dh = H - 0.36, dy = 0.12 + dh / 2;
  for (const sx of [-1, 1]) {
    const x = sx * (dw / 2 + 0.01);
    box(dw, dh, 0.03, WOOD.door, x, dy, front + 0.01, g);
    box(dw - 0.14, dh * 0.55, 0.02, WOOD.panel, x, dy + dh * 0.17, front + 0.026, g);
    box(dw - 0.14, dh * 0.27, 0.02, WOOD.panel, x, dy - dh * 0.31, front + 0.026, g);
    box(0.022, 0.26, 0.03, WOOD.brass, sx * 0.05, dy + 0.05, front + 0.045, g); // 손잡이 막대
    for (const ey of [-0.13, 0.13]) box(0.03, 0.03, 0.03, WOOD.brass, sx * 0.05, dy + 0.05 + ey, front + 0.032, g);
  }
  box(0.016, dh, 0.02, WOOD.seam, 0, dy, front + 0.012, g); // 가운데 틈
  // 위 상자 (모자 상자 · 바구니) — 천장(3.4)보다 한참 아래
  box(0.42, 0.24, 0.4, '#c8a06a', -0.32, H + 0.12, -0.02, g);
  box(0.44, 0.04, 0.42, '#b88c55', -0.32, H + 0.25, -0.02, g);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 20), toonMat('#9fc5d8'));
  hat.position.set(0.3, H + 0.1, 0); g.add(hat);
  box(0.36, 0.035, 0.36, '#f6efe4', 0.3, H + 0.215, 0, g); // 모자 상자 뚜껑
  S.add(g);
  return g;
}

// 난간 한 줄 (a → b, 바닥 높이 y0): 위 손잡이 · 아래 띠 · 가는 살 (0.16 m 마다)
export function railing(S, ax, az, bx, bz, { y0 = 0, h = 0.92, rail = '#a8743f', spindle = '#f3e6d3' } = {}) {
  const len = Math.hypot(bx - ax, bz - az), ang = Math.atan2(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const top = box(0.08, 0.06, len, rail, mx, y0 + h, mz, S); top.rotation.y = ang;
  const low = box(0.05, 0.04, len, rail, mx, y0 + 0.08, mz, S); low.rotation.y = ang;
  const n = Math.max(1, Math.round(len / 0.16));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    box(0.035, h - 0.1, 0.035, spindle, ax + (bx - ax) * t, y0 + 0.05 + (h - 0.1) / 2, az + (bz - az) * t, S);
  }
}

// 기둥 (난간 끝): 받침 · 몸 · 둥근 머리
export function newelPost(S, x, z, { y0 = 0, h = 1.05, color = '#a8743f' } = {}) {
  box(0.16, 0.08, 0.16, color, x, y0 + 0.04, z, S);
  box(0.12, h - 0.12, 0.12, color, x, y0 + (h - 0.12) / 2 + 0.04, z, S);
  box(0.16, 0.05, 0.16, color, x, y0 + h - 0.06, z, S);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 10), toonMat(color));
  ball.position.set(x, y0 + h + 0.02, z); S.add(ball);
}

// 기본 나무 계단: 뒤(-z)로 올라감 · 단마다 앞판(진한 나무) + 디딤판(밝고 앞으로 조금 나옴) · 벽 쪽 옆판 · 열린 쪽 기울어진 손잡이 + 살 · 아래 기둥
//  st: homeSites.stairsRect · steps · wallH: 2층 높이
export function woodStairs(S, st, { steps = 8, wallH = 3.4, rail = '#a8743f' } = {}) {
  const run = (st.z1 - st.z0) / steps, w = st.x1 - st.x0 - 0.1, sx = (st.x0 + st.x1) / 2 - 0.05, rise = wallH / steps;
  for (let i = 0; i < steps; i++) {
    const h = (i + 1) * rise, z = st.z1 - (i + 0.5) * run;
    box(w, h - 0.04, run, i % 2 ? '#c99468' : '#c08a5c', sx, (h - 0.04) / 2, z, S); // 단 (앞판)
    box(w + 0.02, 0.045, run + 0.04, '#e3b887', sx, h - 0.022, z + 0.02, S); // 디딤판 (앞 모서리가 조금 나옴)
    box(w - 0.1, 0.012, 0.012, '#9a6a3e', sx, h - 0.05, z + run / 2 + 0.035, S); // 디딤판 아래 그늘 줄
  }
  const len = st.z1 - st.z0, slope = Math.atan2(wallH, len), hyp = Math.hypot(len, wallH);
  // 벽 쪽 옆판 (기울어진 판 · 위 끝은 2층 바닥 아래로 짧게)
  const skirt = box(0.05, 0.24, hyp - 0.4, '#b07c4e', st.x1 - 0.07, wallH / 2 + 0.06, (st.z0 + st.z1) / 2, S); skirt.rotation.x = slope;
  // 열린 쪽: 계단 아래를 덮는 삼각 옆판(단 블록이 계단처럼 엇갈려 보이지 않게) + 위 테두리 · 손잡이 · 단마다 살 두 개
  const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, wallH)]);
  const side = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 0.05, bevelEnabled: false }), toonMat('#d9a676'));
  side.rotation.y = Math.PI / 2; side.position.set(st.x0 - 0.05, 0, st.z1); S.add(side); // 모양 x → -z · 두께 → +x
  const xo = st.x0 + 0.04;
  const string = box(0.07, 0.16, hyp, '#b07c4e', st.x0 - 0.03, wallH / 2 + 0.02, (st.z0 + st.z1) / 2, S); string.rotation.x = slope;
  box(0.08, 0.07, hyp, rail, xo, wallH / 2 + 0.9, (st.z0 + st.z1) / 2, S).rotation.x = slope;
  for (let i = 0; i < steps; i++) {
    for (const f of [0.28, 0.72]) {
      const z = st.z1 - (i + f) * run, tread = (i + 1) * rise, railY = 0.9 + wallH * (st.z1 - z) / len;
      const hh = railY - tread - 0.02;
      if (hh > 0.1) box(0.035, hh, 0.035, '#f3e6d3', xo, tread + hh / 2, z, S);
    }
  }
  newelPost(S, xo, st.z1 - 0.06, { h: 1.3, color: rail });
  return { sx, w, run, rise };
}
