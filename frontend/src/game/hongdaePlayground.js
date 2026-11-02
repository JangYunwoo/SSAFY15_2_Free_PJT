// 홍대 놀이터 (마포구 · 홍대 거리 서쪽 끝): 그래피티 벽 · 지붕 있는 놀이 타워 둘과 출렁다리 · 미끄럼틀 · 휘어진 나무 계단 · 가로등
//  부지는 seoulMap LANDMARKS hongdaePark (7×6칸 · 앞은 남쪽) · 모양은 부지 가운데 기준 칸 · 귀여운 동글스울 그림체 (둥근 상자 · 파스텔)
import * as THREE from 'three';
import { toonMat } from './toon.js';
import { graffitiTexture } from './textures.js';

const POST = '#f0a040', WOOD = '#c98a50', WOOD_DK = '#9a6236', ROOF = '#9fc0d8', SLIDE = '#8fd19e', WALL = '#d9d4cc';

export function buildHongdaePlayground({ M, col, colC, sign, mini, marker, add, world, l }) {
  // 바닥: 말랑한 고무 매트 (산호색) + 사방치기 동그라미
  M.box(6.6, 0.04, 5.6, '#f2967a', 0, 0.02, 0.1);
  for (const [i, [x, z]] of [[1.6, 1.7], [2.2, 2.3], [1.6, 2.6]].entries()) M.cyl(0.24, 0.24, 0.02, ['#ffe14f', '#7fd6ff', '#b58cff'][i], x, 0.05, z, 16);

  // 그래피티 벽: 북쪽 긴 벽 + 서쪽 짧은 벽 (앞면에 낙서 그림 · 위 갓돌)
  const wall = (x, z, len, ry, seed) => {
    M.box(len, 1.7, 0.22, WALL, x, 0.85, z, ry); M.box(len + 0.06, 0.08, 0.3, '#b9b2a8', x, 1.74, z, ry);
    if (typeof document === 'undefined') return;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.1, 1.55), toonMat({ map: graffitiTexture(seed, { w: Math.round(len * 48), h: 80 }) }));
    pane.rotation.y = ry; pane.position.set(x + Math.sin(ry) * 0.12, 0.84, z + Math.cos(ry) * 0.12); add(pane);
  };
  wall(-0.1, -2.75, 6.6, 0, 3); wall(-3.25, -1.55, 2.2, Math.PI / 2, 6);
  col(-3.4, 3.2, -2.9, -2.6); col(-3.4, -3.1, -2.8, -0.4);

  // 놀이 타워: 네 기둥(주황) · 판자 바닥 · 낙서 난간 판 · 사각뿔 지붕
  const roof = new THREE.ConeGeometry(1, 0.75, 4);
  const tower = (cx, cz, half, floorY, top) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { M.box(0.13, top, 0.13, POST, cx + sx * half, top / 2, cz + sz * half); M.cyl(0.09, 0.09, 0.06, '#ffffff', cx + sx * half, 0.03, cz + sz * half, 8); }
    M.box(half * 2 + 0.1, 0.1, half * 2 + 0.1, WOOD, cx, floorY, cz);
    for (const sx of [-1, 1]) M.box(0.05, 0.05, half * 2, POST, cx + sx * half, floorY + 0.45, cz); // 옆 손잡이
    M.box(half * 2, 0.5, 0.05, '#fff6dc', cx, floorY + 0.3, cz - half); // 뒤 판 (낙서는 아래 그림)
    M.geom(roof, ROOF, cx, top + 0.36, cz, Math.PI / 4, half * 1.55, 1, half * 1.55);
    M.box(0.06, 0.25, 0.06, POST, cx, top + 0.85, cz); // 꼭대기 장식
    col(cx - half - 0.08, cx + half + 0.08, cz - half - 0.08, cz + half + 0.08);
  };
  tower(-0.7, -0.9, 0.6, 1.15, 2.3);
  tower(1.9, -1.4, 0.48, 0.85, 1.9);
  if (typeof document !== 'undefined') { // 큰 타워 뒤 판 낙서
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.48), toonMat({ map: graffitiTexture(9, { w: 64, h: 28, words: ['홍대', 'YO!'] }) }));
    p.position.set(-0.7, 1.45, -1.47); add(p);
  }
  // 두 타워 사이 출렁다리 (판자 + 양옆 줄)
  for (let i = 0; i < 6; i++) { const t = (i + 0.5) / 6, x = -0.1 + t * 1.52, y = 1.15 - t * 0.3 - Math.sin(Math.PI * t) * 0.08, z = -0.9 - t * 0.5; M.box(0.22, 0.05, 0.5, WOOD, x, y, z, -0.32); }
  for (const s of [-1, 1]) M.box(1.62, 0.04, 0.04, POST, 0.66, 1.45, -1.15 + s * 0.24, -0.32);

  // 미끄럼틀: 큰 타워 남쪽 → 땅 (연두 판 + 양옆 턱 · 끝은 살짝 평평)
  const sy0 = 1.15, sz0 = -0.3, sz1 = 1.6, ang = Math.atan2(sy0 - 0.25, sz1 - sz0), len = Math.hypot(sy0 - 0.25, sz1 - sz0);
  M.box(0.6, 0.06, len, SLIDE, -0.7, (sy0 + 0.25) / 2, (sz0 + sz1) / 2, 0, ang);
  for (const s of [-1, 1]) M.box(0.06, 0.14, len, '#6fbf86', -0.7 + s * 0.3, (sy0 + 0.25) / 2 + 0.06, (sz0 + sz1) / 2, 0, ang);
  M.box(0.6, 0.06, 0.5, SLIDE, -0.7, 0.22, sz1 + 0.22);
  colC(-0.7, (sz0 + sz1) / 2 + 0.3, 0.35);

  // 휘어진 나무 계단: 큰 타워 서쪽으로 둥글게 올라감 (양옆 휜 보 + 가로 판자)
  const arc = (t) => { const a = Math.PI * (1 - t) * 0.5; return [-1.3 - Math.cos(a) * 1.3, 0.05 + Math.sin(Math.PI / 2 - a) * 1.1]; };
  for (let i = 0; i <= 7; i++) { const t = i / 7, [x, y] = arc(t); M.box(0.26, 0.05, 0.62, WOOD, x, y, -0.9); }
  for (let i = 0; i < 7; i++) {
    const [x0, y0] = arc(i / 7), [x1, y1] = arc((i + 1) / 7), len2 = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
    for (const s of [-1, 1]) M.box(len2 + 0.02, 0.08, 0.06, WOOD_DK, (x0 + x1) / 2, (y0 + y1) / 2 - 0.04, -0.9 + s * 0.31, 0, 0, a);
  }
  col(-2.65, -1.3, -1.25, -0.55);

  // 그네 대신 스프링 동물 둘 (귀여운 그림체) · 벤치 하나
  for (const [x, z, c] of [[2.4, 1.0, '#ffd23f'], [1.3, 0.6, '#7fd6ff']]) { M.cyl(0.06, 0.06, 0.3, '#9aa3ab', x, 0.15, z, 6); M.sphere(0.24, c, x, 0.45, z, 1.3, 0.9, 0.9); M.sphere(0.13, c, x + 0.26, 0.62, z); M.sphere(0.04, '#2b2233', x + 0.34, 0.66, z + 0.06); colC(x, z, 0.3); }
  M.box(1.2, 0.08, 0.36, WOOD, -2.3, 0.42, 2.2); M.box(1.2, 0.3, 0.06, WOOD, -2.3, 0.65, 2.36); for (const x of [-2.8, -1.8]) M.box(0.08, 0.42, 0.3, WOOD_DK, x, 0.21, 2.2); col(-2.9, -1.7, 2.0, 2.4);

  // 가로등 둘 (밤에 노란 빛 · 거리 쪽 모서리)
  for (const [x, z] of [[-3.0, 2.6], [3.0, 2.6], [3.0, -2.2]]) {
    M.cyl(0.05, 0.07, 2.0, '#4c5560', x, 1.0, z, 6); M.box(0.28, 0.06, 0.28, '#4c5560', x, 2.02, z); M.sphere(0.13, '#fff3cf', x, 2.14, z);
    world.glowSpots?.push([l.x + x, 2.14, l.z + z, 2.4, '#ffb867', [l.x + x, l.z + z]]);
    colC(x, z, 0.12);
  }
  sign('홍대 놀이터', '홍대 놀이터 (마포구)', ['홍대 골목 안쪽 작은 놀이터예요.\n벽마다 알록달록한 그래피티가 그려져 있어요.', '미끄럼틀이랑 휘어진 나무 계단도 있어요!'], 0, 3);
  if (mini) {
    // Keep the existing place/map label, and make E at the entrance launch battle royale.
    for (const it of world.interactables || []) if (it.at === l.id && it.kind === 'dialog') it.hidden = true;
    mini('battleroyale', '그림 총 배틀로얄 · 4~8인', 0, 3.1, 0, 3.8, 1.5);
    marker?.(0, 3.7, 0);
    M.box(1.5,.025,.55,'#a8cdda',0,.065,2.5);
    if (typeof document !== 'undefined') {
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(1.4,.4),toonMat({map:graffitiTexture(21,{w:256,h:80,words:['DRAW','PLAY']})}));
      badge.rotation.x=-Math.PI/2;badge.position.set(0,.083,2.5);add(badge);
    }
  }
}
