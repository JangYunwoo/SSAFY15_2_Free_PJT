import * as THREE from 'three';
import { rbox, toonMat } from '../toon.js';
import { signTexture } from '../textures.js';

// 63빌딩 무한의 계단: 계단 배치 · 계단 메시 (혼자 하기 stairs.js · 팀 이어달리기 stairsRelay.js 가 같이 씀)
//  이어달리기는 서버가 준 seed 로 두 팀이 똑같은 계단을 오름 (rand = textures.rng(seed))
export const TOP = 63;                 // 63층에 닿으면 끝
export const SX = 1.0, SY = 0.5;       // 계단 한 칸: 옆으로 / 위로
const GOLD = '#e2b94e', STEP = '#ffd86a';
// world.box 와 같음 (world.js 는 지도 데이터까지 불러와서 여기선 직접 · node 테스트에서도 열림)
function box(w, h, d, color, x, y, z, parent) {
  const m = new THREE.Mesh(rbox(w, h, d), typeof color === 'string' || typeof color === 'number' ? toonMat(color) : color);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent?.add(m);
  return m;
}

// 같은 방향으로 1~3칸 가다가 꺾이고, 그다음부터는 1~5칸씩 (가운데에서 limit 칸 넘게 멀어지면 돌아옴)
//  [{ x, y, dir }] · dir = 그 칸으로 가는 방향 (+1 오른쪽 · -1 왼쪽 · 0 = 바닥)
export function stairLayout(rand, { limit = 5, top = TOP } = {}) {
  const stairs = [{ x: 0, y: 0, dir: 0 }];
  let dir = rand() < 0.5 ? 1 : -1, run = 0, runLen = 1 + ((rand() * 3) | 0);
  for (let i = 1; i <= top; i++) {
    const prev = stairs[i - 1];
    if (run >= runLen || Math.abs(prev.x + dir * SX) > limit) { dir = -dir; run = 0; runLen = 1 + ((rand() * 5) | 0); }
    run++;
    stairs.push({ x: prev.x + dir * SX, y: i * SY, dir });
  }
  return stairs;
}

// 계단 메시: 금빛 발판 + 유리 윗면 · 10층마다 층 표시 · 맨 위 63 전망대 발판 (group 에 넣음)
//  marks: 바통 넘기는 층 [{ floor, color }] (이어달리기) → 그 칸에 색 띠 · 깃발
export function buildStairMeshes(stairs, group, { marks = [] } = {}) {
  const top = stairs.length - 1;
  const glass = toonMat({ color: '#fff3c4', emissive: '#5a4210' });
  stairs.forEach((st, i) => {
    if (i === top) { // 63층 전망대 발판
      box(2.6, 0.3, 1.4, GOLD, st.x, st.y - 0.15, 0, group);
      for (const dx of [-1.25, 1.25]) box(0.08, 0.6, 0.08, '#ffffff', st.x + dx, st.y + 0.3, 0.6, group);
      box(2.6, 0.06, 0.06, '#ffffff', st.x, st.y + 0.6, 0.6, group);
      const sg = new THREE.Mesh(rbox(1.8, 0.45, 0.06), new THREE.MeshBasicMaterial({ map: signTexture('63 전망대', { w: 80, h: 20, size: 12, bg: '#fff8e6' }) }));
      sg.position.set(st.x, st.y + 2.0, -1.35); group.add(sg);
      return;
    }
    box(1.1, 0.16, 1.0, i === 0 ? '#c9c4b8' : STEP, st.x, st.y - 0.08, 0, group);
    if (i > 0) box(1.12, 0.04, 1.02, glass, st.x, st.y + 0.005, 0, group);
    if (i > 0 && i % 10 === 0) { // 10층마다 층 표시
      const sg = new THREE.Mesh(rbox(0.9, 0.4, 0.05), new THREE.MeshBasicMaterial({ map: signTexture(`${i}F`, { w: 40, h: 18, size: 12, bg: '#2a2a2e', fg: '#ffe14f' }) }));
      sg.position.set(st.x, st.y + 1.0, -1.35); group.add(sg);
    }
  });
  for (const { floor, color } of marks) { // 바통 칸: 색 띠 + 깃대 깃발
    const st = stairs[floor]; if (!st) continue;
    box(1.16, 0.06, 1.06, new THREE.MeshBasicMaterial({ color }), st.x, st.y + 0.03, 0, group).castShadow = false;
    box(0.05, 1.1, 0.05, '#ffffff', st.x + 0.5, st.y + 0.55, -0.4, group);
    box(0.4, 0.26, 0.03, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), st.x + 0.72, st.y + 0.95, -0.4, group).castShadow = false;
  }
}
