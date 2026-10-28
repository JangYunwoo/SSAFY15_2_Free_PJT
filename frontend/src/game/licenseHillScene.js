// 창포원 고지대 모양 (칸 · 높이는 licenseHill.js)
//  윗면: 땅 그림 재질을 그대로 한 층 위에 (잔디 무늬가 아래 땅과 같고, 연못 자리는 물 칸이라 저절로 뚫림)
//  둘레: 흙색 · 베이지 돌이 섞인 절벽 + 위 가장자리 잔디 턱 + 둥근 생울타리 · 절벽은 사람·차 모두 막음
//  넓은 나무 계단 셋 (남쪽 시험장 · 동쪽 중랑천 다리 · 서쪽 잔디 · 양옆 통나무 말뚝 울타리 · 화살표 나무 이정표) · 계단 발치는 차만 막음
//  걷는 높이는 world.groundY 를 감쌈 → 그 뒤에 짓는 랜드마크 · 나무 · 가로등 · 벤치 앉기가 대지 높이를 그대로 씀
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { NX, NZ, HX, HZ } from './mapConst.js';
import { HILL_H, STAIRS, STAIRWAYS, plateauY, plateauEdges } from './licenseHill.js';

const CLIFF = '#9c6a40', STONES = ['#b07a4c', '#e2cfa6', '#c99a68', '#d8bf92', '#a87346'], LIP = '#6cbf4a';
const HEDGE = ['#4c8a45', '#5a9a4e', '#447f3e'], WOOD = '#c08a4e', WOOD_DK = '#8a5a32', LOG = '#9a6a3c', LOG_END = '#d9b27a';

export function buildPlateau(world) {
  const map = world.map;
  if (!map.plateau) return;
  const g0 = world.groundY;
  world.groundY = (x, z) => plateauY(map, x, z) ?? g0(x, z);
  if (world.levelY) { const l0 = world.levelY; world.levelY = (x, z, y) => plateauY(map, x, z) ?? l0(x, z, y); }

  // 1) 윗면: 대지 칸마다 네모 (땅 판과 같은 uv → 같은 텍스처 자리)
  const pos = [], uv = [], nor = [];
  for (let k = 0; k < NX * NZ; k++) {
    if (!map.plateau[k]) continue;
    const x0 = (k % NX) - HX, z0 = ((k / NX) | 0) - HZ;
    const v = [[x0, z0], [x0, z0 + 1], [x0 + 1, z0], [x0 + 1, z0], [x0, z0 + 1], [x0 + 1, z0 + 1]];
    for (const [x, z] of v) { pos.push(x, HILL_H, z); uv.push((x + HX) / NX, 1 - (z + HZ) / NZ); nor.push(0, 1, 0); }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const top = new THREE.Mesh(tg, world.groundMesh.material);
  top.receiveShadow = true; top.userData.shadowSet = true;
  world.scene.add(top);

  // 2) 절벽 · 잔디 턱 · 생울타리 · 둘레 충돌체
  const M = new Merger(), F = new Merger({ round: false });
  let seed = 911; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const sphere = new THREE.IcosahedronGeometry(1, 1);
  for (const e of plateauEdges(map)) {
    const L = Math.hypot(e.bx - e.ax, e.bz - e.az), ux = (e.bx - e.ax) / L, uz = (e.bz - e.az) / L, ry = Math.atan2(ux, uz) + Math.PI / 2;
    const at = (s, out) => [e.ax + ux * s + e.nx * out, e.az + uz * s + e.nz * out];
    // 벽 바탕 (조금 안쪽) + 돌 세 줄 (엇갈리게 · 자리마다 조금씩 튀어나옴)
    { const [cx, cz] = at(L / 2, -0.04); F.box(L, HILL_H + 0.04, 0.08, CLIFF, cx, (HILL_H - 0.04) / 2, cz, ry); }
    const rows = 3, rh = HILL_H / rows;
    for (let r = 0; r < rows; r++) {
      for (let s = r % 2 ? -0.22 : 0; s < L; ) {
        const len = 0.32 + rnd() * 0.3, a = Math.max(0, s), b = Math.min(L, s + len);
        if (b - a > 0.08) {
          const [cx, cz] = at((a + b) / 2, 0.01 + rnd() * 0.04);
          M.box(b - a - 0.04, rh - 0.05 - rnd() * 0.04, 0.12, STONES[(rnd() * STONES.length) | 0], cx, r * rh + rh / 2, cz, ry);
        }
        s += len;
      }
    }
    // 위 가장자리 잔디 턱 (바깥으로 살짝 말림)
    { const [cx, cz] = at(L / 2, 0.02); F.box(L + 0.06, 0.07, 0.16, LIP, cx, HILL_H - 0.02, cz, ry); }
    // 둥근 생울타리 (가장자리에서 조금 안쪽 · 두 겹 높이)
    for (let s = 0.16; s < L - 0.08; s += 0.3) {
      const [cx, cz] = at(s, -0.24), r0 = 0.2 + rnd() * 0.05;
      M.geom(sphere, HEDGE[(rnd() * 3) | 0], cx, HILL_H + r0 * 0.8, cz, rnd() * 3, r0, r0 * 0.85, r0);
    }
    // 절벽 발치 바위 (가끔)
    if (L > 2) for (let s = 0.8; s < L - 0.5; s += 2.6 + rnd() * 2) {
      const [cx, cz] = at(s, 0.18), r0 = 0.12 + rnd() * 0.08;
      M.geom(sphere, STONES[(rnd() * 2) | 0 ? 0 : 4], cx, r0 * 0.5, cz, rnd() * 3, r0 * 1.3, r0, r0);
    }
    world.addCollider({ type: 'r', x0: Math.min(e.ax, e.bx) - 0.02, x1: Math.max(e.ax, e.bx) + 0.02, z0: Math.min(e.az, e.bz) - 0.02, z1: Math.max(e.az, e.bz) + 0.02 });
  }

  // 3) 넓은 나무 계단 (STAIRWAYS: 남쪽 시험장 · 동쪽 중랑천 다리 · 서쪽 잔디): 디딤판 (발치 → 꼭대기) · 양옆 통나무 말뚝 울타리 (계단 높이를 따라 내려감 · 머리는 나이테색) + 옆 충돌체
  //  u: 내려가는 방향 좌표 (꼭대기 u0 → 발치 u1) · v: 계단 폭 방향 · at(u, v) → 세계 (x, z)
  for (const S of STAIRWAYS) {
    const ns = S.dir === 's', sg = S.dir === 'w' ? -1 : 1;
    const u0 = ns ? S.z0 : S.dir === 'e' ? S.x0 : S.x1, u1 = ns ? S.z1 : S.dir === 'e' ? S.x1 : S.x0;
    const v0 = ns ? S.x0 : S.z0, v1 = ns ? S.x1 : S.z1, w = v1 - v0, cv = (v0 + v1) / 2;
    const at = (u, v) => (ns ? [v, u] : [u, v]);
    const box = (along, across, hh, color, u, y, v) => { const [x, z] = at(u, v); M.box(ns ? across : along, hh, ns ? along : across, color, x, y, z); };
    const run = Math.abs(u1 - u0), n = S.steps, d = run / n, h = HILL_H / n;
    for (let i = 0; i < n; i++) {
      const u = u1 - sg * d * (i + 0.5), top = h * (i + 1);
      box(d + 0.02, w, top, i % 2 ? WOOD : '#cf9a5c', u, top / 2, cv);
      box(0.05, w + 0.02, 0.04, WOOD_DK, u + sg * (d / 2 - 0.02), top - 0.01, cv); // 디딤판 앞 모서리
    }
    for (const v of [v0 - 0.12, v1 + 0.12]) {
      for (let k = 0.12; k <= run + 0.05; k += 0.3) {
        const u = u0 + sg * k, [x, z] = at(u, v), [px, pz] = at(sg > 0 ? Math.min(u, u1) : Math.max(u, u1), cv);
        const y = plateauY(map, px, pz) ?? 0, hh = 0.32 + (((ns ? z : x) * 7) % 1) * 0.08;
        M.cyl(0.075, 0.08, hh + y, LOG, x, (hh + y) / 2, z, 8);
        M.cyl(0.07, 0.07, 0.02, LOG_END, x, hh + y + 0.01, z, 8);
      }
      const [ax, az] = at(u0 - sg * 0.05, v - 0.1), [bx, bz] = at(u1 + sg * 0.05, v + 0.1);
      world.addCollider({ type: 'r', x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
    }
    const [ax, az] = at(u1 + sg * 0.15, v0), [bx, bz] = at(u1 + sg * 0.25, v1);
    world.addCollider({ type: 'r', x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz), vehicle: true }); // 차는 계단을 못 오름
  }
  const S = STAIRS;
  // 화살표 나무 이정표: 발치 (위로 → 창포원) · 꼭대기 (아래로 → 운전면허시험장)
  const signs = [
    { x: S.x0 - 0.55, z: S.z1 + 0.15, y: 0, text: '창포원', dir: -1 },
    { x: S.x1 + 0.6, z: S.z0 - 0.45, y: HILL_H, text: '시험장', dir: 1 },
  ];
  for (const s of signs) {
    M.cyl(0.05, 0.06, 0.95, WOOD_DK, s.x, s.y + 0.47, s.z, 6);
    world.addCollider({ type: 'c', x: s.x, z: s.z, r: 0.08 });
  }
  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; world.scene.add(mesh); }
  if (typeof document !== 'undefined') for (const s of signs) world.scene.add(arrowSign(s));
}

// 화살표 모양 나무 이정표 (글씨판 + 뾰족한 끝) · dir: -1 = 북쪽(-z) 끝이 뾰족 · 판은 동서로 서서 글씨가 양쪽에서 보임
function arrowSign({ x, y, z, text, dir }) {
  const g = new THREE.Group(); g.position.set(x, y + 0.82, z); g.rotation.y = Math.PI / 2;
  const tex = signTexture(text, { w: 120, h: 40, size: 22, bg: '#d9a565', fg: '#5a3a22' });
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.05), [toonMat('#c08a4e'), toonMat('#c08a4e'), toonMat('#c08a4e'), toonMat('#c08a4e'), toonMat({ map: tex }), toonMat({ map: tex })]);
  g.add(board);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.05, 3), toonMat('#c08a4e'));
  tip.rotation.set(Math.PI / 2, 0, dir > 0 ? Math.PI / 2 : -Math.PI / 2); tip.position.x = dir * -0.38;
  g.add(tip);
  return g;
}
