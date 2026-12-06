// ============================================================
//  2호선 트램 모양 (동숲 기차역 느낌): 크림색 차체 + 연두 지붕 + 초록 띠 + 동그란 창
//  정류장: 타일 승강장 + 민트 난간 + 역 시계 + 알록달록 의자 + 이름판 (고가 승강장은 민트 계단)
//   look 'canopy' (tramStops.js): 골판 처마 + 창살 벽 + 나무 벤치 간이역
//  자리·방향·불빛·상호작용은 railway.js 가 정함 · 여기는 모양만
// ============================================================
import * as THREE from 'three';
import { box } from './world.js';
import { toonMat, basic, solidMat } from './toon.js';
import { canvasTexture, signTexture, FONT } from './textures.js';
import { STOP_TOP, STAIR_Z } from './tramPlan.js';

export const TRAM = {
  body: '#f7efd8', panel: '#ece0c0', panelLine: '#d8c79c',
  roof: '#a9d84f', roofTop: '#c8ea80', green: '#5cb848', lime: '#b9e15e',
  under: '#5b5650', glassDay: '#d4eef6', glassNight: '#ffe7a8',
  white: '#f6f2e8', brass: '#c9a24a', roofSheet: '#d7d2c4', roofTrim: '#c4bdac', stone: '#e8e2d4', stoneDk: '#cfc6b3', wood: '#c98c5a', woodDk: '#a86f45',
  mint: '#5fb5ad', mintDk: '#4a9a93', tile: '#ead3a8', tileDk: '#dcbf8e', edge: '#f3c84b', clock: '#f1e6c6',
};
export const CAR_W = 1.5;
const CAR_L = 2.8;
const WIN_Z = [-0.85, 0, 0.85], WIN_Y = 1.16, WIN_R = 0.19;
// 옆문: 칸 가운데(가운데 창 자리) 양옆에 미닫이 두 짝 · 열리면 한 짝씩 차체 바깥 면을 따라 앞뒤로 밀려남
//  사람은 이 문으로 드나듦 (railway.js 타기·내리기 · firstTutorial.js 도착 장면)
const DOOR_W = 0.6, DOOR_H = 0.98, DOOR_Y = 1.07, DOOR_SLIDE = DOOR_W / 2;

function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const lazy = (make) => { let v = null; return () => (v ||= make()); };

// 차체 옆면 무늬: 창 둘레 오목한 판 3개 · 문 자리 초록 두 줄 · 위쪽 작은 번호·노선 글씨 (창 유리는 따로 · 밤에 불 켜짐)
const sideTexture = lazy(() => {
  const PX = 200, W = 2.5, H = 0.98, [c, ctx] = makeCanvas(W * PX, H * PX);
  const zx = (z) => (z + W / 2) * PX, yy = (y) => (1.6 - y) * PX; // 판 아래 끝 y = 0.62
  for (const z of WIN_Z) {
    ctx.fillStyle = TRAM.panel; ctx.strokeStyle = TRAM.panelLine; ctx.lineWidth = 5;
    rrect(ctx, zx(z) - 0.3 * PX, yy(1.46), 0.6 * PX, 0.6 * PX, 0.14 * PX); ctx.fill(); ctx.stroke();
  }
  ctx.fillStyle = TRAM.green;
  for (const z of [-1.18, -1.1, 1.1, 1.18]) ctx.fillRect(zx(z) - 4, yy(1.5), 8, 0.8 * PX);
  ctx.font = `${0.085 * PX}px ${FONT}`; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#6b6457'; ctx.textAlign = 'left'; ctx.fillText('2015', zx(-1.02), yy(1.53));
  ctx.fillStyle = TRAM.green; ctx.textAlign = 'right'; ctx.fillText('2호선 순환', zx(1.02), yy(1.53));
  return canvasTexture(c);
});

// 앞머리 행선판
const headTexture = lazy(() => signTexture('2호선', { w: 96, h: 32, size: 20, bg: TRAM.green, fg: '#ffffff' }));

// 승강장 타일 (베이지 체크 + 줄눈) · 1장 = 0.4 x 0.4
const tileTexture = lazy(() => {
  const [c, ctx] = makeCanvas(64, 64);
  for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { ctx.fillStyle = (x + y) % 2 ? TRAM.tileDk : TRAM.tile; ctx.fillRect(x * 32, y * 32, 32, 32); }
  ctx.strokeStyle = 'rgba(150,110,70,0.35)'; ctx.lineWidth = 2;
  for (let i = 0; i <= 64; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 64); ctx.moveTo(0, i); ctx.lineTo(64, i); ctx.stroke(); }
  const t = canvasTexture(c, true); return t;
});

// 역 시계 판 (숫자 대신 눈금 · 앞뒤가 뒤집혀 보여도 괜찮게)
const clockTexture = lazy(() => {
  const S = 128, [c, ctx] = makeCanvas(S, S), m = S / 2;
  ctx.fillStyle = '#fffaf0'; ctx.beginPath(); ctx.arc(m, m, m - 2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6b5a45';
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2, r = m - 14, big = k % 3 === 0;
    ctx.beginPath(); ctx.arc(m + Math.sin(a) * r, m - Math.cos(a) * r, big ? 5 : 3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = '#4e4133'; ctx.lineCap = 'round';
  const hand = (a, len, w) => { ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(m, m); ctx.lineTo(m + Math.sin(a) * len, m - Math.cos(a) * len); ctx.stroke(); };
  hand((10 / 12) * Math.PI * 2 + 0.08, 30, 7); hand((2 / 12) * Math.PI * 2, 44, 5);
  ctx.fillStyle = '#c9a85a'; ctx.beginPath(); ctx.arc(m, m, 5, 0, Math.PI * 2); ctx.fill();
  return canvasTexture(c);
});

// ---------- 열차 한 칸 (앞이 +z) · win = 창 유리 재질 (밤에 색만 바꿈) ----------
export function makeTramCar(front, win, { cutoutDoor = false } = {}) {
  const g = new THREE.Group();
  box(1.26, 0.2, 2.4, TRAM.under, 0, 0.3, 0, g);                        // 대차
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.9, 0.9]) {
    const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12), toonMat('#4a4a4a'));
    wh.rotation.z = Math.PI / 2; wh.position.set(sx, 0.24, sz); g.add(wh);
  }
  // 튜토리얼 가운데 칸은 실제 문 구멍을 낸다. 통짜 차체면 문짝을 열어도 캐릭터가 차체 뒤에 가려진다.
  const shell = cutoutDoor ? [
    box(CAR_W, 0.23, CAR_L, TRAM.body, 0, 0.465, 0, g),
    box(CAR_W, 0.09, CAR_L, TRAM.body, 0, 1.605, 0, g),
    ...[-1, 1].map((side) => box(CAR_W, 0.98, 1.1, TRAM.body, 0, 1.07, side * 0.85, g)),
  ] : [box(CAR_W, 1.3, CAR_L, TRAM.body, 0, 1.0, 0, g)]; // 차체 (0.35 ~ 1.65), 문 폭 0.6
  for (const piece of shell) piece.userData.filmingShell = true; // 탑승 시점에서는 카메라 앞의 불투명 차체만 잠시 숨김
  box(CAR_W + 0.02, 0.16, CAR_L + 0.02, TRAM.green, 0, 0.47, 0, g);    // 아래 초록 띠
  box(CAR_W + 0.02, 0.05, CAR_L + 0.02, TRAM.lime, 0, 0.66, 0, g);     // 창 아래 연두 줄
  box(1.42, 0.18, CAR_L + 0.08, TRAM.roof, 0, 1.72, 0, g);             // 연두 지붕
  box(1.08, 0.08, CAR_L - 0.2, TRAM.roofTop, 0, 1.84, 0, g);
  for (const sz of [-0.7, 0.7]) box(0.5, 0.1, 0.3, '#7f786c', 0, 1.92, sz, g); // 지붕 환풍기
  // 옆면 무늬 + 동그란 창
  const sideMat = toonMat({ map: sideTexture(), transparent: true, alphaTest: 0.5 });
  const sideGeo = new THREE.PlaneGeometry(2.5, 0.98);
  const leaves = {}, backdrops = {}, sidePanels = {}, paneGeo = new THREE.PlaneGeometry(0.16, 0.34);
  const glass = new THREE.CircleGeometry(WIN_R, 20), rim = new THREE.TorusGeometry(WIN_R, 0.035, 6, 20), rimMat = toonMat(TRAM.panelLine);
  for (const sx of [-1, 1]) {
    const p = new THREE.Mesh(sideGeo, sideMat); p.position.set(sx * (CAR_W / 2 + 0.006), 1.11, 0); p.rotation.y = sx * Math.PI / 2; p.userData.filmingSidePanel = true; g.add(p);
    sidePanels[sx] = p;
    for (const z of WIN_Z) {
      if (z === 0) continue; // 가운데는 문
      const w = new THREE.Mesh(glass, win); w.position.set(sx * (CAR_W / 2 + 0.012), WIN_Y, z); w.rotation.y = sx * Math.PI / 2; g.add(w);
      const r = new THREE.Mesh(rim, rimMat); r.position.copy(w.position); r.rotation.y = sx * Math.PI / 2; g.add(r);
    }
    // 문: 초록 문틀 + 어두운 문 안쪽(열렸을 때 보임) + 크림색 문짝 두 짝 (위쪽에 세로로 긴 창)
    if (cutoutDoor) {
      for (const z of [-1, 1]) box(0.03, DOOR_H + 0.08, 0.05, TRAM.green, sx * (CAR_W / 2 + 0.01), DOOR_Y, z * (DOOR_W / 2 + 0.025), g);
      for (const y of [-1, 1]) box(0.03, 0.05, DOOR_W + 0.1, TRAM.green, sx * (CAR_W / 2 + 0.01), DOOR_Y + y * (DOOR_H / 2 + 0.025), 0, g);
    } else box(0.03, DOOR_H + 0.08, DOOR_W + 0.1, TRAM.green, sx * (CAR_W / 2 + 0.01), DOOR_Y, 0, g);
    backdrops[sx] = box(0.03, DOOR_H, DOOR_W, '#4b4640', sx * (CAR_W / 2 + 0.022), DOOR_Y, 0, g);
    leaves[sx] = [-1, 1].map((dir) => {
      const leaf = new THREE.Group(), z0 = dir * DOOR_W / 4;
      leaf.position.set(sx * (CAR_W / 2 + 0.045), DOOR_Y, z0);
      leaf.userData = { z0, dir };
      box(0.03, DOOR_H - 0.02, DOOR_W / 2 - 0.01, TRAM.body, 0, 0, 0, leaf);
      const pane = new THREE.Mesh(paneGeo, win); pane.position.set(sx * 0.017, 0.16, 0); pane.rotation.y = sx * Math.PI / 2; leaf.add(pane);
      g.add(leaf);
      return leaf;
    });
  }
  g.userData.doors = leaves;
  if (cutoutDoor) { g.userData.doorBackdrops = backdrops; g.userData.doorSidePanels = sidePanels; }
  if (front) {
    const fz = CAR_L / 2 + 0.01;
    const shield = new THREE.Mesh(new THREE.PlaneGeometry(1.08, 0.46), win); shield.position.set(0, 1.18, fz + 0.005); g.add(shield);
    const head = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.2), toonMat({ map: headTexture() })); head.position.set(0, 1.53, fz + 0.005); g.add(head);
    for (const sx of [-0.5, 0.5]) {
      box(0.05, 1.0, 0.02, TRAM.green, sx * 1.36, 1.05, fz, g);       // 앞면 초록 세로줄
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), basic({ color: '#fff1c8' })); lamp.position.set(sx, 0.78, fz); g.add(lamp);
    }
    // 지붕 위 짙은 틀 (동숲 기차 지붕 손잡이처럼)
    for (const sx of [-0.4, 0.4]) box(0.05, 0.22, 0.05, '#55504a', sx, 1.99, 0.3, g);
    box(0.86, 0.05, 0.07, '#55504a', 0, 2.1, 0.3, g);
  }
  // 캐릭터 앞을 지나가도 뚫어 보이지 않게 (toon.js 투과 때문에 차체가 듬성듬성 비어 보였음)
  //  창 유리(win)는 모든 칸이 같이 밤 색으로 바뀌어야 해서 복사하지 않고 그 재질에 바로 표시
  win.defines = { ...win.defines, NO_SEETHROUGH: '' };
  g.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(solidMat) : solidMat(o.material); });
  return g;
}

// 옆문 열기: open 0(닫힘) ~ 1(활짝) · side = 열 쪽 (칸의 +x 쪽 1 · -x 쪽 -1 · 0 이면 양쪽 다 닫힘)
export function setTramDoors(car, open, side) {
  const doors = car.userData.doors;
  if (!doors) return;
  for (const sx of [-1, 1]) for (const leaf of doors[sx]) {
    const { z0, dir } = leaf.userData;
    leaf.position.z = z0 + dir * DOOR_SLIDE * (sx === side ? open : 0);
  }
  // 컷신 열차만: 열린 문 뒤의 검은 판을 치워, 차체의 문 구멍을 통해 사람이 보이게 한다.
  for (const sx of [-1, 1]) {
    const show = !(sx === side && open > 0);
    if (car.userData.doorBackdrops?.[sx]) car.userData.doorBackdrops[sx].visible = show;
    if (car.userData.doorSidePanels?.[sx]) car.userData.doorSidePanels[sx].visible = show;
  }
}

// 처마 역 (시골 간이역 느낌): 골판 지붕 + 놋쇠 머리 기둥 + 바깥쪽 창살 벽(나가는 곳은 비움) + 나무 벤치 + 꽃 상자 + 매달린 이름판 · 반환: 전구 자리
const EAVE = 1.45; // 승강장 바닥에서 처마 끝까지
function buildCanopy(g, side, gap, signMats) {
  const out = -side, TOP = STOP_TOP, y0 = TOP + EAVE;
  // 지붕: 완만한 원통 조각 (골판 줄무늬, 축은 z · 볼록한 쪽이 위 · 처마 끝 높이 y0) + 양쪽 테두리
  const R = 1.7, half = Math.asin(0.68 / R);
  const roofTex = corrugatedTexture().clone(); roofTex.needsUpdate = true; roofTex.repeat.set(1, 20);
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 4.2, 16, 1, true, -half, half * 2), toonMat({ map: roofTex, side: THREE.DoubleSide }));
  roof.rotation.x = -Math.PI / 2; roof.position.y = y0 - R * Math.cos(half); g.add(roof);
  for (const sx of [-1, 1]) box(0.06, 0.06, 4.24, TRAM.roofTrim, sx * 0.68, y0, 0, g);
  // 기둥: 선로 쪽 3개 + 벽 끝 (놋쇠 머리)
  const postMat = toonMat(TRAM.white), cap = toonMat(TRAM.brass);
  const post = (x, z) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, EAVE, 10), postMat); p.position.set(x, TOP + EAVE / 2, z); g.add(p);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.14, 10), cap); c.position.set(x, y0 + 0.1, z); g.add(c);
  };
  for (const z of [-1.8, 0, 1.8]) post(side * 0.27, z);
  // 바깥쪽 벽: 아래 나무 판자 + 위 흰 창살 (나가는 곳 gap 은 비움) + 벽 앞 나무 벤치
  const wx = out * 0.34, winMat = toonMat({ map: windowTexture(), transparent: true, alphaTest: 0.5, side: THREE.DoubleSide }), slat = toonMat({ map: slatTexture() });
  for (const [z0, z1] of [[-1.96, gap[0]], [gap[1], 1.96]]) {
    const L = z1 - z0; if (L < 0.3) continue;
    const zc = (z0 + z1) / 2;
    const low = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, L), slat); low.position.set(wx, TOP + 0.3, zc); g.add(low);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(L, 0.78), winMat); win.position.set(wx, TOP + 1.0, zc); win.rotation.y = Math.PI / 2; g.add(win);
    for (const z of [z0, z1]) post(wx, z);
    const bl = Math.min(1.0, L - 0.2);
    box(0.26, 0.05, bl, TRAM.wood, out * 0.16, TOP + 0.24, zc, g);
    for (const d of [-1, 1]) box(0.2, 0.22, 0.05, TRAM.woodDk, out * 0.16, TOP + 0.11, zc + d * (bl / 2 - 0.08), g);
  }
  // 꽃 상자 (끝 쪽, 선로 쪽 기둥 옆)
  const fz = 1.55;
  box(0.22, 0.16, 0.36, TRAM.woodDk, side * 0.06, TOP + 0.08, fz, g);
  ['#f6a5c0', '#ffffff', '#f7d26a', '#f6a5c0', '#d9a6f0'].forEach((col, k) => {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), toonMat(col));
    f.position.set(side * 0.06 + ((k % 2) - 0.5) * 0.1, TOP + 0.2, fz - 0.12 + k * 0.06); g.add(f);
  });
  // 이름판: 처마 밑에 매달림 (짧은 줄 두 개) · 종 모양 등
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.8), signMats); sign.position.set(0, y0 - 0.22, 0.9); g.add(sign);
  for (const d of [-0.3, 0.3]) box(0.02, 0.1, 0.02, '#6b6457', 0, y0 - 0.02, 0.9 + d, g);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.12, 14, 1, true), toonMat({ color: TRAM.brass, side: THREE.DoubleSide })); shade.position.set(0, y0 - 0.06, -0.9); g.add(shade);
  return [0, y0 - 0.14, -0.9];
}

// 처마 역 바닥: 밝은 돌 판석
const slabTexture = lazy(() => {
  const [c, ctx] = makeCanvas(64, 64);
  ctx.fillStyle = TRAM.stone; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ddd5c4'; ctx.fillRect(32, 0, 32, 32); ctx.fillRect(0, 32, 32, 32);
  ctx.strokeStyle = 'rgba(120,105,85,0.35)'; ctx.lineWidth = 2;
  for (let i = 0; i <= 64; i += 32) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 64); ctx.moveTo(0, i); ctx.lineTo(64, i); ctx.stroke(); }
  return canvasTexture(c, true);
});
// 골판 지붕 줄무늬
const corrugatedTexture = lazy(() => {
  const [c, ctx] = makeCanvas(16, 16);
  ctx.fillStyle = TRAM.roofSheet; ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = '#bdb7a8'; ctx.fillRect(0, 10, 16, 4);
  return canvasTexture(c, true);
});
// 흰 창살 창 (4 x 2 칸, 유리는 비움)
const windowTexture = lazy(() => {
  const [c, ctx] = makeCanvas(128, 96);
  ctx.strokeStyle = '#fbf8f0'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, 120, 88);
  ctx.lineWidth = 6; ctx.beginPath();
  for (const x of [32, 64, 96]) { ctx.moveTo(x, 4); ctx.lineTo(x, 92); }
  ctx.moveTo(4, 48); ctx.lineTo(124, 48); ctx.stroke();
  return canvasTexture(c);
});
// 세로 나무 판자
const slatTexture = lazy(() => {
  const [c, ctx] = makeCanvas(64, 32);
  for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? TRAM.wood : TRAM.woodDk; ctx.fillRect(i * 8, 0, 8, 32); }
  return canvasTexture(c);
});

// ---------- 정류장 (긴 쪽이 +z · 선로는 +x*side 쪽 · H > 0 이면 고가 + 바깥쪽 계단) ----------
//  stairRun: 고가 계단 가로 길이 / 높이 (tramPlan.STAIR_RUN) · 반환: { group, bulb: [x, y, z] (그룹 안 자리) }
export function makeStop(name, side, H, stairRun, look = 'basic') {
  const g = new THREE.Group(), out = -side, TOP = STOP_TOP, canopy = look === 'canopy';
  // 바닥: 판 + 타일(처마 역은 돌 판석) + 선로 쪽 노란 점자 줄 + 아래 띠
  box(0.8, TOP, 4.0, canopy ? TRAM.stone : TRAM.body, 0, TOP / 2, 0, g);
  box(0.84, 0.05, 4.04, canopy ? TRAM.stoneDk : TRAM.green, 0, 0.03, 0, g);
  const tile = (canopy ? slabTexture() : tileTexture()).clone(); tile.needsUpdate = true; tile.repeat.set(0.76 / 0.4, 3.96 / 0.4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 3.96), toonMat({ map: tile }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = TOP + 0.004; g.add(floor);
  box(canopy ? 0.12 : 0.08, 0.012, 3.96, TRAM.edge, side * (canopy ? 0.31 : 0.33), TOP + 0.008, 0, g);

  // 난간: 양 끝 + (기본 역) 바깥쪽 긴 변 · 나가는 곳은 비움 (땅 높이는 가운데, 고가는 계단 자리)
  const gap = H > 0 ? [-1.65, -0.75] : [-0.65, 0.65];
  const rails = [], fx = out * 0.36;
  if (!canopy) rails.push([fx, -1.96, fx, gap[0]], [fx, gap[1], fx, 1.96]);
  for (const z of [-1.96, 1.96]) rails.push([-0.36, z, 0.36, z]);
  const mint = toonMat(TRAM.mint), railMat = canopy ? toonMat(TRAM.white) : mint;
  for (const [x0, z0, x1, z1] of rails) {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 0.5));
    for (let k = 0; k <= n; k++) { const u = k / n; box(0.06, 0.5, 0.06, railMat, x0 + (x1 - x0) * u, TOP + 0.25, z0 + (z1 - z0) * u, g); }
    for (const y of [0.3, 0.52]) {
      const r = box(x1 === x0 ? 0.04 : len, 0.05, z1 === z0 ? 0.04 : len, railMat, (x0 + x1) / 2, TOP + y, (z0 + z1) / 2, g);
      r.castShadow = false;
    }
  }
  const creamMat = toonMat(TRAM.clock);
  const tex = signTexture(name, { w: 128, h: 48, size: 24, bg: TRAM.green, fg: '#ffffff' });
  const frame = toonMat(TRAM.body), signMats = [toonMat({ map: tex }), toonMat({ map: tex }), frame, frame, frame, frame];
  let bulb;
  if (canopy) bulb = buildCanopy(g, side, gap, signMats);
  else {
    // 의자 두 개 (분홍·민트, 선로 쪽을 봄)
    for (const [z, col] of [[0.95, '#f2849a'], [1.32, '#57c2b8']]) {
      const c = new THREE.Group(); c.position.set(out * 0.12, TOP, z); c.rotation.y = side * Math.PI / 2; g.add(c);
      box(0.04, 0.2, 0.04, '#8c8a86', 0, 0.1, 0, c);
      box(0.3, 0.06, 0.28, col, 0, 0.23, 0, c);
      const back = box(0.3, 0.32, 0.06, col, 0, 0.42, -0.13, c); back.rotation.x = -0.18;
    }
    // 역 시계 (크림 기둥 + 둥근 판, 선로 쪽과 바깥쪽 양면)
    const cz = -1.72, clockMat = toonMat({ map: clockTexture() });
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.12, 12), creamMat); foot.position.set(0, TOP + 0.06, cz); g.add(foot);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.9, 10), creamMat); post.position.set(0, TOP + 0.95, cz); g.add(post);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 24), [creamMat, clockMat, clockMat]);
    face.rotation.z = Math.PI / 2; face.position.set(0, TOP + 2.1, cz); g.add(face);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 24), toonMat('#e3cf96'));
    ring.rotation.y = Math.PI / 2; ring.position.copy(face.position); g.add(ring);
    // 이름판: 민트 기둥 + 초록 판 + 위 전구
    const pz = 1.72;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 8), toonMat(TRAM.mintDk)); pole.position.set(0, 0.95, pz); g.add(pole);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 1.2), signMats); sign.position.set(0, 1.95, pz); g.add(sign);
    bulb = [0, 2.25, pz];
  }

  if (H > 0) {
    // 다리 기둥 (크림)
    for (const lz of [-1.7, 1.7]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, H, 8), creamMat); leg.position.set(0, -H / 2, lz); g.add(leg); }
    // 민트 계단: 승강장 바깥 끝 → 땅 · 계단 덩어리(크림) + 민트 디딤판 + 양옆 손잡이
    const run = H * stairRun, n = Math.max(3, Math.round((H + TOP) / 0.16)), rise = (H + TOP) / n, dx = run / n, sz = STAIR_Z;
    for (let k = 0; k < n; k++) {
      const top = TOP - (k + 1) * rise, x = out * (0.4 + dx * (k + 0.5)), h = top + H;
      if (h <= 0.01) continue;
      box(dx + 0.01, h, 0.76, TRAM.body, x, top - h / 2, sz, g);
      box(dx + 0.01, 0.025, 0.8, TRAM.mint, x, top + 0.012, sz, g);
    }
    const L = Math.hypot(run, H + TOP), ang = Math.atan2(H + TOP, run);
    for (const s of [-1, 1]) {
      const hr = box(L, 0.05, 0.05, mint, out * (0.4 + run / 2), TOP - (H + TOP) / 2 + 0.5, sz + s * 0.4, g);
      hr.rotation.z = -out * ang;
      for (const [x, y] of [[0.4, TOP], [0.4 + run, -H]]) box(0.06, 0.5, 0.06, mint, out * x, y + 0.25, sz + s * 0.4, g);
    }
  }
  return { group: g, bulb };
}
