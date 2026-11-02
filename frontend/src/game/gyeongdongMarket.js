import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { benchSpot } from './props.js';
import { basic, rbox, toonMat } from './toon.js';
import { box } from './world.js';
import { canvasTexture, FONT, signTexture, stripeTexture } from './textures.js';
import { Merger } from './city.js';
import { CARD_LABELS, stallWares } from './gyeongdongWares.js';
import { drawProp, wareGeometry, wareMaterial, wareMatrix } from './gyeongdongWareModels.js';
import { GYEONGDONG_MARKET_PLAN as P } from './gyeongdongMarketPlan.js';
import { buildFountainFlowerbed } from './gyeongdongFlowerbed.js';
import { fountainSeatAngles } from './gyeongdongFlowerbedPlan.js';
import BOOTHS from '../../../shared/marketBooths.json' with { type: 'json' };
export { GYEONGDONG_MARKET_PLAN } from './gyeongdongMarketPlan.js';

// 농부의마켓 정사각형 광장 (부지 16×16 = 모델 ±5.33, 배율 1.5): 서쪽 면 입구 · 북 · 동 · 남 테두리 노점 · 남동 먹거리 · 정중앙 흰 돌 분수 + 둘레 꽃 화단
const WOOD = '#87552f', WOOD_DARK = '#5f3824', FST = '#f1ece2', FST2 = '#ddd5c6';
const MERCHANTS = Object.freeze({
  vegetable: ['채소상 새봄', '#4f9a62', npcLook({ type: 'bunny', fur: '#f4efe4', shirt: '#70bb78', accent: '#fff4dc' }), '오늘 들어온 배추와 무가 아주 싱싱해요.'],
  dry: ['건어물상 파도', '#397eaa', npcLook({ type: 'cat', fur: '#d8e0e6', shirt: '#5b9fc4', accent: '#ffffff' }), '북어, 멸치, 김을 가지런히 준비했어요.'],
  ricecake: ['떡집 달콩', '#c64e69', npcLook({ type: 'squirrel', fur: '#d79a61', shirt: '#ef8296', accent: '#f8dfc0' }), '오늘 떡은 말랑할 때 먹으면 더 맛있어요!'],
  flower: ['꽃집 노을', '#7754a5', npcLook({ type: 'sheep', fur: '#f2eadf', shirt: '#9b7bd1', accent: '#ffffff' }), '작은 화분 하나면 하루가 환해져요.'],
  sundry: ['잡화상 토리', '#9a7429', npcLook({ type: 'deer', fur: '#b67a4b', shirt: '#d2a84d', accent: '#f3dfc6' }), '바구니와 빗자루, 나무 그릇을 골라 보세요.'],
});

/** 노점 자리 좌표계: 노점 가운데가 원점, 앞(광장 쪽)이 +z. rot 만큼 돌려 부지 좌표로. */
function frame(cx, cz, rot) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const at = (x, z) => [cx + x * c + z * s, cz - x * s + z * c];
  const m = new THREE.Matrix4().makeRotationY(rot).setPosition(cx, 0, cz); // 노점 좌표 → 부지 좌표
  return { at, rot, m };
}

/** 돌린 자리에 그리는 Merger 대리 (box · cyl · sphere). */
function framedMerger(M, f) {
  return {
    box: (w, h, d, color, x, y, z, ry = 0) => { const [X, Z] = f.at(x, z); M.box(w, h, d, color, X, y, Z, ry + f.rot); },
    cyl: (rt, rb, h, color, x, y, z, seg = 8) => { const [X, Z] = f.at(x, z); M.cyl(rt, rb, h, color, X, y, Z, seg); },
    sphere: (r, color, x, y, z, sx = 1, sy = 1, sz = 1) => { const [X, Z] = f.at(x, z); M.sphere(r, color, X, y, Z, sx, sy, sz); },
    mat: (g, color, m) => { M.add(g, color, f.m.clone().multiply(m)); g.dispose(); },
  };
}

/** 글씨판 (앞면 = 판의 +z 쪽) · ry: 판을 돌린 각. */
function addSign(add, text, x, y, z, w = 0.72, h = 0.34, bg = '#25342e', fg = '#fff4d6', ry = 0) {
  const mesh = new THREE.Mesh(rbox(w, h, 0.035), toonMat({ map: signTexture(text, { w: 96, h: 44, size: 22, bg, fg }) }));
  mesh.position.set(x, y, z); mesh.rotation.y = ry; add(mesh); return mesh;
}

// ── 노점 진열품 (gyeongdongWares 목록 · 검사: scripts/check-market-wares.mjs) ──
//  인스턴싱 물건은 종류마다 모아 시장 전체 한 번에 (가까이 / 멀리 모델) · 그릇 · 받침은 판매대와 한 덩어리 · 유리 · 비닐은 투명 한 덩어리
function addWares(ctx, stall, f) {
  const w = stallWares(stall.id), acc = (ctx.wares ||= { inst: new Map(), glass: [], cards: [] });
  const D = framedMerger(ctx.M, f), m = new THREE.Matrix4();
  for (const it of w.items) {
    if (it.render === 'inst') {
      let list = acc.inst.get(it.type); if (!list) acc.inst.set(it.type, (list = []));
      list.push({ m: f.m.clone().multiply(wareMatrix(it, m)), c: it.color });
    } else if (it.render === 'merge') drawProp(D, it);
    else if (it.render === 'glass') acc.glass.push({ it, f });
    else if (it.render === 'card') acc.cards.push({ it, f });
  }
  for (const [x0, x1, z0, z1] of w.floors) { // 바닥 진열은 막힘 (돌린 노점은 네 모서리로)
    const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([x, z]) => f.at(x, z));
    ctx.col(Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1])));
  }
}

const HI_TO_LO = 26; // 시장 가운데에서 이 거리(세계 단위)부터 멀리 모델
const SHADOW_TYPES = new Set(['cabbage', 'pumpkin', 'mat', 'broom', 'pollack', 'radish']);
function finishWares(ctx) {
  const { add, wares } = ctx;
  if (!wares) return;
  // 인스턴싱: 종류마다 가까이 · 멀리 (행렬 · 색은 같이 씀) → 시장 가운데 LOD 하나
  const hi = new THREE.Group(), lo = new THREE.Group(), mat = wareMaterial();
  for (const [type, list] of wares.inst) {
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 16), 16), colors = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    list.forEach(({ m, c }, i) => { m.toArray(matrices.array, i * 16); colors.array.set(c, i * 3); });
    for (const [group, far] of [[hi, false], [lo, true]]) {
      const mesh = new THREE.InstancedMesh(wareGeometry(type, far), mat, list.length);
      mesh.instanceMatrix = matrices; mesh.instanceColor = colors; mesh.computeBoundingSphere();
      mesh.name = `ware:${type}${far ? ':lo' : ''}`;
      mesh.receiveShadow = true; mesh.castShadow = !far && SHADOW_TYPES.has(type); mesh.userData.shadowSet = true; // 작은 물건은 그림자 안 드리움 (world.markShadows 건너뜀)
      group.add(mesh);
    }
  }
  const lod = new THREE.LOD(); lod.name = 'gyeongdongWares';
  lod.addLevel(hi, 0); lod.addLevel(lo, HI_TO_LO);
  add(lod);
  // 유리병 · 투명 용기 · 비닐 덮개 (+ 병 속 물)
  if (wares.glass.length) {
    const G = new Merger({ round: false }), W = new Merger({ round: false });
    for (const { it, f } of wares.glass) glassProp(framedMerger(G, f), framedMerger(W, f), it);
    const glass = G.build(toonMat({ vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false }));
    glass.renderOrder = 2; glass.userData.shadowSet = true; add(glass);
    if (!W.empty) { const water = W.build(toonMat({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false })); water.renderOrder = 1; water.userData.shadowSet = true; add(water); }
  }
  // 가격표: 칠판 판 · 받침은 한 덩어리, 글씨는 그림판 하나 (칸마다 값)
  if (wares.cards.length) addCards(ctx, wares.cards);
}

function glassProp(G, W, it) {
  const s = it.shape, P = it.params;
  if (it.type === 'glass') { // 곧은 유리병 + 물
    const [x, y, z] = s.c;
    G.mat(new THREE.CylinderGeometry(P.r, P.r * 0.97, P.h, 16, 1, true), '#e6f6f8', new THREE.Matrix4().makeTranslation(x, y + P.h / 2, z));
    G.cyl(P.r * 0.97, P.r * 0.97, P.f, '#d8eef2', x, y + P.f / 2, z, 16);
    G.mat(new THREE.TorusGeometry(P.r - 0.002, 0.004, 4, 16).rotateX(Math.PI / 2), '#f2fbfc', new THREE.Matrix4().makeTranslation(x, y + P.h, z));
    W.cyl(P.r - P.t - 0.001, P.r - P.t - 0.001, P.h * 0.55, '#bfe7ef', x, y + P.f + P.h * 0.275, z, 14);
  } else if (it.type === 'film') G.box(P.w, 0.002, P.d, '#f4fbff', s.c[0], s.c[1] + 0.001, s.c[2]);
  else if (it.type === 'pack') { const [x, y, z] = s.c; G.box(P.w, P.h, P.d, '#eef8fa', x, y + P.h / 2, z); G.box(P.w + 0.006, 0.008, P.d + 0.006, '#ffffff', x, y + P.h - 0.004, z); }
}

function cardAtlas() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  CARD_LABELS.forEach((text, i) => {
    const x = (i % 4) * 128, y = Math.floor(i / 4) * 128;
    g.fillStyle = '#2f4339'; g.fillRect(x, y, 128, 128);
    g.fillStyle = '#f7f1df'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${text.length > 4 ? 30 : 36}px ${FONT}`; g.fillText(text, x + 64, y + 62);
    g.strokeStyle = 'rgba(247,241,223,0.5)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x + 22, y + 96); g.lineTo(x + 106, y + 96); g.stroke(); // 분필 밑줄
  });
  return canvasTexture(c);
}
/** 가격표 카드: 앞 = 노점 앞(+z) 을 ry 만큼 돌린 쪽 · 판(0.15 × 0.1) · 나무 테 · 받침 · 다리 · 글씨 면. */
function addCards(ctx, cards) {
  const pos = [], uv = [], idx = [];
  for (const { it, f } of cards) {
    const D = framedMerger(ctx.M, f), [x, y, z] = it.p, ry = it.rot[1], c = Math.cos(ry), sn = Math.sin(ry);
    const L = (lx, lz) => [x + lx * c + lz * sn, z - lx * sn + lz * c];
    D.box(0.15, 0.1, 0.012, '#9a6b40', x, y + 0.08, z, ry); // 나무 테 (칠판 판)
    D.box(0.1, 0.012, 0.05, '#7f5534', x, y + 0.006, z, ry); // 받침
    D.box(0.014, 0.022, 0.012, '#7f5534', x, y + 0.021, z, ry); // 다리
    // 글씨 면: 테 앞 0.0065
    const cell = it.params.label, u0 = (cell % 4) / 4, v0 = 1 - (Math.floor(cell / 4) + 1) / 2;
    const base = pos.length / 3;
    for (const [lx, ly, u, v] of [[-0.066, 0.035, u0, v0], [0.066, 0.035, u0 + 0.25, v0], [0.066, 0.125, u0 + 0.25, v0 + 0.5], [-0.066, 0.125, u0, v0 + 0.5]]) {
      const [px, pz] = L(lx, 0.0065), [X, Z] = f.at(px, pz);
      pos.push(X, y + ly, Z); uv.push(u, v);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, toonMat({ map: cardAtlas() })); mesh.userData.shadowSet = true; mesh.receiveShadow = true;
  ctx.add(mesh);
}

function addStall(ctx, stall) {
  const { add } = ctx, f = frame(stall.x, stall.z, stall.rot), M = framedMerger(ctx.M, f);
  M.box(2.15, 0.72, 0.82, WOOD, 0, 0.38, 0);
  M.box(2.25, 0.08, 0.92, WOOD_DARK, 0, 0.77, 0);
  for (const dx of [-1.0, 1.0]) for (const dz of [-0.36, 0.36]) M.box(0.08, 1.85, 0.08, WOOD_DARK, dx, 0.93, dz);
  const awning = stripeTexture(...stall.awning); awning.repeat.set(4, 1);
  const roof = box(2.35, 0.09, 1.22, toonMat({ map: awning }), 0, 1.86, 0, null); roof.name = 'stallAwning';
  const [rx, rz] = f.at(0, 0); roof.position.set(rx, 1.86, rz);
  roof.rotation.order = 'YXZ'; roof.rotation.set(0.08, f.rot, 0); add(roof); // 앞으로 살짝 기운 차양
  addWares(ctx, stall, f);
  const [sx, sz] = f.at(-0.73, 0.86);
  addSign(add, stall.name, sx, 0.34, sz, 0.62, 0.34, '#25342e', '#fff4d6', f.rot);
  // 노점 몸통은 막힘 (돌린 노점은 가로세로를 바꿔서)
  const along = Math.abs(Math.cos(stall.rot)) > 0.5;
  ctx.col(stall.x - (along ? 1.05 : 0.44), stall.x + (along ? 1.05 : 0.44), stall.z - (along ? 0.44 : 1.05), stall.z + (along ? 0.44 : 1.05));
}

// 사기 · 팔기가 있는 부스 (shared/marketBooths.json · 서버 MarketBoothCatalog 와 같은 파일)
const TRADE_BOOTHS = new Set(BOOTHS.booths.filter((b) => b.buys || b.sells?.length).map((b) => b.id));

function addMerchant(ctx, stall) {
  const { world, l, s } = ctx, f = frame(stall.x, stall.z, stall.rot);
  if (stall.id === 'fruit') { // 과일 심부름 청과상 보리가 이 노점 주인 (quest.js) → 매대 오른쪽 끝에 과일 매입 자리
    const [lx, lz] = f.at(1.35, 1.02);
    world.interactables.push({ x: l.x + lx * s, z: l.z + lz * s, r: 0.9, kind: 'marketBooth', booth: 'fruit', label: '🍓 청과 노점에 과일 팔기', name: '청과상 보리', tag: '#d9772e', lines: ['과일을 가져왔어요?'] });
    return;
  }
  const [name, tag, look, line] = MERCHANTS[stall.id];
  const [lx, lz] = f.at(0, 1.02), x = l.x + lx * s, z = l.z + lz * s;
  const def = { name, tag, look, lines: [line, '농부의마켓 광장을 천천히 둘러보세요.'] };
  const npc = new Villager(world, def, x, z, stall.rot); world.villagers.push(npc); // 광장 쪽(손님)을 봄
  const trade = TRADE_BOOTHS.has(stall.id);
  world.interactables.push({ x, z, r: 1.25, kind: trade ? 'marketBooth' : 'dialog', booth: stall.id, label: trade ? `${name}에게 사고팔기` : `${name}에게 말 걸기`, name, tag, lines: def.lines });
}

/** 광장 바닥: 회색빛 베이지 직사각형 블록을 엇갈려 쌓은 보도블록 (단색 면 + 가는 줄눈). */
function pavingTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b9ae9c'; g.fillRect(0, 0, 256, 256); // 줄눈
  const tones = ['#d8cfbf', '#d3c9b8', '#dbd3c4', '#cfc5b3'];
  const bw = 64, bh = 32, gap = 2;
  for (let row = 0; row < 8; row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let col = -1; col < 5; col++) {
      g.fillStyle = tones[(row * 3 + col * 7 + 16) % tones.length];
      g.fillRect(col * bw + off + gap / 2, row * bh + gap / 2, bw - gap, bh - gap);
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function addPaving(ctx) {
  const { add } = ctx, H = P.half, gate = P.entrance.gate;
  // 광장 한 장 + 입구 앞 띠(서쪽 길가까지) — 무늬 좌표를 위치로 정해 이음매 없이 이어짐 (블록 하나 = 0.5 × 0.25 모델 단위)
  const mat = toonMat({ map: pavingTexture() });
  const plane = (x0, x1, z0, z1) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, Math.ceil(x1 - x0), Math.ceil(z1 - z0)).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.03, (z0 + z1) / 2);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2, -pos.getZ(i));
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; add(m);
  };
  plane(-H, H, -H, H);
  plane(-H - 2.95, -H, -gate - 0.6, gate + 0.6); // 옮긴 내부순환로 길가(섬 x 46.6)까지
  // 광장 둘레 낮은 연석 (입구 쪽은 트임)
  for (const [x, z, sx, sz] of [[0, -H + 0.04, 2 * H, 0.08], [0, H - 0.04, 2 * H, 0.08], [H - 0.04, 0, 0.08, 2 * H]]) ctx.M.box(sx, 0.06, sz, '#c9bfae', x, 0.05, z);
}

function addFenceAndTrees(ctx) {
  const { M, tree } = ctx, F = P.fence, H = P.half, gate = P.entrance.gate;
  // 나무 울타리: 북 · 동 · 남 면 전부, 서쪽은 문 양옆
  const rails = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
    for (const y of [0.2, 0.42]) M.box(along ? len : 0.055, 0.055, along ? 0.055 : len, '#9a6b40', (x0 + x1) / 2, y, (z0 + z1) / 2);
    for (let t = 0; t <= len + 1e-6; t += 0.75) M.box(0.06, 0.5, 0.06, '#805936', x0 + ((x1 - x0) * t) / len, 0.25, z0 + ((z1 - z0) * t) / len);
  };
  rails(-F, -F, F, -F); rails(F, -F, F, F); rails(-F, F, F, F); rails(-F, -F, -F, -gate - 0.2); rails(-F, gate + 0.2, -F, F);
  // 과일나무: 울타리 바깥 북 · 남 · 동 줄 (나무 옆 허공에 띄우던 열매 공은 뺌: 나무가 다른 것에 밀려 안 서면 공만 떠 있었음)
  const fruitTrees = [];
  for (let x = -H + 1.03; x <= H - 1; x += 2.15) fruitTrees.push([x, -H + 0.12], [x, H - 0.12]);
  for (let z = -H + 2.1; z <= H - 2.1; z += 2.15) fruitTrees.push([H - 0.12, z]);
  fruitTrees.forEach(([x, z], i) => tree(x, z, i % 2 ? 'round' : 'apple', 0.62));
  // 생울타리: 서쪽 면 (문 양옆) · 모서리 덤불
  for (const [z0, z1] of [[-H + 0.3, -gate - 0.45], [gate + 0.45, H - 0.3]]) {
    for (let z = z0; z <= z1 + 1e-6; z += 0.5) { M.sphere(0.32, '#5c9a58', -H + 0.18, 0.34, z, 0.9, 0.85, 1.1); M.sphere(0.24, '#71aa62', -H + 0.22, 0.52, z + 0.2, 0.9, 0.8, 1); }
  }
  for (const [x, z] of [[-H + 0.3, -H + 0.3], [-H + 0.3, H - 0.3], [H - 0.3, -H + 0.3], [H - 0.3, H - 0.3]]) { M.sphere(0.36, '#5c9a58', x, 0.36, z, 1.2, 0.85, 1.2); M.sphere(0.26, '#71aa62', x + 0.2, 0.5, z, 1.1, 0.8, 1); }
}

function addLightingAndFlags(ctx) {
  const { M, add, world, l, s } = ctx, poles = P.poles;
  poles.forEach(([x, z]) => M.cyl(0.055, 0.065, 2.85, WOOD_DARK, x, 1.42, z, 8));
  // 기둥 고리를 따라 이웃 기둥끼리 처지게 이은 전구줄 (서쪽 문 위도 이음)
  const bulbMat = basic({ color: '#766d58' }); (world.marketBulbMats ||= []).push(bulbMat);
  const points = [], flagPts = [], wires = [];
  for (let i = 0; i < poles.length; i++) {
    const [ax, az] = poles[i], [bx, bz] = poles[(i + 1) % poles.length];
    const a = new THREE.Vector3(ax, 2.72, az), b = new THREE.Vector3(bx, 2.72, bz);
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3((ax + bx) / 2, 2.42, (az + bz) / 2), b]);
    wires.push(new THREE.TubeGeometry(curve, 16, 0.012, 3, false)); // 가는 전선 (선 재질은 섬의 휘는 지평선을 안 따라 다른 자리에 떠 보임 → 관)
    for (let k = 1; k < 7; k++) points.push(curve.getPoint(k / 7));
    for (let k = 1; k < 9; k++) { const p = curve.getPoint(k / 9); flagPts.push(new THREE.Vector3(p.x, p.y - 0.2, p.z)); }
  }
  add(new THREE.Mesh(mergeGeometries(wires), basic({ color: '#4a3a2c' }))); wires.forEach((g) => g.dispose());
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 7, 5), bulbMat, points.length), matrix = new THREE.Matrix4();
  points.forEach((p, i) => { matrix.makeTranslation(p.x, p.y, p.z); bulbs.setMatrixAt(i, matrix); }); bulbs.instanceMatrix.needsUpdate = true; add(bulbs);
  points.forEach((p, i) => {
    if (i % 3) return; // 밤 불빛은 셋에 하나만 (불빛 자리 수 줄임)
    const x = l.x + p.x * s, z = l.z + p.z * s;
    world.glowSpots.push([x, 2.6 * s, z, 0.72, '#ffd36a', [x, z]]);
  });
  // 오방색 삼각 깃발 줄: 전구줄 바로 아래
  const colors = ['#d6423a', '#efc23d', '#3e79c8', '#f7f3e9', '#3e9b58'];
  const per = Math.ceil(flagPts.length / colors.length);
  const flagGeo = new THREE.ConeGeometry(0.12, 0.34, 3), flagSets = colors.map((color) => new THREE.InstancedMesh(flagGeo, toonMat(color), per));
  const flagCounts = colors.map(() => 0), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)), scale = new THREE.Vector3(1, 1, 1);
  flagPts.forEach((p, n) => { const k = n % 5; matrix.compose(p, q, scale); flagSets[k].setMatrixAt(flagCounts[k]++, matrix); });
  flagSets.forEach((mesh, k) => { mesh.count = flagCounts[k]; mesh.instanceMatrix.needsUpdate = true; add(mesh); });
}

/** 정중앙 흰 돌 원형 분수: 넓고 낮은 수반 + 가운데 두 단 받침 · 위 접시에서 물이 넘쳐 흘러내림 · 가장자리는 걸터앉기. */
function addFountain(ctx) {
  const { M, add, world, l, s, colC } = ctx, R = P.fountain.r, RIM = P.fountain.rim;
  // 받침돌 · 낮고 넓은 수반 (가장자리 = 앉을 높이)
  M.cyl(R + 0.2, R + 0.24, 0.06, FST2, 0, 0.05, 0, 48);
  M.geom(new THREE.LatheGeometry([[R - 0.24, 0.06], [R - 0.24, RIM - 0.04], [R - 0.2, RIM], [R - 0.02, RIM], [R, RIM - 0.04], [R, 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 48), FST);
  // 가운데 두 단 받침 (아래 큰 접시 · 위 작은 접시 · 꼭지)
  M.geom(new THREE.LatheGeometry([[0.01, 0.2], [0.36, 0.2], [0.26, 0.36], [0.2, 0.72], [0.24, 0.86], [0.34, 0.92], [0.86, 1.0], [0.9, 1.07], [0.8, 1.09], [0.22, 1.07], [0.15, 1.2], [0.13, 1.38], [0.42, 1.45], [0.45, 1.5], [0.36, 1.52], [0.09, 1.5], [0.08, 1.64], [0.13, 1.7], [0.01, 1.74]].map(([x, y]) => new THREE.Vector2(x, y)), 36), FST);
  const water = toonMat({ color: '#8fd7f2', transparent: true, opacity: 0.88 });
  for (const [r, y] of [[R - 0.25, RIM - 0.07], [0.82, 1.06], [0.4, 1.49]]) { const w = new THREE.Mesh(new THREE.CircleGeometry(r, 40).rotateX(-Math.PI / 2), water); w.position.y = y; add(w); }
  colC(0, 0, R + 0.1);
  // 흘러내리는 물: 위 접시 · 아래 접시 가장자리에서 떨어지는 물막 + 물방울 + 수면 물결 · 꼭지 물줄기
  const spray = basic({ color: '#ffffff', transparent: true, opacity: 0.72, depthWrite: false }); spray.defines = { NO_GRADE: '' };
  const sheet = basic({ color: '#ffffff', transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }); sheet.defines = { NO_GRADE: '' };
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.06, 1, 10, 1, true).translate(0, 0.5, 0), spray); jet.position.y = 1.72; add(jet);
  // 접시 가장자리에서 바로 아래로 떨어지는 짧은 물막 (넓게 퍼지면 유리 덮개처럼 보임)
  const curtains = [[0.88, 0.94, 1.06, 0.62], [0.44, 0.5, 1.49, 1.12]].map(([rt, rb, top, bot]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, top - bot, 40, 1, true), sheet.clone()); m.position.y = (top + bot) / 2; add(m); return m; });
  const DROPS = 42, drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 0), spray, DROPS); drops.frustumCulled = false; add(drops);
  const ripples = [0, 0.5].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.05, 48).rotateX(-Math.PI / 2), basic({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false })); m.position.y = RIM - 0.06; add(m); return m; });
  const dropAt = (i, t) => {
    const top = i < 24, a = (i * 2.399) % (Math.PI * 2), u = (t * (top ? 0.95 : 1.25) + i * 0.137) % 1;
    const [r0, y0, r1, y1, up] = top ? [0.02, 2.05, 0.7, 1.12, 0.3] : [0.9, 1.04, 1.25, RIM - 0.05, 0.06];
    return [Math.cos(a) * (r0 + (r1 - r0) * u), y0 + (y1 - y0) * u + up * 4 * u * (1 - u), Math.sin(a) * (r0 + (r1 - r0) * u)];
  };
  const o = new THREE.Object3D();
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    if (player && Math.hypot(player.x - l.x, player.z - l.z) > 60) return; // 멀면 안 움직임
    jet.scale.set(1, 0.5 + 0.1 * Math.sin(t * 5.3) + 0.05 * Math.sin(t * 13.1), 1);
    curtains.forEach((m, i) => { m.material.opacity = 0.24 + 0.08 * Math.sin(t * 4 + i * 1.7); });
    for (let i = 0; i < DROPS; i++) { const [x, y, z] = dropAt(i, t); o.position.set(x, y, z); o.updateMatrix(); drops.setMatrixAt(i, o.matrix); }
    drops.instanceMatrix.needsUpdate = true;
    ripples.forEach((m, k) => { const u = (t * 0.4 + k * 0.5) % 1; m.scale.setScalar(0.4 + u * (R - 0.35)); m.material.opacity = 0.42 * (1 - u); });
  });
  world.glowSpots?.push([l.x, 1.0 * s, l.z, 2.8, '#bfe6ff', [l.x, l.z]]);
  // 가장자리에 걸터앉기 (밖을 봄) · 여덟 자리: 꽃 화단 십자 통로 끝마다 둘
  for (const a of fountainSeatAngles()) {
    const ry = Math.atan2(Math.cos(a), Math.sin(a)), r = R - 0.1;
    // benchSpot: 앉는 자리 = 가장자리 위 · ry = 앉아서 보는 쪽 (바깥 = 통로) · 부르는 자리는 그 앞 0.45
    world.interactables.push(benchSpot(l.x + Math.cos(a) * r * s, l.z + Math.sin(a) * r * s, ry, RIM * s + 0.02, [0], { label: '분수 가장자리에 앉기' }));
  }
  buildFountainFlowerbed(ctx); // 분수를 둘러싼 꽃 화단 (예전 화분 · 돌 자리)
}

function addFoodZone(ctx) {
  const { M, add, world, l, s } = ctx;
  // 가판대: 남쪽 면을 등지고 광장을 봄
  P.food.carts.forEach(([name, x, color]) => {
    const z = P.half - 0.97;
    M.box(1.25, 0.74, 0.72, WOOD, x, 0.4, z); M.box(1.42, 0.09, 0.9, color, x, 1.55, z);
    for (const dx of [-0.58, 0.58]) M.box(0.07, 1.5, 0.07, WOOD_DARK, x + dx, 0.78, z);
    addSign(add, name, x, 1.18, z - 0.4, 0.62, 0.32, color, '#fff4d6', Math.PI);
    if (name === '호떡') for (let n = 0; n < 7; n++) M.cyl(0.09, 0.09, 0.035, '#d89a43', x - 0.42 + n * 0.14, 0.81, z - 0.37, 12);
    else for (let n = 0; n < 8; n++) { M.box(0.025, 0.55, 0.025, '#a77a4d', x - 0.45 + n * 0.13, 1.02, z - 0.37); M.box(0.12, 0.25, 0.035, '#e1be80', x - 0.45 + n * 0.13, 1.1, z - 0.37, n % 2 ? 0.18 : -0.18); }
    ctx.col(x - 0.66, x + 0.66, z - 0.4, z + 0.4);
  });
  // 파라솔 테이블 · 의자 셋씩 (앉기: 테이블 중심을 보고 앉고 · 일어서면 테이블 반대쪽으로)
  for (const [x, z, color] of P.food.tables) {
    M.cyl(0.52, 0.48, 0.09, '#9a6a43', x, 0.62, z, 16); M.cyl(0.06, 0.07, 1.52, '#8a674b', x, 1.32, z, 8); M.cyl(0, 0.88, 0.48, color, x, 2.02, z, 16);
    ctx.colC(x, z, 0.5);
    for (const [dx, dz, ry] of [[-0.72, 0, Math.PI / 2], [0.72, 0, -Math.PI / 2], [0, -0.72, 0]]) {
      M.box(0.42, 0.08, 0.42, '#9d704b', x + dx, 0.38, z + dz); M.box(0.07, 0.36, 0.07, '#624630', x + dx, 0.18, z + dz);
      world.interactables.push(benchSpot(l.x + (x + dx) * s, l.z + (z + dz) * s, ry, 0.57, [0], { label: '의자에 앉기', table: [l.x + x * s, l.z + z * s] }));
    }
  }
}

function addVendingAndTrash(ctx) {
  const { M, add } = ctx;
  // 입구 맞은편(동쪽 면) 안쪽: 서쪽(광장)을 봄
  for (const [x, z, c, label] of P.vending) {
    M.box(0.58, 1.25, 0.56, c, x, 0.63, z); M.box(0.025, 0.48, 0.4, '#dbeff4', x - 0.3, 0.88, z);
    addSign(add, label, x - 0.31, 0.35, z, 0.28, 0.18, c, '#fff4d6', -Math.PI / 2);
    ctx.col(x - 0.3, x + 0.3, z - 0.3, z + 0.3);
  }
  const [tx, tz] = P.trash;
  M.cyl(0.25, 0.2, 0.62, '#4e6256', tx, 0.31, tz, 10); M.cyl(0.29, 0.29, 0.08, '#35483e', tx, 0.66, tz, 10);
  ctx.colC(tx, tz, 0.28);
}

/** 서쪽 면 가운데 나무 문: 현판은 가로보 앞면(서쪽 · 다가오는 쪽)과 뒷면(동쪽 · 나가는 쪽)에 글씨 · 별은 현판 가운데 위. */
function addEntrance(ctx) {
  const { M, add } = ctx, x = P.entrance.x, gate = P.entrance.gate;
  for (const z of [-gate, gate]) { M.box(0.22, 2.45, 0.22, WOOD_DARK, x, 1.22, z); M.box(0.42, 0.15, 0.42, '#9c724a', x, 0.08, z); }
  M.box(0.28, 0.24, 2 * gate + 0.5, WOOD, x, 2.43, 0);
  // 현판 판 (가로보에 붙은 두꺼운 판) + 양면 글씨판: 판 앞면이 ±x 를 봄 (가로보와 나란히 → 입구에서 정면으로 읽힘)
  //  판 두께(0.4)가 가로보(0.28)보다 두꺼워 글씨판이 가로보 앞에 나옴
  M.box(0.4, 0.66, 2.3, '#a5732f', x, 2.43, 0);
  const tex = signTexture('농부의마켓', { w: 210, h: 58, size: 34, bg: '#d5a34a', fg: '#4e2e1f' });
  for (const side of [-1, 1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.58), toonMat({ map: tex }));
    face.position.set(x + side * 0.205, 2.43, 0); face.rotation.y = side * Math.PI / 2; add(face); // side -1: 서쪽(바깥)을 봄 · +1: 동쪽(안)을 봄
  }
  // 현판 위 별 장식 (현판 가운데)
  ctx.marker(x, 3.05, 0);
  // 문 앞 포장 띠(옮긴 내부순환로 길가까지)는 비움: 길가 벤치 · 가로등 · 덤불 · 나무 · 꽃이 입구를 막지 않게
  const { world, l, s } = ctx;
  for (let lx = x - 2.6; lx <= x + 0.6; lx += 0.85) {
    const c = { x: l.x + lx * s, z: l.z, r: 2.4 };
    world.signSpots.push(c); (world.propClear ||= []).push(c); (world.viewClear ||= []).push(c); (world.flowerClear ||= []).push(c);
  }
}

export function buildGyeongdongMarket(ctx) {
  const { l, s, world, sign, mini } = ctx;
  addPaving(ctx); addEntrance(ctx); addFenceAndTrees(ctx);
  P.stalls.forEach((stall) => addStall(ctx, stall));
  finishWares(ctx);
  addFountain(ctx); addFoodZone(ctx); addVendingAndTrash(ctx); addLightingAndFlags(ctx);
  const signX = P.entrance.x + 0.74; // 문 안쪽 북쪽
  addSign(ctx.add, '오늘의 장터', signX, 0.4, -1.95, 0.92, 0.38, '#25342e', '#fff4d6', Math.PI / 2);
  ctx.M.box(0.06, 0.4, 0.06, WOOD_DARK, signX, 0.2, -1.95);
  P.stalls.forEach((stall) => addMerchant(ctx, stall));
  // 과일 받기 (도토리): 입구 안쪽 남쪽 · 돌아오는 자리는 그 앞
  mini('fruit', '과일 받기 시작', P.entrance.x + 0.69, 2.0, P.entrance.x + 1.19, 1.45, 2.0); // 도토리는 이 둘레 빈자리에 섬 (보리 자리와 겹치지 않게 입구 쪽)
  world.interactables.at(-1).interactionAtHost = true; // 판정 중심은 입구가 아닌 실제 도토리 자리
  sign('농부의마켓', '농부의마켓 (동대문구)', ['청과·채소·건어물·떡·꽃·잡화 노점이 광장을 빙 둘러선 야외 시장이에요.', '가운데 분수는 꽃 화단이 둘러싸고 있어요. 통로를 따라 들어가 분수 가장자리에 걸터앉아 쉬어 가요.', '저녁이면 전구줄과 화단 가로등이 따뜻하게 켜져요.'], P.entrance.x, 0);
  // 청과상 보리는 서버 좌표(청과 노점 앞)에 · 서버를 불러오기 전에도 같은 자리
  world.gyeongdongQuestSpot = { x: l.x + P.fruitSeller[0] * s, z: l.z + P.fruitSeller[1] * s };
}
