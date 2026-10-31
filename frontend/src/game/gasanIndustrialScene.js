// 가산디지털단지 산업단지 건물 모양 (자리는 gasanIndustrial.industrialLots)
//  office: 유리 띠창 오피스 · center: 지식산업센터 (넓은 몸체 + 격자 창 + 옥상 간판 띠) · factory: 공장 (톱니 지붕 · 굴뚝 · 셔터 문)
import { Merger, vcMat } from './city.js';
import { industrialLots } from './gasanIndustrial.js';
import { mullions } from './gangnamCityScene.js';

const GLASS = ['#7fb0d6', '#8fc4cf', '#6f9cc4', '#a2c6dc'], FRAME = ['#e8e5df', '#d3d9df', '#b8c2cc', '#e2d8c8'];
const CENTER = ['#dfe3e8', '#e9e1d2', '#cfd8e2', '#e4e8e0'], SIGN = ['#3f7fd8', '#e0703f', '#2fa88a', '#8a63d2'];
const FACTORY = ['#c9ced3', '#d8cdb8', '#b7c3cc', '#d6d0c4'], ROOF = ['#7d8b99', '#8f7a6a', '#6f8a8a'];

export function buildIndustrial(world) {
  const lots = industrialLots(world.map);
  if (!lots.length) return;
  const M = new Merger();
  for (const b of lots) {
    const cs = Math.cos(b.ry), sn = Math.sin(b.ry);
    // 건물 기준 좌표(lx, lz)로 상자 하나 (건물째 ry 만큼 돌림)
    const B = (w, h, d, col, lx, y, lz, extraRy = 0, rx = 0, rz = 0) => M.box(w, h, d, col, b.x + lx * cs + lz * sn, y, b.z - lx * sn + lz * cs, b.ry + extraRy, rx, rz);
    const pick = (arr, s = 1) => arr[((b.c * s) % 1) * arr.length | 0];
    if (b.kind === 'office') {
      const glass = pick(GLASS), frame = pick(FRAME, 7);
      B(b.w, b.h, b.d, frame, 0, b.h / 2, 0);
      for (let y = 0.45; y < b.h - 0.25; y += 0.4) M.glow(b.w + 0.03, 0.22, b.d + 0.03, glass, b.x, y, b.z, b.ry); // 밤엔 불 켜지는 띠창 (city.js Merger.glow)
      mullions(M, b.x, b.z, b.w, b.d, b.h, frame, b.ry);
      B(b.w * 0.9, 0.08, b.d * 0.9, '#7c868f', 0, b.h + 0.04, 0);
      B(b.w * 0.3, 0.32, b.d * 0.3, '#b9c0c6', b.w * 0.18, b.h + 0.2, -b.d * 0.15);
      B(0.55, 0.45, 0.04, '#3d4a57', 0, 0.22, b.d / 2 + 0.02);
    } else if (b.kind === 'center') {
      const body = pick(CENTER), glass = pick(GLASS, 3), sign = pick(SIGN, 5);
      B(b.w, b.h, b.d, body, 0, b.h / 2, 0);
      // 격자 창: 층마다 띠 + 앞뒤로 세로 창살
      for (let y = 0.5; y < b.h - 0.2; y += 0.45) M.glow(b.w + 0.03, 0.24, b.d + 0.03, glass, b.x, y, b.z, b.ry); // 밤엔 불 켜지는 띠창
      for (let x = -b.w / 2 + 0.3; x < b.w / 2 - 0.1; x += 0.35) for (const s of [-1, 1]) B(0.05, b.h - 0.5, 0.05, body, x, b.h / 2 + 0.1, s * (b.d / 2 + 0.03));
      B(b.w * 0.7, 0.22, 0.06, sign, 0, b.h - 0.12, b.d / 2 + 0.05); // 옥상 아래 간판 띠
      B(b.w, 0.1, b.d, '#8a949d', 0, b.h + 0.05, 0);
      B(0.9, 0.5, 0.05, '#3d4a57', -b.w * 0.2, 0.25, b.d / 2 + 0.03); // 화물 입구
      B(0.4, 0.42, 0.05, '#5a6b7a', b.w * 0.25, 0.21, b.d / 2 + 0.03);
    } else {
      const wall = pick(FACTORY), roof = pick(ROOF, 3);
      B(b.w, b.h, b.d, wall, 0, b.h / 2, 0);
      // 톱니 지붕: 앞뒤로 비스듬한 판 넷 (해가 드는 쪽은 유리)
      const n = 3, step = b.w / n;
      for (let i = 0; i < n; i++) {
        const x = -b.w / 2 + step * (i + 0.5);
        B(step * 1.02, 0.07, b.d * 0.98, roof, x - step * 0.12, b.h + 0.18, 0, 0, 0, -0.55);
        B(0.05, 0.36, b.d * 0.96, '#9fc4dc', x + step * 0.36, b.h + 0.18, 0);
      }
      B(b.w * 0.42, b.h * 0.62, 0.05, '#8a939b', -b.w * 0.18, b.h * 0.31, b.d / 2 + 0.03); // 셔터 문
      for (let y = 0.08; y < b.h * 0.6; y += 0.1) B(b.w * 0.42, 0.015, 0.06, '#737c84', -b.w * 0.18, y, b.d / 2 + 0.03);
      B(0.5, 0.06, 0.07, '#e0b83f', b.w * 0.25, b.h * 0.75, b.d / 2 + 0.04); // 노란 안전 띠
      const [chx, chz] = [b.w * 0.32, -b.d * 0.25];
      M.cyl(0.13, 0.16, b.h + 1.1, '#b0a69a', b.x + chx * cs + chz * sn, (b.h + 1.1) / 2, b.z - chx * sn + chz * cs, 10); // 굴뚝
      M.cyl(0.17, 0.17, 0.12, '#d0503f', b.x + chx * cs + chz * sn, b.h + 0.95, b.z - chx * sn + chz * cs, 10);
    }
    world.addCollider({ type: 'r', x0: b.x - b.fw / 2, x1: b.x + b.fw / 2, z0: b.z - b.fd / 2, z1: b.z + b.fd / 2 });
  }
  const mesh = M.build(vcMat());
  mesh.castShadow = true; mesh.receiveShadow = true;
  world.scene.add(mesh);
  world.industrialLots = lots;
}
