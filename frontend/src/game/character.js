import * as THREE from 'three';
import { toonMat, basic, blobShadow } from './toon.js';
import CATALOG, { ITEMS } from '../data/catalog.js';

// ============================================================
//  서울섬 캐릭터: 동글동글한 사람·동물 주민
//  관절 자리는 미니게임이 소품(낚싯대·망치·지휘봉 등)을 붙이는 자리와 같게 맞춤
//  단위 "칸": 전체 키 22칸 (다리 0~5, 몸 5~12, 머리 12~22). 실제 크기 = 칸 × s (s = 키 / 22)
//
//  look(생김새):
//   type · skin · hair · fur · shirt · pants (처음 고르는 색)
//   top · bottom · hat · acc   — 옷 (shared/items.json 의 id, 기본: tee · pants · none)
//   eyes · mouth · brows · cheek — 얼굴 (성형외과)
//   hairStyle                  — 머리 모양 (미용실, 사람만)
// ============================================================
export const MODEL_HEIGHT = 22;
export const PART_KEYS = ['head', 'body', 'armL', 'armR', 'legL', 'legR'];

export const TYPES = [
  { id: 'human', label: '사람' }, { id: 'bunny', label: '토끼' }, { id: 'cat', label: '고양이' }, { id: 'bear', label: '곰' },
  { id: 'dog', label: '강아지' }, { id: 'squirrel', label: '다람쥐' }, { id: 'sheep', label: '양' }, { id: 'deer', label: '사슴' },
];
export const SKIN_TONES = ['#ffdcbf', '#f6cba6', '#e8b48a', '#d9a273'];
export const HAIR_COLORS = CATALOG.hairColors.slice(0, 6);
export const FUR_COLORS = CATALOG.furColors.slice(0, 6);
export const CLOTH_COLORS = ['#7bc8f6', '#ff8fa3', '#ffd166', '#7fcb98', '#c3a6ff', '#ffffff', '#ff9f43', '#4a6fa5'];

export function defaultLook() {
  return {
    type: 'human', skin: '#ffdcbf', hair: '#6b4226', fur: '#ffffff', shirt: '#7bc8f6', pants: '#4a6fa5', ribbon: '#ff8fa3',
    top: 'tee', bottom: 'pants', hat: 'straw', acc: 'none', eyes: 'dot', mouth: 'small', brows: 'none', cheek: 'blush', hairStyle: 'short',
  };
}
export function validLook(l) { return !!l && typeof l === 'object' && TYPES.some((t) => t.id === l.type) && typeof l.shirt === 'string'; }

// 예전 저장(hat: true/false)도 읽을 수 있게 맞춰 줌
export function normalizeLook(l) {
  const d = defaultLook(), o = { ...d, ...l };
  if (typeof o.hat !== 'string') o.hat = l?.hat ? 'straw' : 'none';
  if (o.type !== 'human' && l?.hat === undefined) o.hat = 'none';
  return o;
}

// 미니게임 속 사람들 (팀원·상대·관중)
const ACC = { bunny: '#ffd6e0', cat: '#ffffff', bear: '#e6c8a0', dog: '#9a6a43', squirrel: '#f6e2c4', sheep: '#ffffff', deer: '#f6e6cf' };
export function npcLook({ shirt = '#f7f3ea', pants = '#3a3f4a', hair = '#3b2416', shoe = '#7a5a43', skin = '#f2c29b', number = null, type = 'human', fur, accent, hairStyle = 'short' } = {}) {
  return { type, shirt, pants, hair, shoe, skin, number, fur: fur || skin, accent: accent || ACC[type] || '#ffffff', hat: 'none', hairStyle };
}

// 옷 id → { style, colors } (기본 티셔츠·바지는 처음 고른 색)
function wear(slot, id, look) {
  if (slot === 'top' && (!id || id === 'tee')) return { style: 'tee', colors: [look.shirt] };
  if (slot === 'bottom' && (!id || id === 'pants')) return { style: 'pants', colors: [look.pants || look.fur] };
  if (!id || id === 'none') return null;
  const it = ITEMS[id];
  if (it && it.kind === slot) return it;
  if (slot === 'top') return { style: 'tee', colors: [look.shirt] };
  if (slot === 'bottom') return { style: 'pants', colors: [look.pants] };
  return null;
}

// ---------- 공용 지오메트리 ----------
const GC = {};
const sph = (w = 16, h = 12) => (GC[`s${w}`] ||= new THREE.SphereGeometry(1, w, h));
const cyl = (t, b, seg = 12) => (GC[`c${t}_${b}_${seg}`] ||= new THREE.CylinderGeometry(t, b, 1, seg));
const cone = (seg = 10) => (GC[`k${seg}`] ||= new THREE.ConeGeometry(1, 1, seg));
const capSph = () => (GC.cap ||= new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55));
const halfSph = () => (GC.half ||= new THREE.SphereGeometry(1, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2));
const torus = (arc = Math.PI * 2, tube = 0.22) => (GC[`t${arc.toFixed(2)}_${tube}`] ||= new THREE.TorusGeometry(1, tube, 8, 20, arc));
const box = () => (GC.box ||= new THREE.BoxGeometry(1, 1, 1));
const blushM = () => (GC.blush ||= basic({ color: '#ff8fa3', transparent: true, opacity: 0.55 }));
const stripeCache = new Map();
function stripeMat(a, b) {
  const key = a + b;
  if (!stripeCache.has(key)) {
    const c = document.createElement('canvas'); c.width = 8; c.height = 64;
    const g = c.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? b : a; g.fillRect(0, i * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    stripeCache.set(key, toonMat({ map: t }));
  }
  return stripeCache.get(key);
}

// ============================================================
//  Avatar
// ============================================================
export class Avatar {
  constructor(lookIn, { height = 1.7 } = {}) {
    const look = normalizeLook(validLook(lookIn) ? lookIn : defaultLook());
    this.look = look;
    const s = (this.s = height / MODEL_HEIGHT);
    this.root = new THREE.Group();
    this.torso = new THREE.Group();
    this.root.add(this.torso);
    this.joints = {}; this.meshes = [];
    const fur = look.type === 'human' ? look.skin : (look.fur || '#ffffff');
    const M = (c) => toonMat(c);
    const add = (parent, geo, mat, x, y, z, sx, sy, sz) => {
      const m = new THREE.Mesh(geo, typeof mat === 'string' ? M(mat) : mat);
      m.position.set(x * s, y * s, z * s); m.scale.set(sx * s, (sy ?? sx) * s, (sz ?? sx) * s);
      parent.add(m); this.meshes.push(m);
      return m;
    };
    this.add = add;
    const joint = (name, parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x * s, y * s, z * s); parent.add(g); this.joints[name] = g; return g; };

    const top = wear('top', look.top, look), bottom = wear('bottom', look.bottom, look);
    const topCol = top.colors[0], top2 = top.colors[1] || '#ffffff';
    // 원피스·멜빵은 바지를 덮음
    const legStyle = top.style === 'dress' ? 'bare' : top.style === 'overalls' ? 'pants' : bottom.style === 'skirt' ? 'bare' : bottom.style;
    const legCol = top.style === 'overalls' ? top2 : bottom.colors[0];

    // 다리
    const shoe = look.shoe || '#7a5a43';
    for (const [name, sx] of [['legL', -1], ['legR', 1]]) {
      const j = joint(name, this.root, sx * 1.9, 5, 0);
      if (legStyle === 'pants') add(j, cyl(0.85, 0.75), legCol, 0, -2.4, 0, 1.8, 4.6, 1.8);
      else if (legStyle === 'shorts') { add(j, cyl(0.9, 0.85), legCol, 0, -1.0, 0, 1.9, 2.0, 1.9); add(j, cyl(0.8, 0.72), fur, 0, -3.1, 0, 1.55, 2.6, 1.55); }
      else add(j, cyl(0.8, 0.72), fur, 0, -2.4, 0, 1.55, 4.4, 1.55);
      add(j, sph(10, 8), shoe, 0, -4.7, 0.5, 1.9, 1.1, 2.5);
    }
    // 몸 (위가 살짝 좁은 원통)
    const body = joint('body', this.torso, 0, 5, 0);
    const bodyMat = top.style === 'stripe' ? stripeMat(topCol, top2) : M(topCol);
    add(body, cyl(0.78, 1, 16), bodyMat, 0, 3.6, 0, 4.4, 7.6, 3.9);
    add(body, sph(14, 8), bodyMat, 0, 0.2, 0, 4.4, 1.6, 3.9);
    if (look.number) add(body, cyl(1, 1, 10), look.number, 0, 4.2, -3.55, 1.4, 0.2, 1.4).rotation.x = Math.PI / 2;
    const skirtCol = top.style === 'dress' ? topCol : bottom.style === 'skirt' ? bottom.colors[0] : null;
    this.buildTop(body, top, topCol, top2, skirtCol);
    // 팔
    for (const [name, sx] of [['armL', -1], ['armR', 1]]) {
      const j = joint(name, this.torso, sx * 4.7, 11.6, 0);
      add(j, cyl(0.9, 1), top.style === 'stripe' ? stripeMat(topCol, top2) : M(topCol), 0, -2.6, 0, 1.25, 5.4, 1.25);
      add(j, sph(10, 8), fur, 0, -5.7, 0, 1.35);
    }
    // 머리
    const head = joint('head', this.torso, 0, 12, 0);
    const hc = (this.hc = 5.0);
    add(head, sph(22, 16), fur, 0, hc, 0, 5.2, 4.95, 4.95);
    this.eyes = []; this.ears = [];
    this.buildFace(head, hc, look);
    this.buildType(head, hc, look, fur, add, M);
    this.buildHat(head, hc, look);
    this.buildAcc(head, body, hc, look);
    blobShadow(this.root, 5.2 * s);

    this.height = MODEL_HEIGHT * s;
    this.phase = 0; this.idleT = 0; this.blinkT = 2 + Math.random() * 3;
  }

  // 윗옷 모양 (몸 관절 기준, 칸 단위)
  buildTop(body, top, c1, c2, skirtCol) {
    const add = this.add;
    if (top.style === 'hoodie') {
      add(body, torus(Math.PI * 2, 0.45), c1, 0, 7.0, -0.6, 2.6, 2.6, 2.2).rotation.x = Math.PI / 2;
      add(body, sph(12, 8), c1, 0, 7.1, -3.0, 2.4, 1.8, 1.4);
      add(body, box(), c1, 0, 2.2, 3.8, 3.4, 1.6, 0.5);
      for (const sx of [-0.6, 0.6]) add(body, cyl(1, 1, 6), '#ffffff', sx, 5.2, 3.75, 0.12, 2.2, 0.12);
    } else if (top.style === 'overalls') {
      add(body, box(), c2, 0, 3.6, 3.65, 3.4, 3.6, 0.5);
      for (const sx of [-1.25, 1.25]) add(body, box(), c2, sx, 6.2, 0, 0.6, 2.0, 7.6);
      for (const sx of [-1.25, 1.25]) add(body, sph(8, 6), '#ffd166', sx, 5.2, 3.95, 0.35);
      add(body, cyl(0.95, 1, 16), c2, 0, 0.9, 0, 4.5, 2.2, 4.0);
    } else if (top.style === 'jacket') {
      add(body, box(), c2, 0, 3.8, 3.55, 1.5, 6.6, 0.3);
      for (const sx of [-1, 1]) { const l = add(body, box(), c1, sx * 1.15, 6.0, 3.65, 0.9, 2.6, 0.35); l.rotation.z = sx * 0.35; }
      for (const y of [2.2, 4.0]) add(body, sph(6, 6), '#6b4f2e', 0.95, y, 3.75, 0.25);
    }
    if (skirtCol) add(body, cone(18), skirtCol, 0, -0.6, 0, 5.4, 4.2, 5.0);
  }

  // 얼굴 (성형외과에서 바꿈)
  buildFace(head, hc, look) {
    const add = this.add, eyeM = '#2b1d14';
    const dot = (sx, big = false) => {
      const e = add(head, sph(10, 8), eyeM, sx * 1.7, hc + 0.35, 4.5, big ? 0.95 : 0.72, big ? 1.1 : 0.98, 0.42);
      this.eyes.push(e); e.userData.sy = big ? 1.1 : 0.98;
      add(head, sph(6, 6), basic({ color: '#ffffff' }), sx * 1.7 + 0.25, hc + 0.8, 4.88, big ? 0.32 : 0.24);
      if (big) add(head, sph(6, 6), basic({ color: '#ffffff' }), sx * 1.7 - 0.25, hc + 0.05, 4.9, 0.14);
    };
    const arc = (sx) => add(head, torus(Math.PI, 0.28), eyeM, sx * 1.7, hc + 0.2, 4.6, 0.75, 0.75, 0.75);
    switch (look.eyes) {
      case 'round': dot(-1, true); dot(1, true); break;
      case 'smile': arc(-1); arc(1); break;
      case 'sleepy': for (const sx of [-1, 1]) add(head, sph(10, 8), eyeM, sx * 1.7, hc + 0.2, 4.55, 0.85, 0.28, 0.4); break;
      case 'wink': dot(-1); arc(1); break;
      default: dot(-1); dot(1);
    }
    switch (look.mouth) {
      case 'cat': for (const sx of [-0.42, 0.42]) add(head, torus(Math.PI, 0.3), '#8a3b2b', sx, hc - 1.45, 4.62, 0.42, 0.42, 0.42).rotation.z = Math.PI; break;
      case 'open': add(head, halfSph(), '#8a3b2b', 0, hc - 1.3, 4.5, 0.75, 0.6, 0.4).rotation.x = Math.PI; add(head, sph(8, 6), '#ff8fa3', 0, hc - 1.75, 4.62, 0.4, 0.2, 0.2); break;
      case 'none': break;
      default: add(head, sph(8, 6), '#8a3b2b', 0, hc - 1.65, 4.55, 0.55, 0.24, 0.2);
    }
    if (look.brows === 'round' || look.brows === 'thick') {
      const t = look.brows === 'thick';
      for (const sx of [-1, 1]) { const b = add(head, sph(8, 6), look.type === 'human' ? (look.hair || '#6b4226') : '#6b4f2e', sx * 1.75, hc + 1.75, 4.35, t ? 0.75 : 0.55, t ? 0.26 : 0.17, 0.2); b.rotation.z = -sx * 0.12; }
    }
    if (look.cheek === 'freckles') {
      for (const sx of [-1, 1]) for (const [dx, dy] of [[0, 0], [0.5, 0.25], [0.45, -0.3]]) add(head, sph(6, 6), '#c98a5a', sx * (2.6 + dx), hc - 0.8 + dy, 4.05, 0.13);
    } else if (look.cheek !== 'none') {
      for (const sx of [-1, 1]) add(head, sph(10, 8), blushM(), sx * 2.95, hc - 1.1, 3.7, 0.8, 0.45, 0.35);
    }
  }

  // 종류별 머리 장식 · 사람은 머리 모양 (미용실)
  buildType(head, hc, look, fur, add, M) {
    const acc = M(look.accent || ACC[look.type] || '#ffffff');
    const t = look.type, K = 11.3;
    const at = (x, y, z) => [x * K, hc + y * K, z * K];
    if (t === 'human') {
      this.buildHair(head, hc, look);
    } else if (t === 'bunny') {
      add(head, sph(8, 6), '#ff9eb5', ...at(0, -0.06, 0.44), 0.05 * K);
      for (const sx of [-1, 1]) {
        const ear = new THREE.Group(); ear.position.set(sx * 0.16 * K * this.s, (hc + 0.36 * K) * this.s, -0.02 * K * this.s); ear.rotation.z = -sx * 0.14; head.add(ear);
        add(ear, sph(10, 8), fur, 0, 0.28 * K, 0, 0.11 * K, 0.33 * K, 0.066 * K);
        add(ear, sph(8, 6), acc, 0, 0.28 * K, 0.045 * K, 0.07 * K, 0.18 * K, 0.028 * K);
        this.ears.push(ear);
      }
    } else if (t === 'squirrel' || t === 'bear' || t === 'dog' || t === 'deer') {
      add(head, sph(10, 8), acc, ...at(0, -0.1, 0.33), 0.17 * K, 0.12 * K, 0.1 * K);
      add(head, sph(8, 6), '#3b2a20', ...at(0, -0.05, 0.46), 0.055 * K);
      if (t === 'squirrel') {
        for (const sx of [-1, 1]) add(head, cone(8), fur, ...at(sx * 0.25, 0.46, 0), 0.1 * K, 0.22 * K, 0.1 * K).rotation.z = -sx * 0.3;
        const tail = new THREE.Group(); tail.position.set(0, 9 * this.s, -3.4 * this.s); this.torso.add(tail);
        [[0, 0.1, -0.1, 0.22], [0, 0.45, -0.28, 0.27], [0, 0.82, -0.18, 0.25], [0, 1.02, 0.04, 0.18]].forEach((q) => add(tail, sph(12, 10), fur, q[0] * K, q[1] * K, q[2] * K, q[3] * K));
        this.ears.push(tail);
      } else if (t === 'bear') {
        for (const sx of [-1, 1]) add(head, sph(10, 8), fur, ...at(sx * 0.3, 0.36, 0), 0.14 * K);
      } else if (t === 'dog') {
        for (const sx of [-1, 1]) { const e = add(head, sph(10, 8), acc, ...at(sx * 0.42, 0.1, 0), 0.08 * K, 0.2 * K, 0.1 * K); e.rotation.z = sx * 0.4; this.ears.push(e); }
      } else {
        for (const sx of [-1, 1]) {
          add(head, sph(8, 6), fur, ...at(sx * 0.4, 0.18, 0), 0.15 * K, 0.06 * K, 0.06 * K);
          add(head, cyl(0.7, 1, 6), '#e8d3a8', ...at(sx * 0.15, 0.52, -0.02), 0.035 * K, 0.36 * K, 0.035 * K).rotation.z = -sx * 0.3;
          add(head, cyl(0.8, 1, 6), '#e8d3a8', ...at(sx * 0.26, 0.62, -0.02), 0.025 * K, 0.18 * K, 0.025 * K).rotation.z = -sx * 1.0;
        }
      }
    } else if (t === 'cat') {
      add(head, sph(8, 6), '#ff9eb5', ...at(0, -0.06, 0.45), 0.04 * K);
      for (const sx of [-1, 1]) { const e = add(head, cone(4), fur, ...at(sx * 0.24, 0.44, 0), 0.13 * K, 0.26 * K, 0.13 * K); e.rotation.z = -sx * 0.25; this.ears.push(e); }
      const tail = new THREE.Group(); tail.position.set(0, 6 * this.s, -3.6 * this.s); this.torso.add(tail);
      add(tail, cyl(0.7, 1, 8), fur, 0, 3, -1.2, 0.9, 7, 0.9).rotation.x = -0.5;
      this.tail = tail;
    } else if (t === 'sheep') {
      [[0, 0.36, 0], [0.22, 0.3, 0.05], [-0.22, 0.3, 0.05], [0.12, 0.4, -0.18], [-0.12, 0.4, -0.18], [0.34, 0.12, -0.08], [-0.34, 0.12, -0.08], [0, 0.25, -0.3]].forEach((w) => add(head, sph(10, 8), '#ffffff', ...at(w[0], w[1], w[2]), 0.17 * K));
      for (const sx of [-1, 1]) { const e = add(head, sph(8, 6), '#6b5a4e', ...at(sx * 0.44, 0.04, 0), 0.13 * K, 0.05 * K, 0.06 * K); e.rotation.z = sx * 0.3; }
    }
  }

  // 사람 머리 모양 (칸 단위, 머리 중심 hc · 반지름 약 5)
  buildHair(head, hc, look) {
    const add = this.add, h = look.hair || '#6b4226', st = look.hairStyle || 'short';
    const cap = (sc = 1) => add(head, capSph(), h, 0, hc + 0.2, -0.2, 5.8 * sc, 5.5 * sc, 5.5 * sc);
    if (st === 'buzz') { add(head, capSph(), h, 0, hc + 0.1, -0.1, 5.45, 5.2, 5.25); return; }
    if (st === 'curly') {
      cap(0.98);
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; add(head, sph(10, 8), h, Math.cos(a) * 4.6, hc + 2.2 + Math.sin(i * 1.7) * 0.6, Math.sin(a) * 4.2 - 0.6, 1.9); }
      for (let i = 0; i < 6; i++) add(head, sph(10, 8), h, (i - 2.5) * 1.6, hc + 4.6, -0.8 + (i % 2) * 1.2, 1.9);
      add(head, sph(12, 10), h, 0, hc - 0.8, -1.8, 5.2, 4.6, 4.0);
      return;
    }
    cap();
    if (st === 'short') add(head, sph(18, 14), h, 0, hc - 0.45, -0.9, 5.3, 4.9, 4.8);
    if (st === 'bob') {
      add(head, sph(18, 14), h, 0, hc - 0.8, -0.9, 5.6, 5.3, 4.9);
      for (const sx of [-1, 1]) add(head, sph(12, 10), h, sx * 4.4, hc - 1.8, 1.2, 1.6, 3.2, 2.6);
    }
    if (st === 'long') {
      add(head, sph(18, 14), h, 0, hc - 0.6, -0.9, 5.4, 5.0, 4.9);
      add(head, sph(14, 10), h, 0, hc - 5.2, -2.6, 4.8, 5.8, 2.4);
      for (const sx of [-1, 1]) add(head, sph(12, 10), h, sx * 4.2, hc - 3.4, 0.6, 1.4, 4.4, 2.2);
    }
    if (st === 'ponytail') {
      add(head, sph(18, 14), h, 0, hc - 0.45, -0.9, 5.3, 4.9, 4.8);
      add(head, sph(8, 6), '#ff8fa3', 0, hc + 1.4, -5.0, 0.9);
      add(head, sph(12, 10), h, 0, hc - 1.6, -6.2, 1.8, 4.4, 1.8).rotation.x = 0.35;
    }
    if (st === 'buns') {
      add(head, sph(18, 14), h, 0, hc - 0.45, -0.9, 5.3, 4.9, 4.8);
      for (const sx of [-1, 1]) add(head, sph(14, 10), h, sx * 3.6, hc + 4.4, -0.8, 2.1);
    }
  }

  buildHat(head, hc, look) {
    const it = wear('hat', look.hat, look);
    if (!it) return;
    const add = this.add, c = it.colors || ['#f2d38a'], K = 11.3;
    const h = new THREE.Group(); h.position.set(0, (hc + 0.02 * K) * this.s, 0); h.rotation.x = -0.12; head.add(h);
    const lift = look.type === 'human' ? 0 : 0.6;
    if (it.style === 'straw') {
      add(h, cyl(1, 1, 28), c[0], 0, 0.26 * K + lift, 0, 0.78 * K, 0.04 * K, 0.78 * K);
      add(h, cyl(0.88, 1, 20), c[0], 0, 0.42 * K + lift, 0, 0.41 * K, 0.3 * K, 0.41 * K);
      add(h, cyl(1, 1, 20), look.ribbon || c[1] || '#ff8fa3', 0, 0.32 * K + lift, 0, 0.415 * K, 0.08 * K, 0.415 * K);
    } else if (it.style === 'cap') {
      add(h, halfSph(), c[0], 0, 2.6 + lift, -0.2, 5.6, 4.2, 5.6);
      add(h, cyl(1, 1, 20), c[0], 0, 2.7 + lift, 4.4, 3.4, 0.3, 2.6);
      add(h, sph(6, 6), '#ffffff', 0, 6.8 + lift, -0.2, 0.6);
    } else if (it.style === 'beanie') {
      add(h, halfSph(), c[0], 0, 2.2 + lift, -0.2, 5.7, 5.2, 5.7);
      add(h, cyl(1, 1, 22), c[0], 0, 2.4 + lift, -0.2, 5.8, 1.2, 5.8);
      add(h, sph(10, 8), '#ffffff', 0, 7.6 + lift, -0.2, 1.2);
    } else if (it.style === 'bow') {
      const g = new THREE.Group(); g.position.set(3.2 * this.s, (4.4 + lift) * this.s, 0.8 * this.s); g.rotation.z = -0.4; h.add(g);
      for (const sx of [-1, 1]) add(g, cone(4), c[0], sx * 1.1, 0, 0, 1.3, 2.0, 0.8).rotation.z = sx * Math.PI / 2;
      add(g, sph(8, 6), c[0], 0, 0, 0, 0.6);
    } else if (it.style === 'crown') {
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; add(h, sph(8, 6), c[i % c.length], Math.cos(a) * 4.6, 3.4 + lift, Math.sin(a) * 4.6 - 0.2, 0.75); }
      add(h, torus(Math.PI * 2, 0.08), '#7fcb98', 0, 3.3 + lift, -0.2, 4.6, 4.6, 4.6).rotation.x = Math.PI / 2;
    }
  }

  buildAcc(head, body, hc, look) {
    const it = wear('acc', look.acc, look);
    if (!it) return;
    const add = this.add, c = it.colors[0];
    if (it.style === 'glasses') {
      for (const sx of [-1, 1]) add(head, torus(Math.PI * 2, 0.12), c, sx * 1.75, hc + 0.35, 4.85, 1.15, 1.15, 1.15);
      add(head, cyl(1, 1, 6), c, 0, hc + 0.5, 5.0, 0.12, 1.1, 0.12).rotation.z = Math.PI / 2;
    } else if (it.style === 'sunglasses') {
      for (const sx of [-1, 1]) add(head, sph(12, 8), c, sx * 1.75, hc + 0.35, 4.75, 1.3, 1.0, 0.45);
      add(head, cyl(1, 1, 6), c, 0, hc + 0.6, 5.0, 0.15, 1.0, 0.15).rotation.z = Math.PI / 2;
    } else if (it.style === 'backpack') {
      add(body, box(), c, 0, 4.2, -4.2, 4.0, 4.6, 1.8);
      add(body, box(), '#ffffff', 0, 3.3, -5.1, 2.6, 1.6, 0.3);
      for (const sx of [-1.4, 1.4]) add(body, box(), c, sx, 5.2, 0, 0.5, 4.4, 7.8);
    } else if (it.style === 'scarf') {
      add(body, torus(Math.PI * 2, 0.5), c, 0, 7.0, 0, 3.0, 3.0, 2.6).rotation.x = Math.PI / 2;
      add(body, box(), c, 1.4, 5.4, 3.3, 1.1, 2.8, 0.5).rotation.z = 0.15;
    }
  }

  refreshAll() {}
  dispose() { this.root.parent?.remove(this.root); }

  // state: { moving, run, air, wave, yaw, armsUp, clap }
  animate(dt, t, st = {}) {
    const k = 1 - Math.exp(-dt * 14);
    const J = this.joints;
    const lerp = (obj, prop, v) => { obj[prop] += (v - obj[prop]) * k; };
    if (st.yaw !== undefined) {
      let d = st.yaw - this.root.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.root.rotation.y += d * (1 - Math.exp(-dt * 12));
    }
    const s = this.s;
    let legA = 0, armA = 0, bob = 0, lean = 0, headY = 0, headX = 0, headZ = 0, armZ = 0.12, armRZ = null, armRX = null;
    if (st.air) {
      legA = 0.5; armRX = -2.5;
      J.armL.rotation.x += (-2.5 - J.armL.rotation.x) * k;
      lean = -0.08;
    } else if (st.moving) {
      this.phase += dt * (st.run ? 15 : 10);
      const amp = st.run ? 0.95 : 0.7;
      legA = Math.sin(this.phase) * amp;
      armA = -Math.sin(this.phase) * amp * 0.85;
      bob = Math.abs(Math.cos(this.phase)) * (st.run ? 1.2 : 0.8) * s;
      lean = st.run ? 0.14 : 0.05;
      headX = st.run ? -0.08 : 0;
    } else {
      this.idleT += dt;
      bob = Math.sin(t * 2.4) * 0.15 * s;
      armZ = 0.12 + Math.sin(t * 2.4) * 0.03;
      headY = Math.sin(t * 0.6) * 0.25 * (Math.sin(t * 0.23) > 0 ? 1 : 0.2);
      headZ = Math.sin(t * 1.4) * 0.05;
    }
    if (st.wave) { armRZ = 2.7 + Math.sin(t * 12) * 0.35; armRX = 0; }
    if (st.armsUp) { armA = 0; armRX = 0; armZ = -2.75; armRZ = 2.75; }
    if (st.clap !== undefined) { const a = 0.15 + st.clap * 0.45; armA = -1.35; armRX = -1.35; armZ = -a; armRZ = -a; }

    lerp(J.legL.rotation, 'x', st.air ? -legA : legA);
    lerp(J.legR.rotation, 'x', st.air ? legA * 0.3 : -legA);
    if (!st.air) lerp(J.armL.rotation, 'x', armA);
    lerp(J.armR.rotation, 'x', armRX !== null ? armRX : -armA);
    lerp(J.armL.rotation, 'z', -armZ);
    lerp(J.armR.rotation, 'z', armRZ !== null ? armRZ : armZ);
    if (st.armsUp) J.armL.rotation.x = 0;
    lerp(J.head.rotation, 'y', headY);
    lerp(J.head.rotation, 'x', headX);
    lerp(J.head.rotation, 'z', headZ);
    lerp(this.torso.rotation, 'x', lean);
    this.torso.position.y += (bob - this.torso.position.y) * k;
    this.blinkT -= dt;
    const blink = this.blinkT < 0.12 ? 0.15 : 1;
    if (this.blinkT < 0) this.blinkT = 2.5 + Math.random() * 3;
    for (const e of this.eyes) e.scale.y = e.userData.sy * s * blink;
    for (const e of this.ears) e.rotation.x = Math.sin(t * 2.6 + this.s * 40) * 0.12;
    if (this.tail) this.tail.rotation.y = Math.sin(t * 3) * 0.5;
  }
}

// HUD·꾸미기 화면 동그란 얼굴 그림
export function drawPortrait(lookIn, canvas) {
  const look = normalizeLook(lookIn);
  const ctx = canvas.getContext('2d'), W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const fur = look.type === 'human' ? look.skin : look.fur;
  const cx = W / 2, cy = H * 0.56, r = W * 0.36;
  ctx.fillStyle = fur;
  if (look.type === 'bunny') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.4, cy - r * 1.1, r * 0.22, r * 0.55, sx * -0.14, 0, 7); ctx.fill(); }
  if (look.type === 'cat') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + sx * r * 0.85, cy - r * 0.45); ctx.lineTo(cx + sx * r * 0.55, cy - r * 1.15); ctx.lineTo(cx + sx * r * 0.15, cy - r * 0.8); ctx.fill(); }
  if (look.type === 'bear') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.65, cy - r * 0.75, r * 0.3, 0, 7); ctx.fill(); }
  if (look.type === 'human') {
    ctx.fillStyle = look.hair;
    const st = look.hairStyle;
    if (st === 'long') ctx.fillRect(cx - r * 1.02, cy - r * 0.1, r * 2.04, r * 1.25);
    if (st === 'bob') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.85, cy + r * 0.2, r * 0.3, r * 0.6, 0, 0, 7); ctx.fill(); }
    if (st === 'buns') for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.7, cy - r * 0.95, r * 0.36, 0, 7); ctx.fill(); }
    if (st === 'ponytail') { ctx.beginPath(); ctx.ellipse(cx + r * 1.0, cy - r * 0.1, r * 0.25, r * 0.55, -0.4, 0, 7); ctx.fill(); }
  }
  ctx.fillStyle = fur;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
  if (look.type === 'human') {
    ctx.fillStyle = look.hair;
    const thin = look.hairStyle === 'buzz';
    ctx.beginPath(); ctx.arc(cx, cy - r * 0.05, r * 1.02, Math.PI * (thin ? 1.12 : 1.02), Math.PI * (thin ? 1.88 : 1.98)); ctx.fill();
    if (look.hairStyle === 'curly') for (let i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(cx + (i - 3) * r * 0.32, cy - r * 0.85 - (i % 2) * r * 0.12, r * 0.24, 0, 7); ctx.fill(); }
  }
  const hat = look.hat !== 'none' ? (ITEMS[look.hat] || null) : null;
  if (hat) {
    const c = hat.colors;
    ctx.fillStyle = c[0];
    if (hat.style === 'straw') { ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.62, r * 1.45, r * 0.22, 0, 0, 7); ctx.fill(); ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.85, r * 0.78, r * 0.42, 0, Math.PI, 0); ctx.fill(); ctx.fillStyle = look.ribbon || c[1]; ctx.fillRect(cx - r * 0.78, cy - r * 0.8, r * 1.56, r * 0.15); }
    else if (hat.style === 'cap' || hat.style === 'beanie') { ctx.beginPath(); ctx.arc(cx, cy - r * 0.35, r * 1.02, Math.PI, 0); ctx.fill(); if (hat.style === 'cap') { ctx.beginPath(); ctx.ellipse(cx, cy - r * 0.35, r * 0.75, r * 0.15, 0, 0, 7); ctx.fill(); } else { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy - r * 1.42, r * 0.2, 0, 7); ctx.fill(); } }
    else if (hat.style === 'bow') { ctx.beginPath(); ctx.ellipse(cx + r * 0.55, cy - r * 0.85, r * 0.3, r * 0.18, 0.4, 0, 7); ctx.ellipse(cx + r * 0.95, cy - r * 0.65, r * 0.3, r * 0.18, 0.4, 0, 7); ctx.fill(); }
    else if (hat.style === 'crown') for (let i = 0; i < 7; i++) { ctx.fillStyle = c[i % c.length]; ctx.beginPath(); ctx.arc(cx + (i - 3) * r * 0.3, cy - r * 0.92 + Math.abs(i - 3) * r * 0.07, r * 0.14, 0, 7); ctx.fill(); }
  }
  ctx.fillStyle = '#2b1d14'; ctx.strokeStyle = '#2b1d14'; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
  const eye = (sx, kind) => {
    const x = cx + sx * r * 0.34, y = cy + r * 0.08;
    if (kind === 'smile') { ctx.beginPath(); ctx.arc(x, y + r * 0.06, r * 0.12, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke(); }
    else if (kind === 'sleepy') { ctx.beginPath(); ctx.moveTo(x - r * 0.12, y); ctx.lineTo(x + r * 0.12, y); ctx.stroke(); }
    else { const big = kind === 'round'; ctx.beginPath(); ctx.ellipse(x, y, r * (big ? 0.15 : 0.12), r * (big ? 0.19 : 0.17), 0, 0, 7); ctx.fill(); }
  };
  if (look.eyes === 'wink') { eye(-1, 'dot'); eye(1, 'smile'); } else { eye(-1, look.eyes); eye(1, look.eyes); }
  if (look.cheek !== 'none') {
    ctx.fillStyle = look.cheek === 'freckles' ? '#c98a5a' : 'rgba(255,143,163,0.55)';
    for (const sx of [-1, 1]) {
      if (look.cheek === 'freckles') for (const [dx, dy] of [[0, 0], [0.1, 0.06], [0.09, -0.06]]) { ctx.beginPath(); ctx.arc(cx + sx * r * (0.55 + dx), cy + r * (0.32 + dy), r * 0.03, 0, 7); ctx.fill(); }
      else { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.58, cy + r * 0.36, r * 0.15, r * 0.09, 0, 0, 7); ctx.fill(); }
    }
  }
  const acc = look.acc !== 'none' ? ITEMS[look.acc] : null;
  if (acc?.style === 'glasses') { ctx.strokeStyle = acc.colors[0]; ctx.lineWidth = r * 0.05; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(cx + sx * r * 0.34, cy + r * 0.08, r * 0.22, 0, 7); ctx.stroke(); } }
  if (acc?.style === 'sunglasses') { ctx.fillStyle = acc.colors[0]; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + sx * r * 0.34, cy + r * 0.08, r * 0.25, r * 0.19, 0, 0, 7); ctx.fill(); } }
}
