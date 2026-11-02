import * as THREE from 'three';
import { box } from './world.js';
import { toonMat, basic } from './toon.js';
import { signTexture } from './textures.js';
import { MULTICAMPUS_SITE as P } from './multicampusSite.js';
import { Merger, vcMat } from './city.js';

// 정면 간판 (건물 묶음 기준 · 정면은 +x): 폭 · 높이 · 가운데 높이
const SIGN = { w: 2.35, h: 0.62, y: 3.25 };
// 간판 위 SSAFY 로고 (public/textures/ssafy-logo.png · 흰 배경을 지운 원본 로고 · 비율 876:464)
//  폭 = 간판의 70% · 로고 모양대로 오린 얇은 판(두께 depth)을 간판 바로 위 벽에 붙임
//  벽 면: 창틀이 벽에서 조금 튀어나와 있어(x 3.04) 그 바로 앞에 붙임 (로고 윗부분이 창문 높이와 겹쳐도 파고들지 않게)
const LOGO = { w: SIGN.w * 0.7, aspect: 876 / 464, gap: 0.04, wall: 3.052, depth: 0.03, layers: 4 };
const GLOW_PAD = 0.08; // 밤 빛 그림 (ssafy-logo-glow.png) 의 여백 (로고 폭 비율, 사방)

export function buildMulticampus(world) {
  const g = new THREE.Group();
  g.position.set(P.x, 0, P.z);
  world.scene.add(g);

  box(P.width, 7.4, P.depth, '#f3eadb', 0, 3.7, 0, g);
  box(0.22, 7.1, P.depth + 0.12, '#e7a978', P.width / 2 + 0.08, 3.55, 0, g);
  box(P.width + 0.12, 0.25, P.depth + 0.12, '#7c91a3', 0, 7.48, 0, g);
  box(P.width * 0.45, 0.42, P.depth * 0.4, '#b8c3cb', -0.7, 7.72, -0.5, g);

  // 창: 네 면 · 층마다 넷 (밤엔 불 켜짐 · city.js Merger.glow) · 가운데 흰 가로 창살
  const W = new Merger(), hw = P.width / 2;
  for (const u of [-1.75, -0.55, 0.65, 1.85]) for (const y of [1.65, 3.1, 4.55, 6.0]) {
    W.glow(0.08, 0.72, 0.78, '#91bed6', hw + 0.14, y, u); W.box(0.1, 0.08, 0.88, '#ffffff', hw + 0.19, y, u);                    // 정면 (+x)
    W.glow(0.08, 0.72, 0.78, '#91bed6', -hw - 0.04, y, u); W.box(0.1, 0.08, 0.88, '#ffffff', -hw - 0.09, y, u);                  // 뒤 (-x)
    for (const s of [-1, 1]) { W.glow(0.78, 0.72, 0.08, '#91bed6', u, y, s * (hw + 0.04)); W.box(0.88, 0.08, 0.1, '#ffffff', u, y, s * (hw + 0.09)); } // 옆 (±z)
  }
  g.add(W.build(vcMat()));

  box(0.22, 2.35, 2.25, '#dceff5', P.width / 2 + 0.16, 1.18, 0, g);
  box(0.08, 2.05, 0.82, '#52788c', P.width / 2 + 0.3, 1.03, -0.48, g);
  box(0.08, 2.05, 0.82, '#52788c', P.width / 2 + 0.3, 1.03, 0.48, g);
  box(0.55, 0.18, 2.6, '#efc88b', P.width / 2 + 0.32, 2.4, 0, g);

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(SIGN.w, SIGN.h),
    toonMat({ map: signTexture('멀티캠퍼스', { w: 256, h: 72, size: 27 }) }),
  );
  sign.rotation.y = Math.PI / 2;
  sign.position.set(P.width / 2 + 0.34, SIGN.y, 0);
  g.add(sign);
  buildSsafyLogo(world, g);

  world.addCollider({ type: 'r', x0: P.x - P.width / 2, x1: P.x + P.width / 2,
    z0: P.z - P.depth / 2, z1: P.z + P.depth / 2 });
  world.interactables.push({ x: P.entranceX, z: P.entranceZ, r: 1.45,
    label: '멀티캠퍼스 들어가기', kind: 'shop', shop: 'multicampus',
    ret: [P.entranceX + 0.65, P.entranceZ], retYaw: -Math.PI / 2, at: P.id });
  world.landmarkPins?.push({ id: P.id, name: P.name, x: P.entranceX, z: P.entranceZ,
    a: { x: P.x, z: P.z, y: 8.2, hw: P.width / 2, hd: P.depth / 2 } });
}

// SSAFY 로고 컷아웃 간판 (건물 묶음 g 기준 · 정면 벽에 붙임)
//  앞면: 빛을 받지 않는 재질 (원본 색 그대로 · 그늘 · 노을 보정 없이) · 옆 두께: 같은 모양 판을 뒤로 겹겹이 (어두운 가장자리)
//  알파는 alphaTest + alphaToCoverage (밉맵 · 이방성 필터로 멀리서도 글자가 덜 깨짐) · 겹친 판은 polygonOffset 으로 뒤로 밀어 깜빡임 없음
//  밤: 앞면을 조금 더 밝게 + 뒤에 하늘색 빛 번짐 (world.nightHooks · 노을·밤 정도 k)
function buildSsafyLogo(world, g) {
  const base = import.meta.env?.BASE_URL || '/', w = LOGO.w, h = w / LOGO.aspect;
  const y0 = SIGN.y + SIGN.h / 2 + LOGO.gap, yc = y0 + h / 2, x0 = LOGO.wall;
  const load = (name) => {
    const t = new THREE.TextureLoader().load(`${base}textures/${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    return t;
  };
  const map = load('ssafy-logo'), geo = new THREE.PlaneGeometry(w, h);
  const front = basic({ map, alphaTest: 0.5, alphaToCoverage: true, color: new THREE.Color(0.94, 0.94, 0.94) });
  front.defines = { NO_GRADE: '' };
  const edge = toonMat({ map, color: '#2a2c33', alphaTest: 0.5, alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  for (let i = 0; i <= LOGO.layers; i++) {
    const m = new THREE.Mesh(geo, i === LOGO.layers ? front : edge);
    m.rotation.y = Math.PI / 2; m.position.set(x0 + (LOGO.depth * i) / LOGO.layers, yc, 0);
    m.castShadow = false; m.receiveShadow = false;
    g.add(m);
  }
  // 밤 빛 번짐 (로고 바로 뒤 · 더하기 섞기 · 깊이는 쓰지 않음)
  const glow = basic({ map: load('ssafy-logo-glow'), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  glow.defines = { NO_GRADE: '' };
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(w * (1 + 2 * GLOW_PAD), h + 2 * GLOW_PAD * w), glow);
  halo.rotation.y = Math.PI / 2; halo.position.set(x0 - 0.004, yc, 0); // 창틀 앞면(3.04)과 깊이가 겹치지 않게 조금 띄움 halo.visible = false; halo.renderOrder = 2;
  g.add(halo);
  (world.nightHooks ||= []).push((k) => {
    front.color.setScalar(0.94 + 0.12 * k);
    glow.opacity = k * 0.9; halo.visible = k > 0.01;
  });
}
