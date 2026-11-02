// ============================================================
//  🌾 농장 빌딩 허수아비: 밀짚모자 · 헝겊을 덧대 기운 옷 · 단추 눈 · 바느질한 입 · 소매 끝 · 허리 아래 짚
//  - 정면이 +z (테라스 남쪽, 카메라 쪽) · 바닥 가운데가 원점 · 키 약 2.7 (실내 단위, 주민 키 1.7)
//  - 한 개만 놓이는 장식이라 조각을 그대로 그룹에 담음 (그림자 O)
// ============================================================
import * as THREE from 'three';
import { toonMat } from './toon.js';

export const SCARECROW_COLORS = Object.freeze({
  post: '#8a5a32', shirt: '#c9573f', shirtDark: '#a84332', patchBlue: '#6b8fc9', patchGreen: '#8bbf5a', patchYellow: '#f2cf6b',
  thread: '#3f2b1d', sack: '#dcc391', twine: '#8a6a3a', straw: '#e8c766', strawDark: '#cfa94a', hatBand: '#c9573f', button: '#3b3b44', buttonHole: '#8d8d99',
});
const C = SCARECROW_COLORS;

function part(geo, color, x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new THREE.Mesh(geo, toonMat(color));
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// 바늘땀: (x0,y0) → (x1,y1) 선 위에 짧은 실 n 개 (점선처럼)
function stitches(g, x0, y0, x1, y1, z, n, { size = 0.035, thick = 0.012, color = C.thread } = {}) {
  const len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    g.add(part(new THREE.BoxGeometry(Math.min(size, len / n * 0.6), thick, thick), color, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z, { rz: ang }));
  }
}

// 덧댄 헝겊 한 장 + 테두리 바늘땀 (옷 앞면 z 위, 살짝 기울여 손으로 기운 느낌)
function patch(g, x, y, z, w, h, color, tilt = 0) {
  const p = new THREE.Group(); p.position.set(x, y, z); p.rotation.z = tilt; g.add(p);
  p.add(part(new THREE.BoxGeometry(w, h, 0.02), color, 0, 0, 0));
  const hw = w / 2 - 0.03, hh = h / 2 - 0.03, n = Math.max(3, Math.round(w / 0.07));
  stitches(p, -hw, hh, hw, hh, 0.014, n); stitches(p, -hw, -hh, hw, -hh, 0.014, n);
  stitches(p, -hw, -hh, -hw, hh, 0.014, Math.max(3, Math.round(h / 0.07))); stitches(p, hw, -hh, hw, hh, 0.014, Math.max(3, Math.round(h / 0.07)));
}

// 짚 다발: 한 점에서 dir 쪽으로 퍼지는 가는 원뿔 몇 개
function strawTuft(g, x, y, z, dir, count = 6, len = 0.22) {
  const base = new THREE.Vector3(...dir).normalize(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2, spread = 0.35;
    const d = base.clone().add(new THREE.Vector3(Math.cos(a) * spread, Math.sin(a) * spread * 0.8, Math.sin(a * 1.7) * spread)).normalize();
    const cone = part(new THREE.ConeGeometry(0.022, len * (0.8 + (i % 3) * 0.15), 4), i % 2 ? C.straw : C.strawDark, 0, 0, 0);
    cone.quaternion.setFromUnitVectors(up, d);
    cone.position.set(x + d.x * len * 0.45, y + d.y * len * 0.45, z + d.z * len * 0.45);
    g.add(cone);
  }
}

/** 허수아비 모형 (THREE.Group). 정면 +z */
export function scarecrowModel() {
  const g = new THREE.Group(); g.name = 'farm-scarecrow';
  // 기둥 · 팔 막대
  g.add(part(new THREE.CylinderGeometry(0.055, 0.07, 2.3, 8), C.post, 0, 1.15, -0.05));
  g.add(part(new THREE.CylinderGeometry(0.045, 0.045, 1.75, 8), C.post, 0, 1.68, -0.05, { rz: Math.PI / 2 }));

  // 윗옷: 몸통 · 어깨 · 소매 (끝이 넓은 원통) · 단추 줄
  g.add(part(new THREE.CylinderGeometry(0.3, 0.36, 0.78, 12), C.shirt, 0, 1.42, 0));
  g.add(part(new THREE.SphereGeometry(0.31, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), C.shirt, 0, 1.78, 0, { sy: 0.45 }));
  for (const s of [-1, 1]) {
    g.add(part(new THREE.CylinderGeometry(0.11, 0.15, 0.62, 10), C.shirt, s * 0.6, 1.68, -0.02, { rz: s * Math.PI / 2 }));
    g.add(part(new THREE.CylinderGeometry(0.155, 0.155, 0.05, 10), C.shirtDark, s * 0.9, 1.68, -0.02, { rz: s * Math.PI / 2 })); // 소매 끝단
    strawTuft(g, s * 0.94, 1.68, -0.02, [s, -0.25, 0], 7, 0.24); // 소매 밖으로 삐져나온 짚 (손)
  }
  for (let i = 0; i < 3; i++) g.add(part(new THREE.CylinderGeometry(0.028, 0.028, 0.02, 10), C.patchYellow, 0, 1.68 - i * 0.2, 0.33 - i * 0.012, { rx: Math.PI / 2 }));
  // 덧댄 헝겊 (가슴 · 배 · 소매) + 테두리 바늘땀
  patch(g, -0.15, 1.55, 0.335, 0.2, 0.18, C.patchBlue, 0.12);
  patch(g, 0.16, 1.27, 0.355, 0.17, 0.15, C.patchGreen, -0.18);
  const sleevePatch = new THREE.Group(); sleevePatch.position.set(0.62, 1.68, 0.12); g.add(sleevePatch);
  patch(sleevePatch, 0, 0, 0.02, 0.16, 0.13, C.patchYellow, 0.25);
  // 허리 끈 + 아래로 늘어진 짚
  g.add(part(new THREE.TorusGeometry(0.35, 0.03, 6, 20), C.twine, 0, 1.05, 0, { rx: Math.PI / 2 }));
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    g.add(part(new THREE.ConeGeometry(0.05, 0.36, 4), i % 2 ? C.straw : C.strawDark, Math.cos(a) * 0.3, 0.88, Math.sin(a) * 0.3, { rx: Math.PI + Math.sin(a) * 0.25, rz: -Math.cos(a) * 0.25 }));
  }

  // 머리: 자루 천 · 목을 묶은 끈 + 짚
  const headY = 2.12, R = 0.3;
  g.add(part(new THREE.SphereGeometry(R, 16, 12), C.sack, 0, headY, 0, { sy: 1.05 }));
  g.add(part(new THREE.TorusGeometry(0.13, 0.03, 6, 14), C.twine, 0, 1.87, 0, { rx: Math.PI / 2 }));
  strawTuft(g, 0, 1.86, 0.08, [0, -0.6, 1], 6, 0.16);
  // 단추 눈 (구멍 넷)
  const front = (x, y) => Math.sqrt(Math.max(0, R * R - x * x - ((y - headY) / 1.05) ** 2)) + 0.012;
  for (const s of [-1, 1]) {
    const x = s * 0.11, y = headY + 0.06, z = front(x, y);
    const eye = new THREE.Group(); eye.position.set(x, y, z); eye.lookAt(x * 2, y, z + 1); g.add(eye);
    eye.add(part(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 14), C.button, 0, 0, 0, { rx: Math.PI / 2 }));
    for (const [hx, hy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) eye.add(part(new THREE.CylinderGeometry(0.011, 0.011, 0.034, 6), C.buttonHole, hx * 0.018, hy * 0.018, 0.002, { rx: Math.PI / 2 }));
    stitches(eye, -0.018, -0.018, 0.018, 0.018, 0.02, 1, { size: 0.05, thick: 0.009, color: C.patchYellow }); // 단추를 단 실 (X)
    stitches(eye, -0.018, 0.018, 0.018, -0.018, 0.02, 1, { size: 0.05, thick: 0.009, color: C.patchYellow });
  }
  // 바느질한 입: 웃는 곡선 실 + 가로지르는 짧은 땀
  const mouth = [];
  for (let i = 0; i <= 8; i++) { const t = i / 8 - 0.5; mouth.push([t * 0.28, headY - 0.09 - (0.25 - t * t) * 0.18]); }
  for (let i = 0; i < mouth.length - 1; i++) {
    const [x0, y0] = mouth[i], [x1, y1] = mouth[i + 1], mx = (x0 + x1) / 2, my = (y0 + y1) / 2, z = front(mx, my);
    const seg = part(new THREE.BoxGeometry(Math.hypot(x1 - x0, y1 - y0), 0.014, 0.014), C.thread, mx, my, z, { rz: Math.atan2(y1 - y0, x1 - x0) });
    seg.rotation.y = Math.asin(Math.max(-1, Math.min(1, mx / R))); g.add(seg);
    if (i % 2 === 0) {
      const tick = part(new THREE.BoxGeometry(0.012, 0.06, 0.012), C.thread, mx, my, z + 0.002);
      tick.rotation.y = seg.rotation.y; tick.rotation.z = Math.atan2(y1 - y0, x1 - x0); g.add(tick);
    }
  }
  // 볼 헝겊 한 장
  patch(g, -0.17, headY - 0.07, front(-0.17, headY - 0.07) + 0.004, 0.08, 0.07, C.patchBlue, 0.2);
  g.children.at(-1).rotation.y = -0.6;

  // 밀짚모자: 넓은 챙 · 둥근 꼭대기 · 빨간 띠 · 챙 끝 삐친 짚 · 살짝 기울임
  const hat = new THREE.Group(); hat.position.set(0, headY + 0.24, -0.01); hat.rotation.set(-0.12, 0, 0.1); g.add(hat);
  hat.add(part(new THREE.CylinderGeometry(0.58, 0.6, 0.04, 24), C.straw, 0, 0, 0));
  hat.add(part(new THREE.TorusGeometry(0.585, 0.025, 6, 28), C.strawDark, 0, 0, 0, { rx: Math.PI / 2 }));
  hat.add(part(new THREE.CylinderGeometry(0.25, 0.3, 0.26, 18), C.straw, 0, 0.14, 0));
  hat.add(part(new THREE.SphereGeometry(0.25, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), C.straw, 0, 0.27, 0, { sy: 0.35 }));
  hat.add(part(new THREE.CylinderGeometry(0.305, 0.305, 0.07, 18), C.hatBand, 0, 0.05, 0));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.2;
    strawTuft(hat, Math.cos(a) * 0.58, 0, Math.sin(a) * 0.58, [Math.cos(a), -0.1, Math.sin(a)], 2, 0.12);
  }
  return g;
}
