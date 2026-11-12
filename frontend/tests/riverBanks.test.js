// 물가 흙 절벽 (riverBanks.bankGeometry): 빠르게 고친 계산이 예전 계산(글자 열쇠 · 배열 push · 2026-11-12 master)과 정점 값까지 같음
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { soft } from '../src/game/toon.js';
import { HX, HZ, onGangwonIsland } from '../src/game/seoulMap.js';
import { bankGeometry } from '../src/game/riverBanks.js';

// 예전 world.buildBanks 의 지오메트리 부분 그대로 (비교 기준)
function oldBankGeometry(px, GW, GH, Q) {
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
  const segs = [], dirs = new Map(), key = (x, z) => `${Math.round(x * Q * 2)},${Math.round(z * Q * 2)}`;
  const addDir = (x, z, nx, nz) => { const k = key(x, z), d = dirs.get(k); if (d) { d[0] += nx; d[1] += nz; } else dirs.set(k, [nx, nz]); };
  for (let gz = 0; gz < GH - 1; gz++) for (let gx = 0; gx < GW - 1; gx++) {
    const i = gz * stride + gx;
    const cs = vals[i] | (vals[i + 1] << 1) | (vals[i + stride + 1] << 2) | (vals[i + stride] << 3);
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
  const dirAt = (x, z) => { const d = dirs.get(key(x, z)), l = Math.hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l]; };
  const pos = [], nor = [], col = [], c = new THREE.Color();
  const shadeAt = (x, z) => 0.93 + 0.07 * Math.sin(x * 1.7 + z * 0.9) + 0.04 * Math.sin(x * 5.3 - z * 4.1); // 흙 결 (자리마다 조금씩 다른 밝기)
  for (const [ax, az, bx, bz] of segs) {
    const [anx, anz] = dirAt(ax, az), [bnx, bnz] = dirAt(bx, bz), ka = shadeAt(ax, az), kb = shadeAt(bx, bz);
    const beach = onGangwonIsland(ax - anx * 0.8, az - anz * 0.8); // 강원 아일랜드 모래섬: 물가 덮개도 잔디 대신 모래 (경계 점은 물 쪽에 걸치므로 땅 쪽으로 한 걸음)
    for (const [[y0, o0, c0], [y1, o1, c1]] of BANDS) {
      const up = y0 === y1;
      // 위 a, 위 b, 아래 a, 아래 b → (위 a, 위 b, 아래 a) · (위 b, 아래 b, 아래 a): 앞면이 물 쪽
      const v = [[ax + anx * o0, y0, az + anz * o0, c0, anx, anz, ka], [bx + bnx * o0, y0, bz + bnz * o0, c0, bnx, bnz, kb],
        [ax + anx * o1, y1, az + anz * o1, c1, anx, anz, ka], [bx + bnx * o1, y1, bz + bnz * o1, c1, bnx, bnz, kb]];
      for (const i of [0, 1, 2, 1, 3, 2]) {
        const [x, y, z, cc, nx, nz, k] = v[i];
        pos.push(x, y, z);
        if (up) nor.push(0, 1, 0); else nor.push(nx, 0, nz); // 덮개는 위를 봄
        c.copy(beach ? (cc === C.grass ? C.sand : cc === C.grassDk ? C.sandDk : cc) : cc).multiplyScalar(k); col.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// 땅 그림 흉내: 알파만 씀 (0 = 물) · 둥근 섬 · 가는 물길 · 흩어진 한 픽셀 · 대각선 맞닿음(마칭 스퀘어 5 · 10)
function island(GW, GH, seed) {
  let s = seed; const r = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const px = new Uint8ClampedArray(GW * GH * 4), blobs = Array.from({ length: 6 }, () => [r() * GW, r() * GH, 4 + r() * GW * 0.25]);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    let land = blobs.some(([cx, cy, rr]) => Math.hypot(x - cx, y - cy) < rr);
    if (Math.abs(x - GW * 0.6) < 1.5) land = false;
    if (r() < 0.01) land = !land;
    px[(y * GW + x) * 4 + 3] = land ? 255 : 0;
  }
  for (const [x, y, v] of [[2, 2, 1], [3, 3, 1], [2, 3, 0], [3, 2, 0]]) px[(y * GW + x) * 4 + 3] = v ? 255 : 0;
  return px;
}

test('bank geometry matches the old calculation bit for bit', () => {
  for (const [GW, GH, Q, seed] of [[96, 80, 8, 1], [130, 70, 8, 7], [64, 64, 4, 3]]) {
    const px = island(GW, GH, seed), a = bankGeometry(px, GW, GH, Q), b = oldBankGeometry(px, GW, GH, Q);
    assert.ok(b.attributes.position.count > 1000, 'the sample has a long shoreline');
    for (const n of ['position', 'normal', 'color']) {
      const x = a.attributes[n].array, y = b.attributes[n].array;
      assert.ok(x instanceof Float32Array && x.length === y.length, `${n} length`);
      assert.deepEqual(new Uint32Array(x.buffer, x.byteOffset, x.length), new Uint32Array(y.buffer, y.byteOffset, y.length), `${n} bits (${GW}x${GH})`);
    }
  }
});

test('all water or all land makes no bank', () => {
  for (const alpha of [0, 255]) {
    const px = new Uint8ClampedArray(40 * 30 * 4); for (let i = 3; i < px.length; i += 4) px[i] = alpha;
    assert.equal(bankGeometry(px, 40, 30, 8).attributes.position.count, 0);
  }
});

test('the island build uses the shared bank geometry', () => {
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  assert.ok(/buildBanks\(px, GW, GH, Q\) \{\s*\n\s*const g = bankGeometry\(px, GW, GH, Q\);/.test(world));
});
