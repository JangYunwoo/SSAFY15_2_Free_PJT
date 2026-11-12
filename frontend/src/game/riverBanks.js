// 물가 흙 절벽 (world.buildBanks): 땅 그림 픽셀의 땅/물 경계를 따라 세운 세로 띠 세 겹 (잔디 끝 · 짙은 잔디 · 흙 절벽)
//  픽셀 1,100만 개를 훑어서 섬 짓기에서 무거운 편 → 경계 없는 칸은 바로 건너뛰고 · 끝점 열쇠는 숫자 · 정점은 Float32Array 에 바로 씀
//  (예전 글자 열쇠 · 배열 push 판과 정점 값이 비트 단위로 같음 · tests/riverBanks.test.js)
import * as THREE from 'three';
import { soft } from './toon.js';
import { HX, HZ, onGangwonIsland } from './seoulMap.js';

// 물가 흙 절벽: 땅 그림 픽셀(칸당 Q개, 알파 0 = 물)의 경계를 마칭 스퀘어로 따라가며 세로 벽을 세움
//  격자점 = 픽셀 중심 → 땅 그림의 알파 경계(픽셀 사이 가운데)와 같은 선을 지남
//  맨 위 얇은 띠는 잔디색으로 물 쪽으로 살짝 튀어나와 잔디 끝이 둥글게 말린 느낌,
//  그 아래는 위가 밝고 아래가 짙은 황토 흙이 물 아래까지 내려감 (물 높이 -0.55)
//  벽 위에는 땅 쪽으로 얇은 잔디색 덮개를 깔아 땅 그림 가장자리와의 실금을 메움 (땅보다 살짝 아래라 평소엔 안 보임)
// px: 땅 그림 RGBA (알파 0 = 물) · GW × GH 픽셀 · Q: 칸당 픽셀 → position · normal · color 지오메트리
export function bankGeometry(px, GW, GH, Q) {
  const stride = GW, vals = new Uint8Array(GW * GH);
  for (let i = 0; i < vals.length; i++) vals[i] = px[i * 4 + 3] > 0 ? 1 : 0;
  const wx0 = (gx) => (gx + 0.5) / Q - HX, wz0 = (gz) => (gz + 0.5) / Q - HZ;
  const landAt = (wx, wz) => { const gx = Math.round((wx + HX) * Q - 0.5), gz = Math.round((wz + HZ) * Q - 0.5); return gx >= 0 && gz >= 0 && gx < GW && gz < GH && vals[gz * stride + gx] === 1; };
  // 칸 모서리 4개(왼위 1, 오위 2, 오아래 4, 왼아래 8) → 경계가 지나는 변 쌍 (T 위 · R 오른쪽 · B 아래 · L 왼쪽)
  const CASES = [[], ['LT'], ['TR'], ['LR'], ['RB'], ['LT', 'RB'], ['TB'], ['LB'], ['BL'], ['BT'], ['TR', 'BL'], ['BR'], ['RL'], ['RT'], ['TL'], []];
  const MID = { T: [0.5, 0], R: [1, 0.5], B: [0.5, 1], L: [0, 0.5] };
  const C = { grass: soft('#5aa83c'), grassDk: soft('#468f30'), dirt: soft('#dfa96e'), dirtDk: soft('#b27646'), sand: soft('#f3cf7f'), sandDk: soft('#dcb366') };
  // 띠: [높이, 물 쪽으로 튀어나온 정도, 색]
  const BANDS = [[[-0.004, -0.2, C.grass], [-0.004, 0.05, C.grass]], [[0.0, 0.05, C.grass], [-0.08, 0.035, C.grassDk]], [[-0.07, 0.0, C.dirt], [-0.66, -0.01, C.dirtDk]]];
  // 1) 경계 조각 모으기: [ax, az, bx, bz] (a→b 순서는 앞면이 물 쪽을 보게 맞춤) + 끝점마다 물 쪽 방향을 더해 둠
  //  끝점 열쇠는 반 픽셀 격자 정수 두 개를 숫자 하나로 (글자 열쇠보다 빠름 · 같은 점끼리만 같은 열쇠)
  const segs = [], dirs = new Map(), KO = 1 << 20, KM = 1 << 21, key = (x, z) => (Math.round(x * Q * 2) + KO) * KM + (Math.round(z * Q * 2) + KO);
  const addDir = (x, z, nx, nz) => { const k = key(x, z), d = dirs.get(k); if (d) { d[0] += nx; d[1] += nz; } else dirs.set(k, [nx, nz]); };
  for (let gz = 0; gz < GH - 1; gz++) for (let gx = 0; gx < GW - 1; gx++) {
    const i = gz * stride + gx;
    const cs = vals[i] | (vals[i + 1] << 1) | (vals[i + stride + 1] << 2) | (vals[i + stride] << 3);
    if (cs === 0 || cs === 15) continue; // 물 한가운데 · 땅 한가운데 (경계 없음 · 픽셀 대부분)
    for (const pair of CASES[cs]) {
      const ax = wx0(gx + MID[pair[0]][0]), az = wz0(gz + MID[pair[0]][1]);
      const bx = wx0(gx + MID[pair[1]][0]), bz = wz0(gz + MID[pair[1]][1]);
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      let nx = dz / len, nz = -dx / len;
      if (landAt((ax + bx) / 2 + nx * 0.6 / Q, (az + bz) / 2 + nz * 0.6 / Q)) { nx = -nx; nz = -nz; } // 물 쪽을 보게
      const seg = nx * dz - nz * dx < 0 ? [bx, bz, ax, az] : [ax, az, bx, bz];
      segs.push(seg); addDir(ax, az, nx, nz); addDir(bx, bz, nx, nz);
    }
  }
  // 2) 끝점에서는 이웃 조각과 같은 (평균) 방향으로 내밀어서 모서리에 틈이 안 생기고 음영도 매끈하게 이어짐
  for (const d of dirs.values()) { const l = Math.hypot(d[0], d[1]) || 1; d[0] /= l; d[1] /= l; } // 끝점마다 한 번만 정규화
  const dirAt = (x, z) => dirs.get(key(x, z));
  const shadeAt = (x, z) => 0.93 + 0.07 * Math.sin(x * 1.7 + z * 0.9) + 0.04 * Math.sin(x * 5.3 - z * 4.1); // 흙 결 (자리마다 조금씩 다른 밝기)
  // 조각 하나 = 띠 3개 × 삼각형 2개 × 정점 3개 → 처음부터 Float32Array 에 바로 씀
  const NV = segs.length * BANDS.length * 6, pos = new Float32Array(NV * 3), nor = new Float32Array(NV * 3), col = new Float32Array(NV * 3);
  const beachOf = (cc) => (cc === C.grass ? C.sand : cc === C.grassDk ? C.sandDk : cc);
  const vx = [0, 0, 0, 0], vy = [0, 0, 0, 0], vz = [0, 0, 0, 0], vc = [null, null, null, null], vnx = [0, 0, 0, 0], vnz = [0, 0, 0, 0], vk = [0, 0, 0, 0], ORDER = [0, 1, 2, 1, 3, 2];
  let o = 0;
  for (const [ax, az, bx, bz] of segs) {
    const da = dirAt(ax, az), db = dirAt(bx, bz), anx = da[0], anz = da[1], bnx = db[0], bnz = db[1], ka = shadeAt(ax, az), kb = shadeAt(bx, bz);
    const beach = onGangwonIsland(ax - anx * 0.8, az - anz * 0.8); // 강원 아일랜드 모래섬: 물가 덮개도 잔디 대신 모래 (경계 점은 물 쪽에 걸치므로 땅 쪽으로 한 걸음)
    for (const [[y0, o0, c0], [y1, o1, c1]] of BANDS) {
      const up = y0 === y1;
      // 위 a, 위 b, 아래 a, 아래 b → (위 a, 위 b, 아래 a) · (위 b, 아래 b, 아래 a): 앞면이 물 쪽
      vx[0] = ax + anx * o0; vy[0] = y0; vz[0] = az + anz * o0; vc[0] = c0; vnx[0] = anx; vnz[0] = anz; vk[0] = ka;
      vx[1] = bx + bnx * o0; vy[1] = y0; vz[1] = bz + bnz * o0; vc[1] = c0; vnx[1] = bnx; vnz[1] = bnz; vk[1] = kb;
      vx[2] = ax + anx * o1; vy[2] = y1; vz[2] = az + anz * o1; vc[2] = c1; vnx[2] = anx; vnz[2] = anz; vk[2] = ka;
      vx[3] = bx + bnx * o1; vy[3] = y1; vz[3] = bz + bnz * o1; vc[3] = c1; vnx[3] = bnx; vnz[3] = bnz; vk[3] = kb;
      for (const i of ORDER) {
        pos[o] = vx[i]; pos[o + 1] = vy[i]; pos[o + 2] = vz[i];
        if (up) { nor[o] = 0; nor[o + 1] = 1; nor[o + 2] = 0; } else { nor[o] = vnx[i]; nor[o + 1] = 0; nor[o + 2] = vnz[i]; } // 덮개는 위를 봄
        const cc = beach ? beachOf(vc[i]) : vc[i], k = vk[i];
        col[o] = cc.r * k; col[o + 1] = cc.g * k; col[o + 2] = cc.b * k;
        o += 3;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
