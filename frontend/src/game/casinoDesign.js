import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { toonMat } from './toon.js';
import { canvasTexture } from './textures.js';

export const CASINO_DESIGNS = Object.freeze([
  Object.freeze({ id: 'palace', name: '그랜드 팰리스', subtitle: '붉은 융단 · 금빛 아치 · 중앙 산책로',
    wall: '#e7d5ae', panel: '#711c31', rug: '#850f29', ink: '#d5ac65', stone: '#e7dcc5', dark: '#392630', gold: '#bf8e41', background: '#d7c9b0' }),
  Object.freeze({ id: 'salon', name: '아이보리 살롱', subtitle: '밝은 대리석 · 로제트 · 곡선 캐노피',
    wall: '#f2e7cd', panel: '#c9b18a', rug: '#a23241', ink: '#e1bd81', stone: '#f0e6d4', dark: '#5c3038', gold: '#c39c5b', background: '#e7ddcb' }),
  Object.freeze({ id: 'deco', name: '버건디 아르데코', subtitle: '버건디 벨벳 · 검정 대리석 · 기하학 몰딩',
    wall: '#352b36', panel: '#691c32', rug: '#51182c', ink: '#b99452', stone: '#363037', dark: '#211e29', gold: '#c19a55', background: '#29252e' }),
]);

export function casinoDesign(raw) {
  return CASINO_DESIGNS.find(({ id }) => id === raw) ?? null;
}

export const CASINO_DESIGN_COLUMNS = Object.freeze(
  [-20.5, 20.5].flatMap((x) => [-12, -1, 11].map((z) => Object.freeze({ x, z, radius: 0.65 }))),
);
export const CASINO_DESIGN_COUNTER = Object.freeze({ x0: -3.7, x1: 3.7, z0: -14.8, z1: -13.1 });
export const DECO_LOUNGE_SHIFT_X = 6.1;
export const CASINO_DESIGN_LOUNGE = Object.freeze([
  Object.freeze({ x0: -19, x1: -13.2, z0: 9.4, z1: 11.1 }),
  Object.freeze({ x0: -19, x1: -13.2, z0: 4.7, z1: 6.4 }),
  Object.freeze({ shape: 'circle', x: -16.1, z: 7.8, radius: 0.9 }),
]);

const gameRugs = [
  { width: 12.2, depth: 17, x: -14.5, z: -5.3 },
  { width: 20.2, depth: 27.5, x: 10.2, z: 0.2 },
  { width: 9.4, depth: 8.5, x: -15.5, z: 8.3 },
];
export const CASINO_DESIGN_RUGS = Object.freeze(Object.fromEntries(CASINO_DESIGNS.map(({ id }) => [id,
  Object.freeze([...(id === 'deco' ? [{ ...gameRugs[2], width: gameRugs[2].width + 1.2, x: gameRugs[2].x + DECO_LOUNGE_SHIFT_X - 0.6 }] : gameRugs), ...(id === 'salon'
    ? [{ width: 4.4, depth: 4.4, x: -3.7, z: 8, turn: Math.PI / 4, runner: true }]
    : id === 'deco' ? [{ width: 4.2, depth: 28.2, x: 0, z: 0.7, runner: true }] : [{ width: 4.2, depth: 23, x: -3.7, z: 0, runner: true },
      { width: 5.8, depth: 2.5, x: -2.9, z: 12.8 }])].map((rug) => Object.freeze({ turn: 0, ...rug }))),
])));

function ornament(ctx, x, y, radius, theme, deco) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 2;
  for (let i = 0; i < (deco ? 4 : 8); i++) {
    ctx.rotate(Math.PI / (deco ? 2 : 4));
    ctx.beginPath();
    if (deco) {
      ctx.moveTo(0, -radius); ctx.lineTo(radius * 0.35, 0); ctx.lineTo(0, radius * 0.22);
      ctx.lineTo(-radius * 0.35, 0); ctx.closePath();
    } else {
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-radius * 0.6, -radius * 0.5, -radius * 0.35, -radius, 0, -radius);
      ctx.bezierCurveTo(radius * 0.35, -radius, radius * 0.6, -radius * 0.5, 0, 0);
    }
    ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(0, 0, radius * 0.18, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function rugTexture(theme, runner = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 1024;
  const c = canvas.getContext('2d');
  c.fillStyle = theme.rug; c.fillRect(0, 0, 768, 1024);
  c.strokeStyle = '#ffffff0b'; c.lineWidth = 1;
  for (let i = -1024; i < 1800; i += 18) {
    c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 1024, 1024); c.stroke();
    c.beginPath(); c.moveTo(i, 0); c.lineTo(i - 1024, 1024); c.stroke();
  }
  c.strokeStyle = theme.ink;
  for (const [inset, width] of [[12, 5], [27, 2], [58, 3], [65, 1]]) {
    c.lineWidth = width; c.strokeRect(inset, inset, 768 - inset * 2, 1024 - inset * 2);
  }
  for (let y = 88; y < 990; y += 54) {
    ornament(c, 42, y, 12, theme, true); ornament(c, 726, y, 12, theme, true);
  }
  for (let x = 90; x < 710; x += 54) {
    ornament(c, x, 42, 12, theme, true); ornament(c, x, 982, 12, theme, true);
  }
  for (let y = 150; y < 980; y += 150) {
    for (let x = 136; x < 700; x += 124) ornament(c, x, y, 22, theme, theme.id === 'deco');
  }
  c.fillStyle = theme.rug;
  c.beginPath(); c.ellipse(384, 512, runner ? 172 : 142, 200, 0, 0, Math.PI * 2); c.fill();
  for (const r of [128, 141, 155]) {
    c.lineWidth = r === 141 ? 4 : 1;
    c.beginPath(); c.ellipse(384, 512, r, r * 1.35, 0, 0, Math.PI * 2); c.stroke();
  }
  ornament(c, 384, 512, 112, theme, theme.id === 'deco');
  for (const y of [270, 754]) ornament(c, 384, y, 42, theme, theme.id === 'deco');
  return canvasTexture(canvas);
}

function marbleTexture(theme) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d');
  c.fillStyle = theme.stone; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 28; i++) {
    c.strokeStyle = theme.id === 'deco' ? '#c5bca510' : '#88786812';
    c.lineWidth = 1 + i % 3;
    const x = (i * 137) % 700 - 100;
    c.beginPath(); c.moveTo(x, 0);
    c.bezierCurveTo(x + 220, 150, x - 140, 350, x + 180, 512); c.stroke();
  }
  c.strokeStyle = theme.id === 'deco' ? '#ccb88930' : '#88786735';
  c.lineWidth = 2; c.strokeRect(1, 1, 510, 510);
  const texture = canvasTexture(canvas, true);
  texture.repeat.set(11, 8);
  return texture;
}

function textTexture(lines, theme) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 256;
  const c = canvas.getContext('2d');
  c.fillStyle = theme.dark; c.fillRect(0, 0, 1024, 256);
  c.strokeStyle = theme.gold; c.lineWidth = 4; c.strokeRect(10, 10, 1004, 236);
  c.lineWidth = 1; c.strokeRect(20, 20, 984, 216);
  c.fillStyle = '#f6dfaa'; c.textAlign = 'center'; c.textBaseline = 'middle';
  lines.forEach((line, i) => {
    c.font = `${i === 0 ? '600 62px Georgia' : '26px sans-serif'}`;
    c.fillText(line, 512, lines.length === 1 ? 128 : 104 + i * 75);
  });
  return canvasTexture(canvas);
}

export function buildCasinoDesign(scene, theme, { halfX, halfZ }) {
  const mats = new Map(), geos = new Map();
  const wallArtwork = theme.id === 'deco' ? new THREE.Texture() : null;
  if (wallArtwork && typeof window !== 'undefined') {
    new THREE.ImageLoader().load(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/burgundy-gilded-panel-v1.webp`, (image) => {
      wallArtwork.image = image;
      wallArtwork.needsUpdate = true;
    });
  }
  if (wallArtwork) { wallArtwork.colorSpace = THREE.SRGBColorSpace; wallArtwork.anisotropy = 4; }
  const wallArtworkMaterial = wallArtwork ? toonMat({ map: wallArtwork }) : null;
  const deskArt = new Map();
  if (theme.id === 'deco') for (const file of ['cashier-relief-v1.webp', 'cashier-sign-v1.webp', 'chip-face-v1.webp', 'sofa-velvet-v1.webp', 'lounge-marble-v1.webp']) {
    const texture = new THREE.Texture();
    texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
    if (typeof window !== 'undefined') new THREE.ImageLoader().load(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/${file}`, (image) => {
      texture.image = image; texture.needsUpdate = true;
    });
    deskArt.set(file, toonMat({ map: texture }));
  }
  const mat = (color) => {
    if (!mats.has(color)) mats.set(color, toonMat(color));
    return mats.get(color);
  };
  const geo = (key, make) => {
    if (!geos.has(key)) geos.set(key, make());
    return geos.get(key);
  };
  const mesh = (geometry, material, x, y, z, wall) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
    if (wall) m.userData.casinoWall = wall;
    scene.add(m); return m;
  };
  const box = (w, h, d, color, x, y, z, wall) => mesh(
    geo(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d)), mat(color), x, y, z, wall);
  const cylinder = (r, h, color, x, y, z) => mesh(
    geo(`cyl:${r}:${h}`, () => new THREE.CylinderGeometry(r, r, h, 24)), mat(color), x, y, z);
  const ring = (r, tube, color, x, y, z) => {
    const m = mesh(geo(`ring:${r}:${tube}`, () => new THREE.TorusGeometry(r, tube, 6, 64)), mat(color), x, y, z);
    m.rotation.x = Math.PI / 2; return m;
  };
  const rug = (w, d, x, z, runner = false) => {
    const m = mesh(new THREE.PlaneGeometry(w, d), toonMat({ map: rugTexture(theme, runner) }), x, 0.025, z);
    m.rotation.x = -Math.PI / 2; m.castShadow = false; return m;
  };
  const sign = (lines, w, h, x, y, z, wall) => mesh(new THREE.PlaneGeometry(w, h),
    toonMat({ map: textTexture(lines, theme) }), x, y, z, wall);

  scene.background = new THREE.Color(theme.background);
  const floor = mesh(new THREE.PlaneGeometry(halfX * 2, halfZ * 2), toonMat({ map: marbleTexture(theme) }), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  for (const layout of CASINO_DESIGN_RUGS[theme.id]) {
    const m = rug(layout.width, layout.depth, layout.x, layout.z, layout.runner);
    m.rotation.z = layout.turn;
  }
  if (theme.id === 'salon') {
    for (const z of [-8.5, -1]) {
      const m = mesh(new THREE.CircleGeometry(1.5, 64), mat(theme.panel), -3.7, 0.035, z);
      m.rotation.x = -Math.PI / 2; ring(1.53, 0.035, theme.gold, -3.7, 0.055, z);
    }
  }
  if (theme.id !== 'deco') for (const x of [-6.2, -1.2]) {
    box(0.06, 0.015, 28, theme.gold, x, 0.045, 0).name = 'casino-aisle-stripe';
  }

  box(44.6, 7.2, 0.4, theme.wall, 0, 3.6, -16.2, 'back');
  for (const side of [-1, 1]) {
    const id = side < 0 ? 'left' : 'right';
    box(0.4, 7.2, 32.4, theme.wall, side * 22.2, 3.6, 0, id);
    for (const [y, h, depth, color] of [[0.18, 0.36, 0.28, theme.dark], [1.65, 0.12, 0.23, theme.gold], [6.05, 0.18, 0.3, theme.gold], [6.4, 0.3, 0.5, theme.panel], [6.7, 0.16, 0.7, theme.gold], [6.95, 0.18, 0.9, theme.wall]]) {
      box(depth, h, 32.2, color, side * 21.85, y, 0, id);
    }
    for (const z of [-13, -7, -1, 5, 11]) {
      box(0.12, 3.9, 4.65, theme.gold, side * 21.9, 3.9, z, id);
      box(0.15, 3.72, 4.46, theme.panel, side * 21.8, 3.9, z, id);
      if (wallArtworkMaterial) {
        const panel = mesh(new THREE.PlaneGeometry(4.46, 3.72), wallArtworkMaterial, side * 21.7, 3.9, z, id);
        panel.rotation.y = -side * Math.PI / 2;
        panel.name = 'casino-generated-wall-panel';
      }
      box(0.17, 0.08, 3.9, theme.gold, side * 21.7, 2.3, z, id);
      box(0.17, 0.08, 3.9, theme.gold, side * 21.7, 5.5, z, id);
      const backplate = mesh(geo('sconce', () => new THREE.SphereGeometry(0.23, 12, 8)),
        new THREE.MeshBasicMaterial({ color: '#ffe3a2' }), side * 21.5, 4.4, z);
      backplate.userData.casinoWall = id;
      box(0.38, 0.6, 0.12, theme.gold, side * 21.6, 4.08, z, id);
    }
  }
  for (const [y, h, depth, color] of [[0.2, 0.4, 0.3, theme.dark], [1.65, 0.12, 0.25, theme.gold], [6.05, 0.18, 0.3, theme.gold], [6.4, 0.3, 0.5, theme.panel], [6.7, 0.16, 0.7, theme.gold], [6.95, 0.18, 0.9, theme.wall]]) {
    box(44, h, depth, color, 0, y, -15.86, 'back');
  }
  for (const x of [-18, -12, -6, 6, 12, 18]) {
    box(4.6, 3.8, 0.12, theme.gold, x, 3.9, -15.9, 'back');
    box(4.42, 3.62, 0.15, theme.panel, x, 3.9, -15.79, 'back');
    if (theme.id === 'deco') {
      const panel = mesh(new THREE.PlaneGeometry(4.42, 3.62), wallArtworkMaterial, x, 3.9, -15.68, 'back');
      panel.name = 'casino-generated-wall-panel';
    } else {
      const arch = mesh(new THREE.TorusGeometry(1.72, 0.055, 6, 36, Math.PI), mat(theme.gold), x, 3.9, -15.65, 'back');
      arch.scale.y = theme.id === 'salon' ? 0.6 : 1;
      for (const dx of [-1.72, 1.72]) box(0.11, 1.45, 0.1, theme.gold, x + dx, 3.18, -15.65, 'back');
    }
  }
  for (const { x, z } of CASINO_DESIGN_COLUMNS) {
    cylinder(0.65, 0.28, theme.dark, x, 0.14, z);
    cylinder(0.59, 0.18, theme.gold, x, 0.37, z);
    cylinder(0.44, 5.6, theme.wall, x, 3.25, z);
    for (const y of [0.63, 5.85, 6.05]) cylinder(0.56, 0.13, theme.gold, x, y, z);
    box(1.3, 0.28, 1.3, theme.wall, x, 6.25, z);
    box(1.48, 0.16, 1.48, theme.gold, x, 6.47, z);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      cylinder(0.028, 5.1, theme.gold, x + Math.cos(a) * 0.445, 3.25, z + Math.sin(a) * 0.445);
    }
  }

  box(7.2, 0.85, 1.35, theme.dark, 0, 0.425, -13.9);
  box(7.35, 0.12, 1.5, theme.stone, 0, 0.92, -13.9);
  if (theme.id === 'deco') {
    for (const y of [0.08, 0.82, 0.99]) box(7.3, 0.045, 1.42, theme.gold, 0, y, -13.9);
    for (const x of [-3.48, -1.2, 1.2, 3.48]) {
      box(0.12, 0.73, 0.09, theme.gold, x, 0.44, -13.12);
      for (const dx of [-0.033, 0.033]) box(0.018, 0.61, 0.04, '#f3d59c', x + dx, 0.44, -13.06);
    }
  }
  for (const x of [-2.4, 0, 2.4]) {
    box(2.12, 0.6, 0.035, theme.gold, x, 0.47, -13.205);
    box(1.98, 0.48, 0.05, theme.panel, x, 0.47, -13.17);
    if (theme.id === 'deco') {
      const panel = mesh(new THREE.PlaneGeometry(1.98, 0.48), deskArt.get('cashier-relief-v1.webp'), x, 0.47, -13.13);
      panel.name = 'casino-generated-desk-panel';
      box(1.65, 0.045, 0.65, theme.gold, x, 1.005, -13.75);
      box(1.58, 0.045, 0.58, '#291d2b', x, 1.03, -13.75);
      for (let i = 0; i < 4; i++) {
        const cx = x + i * 0.36 - 0.54, cz = -13.72, count = 3 + i;
        for (let j = 0; j < count; j++) {
          const cy = 1.07 + j * 0.045;
          cylinder(0.145, 0.039, ['#91243b', '#e3d7ac', '#303b64', '#365640'][i], cx, cy, cz);
          ring(0.143, 0.006, theme.gold, cx, cy + 0.018, cz);
          for (let k = 0; k < 6; k++) {
            const a = k * Math.PI / 3;
            const insert = box(0.045, 0.031, 0.012, '#f3e6c7', cx + Math.sin(a) * 0.144, cy, cz + Math.cos(a) * 0.144);
            insert.rotation.y = a;
          }
        }
        const face = mesh(new THREE.CircleGeometry(0.14, 48), deskArt.get('chip-face-v1.webp'), cx, 1.07 + (count - 1) * 0.045 + 0.021, cz);
        face.rotation.x = -Math.PI / 2;
        face.name = 'casino-generated-chip-face';
      }
    } else for (let i = 0; i < 4; i++) cylinder(0.1, 0.07 + i * 0.04, ['#91243b', '#e3d7ac', '#303b64', '#365640'][i], x + i * 0.24 - 0.36, 1.04, -13.7);
  }
  if (theme.id === 'deco') {
    box(7.55, 2.85, 0.16, theme.gold, 0, 4.35, -15.65, 'back');
    const plaque = mesh(new THREE.PlaneGeometry(7.4, 2.7), deskArt.get('cashier-sign-v1.webp'), 0, 4.35, -15.55, 'back');
    plaque.name = 'casino-generated-cashier-sign';
  } else {
    sign(['CRIMSON CASINO', 'C H I P   E X C H A N G E'], 7.4, 1.85, 0, 4.55, -15.59, 'back');
    sign(['칩 교환 · 환전'], 2.05, 0.42, 0, 0.47, -13.11);
  }
  for (const x of [-3.55, 3.55]) {
    box(0.23, 4.2, 0.23, theme.gold, x, 2.1, -14.85);
    box(0.32, 0.3, 0.32, theme.wall, x, 4.25, -14.85);
  }
  if (theme.id === 'deco') {
    for (const [w, y] of [[8.2, 5.7], [7.5, 5.95], [6.8, 6.2]]) box(w, 0.16, 1, theme.gold, 0, y, -14.9);
  } else {
    const canopy = mesh(new THREE.TorusGeometry(3.7, 0.14, 8, 48, Math.PI), mat(theme.gold), 0, 4.35, -14.85);
    canopy.scale.y = theme.id === 'salon' ? 0.4 : 0.52;
  }
  for (const x of [-2, 2]) {
    cylinder(0.08, 0.65, theme.gold, x, 1.28, -14.1);
    mesh(geo('lamp', () => new THREE.CylinderGeometry(0.23, 0.35, 0.35, 20)),
      new THREE.MeshBasicMaterial({ color: '#ffe5aa' }), x, 1.73, -14.1);
  }

  const loungeX = -16.1 + (theme.id === 'deco' ? DECO_LOUNGE_SHIFT_X : 0);
  for (const [z, turn] of [[10.25, 0], [5.55, Math.PI]]) {
    const sofa = new THREE.Group(); sofa.position.set(loungeX, 0, z); sofa.rotation.y = turn;
    if (theme.id === 'deco') {
      sofa.name = 'casino-velvet-sofa';
      const cushion = (w, h, d, material, x, y, localZ) => {
        const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.09), material);
        m.position.set(x, y, localZ); m.castShadow = true; m.receiveShadow = true; sofa.add(m);
        return m;
      };
      cushion(5.65, 0.19, 1.6, mat(theme.gold), 0, 0.31, 0);
      cushion(5.35, 0.95, 0.34, deskArt.get('sofa-velvet-v1.webp'), 0, 1.06, 0.62);
      for (const x of [-1.72, 0, 1.72]) {
        cushion(1.67, 0.27, 1.18, mat(theme.gold), x, 0.5, -0.09);
        cushion(1.62, 0.29, 1.13, deskArt.get('sofa-velvet-v1.webp'), x, 0.55, -0.09);
      }
      for (const x of [-2.65, 2.65]) {
        cushion(0.38, 0.66, 1.55, mat(theme.gold), x, 0.7, 0);
        cushion(0.32, 0.35, 1.45, deskArt.get('sofa-velvet-v1.webp'), x, 1.04, 0);
        for (const localZ of [-0.57, 0.57]) {
          const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.24, 12), mat(theme.gold));
          foot.position.set(x, 0.12, localZ); sofa.add(foot);
        }
      }
      const trim = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.19), deskArt.get('cashier-relief-v1.webp'));
      trim.position.set(0, 0.31, -0.81); trim.rotation.y = Math.PI; sofa.add(trim);
      scene.add(sofa);
      continue;
    }
    const parts = [[5.8, 0.3, 1.7, theme.dark, 0, 0.28, 0], [5.5, 0.35, 1.4, theme.panel, 0, 0.6, 0],
      [5.5, 0.95, 0.32, theme.panel, 0, 1.05, 0.65], [0.3, 0.7, 1.6, theme.gold, -2.75, 0.72, 0], [0.3, 0.7, 1.6, theme.gold, 2.75, 0.72, 0]];
    for (const [w, h, d, color, x, y, localZ] of parts) {
      const m = box(w, h, d, color, x, y, localZ); scene.remove(m); sofa.add(m);
    }
    scene.add(sofa);
  }
  cylinder(0.9, 0.12, theme.stone, loungeX, 0.76, 7.8);
  cylinder(0.3, 0.7, theme.gold, loungeX, 0.35, 7.8);
  if (theme.id === 'deco') {
    const top = mesh(new THREE.CircleGeometry(0.89, 64), deskArt.get('lounge-marble-v1.webp'), loungeX, 0.825, 7.8);
    top.rotation.x = -Math.PI / 2; top.name = 'casino-generated-lounge-table';
    for (const y of [0.7, 0.81]) ring(0.9, 0.025, theme.gold, loungeX, y, 7.8);
    cylinder(0.53, 0.09, theme.dark, loungeX, 0.045, 7.8);
    ring(0.52, 0.025, theme.gold, loungeX, 0.09, 7.8);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      cylinder(0.018, 0.55, '#f1d08a', loungeX + Math.cos(a) * 0.3, 0.38, 7.8 + Math.sin(a) * 0.3);
    }
  }

  const crystalGeo = new THREE.OctahedronGeometry(0.09);
  const crystalMat = new THREE.MeshBasicMaterial({ color: '#fff0c7' });
  const bulbGeo = new THREE.SphereGeometry(0.11, 10, 6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#fff0bb' });
  const chandeliers = theme.id === 'deco'
    ? [[0, -5, 1], [0, 7.2, 1.2]]
    : [[-3.7, -5, 1], [-3.7, 7.2, 1.2], [13.7, -7.5, 0.75], [-14.5, -9, 0.7]];
  for (const [x, z, size] of chandeliers) {
    const roof = ring(2.1 * size, 0.13, theme.gold, x, 7.1, z);
    roof.name = 'casino-chandelier-crown';
    roof.userData.casinoOverhead = true;
    const pieces = [];
    pieces.push(ring(1.25 * size, 0.08, theme.gold, x, 5.45, z));
    pieces.push(ring(0.65 * size, 0.065, theme.gold, x, 4.95, z));
    pieces.push(cylinder(0.07, 1.2, theme.gold, x, 6.45, z));
    pieces.push(cylinder(0.16, 0.4, theme.gold, x, 5.65, z));
    const crystals = new THREE.InstancedMesh(crystalGeo, crystalMat, 48);
    const transform = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 5.75, z), new THREE.Vector3(x + Math.cos(a) * 0.7 * size, 5.05, z + Math.sin(a) * 0.7 * size), new THREE.Vector3(x + Math.cos(a) * 1.65 * size, 5.6, z + Math.sin(a) * 1.65 * size)]);
      pieces.push(mesh(new THREE.TubeGeometry(curve, 12, 0.035, 5, false), mat(theme.gold), 0, 0, 0));
      const bx = x + Math.cos(a) * 1.65 * size, bz = z + Math.sin(a) * 1.65 * size;
      pieces.push(cylinder(0.065, 0.4, '#f4dfb4', bx, 5.8, bz));
      pieces.push(mesh(bulbGeo, bulbMat, bx, 6.06, bz));
      for (let j = 0; j < 4; j++) {
        transform.position.set(x + Math.cos(a) * 1.25 * size, 5.26 - j * 0.18, z + Math.sin(a) * 1.25 * size);
        transform.scale.set(1, 1.5, 1); transform.updateMatrix(); crystals.setMatrixAt(i * 4 + j, transform.matrix);
      }
    }
    scene.add(crystals); pieces.push(crystals);
    for (const m of pieces) m.userData.casinoOverhead = true;
  }
  return [
    CASINO_DESIGN_COUNTER,
    ...CASINO_DESIGN_COLUMNS.map(({ x, z, radius }) => ({ shape: 'circle', x, z, radius })),
    ...CASINO_DESIGN_LOUNGE.map((collider) => theme.id !== 'deco' ? collider : collider.shape === 'circle'
      ? { ...collider, x: collider.x + DECO_LOUNGE_SHIFT_X }
      : { ...collider, x0: collider.x0 + DECO_LOUNGE_SHIFT_X, x1: collider.x1 + DECO_LOUNGE_SHIFT_X }),
  ];
}
