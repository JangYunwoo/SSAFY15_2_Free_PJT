import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { benchSpot } from './props.js';
import { basic, rbox, toonMat } from './toon.js';
import { box } from './world.js';
import { signTexture, stripeTexture } from './textures.js';
import { GYEONGDONG_MARKET_PLAN } from './gyeongdongMarketPlan.js';
export { GYEONGDONG_MARKET_PLAN } from './gyeongdongMarketPlan.js';

// Local coordinates are scaled by the landmark scale (1.5). The 15.3 x 5.3
// model therefore fills the 23 x 8 world-space parcel declared in landmarkSites.
const WOOD = '#87552f', WOOD_DARK = '#5f3824', STONE = '#77838b', STONE_BLUE = '#657783';
const MERCHANTS = Object.freeze({
  vegetable: ['채소상 새봄', '#4f9a62', npcLook({ type: 'bunny', fur: '#f4efe4', shirt: '#70bb78', accent: '#fff4dc' }), '오늘 들어온 배추와 무가 아주 싱싱해요.'],
  herb: ['약재상 대추', '#9a5f3f', npcLook({ type: 'bear', fur: '#8b623f', shirt: '#c66e4e', accent: '#ead1a8' }), '인삼과 말린 약초 향을 천천히 맡아 보세요.'],
  dry: ['건어물상 파도', '#397eaa', npcLook({ type: 'cat', fur: '#d8e0e6', shirt: '#5b9fc4', accent: '#ffffff' }), '북어, 멸치, 김을 가지런히 준비했어요.'],
  ricecake: ['떡집 달콩', '#c64e69', npcLook({ type: 'squirrel', fur: '#d79a61', shirt: '#ef8296', accent: '#f8dfc0' }), '오늘 떡은 말랑할 때 먹으면 더 맛있어요!'],
  flower: ['꽃집 노을', '#7754a5', npcLook({ type: 'sheep', fur: '#f2eadf', shirt: '#9b7bd1', accent: '#ffffff' }), '작은 화분 하나면 하루가 환해져요.'],
  sundry: ['잡화상 토리', '#9a7429', npcLook({ type: 'deer', fur: '#b67a4b', shirt: '#d2a84d', accent: '#f3dfc6' }), '바구니와 빗자루, 나무 그릇을 골라 보세요.'],
});

function addSign(add, text, x, y, z, w = 0.72, h = 0.34, bg = '#25342e', fg = '#fff4d6') {
  const mesh = new THREE.Mesh(rbox(w, h, 0.035), toonMat({ map: signTexture(text, { w: 96, h: 44, size: 22, bg, fg }) }));
  mesh.position.set(x, y, z); add(mesh); return mesh;
}

function addJar(add, x, z, scale, color, blue = false) {
  const pts = [new THREE.Vector2(0.22, 0), new THREE.Vector2(0.29, 0.12), new THREE.Vector2(0.34, 0.38), new THREE.Vector2(0.25, 0.58), new THREE.Vector2(0.19, 0.62)];
  const jar = new THREE.Mesh(new THREE.LatheGeometry(pts, 12), toonMat(color));
  jar.position.set(x, 0.07, z); jar.scale.setScalar(scale); add(jar);
  if (blue) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.27 * scale, 0.025 * scale, 5, 18), toonMat('#3f75a4'));
    band.position.set(x, 0.42 * scale, z); band.rotation.x = Math.PI / 2; add(band);
  }
}

function addProduce(M, stall) {
  const y = 0.82, front = stall.z - stall.side * 0.38;
  const crate = (dx, dz = 0, color = '#b77b42') => {
    M.box(0.48, 0.18, 0.4, color, stall.x + dx, y, front + dz);
    for (const sx of [-0.18, 0.18]) M.box(0.035, 0.22, 0.43, '#79502f', stall.x + dx + sx, y + 0.04, front + dz);
  };
  const ball = (dx, dz, color, r = 0.11, yy = y + 0.17) => M.sphere(r, color, stall.x + dx, yy, front + dz);
  if (stall.id === 'fruit') {
    [-0.65, 0, 0.65].forEach((dx, k) => { crate(dx); for (let n = 0; n < 5; n++) ball(dx + (n % 3 - 1) * 0.11, (n > 2 ? 0.08 : -0.05), ['#d94a3c', '#efbd4b', '#ed7d32'][k]); });
    crate(-0.75, 0.62); crate(0.72, 0.58);
  } else if (stall.id === 'vegetable') {
    [-0.65, 0, 0.65].forEach(crate); for (let n = 0; n < 12; n++) ball(-0.72 + (n % 4) * 0.47, (n % 2) * 0.1, n < 4 ? '#dfe9c2' : n < 8 ? '#f5f0dc' : '#d9483d', n < 8 ? 0.14 : 0.07);
    for (let n = 0; n < 7; n++) M.box(0.035, 0.42, 0.035, '#5ca45c', stall.x + 0.45 + n * 0.06, y + 0.28, front + 0.05);
    M.sphere(0.23, '#e0a12e', stall.x - 0.05, y + 0.22, front + 0.06, 1.2, 0.8, 1);
  } else if (stall.id === 'herb') {
    for (let n = 0; n < 6; n++) { const dx = -0.75 + (n % 3) * 0.72, dz = n > 2 ? 0.28 : -0.12; M.cyl(0.24, 0.18, 0.08, '#c99c62', stall.x + dx, y + 0.08, front + dz, 12); ball(dx, dz, n % 3 === 0 ? '#d9c398' : n % 3 === 1 ? '#8f3e35' : '#78845c', 0.1); }
    for (let n = 0; n < 5; n++) { M.box(0.08, 0.52, 0.07, '#7b6844', stall.x - 0.7 + n * 0.35, 1.65 + (n % 2) * 0.12, stall.z); M.box(0.25, 0.08, 0.18, '#78845c', stall.x - 0.7 + n * 0.35, 1.38, stall.z); }
  } else if (stall.id === 'dry') {
    crate(-0.6); crate(0.05); crate(0.7);
    for (let n = 0; n < 10; n++) M.box(0.05, 0.04, 0.32, n < 6 ? '#d7c098' : '#283a32', stall.x - 0.78 + (n % 5) * 0.34, y + 0.2 + (n > 4 ? 0.09 : 0), front);
    for (let n = 0; n < 5; n++) M.box(0.08, 0.48, 0.1, '#d4bd92', stall.x - 0.72 + n * 0.36, 1.55, stall.z, n % 2 ? 0.15 : -0.15);
  } else if (stall.id === 'ricecake') {
    for (let k = 0; k < 4; k++) { M.cyl(0.27, 0.22, 0.05, '#efe2ca', stall.x - 0.75 + k * 0.5, y + 0.08, front, 12); for (let n = 0; n < 5; n++) ball(-0.75 + k * 0.5 + (n - 2) * 0.06, 0, ['#f4d7df', '#d8ebbd', '#f5e8a8', '#e4cfef'][k], 0.055, y + 0.16); }
    M.box(0.58, 0.28, 0.42, '#e8cda6', stall.x + 0.72, y + 0.08, front);
  } else if (stall.id === 'flower') {
    for (let n = 0; n < 9; n++) { const row = Math.floor(n / 3), dx = -0.65 + (n % 3) * 0.55, dz = (row - 1) * 0.22; M.cyl(0.11, 0.08, 0.18, '#b86d48', stall.x + dx, 0.75 + row * 0.18, front + dz, 10); M.sphere(0.13, ['#f07c91', '#f1c34e', '#8ecb80'][n % 3], stall.x + dx, 0.94 + row * 0.18, front + dz); }
    for (let row = 0; row < 3; row++) M.box(1.75 - row * 0.3, 0.12, 0.35, '#9b6741', stall.x, 0.48 + row * 0.2, front + (row - 1) * 0.28);
  } else {
    for (let n = 0; n < 5; n++) M.cyl(0.18 + n * 0.02, 0.14, 0.08, '#c49961', stall.x - 0.75 + n * 0.36, y + 0.08, front, 12);
    for (let n = 0; n < 4; n++) M.box(0.07, 0.7, 0.07, '#8a633e', stall.x - 0.7 + n * 0.42, 1.18, front + 0.12, n % 2 ? 0.18 : -0.18);
    M.box(0.5, 0.22, 0.42, '#c9a46a', stall.x + 0.73, y + 0.08, front); M.cyl(0.18, 0.16, 0.18, '#b98a54', stall.x + 0.73, y + 0.25, front, 12);
    for (let n = 0; n < 3; n++) { M.cyl(0.1, 0.1, 0.62, ['#9e6f42', '#c19a5f', '#796443'][n], stall.x + 0.42 + n * 0.22, y + 0.18, front + 0.28, 10); M.box(0.5, 0.03, 0.04, '#6a4932', stall.x + 0.42 + n * 0.22, y + 0.18, front + 0.28); }
  }
}

function addStall(ctx, stall) {
  const { M, add } = ctx, front = stall.z - stall.side * 0.38;
  M.box(2.15, 0.72, 0.82, WOOD, stall.x, 0.38, stall.z);
  M.box(2.25, 0.08, 0.92, WOOD_DARK, stall.x, 0.77, stall.z);
  for (const dx of [-1.0, 1.0]) for (const dz of [-0.36, 0.36]) M.box(0.08, 1.85, 0.08, WOOD_DARK, stall.x + dx, 0.93, stall.z + dz);
  const awning = stripeTexture(...stall.awning); awning.repeat.set(4, 1);
  const roof = box(2.35, 0.09, 1.22, toonMat({ map: awning }), stall.x, 1.86, stall.z, null);
  roof.rotation.x = stall.side * -0.08; add(roof);
  addProduce(M, stall);
  addSign(add, stall.name, stall.x - 0.73, 0.34, front - stall.side * 0.48, 0.62, 0.34);
}

function addMerchant(ctx, stall) {
  if (stall.id === 'fruit') return; // Quest merchant Bori already owns this stall.
  const { world, l, s } = ctx, [name, tag, look, line] = MERCHANTS[stall.id];
  const x = l.x + stall.x * s, z = l.z + (stall.z - stall.side * 1.02) * s;
  const face = stall.side < 0 ? Math.PI : 0, def = { name, tag, look, lines: [line, '경동시장 광장을 천천히 둘러보세요.'] };
  const npc = new Villager(world, def, x, z, face); world.villagers.push(npc);
  world.interactables.push({ x, z, r: 1.25, kind: stall.id === 'vegetable' ? 'marketFarmShop' : 'dialog', label: `${name}에게 말 걸기`, name, tag, lines: def.lines });
}

function addFenceAndTrees(ctx) {
  const { M, tree } = ctx;
  for (const z of [-2.62, 2.62]) {
    for (let x = -6.9; x <= 7.1; x += 0.75) M.box(0.06, 0.5, 0.06, '#805936', x, 0.25, z);
    M.box(14.4, 0.055, 0.055, '#9a6b40', 0, 0.2, z); M.box(14.4, 0.055, 0.055, '#9a6b40', 0, 0.42, z);
  }
  for (const x of [-7.45, 7.45]) {
    for (let z = -2.25; z <= 2.26; z += 0.75) if (x > 0 || Math.abs(z) > 1.3) M.box(0.06, 0.5, 0.06, '#805936', x, 0.25, z);
    const segments = x < 0 ? [[-1.82, -1.36], [1.82, 1.36]] : [[0, 4.55]];
    for (const [z, depth] of segments) {
      M.box(0.055, 0.055, depth, '#9a6b40', x, 0.2, z); M.box(0.055, 0.055, depth, '#9a6b40', x, 0.42, z);
    }
  }
  for (const [x, z, kind] of [[-6.6, -2.35, 'apple'], [-3.9, -2.35, 'round'], [-1.1, -2.35, 'apple'], [2.0, -2.35, 'round'], [4.7, -2.35, 'apple'], [6.7, -2.2, 'round'], [-6.6, 2.35, 'round'], [-2.8, 2.35, 'apple'], [0.3, 2.35, 'round'], [3.1, 2.35, 'apple'], [6.8, 2.25, 'round']]) tree(x, z, kind, 0.62);
  // Fruit dots make reused trees read as market-border fruit trees.
  for (const [x, z] of [[-6.6, -2.35], [-1.1, -2.35], [4.7, -2.35], [-2.8, 2.35], [3.1, 2.35]]) for (let n = 0; n < 5; n++) M.sphere(0.095, n % 2 ? '#d94a3c' : '#e69a38', x + (n % 3 - 1) * 0.22, 1.05 + (n % 2) * 0.25, z + (n % 2 ? 0.1 : -0.12));
  for (const [x, z] of [[-6.7, -2.5], [4.0, -2.5], [6.1, -2.5], [-6.3, 2.5], [2.7, 2.5], [6.7, 2.5]]) {
    M.sphere(0.28, '#5c9a58', x, 0.3, z, 1.35, 0.8, 1); M.sphere(0.22, '#71aa62', x + 0.22, 0.35, z, 1.2, 0.85, 1);
  }
}

function addLightingAndFlags(ctx) {
  const { M, add, world, l, s } = ctx, poles = [-5.8, -3.2, -0.6, 2.0, 4.6, 6.7];
  poles.forEach((x) => { for (const z of [-2.28, 2.28]) M.cyl(0.055, 0.065, 2.85, WOOD_DARK, x, 1.42, z, 8); });
  const bulbMat = basic({ color: '#766d58' }); (world.marketBulbMats ||= []).push(bulbMat);
  const points = [];
  for (let i = 0; i < poles.length - 1; i++) {
    const a = new THREE.Vector3(poles[i], 2.72, i % 2 ? 2.28 : -2.28), b = new THREE.Vector3(poles[i + 1], 2.72, i % 2 ? -2.28 : 2.28);
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3((a.x + b.x) / 2, 2.52, 0), b]);
    add(new THREE.Line(curve.getPoints(18).length ? new THREE.BufferGeometry().setFromPoints(curve.getPoints(18)) : null, new THREE.LineBasicMaterial({ color: '#4a3a2c' })));
    for (let k = 1; k < 7; k++) points.push(curve.getPoint(k / 7));
  }
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 7, 5), bulbMat, points.length), matrix = new THREE.Matrix4();
  points.forEach((p, i) => { matrix.makeTranslation(p.x, p.y, p.z); bulbs.setMatrixAt(i, matrix); }); bulbs.instanceMatrix.needsUpdate = true; add(bulbs);
  points.forEach((p) => {
    const x = l.x + p.x * s, z = l.z + p.z * s;
    world.glowSpots.push([x, 2.6 * s, z, 0.72, '#ffd36a', [x, z]]);
  });
  const colors = ['#d6423a', '#efc23d', '#3e79c8', '#f7f3e9', '#3e9b58'];
  const flagGeo = new THREE.ConeGeometry(0.12, 0.34, 3), flagSets = colors.map((color) => new THREE.InstancedMesh(flagGeo, toonMat(color), 14));
  const flagCounts = colors.map(() => 0), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI)), scale = new THREE.Vector3(1, 1, 1);
  for (const z of [-2.05, 2.05]) for (let n = 0; n < 35; n++) {
    const k = n % 5, x = -6.3 + n * 0.38; matrix.compose(new THREE.Vector3(x, 2.3 + (n % 2) * 0.05, z), q, scale); flagSets[k].setMatrixAt(flagCounts[k]++, matrix);
  }
  flagSets.forEach((mesh) => { mesh.instanceMatrix.needsUpdate = true; add(mesh); });
}

function addPottery(ctx) {
  const { M, add } = ctx;
  const rug = new THREE.Mesh(new THREE.CylinderGeometry(1.58, 1.58, 0.035, 32), toonMat('#9d4f32')); rug.position.set(1.0, 0.045, 0); add(rug);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.11, 6, 32), toonMat('#d4833f')); ring.position.set(1.0, 0.075, 0); ring.rotation.x = Math.PI / 2; add(ring);
  for (let n = 0; n < 12; n++) { const a = (n / 12) * Math.PI * 2; M.box(0.08, 0.025, 0.55, n % 2 ? '#e0a04c' : '#6f342c', 1 + Math.sin(a) * 0.76, 0.076, Math.cos(a) * 0.76, a); }
  [[0.1, -0.35, 1.05, '#6b3d28'], [0.7, 0.45, 0.9, '#9a5e35'], [1.4, -0.48, 1.15, '#633a2b'], [1.9, 0.4, 0.85, '#eee8d9', true], [2.25, -0.32, 0.75, '#9b633e'], [0.45, 0.7, 0.62, '#eee8d9', true]].forEach((a) => addJar(add, ...a));
  M.box(1.7, 0.32, 0.48, '#9a683c', 1.15, 0.22, 0.92);
  for (let n = 0; n < 7; n++) M.cyl(0.14 + (n % 2) * 0.04, 0.11, 0.07, n % 3 ? '#8a5134' : '#eee8d9', 0.48 + n * 0.22, 0.43, 0.92, 12);
  addSign(add, '옹기', 2.45, 0.44, 1.05, 0.72, 0.38, '#6b422a');
}

function addFoodZone(ctx) {
  const { M, add, world, l, s } = ctx;
  [['호떡', 4.45, '#d77438'], ['어묵', 6.05, '#4a91b8']].forEach(([name, x, color]) => {
    M.box(1.25, 0.74, 0.72, WOOD, x, 0.4, 1.95); M.box(1.42, 0.09, 0.9, color, x, 1.55, 1.95);
    for (const dx of [-0.58, 0.58]) M.box(0.07, 1.5, 0.07, WOOD_DARK, x + dx, 0.78, 1.95);
    addSign(add, name, x, 1.18, 1.55, 0.62, 0.32, color);
    if (name === '호떡') for (let n = 0; n < 7; n++) M.cyl(0.09, 0.09, 0.035, '#d89a43', x - 0.42 + n * 0.14, 0.81, 1.58, 12);
    else for (let n = 0; n < 8; n++) { M.box(0.025, 0.55, 0.025, '#a77a4d', x - 0.45 + n * 0.13, 1.02, 1.58); M.box(0.12, 0.25, 0.035, '#e1be80', x - 0.45 + n * 0.13, 1.1, 1.58, n % 2 ? 0.18 : -0.18); }
  });
  for (const [x, z, color] of [[4.5, 0.45, '#e07b45'], [5.9, 0.35, '#5aa0c9'], [5.3, -0.75, '#e3b442']]) {
    M.cyl(0.52, 0.48, 0.09, '#9a6a43', x, 0.62, z, 16); M.cyl(0.06, 0.07, 1.52, '#8a674b', x, 1.32, z, 8); M.cyl(0, 0.88, 0.48, color, x, 2.02, z, 16);
    for (const [dx, dz] of [[-0.72, 0], [0.72, 0], [0, 0.72]]) { M.box(0.42, 0.08, 0.42, '#9d704b', x + dx, 0.38, z + dz); M.box(0.07, 0.36, 0.07, '#624630', x + dx, 0.18, z + dz); }
    for (const [dx, dz, ry] of [[-0.72, 0, Math.PI / 2], [0.72, 0, -Math.PI / 2], [0, 0.72, Math.PI]]) {
      world.interactables.push(benchSpot(l.x + (x + dx) * s, l.z + (z + dz) * s, ry, 0.57, [0]));
    }
  }
  M.cyl(0.25, 0.2, 0.62, '#4e6256', 6.8, 0.31, 0.6, 10); M.cyl(0.29, 0.29, 0.08, '#35483e', 6.8, 0.66, 0.6, 10);
}

function addEntrance(ctx) {
  const { M, add } = ctx;
  for (const z of [-1.18, 1.18]) { M.box(0.22, 2.45, 0.22, WOOD_DARK, -7.25, 1.22, z); M.box(0.42, 0.15, 0.42, '#9c724a', -7.25, 0.08, z); }
  M.box(0.28, 0.24, 2.75, WOOD, -7.25, 2.43, 0);
  const sign = new THREE.Mesh(rbox(0.12, 0.62, 2.25), toonMat({ map: signTexture('경동시장', { w: 210, h: 58, size: 34, bg: '#d5a34a', fg: '#4e2e1f' }) }));
  sign.position.set(-7.39, 2.43, 0); sign.rotation.y = Math.PI / 2; add(sign);
  // Drink/snack vending machines.
  for (const [z, c, label] of [[-1.78, '#477eb8', '음료'], [1.78, '#d36d49', '과자']]) { M.box(0.56, 1.25, 0.58, c, -6.82, 0.63, z); M.box(0.4, 0.48, 0.025, '#dbeff4', -7.12, 0.88, z); addSign(add, label, -7.14, 0.35, z, 0.28, 0.18, c); }
}

export function buildGyeongdongMarket(ctx) {
  const { M, l, s, world, sign, marker, mini } = ctx;
  // Rounded-looking cobble field: muted base plus flat blue-gray stone patches.
  M.box(15.0, 0.055, 5.1, STONE, 0, 0.015, 0);
  for (let x = -7.1; x <= 7.1; x += 0.55) for (let z = -2.2; z <= 2.2; z += 0.5) if ((Math.round((x + 8) * 10) + Math.round((z + 3) * 10)) % 3 === 0) M.cyl(0.18, 0.22, 0.018, STONE_BLUE, x, 0.052, z, 10, 1, 0.7);
  addEntrance(ctx); addFenceAndTrees(ctx); GYEONGDONG_MARKET_PLAN.stalls.forEach((stall) => addStall(ctx, stall));
  addPottery(ctx); addFoodZone(ctx); addLightingAndFlags(ctx);
  // Small path lanterns, crates, baskets, and pots.
  for (const [x, z] of [[-5.8, -0.75], [-3.8, 0.8], [-1.8, -0.82], [3.15, 0.78], [6.5, -0.78]]) { M.cyl(0.08, 0.1, 0.38, '#3d493e', x, 0.19, z, 8); M.sphere(0.09, '#f4cf73', x, 0.44, z); }
  for (const [x, z] of [[-6.2, 2.1], [3.2, -2.05], [6.7, -1.85]]) { M.box(0.5, 0.34, 0.46, '#a96f3d', x, 0.18, z); M.cyl(0.25, 0.2, 0.16, '#c39a62', x + 0.4, 0.1, z + 0.2, 12); }
  for (const [x, z, c] of [[-5.4, 0.9, '#cf6f55'], [-2.2, 0.95, '#d2a24a'], [3.55, -0.9, '#668fc2']]) { M.cyl(0.15, 0.11, 0.26, '#b76d49', x, 0.13, z, 10); M.sphere(0.18, c, x, 0.38, z); }
  addSign(ctx.add, '오늘의 장터', -3.0, 0.4, 0.92, 0.92, 0.38);
  // Keep stall backs solid while preserving a generous central loop.
  for (const stall of GYEONGDONG_MARKET_PLAN.stalls) ctx.col(stall.x - 1.05, stall.x + 1.05, stall.z - 0.44, stall.z + 0.44);
  ctx.colC(1.0, 0, 1.25); ctx.colC(6.8, 0.6, 0.28);
  GYEONGDONG_MARKET_PLAN.stalls.forEach((stall) => addMerchant(ctx, stall));
  marker(-6.7, 2.9, 0); mini('fruit', '과일 받기 시작', -5.25, -0.75, -4.7, -0.2, 1.55);
  sign('경동시장', '경동시장 (동대문구)', ['청과·채소·약재·건어물·떡·꽃·잡화 노점과 옹기 광장이 어우러진 야외 시장이에요.', '저녁이 되면 광장 위 전구줄이 따뜻하게 켜져요.'], -7.25, 0);
  // Ensure quest owner Bori starts at the fruit stall even before server sync.
  world.gyeongdongQuestSpot = { x: l.x + GYEONGDONG_MARKET_PLAN.fruitSeller[0] * s, z: l.z + GYEONGDONG_MARKET_PLAN.fruitSeller[1] * s };
}
