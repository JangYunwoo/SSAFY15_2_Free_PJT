// ============================================================
//  강원 아일랜드 야외 클럽 (풀파티 느낌 · 카지노 동쪽 빈 자리)
//  - 남쪽(분수 · 산책로)을 보는 무대: 네온 아치 · DJ 부스 · 양옆 스피커 탑 · 무대 위 트러스와 회전 조명
//  - 무대 앞 빛나는 댄스 플로어 (칸마다 색이 물결치며 바뀜 · 낮에도 은은하게 · 밤엔 화려하게)
//  - 둘레에 바 테이블 · 네온 기둥 · 밤엔 레이저가 하늘로 흔들림
//  - 노래: 플로어 둘레(CLUB_ZONE) 안에 들어오면 클럽 곡 (bgm.js bgmTrackFor inClub · 곡 파일이 들어오면 bgmTracks.js 에 'club')
//  - 조작(춤 · DJ)은 다음 작업
//  모든 요소는 축에 나란히 (가로 · 세로)
// ============================================================
import * as THREE from 'three';
import { basic, U } from './toon.js';
import { Merger, vcMat } from './city.js';
import { GANGWON_ISLAND } from './seoulMap.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
// 클럽 자리 (섬 좌표): 플로어 가운데 · 무대는 그 북쪽 · 노래 구역 반지름
//  ry: 앞(+z · 입구 아치)이 동쪽 바다를 보게 90° 돌림 (해안과 나란히) — 아래 좌표는 모두 돌리기 전 그룹 안 좌표
export const CLUB = { x: IX + 25, z: IZ - 4, w: 9, d: 7, ry: Math.PI / 2 };
const cR = Math.cos(CLUB.ry), sR = Math.sin(CLUB.ry);
export const clubAt = (lx, lz) => [CLUB.x + lx * cR + lz * sR, CLUB.z - lx * sR + lz * cR]; // 그룹 안 → 섬 좌표
export const CLUB_ZONE = (() => { const [x, z] = clubAt(0, -1.5); return { x, z, r: 10 }; })();
export const inClubZone = (x, z) => Math.hypot(x - CLUB_ZONE.x, z - CLUB_ZONE.z) < CLUB_ZONE.r;

const NEON = ['#ff4fd8', '#7a5cff', '#29d3ff', '#3dffb0', '#ffd23f'];
const DARK = '#2b2440', DARK2 = '#3a3156', METAL = '#8d8aa6';

// 레이저 (높이 40 원기둥): 지평선 휘기(toon.js y -= z² · uCurve)는 꼭짓점마다만 걸려서
//  마디가 1개(밑동 · 꼭대기 고리 둘)면 사이가 곧은 선이 됨. 내려다보는 카메라엔 꼭대기가 더 가까워 덜 가라앉으니
//  멀어질수록 클럽은 지평선 아래로 내려가는데 레이저 끝만 하늘에 남아 하늘에서 내리꽂혀 보였음 → 2 마다 마디를 둬 섬과 같이 휘게
export const CLUB_LASER = { length: 40, segments: 20 };
export const clubLaserGeometry = () =>
  new THREE.CylinderGeometry(0.03, 0.03, CLUB_LASER.length, 6, CLUB_LASER.segments, true).translate(0, CLUB_LASER.length / 2, 0);

export function buildGangwonClub(world) {
  const { x: cx, z: cz, w, d } = CLUB, M = new Merger(), glow = new Merger();
  const g = new THREE.Group(); g.position.set(cx, 0, cz); g.rotation.y = CLUB.ry; world.scene.add(g);
  const col = (x0, x1, z0, z1) => { const a = clubAt(x0, z0), b = clubAt(x1, z1); world.addCollider({ type: 'r', x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) }); };
  const colC = (x, z, r) => { const [wx, wz] = clubAt(x, z); world.addCollider({ type: 'c', x: wx, z: wz, r }); };
  // 플로어 테두리 (낮은 단)
  M.box(w + 0.6, 0.1, d + 0.6, DARK, 0, 0.05, 0);
  // 무대 (플로어 북쪽 · 높이 0.7)
  const SZ = -d / 2 - 2.2;
  M.box(w + 1, 0.7, 4.2, DARK2, 0, 0.35, SZ);
  M.box(w + 1.1, 0.06, 4.3, METAL, 0, 0.72, SZ);
  for (const sx of [-1.5, 1.5]) M.box(1.4, 0.35, 0.6, DARK2, sx, 0.17, SZ + 2.4); // 무대 오르는 계단 (장식)
  col(-(w + 1) / 2, (w + 1) / 2, SZ - 2.1, SZ + 2.1);
  // DJ 부스 (가운데) + 턴테이블 둘
  M.box(3.0, 1.0, 1.0, '#1d1830', 0, 1.2, SZ + 0.6);
  glow.box(3.02, 0.08, 1.02, NEON[0], 0, 1.05, SZ + 0.6); // 부스 앞 네온 띠
  for (const tx of [-0.8, 0.8]) { M.cyl(0.32, 0.32, 0.06, '#111', tx, 1.73, SZ + 0.6, 16); M.cyl(0.06, 0.06, 0.08, '#ddd', tx, 1.77, SZ + 0.6, 8); }
  M.box(0.5, 0.06, 0.4, '#444', 0, 1.73, SZ + 0.6);
  // 스피커 탑 (양옆 · 세 단)
  for (const sx of [-(w / 2 + 0.2), w / 2 + 0.2]) {
    for (let k = 0; k < 3; k++) {
      M.box(1.3, 1.0, 1.1, '#18151f', sx, 1.2 + k * 1.02, SZ + 0.4);
      M.cyl(0.36, 0.36, 0.05, '#2c2838', sx, 1.2 + k * 1.02, SZ + 0.97, 14); // 우퍼 (앞을 봄은 아래에서 회전)
    }
    col(sx - 0.7, sx + 0.7, SZ - 0.2, SZ + 1.0);
  }
  // 무대 위 트러스 (네모 틀) + 네온 아치 (뒤)
  const TH = 5.2;
  for (const sx of [-(w + 1) / 2 + 0.2, (w + 1) / 2 - 0.2]) for (const sz of [SZ - 1.8, SZ + 1.8]) M.box(0.18, TH, 0.18, METAL, sx, TH / 2 + 0.7, sz);
  for (const sz of [SZ - 1.8, SZ + 1.8]) M.box(w + 0.8, 0.18, 0.18, METAL, 0, TH + 0.7, sz);
  for (const sx of [-(w + 1) / 2 + 0.2, (w + 1) / 2 - 0.2]) M.box(0.18, 0.18, 3.6, METAL, sx, TH + 0.7, SZ);
  // 뒤 LED 벽 (무대 뒤쪽 · 화면은 밤에 색이 흐름)
  M.box(w - 0.4, 3.6, 0.3, '#14111c', 0, 2.6, SZ - 1.9);
  // 플로어 둘레 네온 기둥 · 바 테이블
  for (const [px, pz] of [[-w / 2 - 0.9, -d / 2], [w / 2 + 0.9, -d / 2], [-w / 2 - 0.9, d / 2], [w / 2 + 0.9, d / 2]]) {
    M.box(0.3, 3.2, 0.3, DARK2, px, 1.6, pz); glow.box(0.32, 2.8, 0.06, NEON[(px > 0) + 1], px, 1.7, pz + 0.16);
    colC(px, pz, 0.3);
  }
  for (const [tx, tz] of [[-w / 2 - 2.3, -0.8], [-w / 2 - 2.3, 1.8], [w / 2 + 2.3, -0.8], [w / 2 + 2.3, 1.8]]) {
    M.cyl(0.4, 0.4, 0.06, '#f4f0ff', tx, 1.05, tz, 16); M.cyl(0.05, 0.05, 1.05, METAL, tx, 0.52, tz, 8); M.cyl(0.25, 0.25, 0.03, METAL, tx, 0.02, tz, 12);
    glow.cyl(0.41, 0.41, 0.03, NEON[2], tx, 1.0, tz, 16);
    colC(tx, tz, 0.42);
  }
  // 입구 네온 아치 (플로어 남쪽 · 산책로를 봄)
  const AZ = d / 2 + 1.6;
  for (const sx of [-2.6, 2.6]) { M.box(0.35, 3.2, 0.35, DARK2, sx, 1.6, AZ); colC(sx, AZ, 0.3); }
  M.box(5.6, 0.6, 0.35, DARK2, 0, 3.4, AZ);
  glow.box(5.0, 0.14, 0.05, NEON[0], 0, 3.55, AZ + 0.19); glow.box(5.0, 0.14, 0.05, NEON[2], 0, 3.25, AZ + 0.19);
  for (const sx of [-2.6, 2.6]) glow.box(0.06, 2.8, 0.05, NEON[1], sx, 1.6, AZ + 0.19);

  const body = M.build(vcMat()); body.castShadow = true; body.receiveShadow = true; g.add(body);
  const glowMat = basic({ vertexColors: true }); glowMat.defines = { NO_GRADE: '' };
  const neon = new THREE.Mesh(glow.geometry(), glowMat); g.add(neon);

  // 댄스 플로어: 칸마다 색 (인스턴스 색을 매 프레임 물결로)
  const NX = 9, NZ = 7, tw = w / NX, td = d / NZ;
  const tileMat = basic({ color: '#ffffff' }); tileMat.defines = { NO_GRADE: '' };
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(tw - 0.06, 0.06, td - 0.06), tileMat, NX * NZ), o = new THREE.Object3D(), c = new THREE.Color();
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { o.position.set(-w / 2 + (i + 0.5) * tw, 0.12, -d / 2 + (j + 0.5) * td); o.updateMatrix(); tiles.setMatrixAt(i * NZ + j, o.matrix); tiles.setColorAt(i * NZ + j, c.set('#ffffff')); }
  tiles.receiveShadow = true; g.add(tiles);
  // LED 벽 화면 (색이 흐름)
  const wallMat = basic({ color: '#7a5cff' }); wallMat.defines = { NO_GRADE: '' };
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.8, 3.2), wallMat); wall.position.set(0, 2.6, SZ - 1.74); g.add(wall);
  // 회전 조명 (트러스에 매달린 빛 원뿔 6개) · 밤엔 레이저 4줄이 하늘로 흔들림
  // 조명 재질은 하나씩 새로 만듦: material.clone() 은 지평선 휨(toon.js onBeforeCompile)을 안 따라와서, 멀리서 보면 땅만 휘어 내려가고 조명은 하늘에 떠 있었음
  const beamMat = () => { const m = basic({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }); m.defines = { NO_GRADE: '' }; return m; };
  const beams = [];
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(0.9, 5.5, 14, 1, true).translate(0, -2.75, 0), beamMat());
    m.position.set(-w / 2 + 0.8 + k * ((w - 1.6) / 5), TH + 0.55, SZ + 1.8); g.add(m); beams.push(m);
  }
  const lasers = [];
  for (let k = 0; k < 4; k++) {
    const m = new THREE.Mesh(clubLaserGeometry(), beamMat());
    m.position.set((k - 1.5) * 1.8, TH + 0.8, SZ - 1.0); g.add(m); lasers.push(m);
  }
  for (const [px, pz, col2] of [[0, 0, '#c86bff'], [-3, 2, '#29d3ff'], [3, 2, '#ff4fd8']]) { const [x, z] = clubAt(px, pz); world.glowSpots?.push([x, 0.3, z, 3.2, col2, [x, z]]); }
  { const [sx, sz] = clubAt(0, SZ); world.landmarkPins?.push({ name: '비치 클럽', x: cx, z: cz, a: { x: sx, z: sz, y: 7, hw: 6, hd: 6 } }); }

  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    if (player && Math.hypot(player.x - cx, player.z - cz) > 80) return;
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.25, 0.75), beat = Math.floor(t * 2.2);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const h = ((i + j) * 0.09 + t * 0.25 + ((beat + i * 3 + j * 5) % 7 === 0 ? 0.5 : 0)) % 1;
      tiles.setColorAt(i * NZ + j, c.setHSL(h, 0.85, 0.42 + 0.2 * k));
    }
    tiles.instanceColor.needsUpdate = true;
    wallMat.color.setHSL((t * 0.06) % 1, 0.8, 0.35 + 0.25 * k);
    beams.forEach((m, i) => {
      m.rotation.set(0.55 * Math.sin(t * 1.3 + i * 1.1), 0, 0.6 * Math.cos(t * 1.1 + i * 0.7));
      m.material.color.setHSL((t * 0.15 + i / 6) % 1, 0.9, 0.6); m.material.opacity = 0.05 + 0.22 * k;
    });
    lasers.forEach((m, i) => {
      m.rotation.set(-0.35 + 0.3 * Math.sin(t * 0.9 + i), 0, 0.5 * Math.sin(t * 0.7 + i * 1.6));
      m.material.color.set(NEON[i % NEON.length]); m.material.opacity = 0.55 * k;
    });
  });
}
