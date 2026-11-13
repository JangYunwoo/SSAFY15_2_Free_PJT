// 동글마블 보드 3D 장면 — 승인된 A안 "따뜻한 동네 미니어처" (docs/designs/donggle-marble-20261112.md).
//  섬과 같은 툰 재질(toon.js) · 둥근 상자 · 동그란 그림자 · 주민 아바타(character.js)로 그린다. 모델 파일 · 텍스처 없음.
//  서버 상태를 그리기만 한다: update() 로 받은 소유권 · 위치를 보여 주고, 연출이 끝났는지는 아무도 기다리지 않는다.
import * as THREE from 'three';
import { toonMat, rbox, blobShadow, renderOffWorld } from '../../game/toon.js';
import { Avatar, npcLook } from '../../game/character.js';
import { gridOf, walkPath, won, PLAYER_COLORS } from '../../game/marbleView.js';

const S = 2.15, T = 2; // 칸 간격 · 칸 크기
const C = {
  sky: '#cfeaf5', feverSky: '#ffd9b0', base: '#8fce6b', rim: '#c9a26b', tile: '#f6ecd3', special: '#ffe2a8', text: '#5b4127',
  groups: ['#ff9aa8', '#ffb86b', '#ffe07a', '#8ed6a4', '#8cc4f2'],
  walls: ['#fff4dc', '#ffe3d1', '#e8f3ff'], roofs: ['#e2725b', '#c96a4a', '#7f9fc9'],
};

// 여러 번 쓰는 도형은 한 번만 만든다 (장면을 닫아도 남겨 두고 다음에 다시 씀 — toon.js 의 rbox 와 같은 방식)
const geos = new Map();
const geo = (key, make) => { let g = geos.get(key); if (!g) { g = make(); geos.set(key, g); } return g; };
const mesh = (g, color, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(g, typeof color === 'string' ? toonMat(color) : color); m.position.set(x, y, z); return m; };
const box = (w, h, d, color, x, y, z) => mesh(rbox(w, h, d), color, x, y, z);
const shape = (key, pts, depth) => geo(key, () => {
  const sh = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  return new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
});

function label(lines, { fg, w = 256, h = 256 }, textures) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([text, px, y]) => { g.font = `${px}px Jua, sans-serif`; g.fillText(text, w / 2, y); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.push(t);
  const m = new THREE.Mesh(geo('plane', () => new THREE.PlaneGeometry(1, 1)), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; return m;
}

const windowMat = () => toonMat('#bfe3f7', { emissive: '#3a5a6a' });
function roofOn(g, w, d, y, color) {
  const r = mesh(geo('roof', () => new THREE.ConeGeometry(0.72, 0.5, 4)), color, 0, y + 0.25, 0);
  r.rotation.y = Math.PI / 4; r.scale.set(w * 1.08, 1, d * 1.08); g.add(r);
}
function house(v) {
  const g = new THREE.Group();
  g.add(box(0.95, 0.62, 0.82, C.walls[v % 3], 0, 0.31, 0)); roofOn(g, 0.95, 0.82, 0.62, C.roofs[v % 3]);
  g.add(box(0.2, 0.32, 0.05, '#9a6a43', -0.2, 0.17, 0.41)); g.add(box(0.24, 0.2, 0.05, windowMat(), 0.2, 0.36, 0.41));
  g.add(box(0.12, 0.3, 0.12, '#c96a4a', 0.28, 0.9, -0.1));
  blobShadow(g, 0.75, 0.01); return g;
}
function tower(v) {
  const g = new THREE.Group(), wall = C.walls[(v + 1) % 3];
  g.add(box(1.0, 0.5, 0.86, wall, 0, 0.25, 0)); g.add(box(0.84, 1.25, 0.74, wall, 0, 1.1, 0));
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.add(box(0.15, 0.2, 0.05, windowMat(), -0.25 + c * 0.25, 0.78 + r * 0.33, 0.37));
  g.add(box(0.26, 0.34, 0.05, '#9a6a43', 0, 0.18, 0.43)); roofOn(g, 0.84, 0.74, 1.72, C.roofs[(v + 2) % 3]);
  blobShadow(g, 0.85, 0.01); return g;
}
// 깃발: 소유자 색 + 번호 (색만으로 구분하지 않게)
function flag(owner, numbers) {
  const g = new THREE.Group();
  g.add(mesh(geo('pole', () => new THREE.CylinderGeometry(0.035, 0.035, 1.0, 8)), '#8a6a48', 0, 0.5, 0));
  g.add(mesh(geo('knob', () => new THREE.SphereGeometry(0.06, 10, 8)), '#fff4dc', 0, 1.03, 0));
  g.add(mesh(shape('flag', [[0, 0], [0.5, 0.17], [0, 0.34]], 0.03), PLAYER_COLORS[owner], 0.03, 0.64, -0.015));
  const n = numbers[owner].clone(); n.rotation.x = 0; n.scale.set(0.24, 0.24, 1); n.position.set(0.17, 0.81, 0.02); g.add(n);
  return g;
}
function tree(s = 1, blossom = false) {
  const g = new THREE.Group();
  g.add(mesh(geo('trunk', () => new THREE.CylinderGeometry(0.07, 0.09, 0.4, 8)), '#8a6a48', 0, 0.2, 0));
  const canopy = geo('leafA', () => new THREE.SphereGeometry(0.34, 14, 10));
  const branch = geo('leafB', () => new THREE.SphereGeometry(0.24, 12, 8));
  g.add(mesh(canopy, blossom ? '#eaa1af' : '#51965d', 0, 0.62, 0));
  g.add(mesh(branch, blossom ? '#ffc9d2' : '#95c876', 0.12, 0.86, 0.05));
  g.add(mesh(branch, blossom ? '#f5b4c4' : '#76b26c', -0.21, 0.67, 0.08));
  blobShadow(g, 0.4, 0.01); g.scale.setScalar(s); return g;
}
function coins(n) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) g.add(mesh(geo('coin', () => new THREE.CylinderGeometry(0.2, 0.2, 0.07, 18)), i % 2 ? '#f2c94c' : '#e6b93c', (i % 2) * 0.03, 0.04 + i * 0.075, 0));
  return g;
}
function chest(s = 1) {
  const g = new THREE.Group();
  g.add(box(1.3, 0.7, 0.9, '#b9773f', 0, 0.35, 0)); g.add(box(1.36, 0.14, 0.96, '#e6c36a', 0, 0.72, 0)); g.add(box(1.3, 0.3, 0.9, '#b9773f', 0, 0.92, 0));
  g.add(box(0.22, 0.3, 0.08, '#e6c36a', 0, 0.56, 0.46));
  blobShadow(g, 1.1, 0.01); g.scale.setScalar(s); return g;
}
function specialProp(kind, textures) {
  const g = new THREE.Group();
  if (kind === 'start') {
    const a = mesh(shape('arrow', [[-0.5, -0.14], [0.1, -0.14], [0.1, -0.34], [0.55, 0], [0.1, 0.34], [0.1, 0.14], [-0.5, 0.14]], 0.12), '#6ad28a', 0, 0.02, -0.25);
    a.rotation.x = -Math.PI / 2; a.rotation.z = Math.PI; g.add(a);
  } else if (kind === 'jackpot') { // 복주머니 + 동전
    g.add(mesh(geo('pouch', () => new THREE.SphereGeometry(0.42, 16, 12)), '#e2725b', 0, 0.36, -0.2));
    const tie = mesh(geo('tie', () => new THREE.TorusGeometry(0.3, 0.07, 8, 18)), '#e6c36a', 0, 0.68, -0.2); tie.rotation.x = Math.PI / 2; g.add(tie);
    const c = coins(4); c.position.set(0.5, 0, 0.1); g.add(c); const c2 = coins(2); c2.position.set(-0.48, 0, 0.15); g.add(c2);
    blobShadow(g, 0.6, 0.01).position.z = -0.2;
  } else if (kind === 'event') {
    const b = box(0.62, 0.62, 0.62, '#b79cf0', 0, 0.42, -0.2); b.rotation.y = 0.5; g.add(b);
    const q = label([['?', 210, 138]], { fg: '#ffffff' }, textures); q.rotation.x = 0; q.rotation.y = 0.5; q.scale.set(0.5, 0.5, 1); q.position.set(0.15, 0.42, 0.08); g.add(q);
    blobShadow(g, 0.55, 0.01).position.z = -0.2;
  } else if (kind === 'vault') {
    const c = chest(0.5); c.position.z = -0.2; g.add(c);
  } else if (kind === 'rest') {
    g.add(box(0.8, 0.08, 0.26, '#c9a26b', -0.15, 0.3, -0.25)); g.add(box(0.08, 0.3, 0.2, '#8a6a48', -0.45, 0.15, -0.25)); g.add(box(0.08, 0.3, 0.2, '#8a6a48', 0.15, 0.15, -0.25));
    const t = tree(0.85); t.position.set(0.55, 0, -0.35); g.add(t);
  }
  return g;
}

const easeOutBack = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;

/**
 * @param host 캔버스를 넣을 요소
 * @param board 서버가 준 칸 목록 [{ kind, name, group, price }]
 * @param players 참가자 [{ look }] (자리 순서) · look 이 없으면 자리 색 옷을 입은 주민
 */
export function createBoardScene(host, { board, players, reduced = false, currency = 'COIN' }) {
  const textures = [];
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  host.append(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(C.sky);
  scene.add(new THREE.HemisphereLight('#ffffff', '#6aa84a', 1.8)); scene.add(new THREE.AmbientLight('#ffffff', 0.1));
  const sun = new THREE.DirectionalLight('#fff1d6', 2.2); sun.position.set(-5, 10, 7); scene.add(sun);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);

  const W = S * 5 + 0.5;
  scene.add(box(W + 0.5, 0.4, W + 0.5, C.rim, 0, -0.22, 0)); scene.add(box(W, 0.4, W, C.base, 0, -0.16, 0));
  const numbers = PLAYER_COLORS.map((_, n) => label([[String(n + 1), 190, 138]], { fg: '#ffffff' }, textures));
  const slots = board.map((t, i) => { // 칸 바닥 · 이름은 한 번만, 건물 · 깃발은 slot 에 그때그때
    const [gx, gz] = gridOf(i), g = new THREE.Group(), land = t.kind === 'land';
    g.position.set(gx * S, 0, gz * S); scene.add(g);
    g.add(box(T, 0.3, T, land ? C.tile : C.special, 0, 0.15, 0));
    if (land) {
      g.add(box(T - 0.04, 0.06, 0.42, C.groups[t.group], 0, 0.3, T / 2 - 0.23));
      const lb = label([[t.name, 62, 40], [won(t.price, currency), 46, 98]], { fg: C.text, w: 320, h: 128 }, textures);
      lb.scale.set(1.5, 0.6, 1); lb.position.set(0, 0.31, T / 2 - 0.76); g.add(lb);
    } else {
      const l = label([[t.name, t.name.length > 3 ? 56 : 72, 64]], { fg: C.text, w: 320, h: 128 }, textures);
      l.scale.set(1.7, 0.68, 1); l.position.set(0, 0.31, 0.55); g.add(l);
      const prop = specialProp(t.kind, textures); prop.position.y = 0.3; g.add(prop);
    }
    const slot = new THREE.Group(); slot.position.y = 0.3; g.add(slot);
    return { slot, key: '' };
  });
  // 가운데: 공동 금고 (쌓인 만큼 동전이 늘어남) + 나무
  const vault = chest(1.15); vault.position.set(0, 0.04, 0); scene.add(vault);
  const vaultCoins = new THREE.Group(); vaultCoins.position.set(1.15, 0.04, 0.3); scene.add(vaultCoins);
  const vl = label([['공동 금고', 64, 128]], { fg: C.text }, textures); vl.scale.set(2.4, 2.4, 1); vl.position.set(0, 0.06, 1.5); scene.add(vl);
  [[-2, -2, 1.2, true], [2.1, -1.8, 1, false], [-2.2, 1.6, 0.9, false],
    [2.2, 1.9, 1.1, true], [0, -2.4, 0.8, false]].forEach(([x, z, scale, blossom]) => {
    const plant = tree(scale, blossom);
    plant.position.set(x, 0.04, z);
    scene.add(plant);
  });

  // 말: 주민 아바타 + 발밑 자리 색 원판 + 머리 위 번호
  const spot = (tile, n) => { const [gx, gz] = gridOf(tile); return new THREE.Vector3(gx * S - 0.6 + n * 0.4, 0.3, gz * S + 0.55); };
  const pawns = players.map((p, n) => {
    const avatar = new Avatar(p.look || npcLook({ shirt: PLAYER_COLORS[n] }), { height: 1.25 });
    const root = new THREE.Group(); root.add(avatar.root);
    root.add(mesh(geo('disc', () => new THREE.CylinderGeometry(0.3, 0.3, 0.04, 20)), PLAYER_COLORS[n], 0, 0.02, 0));
    const badge = mesh(geo('badge', () => new THREE.SphereGeometry(0.16, 14, 10)), PLAYER_COLORS[n], 0, 1.62, 0); root.add(badge);
    const num = numbers[n].clone(); num.rotation.x = 0; num.scale.set(0.3, 0.3, 1); num.position.set(0, 1.62, 0.17); root.add(num);
    root.position.copy(spot(0, n)); scene.add(root);
    return { avatar, root, pos: 0, path: [], from: null, t: 0, out: false };
  });

  const tweens = []; // { node, t, dur }: 새 건물 · 깃발이 톡 튀어나옴
  let disposed = false, last = performance.now(), frame = 0, primed = false;
  function resize() {
    const w = host.clientWidth || 640, h = host.clientHeight || 480;
    renderer.setSize(w, h, false); renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
    camera.aspect = w / h;
    const back = Math.max(1, 1.42 / camera.aspect); // 세로로 긴 화면에서는 뒤로 물러나 보드 전체가 보이게
    camera.position.set(1.6 * back, 14 * back, 14.5 * back); camera.lookAt(0, 0, 0.5); camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize); observer.observe(host); resize();

  function tick(now) {
    if (disposed) return;
    frame = requestAnimationFrame(tick);
    const dt = Math.min(100, now - last); last = now;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const w = tweens[i]; w.t += dt; const k = Math.min(1, w.t / w.dur);
      w.node.scale.setScalar(Math.max(0.01, easeOutBack(k)));
      if (k >= 1) tweens.splice(i, 1);
    }
    for (const p of pawns) { // 한 칸씩 통통 뛰어감
      if (!p.path.length) continue;
      const stepMs = Math.min(170, 1500 / p.total);
      p.t += dt; const k = Math.min(1, p.t / stepMs), to = p.path[0];
      p.root.position.lerpVectors(p.from, to, k); p.root.position.y = 0.3 + Math.sin(k * Math.PI) * 0.45;
      if (k >= 1) { p.from = to.clone(); p.path.shift(); p.t = 0; }
    }
    renderOffWorld(renderer, scene, camera);
  }
  frame = requestAnimationFrame(tick);

  return {
    /**
     * lots: [{ owner, level }] · pawns: [{ pos, bankrupt }] · walk: { [자리]: 걸을 칸 수 } (없으면 그 자리로 바로) · vault · fever
     * 처음 부를 때는 연출 없이 지금 상태만 놓는다 (재접속 때 끝난 연출을 다시 틀지 않음).
     */
    update({ lots, pawns: list, walk = {}, vault: amount = 0, stake = 1, fever = false }) {
      lots.forEach((lot, i) => {
        const s = slots[i], key = `${lot.owner}:${lot.level}`;
        if (s.key === key) return;
        s.key = key; s.slot.clear();
        if (lot.owner < 0) return;
        const b = lot.level === 2 ? tower(i) : lot.level === 1 ? house(i) : null;
        if (b) { b.position.set(-0.2, 0, -0.5); s.slot.add(b); }
        const f = flag(lot.owner, numbers); f.position.set(0.72, 0, -0.45); s.slot.add(f);
        if (primed && !reduced) { s.slot.scale.setScalar(0.01); tweens.push({ node: s.slot, t: 0, dur: 420 }); } else s.slot.scale.setScalar(1);
      });
      list.forEach((p, n) => {
        const pawn = pawns[n]; if (!pawn) return;
        pawn.root.visible = !p.bankrupt;
        if (pawn.pos === p.pos && primed) return;
        const steps = primed && !reduced ? walk[n] : 0;
        const tiles = steps ? walkPath(pawn.pos, steps, board.length) : [];
        pawn.pos = p.pos;
        if (tiles.length && tiles.at(-1) === p.pos) { pawn.from = pawn.root.position.clone(); pawn.path = tiles.map((t) => spot(t, n)); pawn.total = tiles.length; pawn.t = 0; }
        else { pawn.path = []; pawn.root.position.copy(spot(p.pos, n)); }
      });
      const stacks = Math.min(4, Math.ceil(amount / Math.max(1, stake / 25))); // 금고 적립 2회분마다 동전 더미 하나
      if (vaultCoins.children.length !== stacks) { vaultCoins.clear(); for (let k = 0; k < stacks; k++) { const c = coins(3 + k); c.position.set(-k * 0.45 - (k > 1 ? 1.4 : 0), 0, k % 2 ? 0.25 : 0); vaultCoins.add(c); } }
      scene.background.set(fever ? C.feverSky : C.sky); sun.color.set(fever ? '#ffc890' : '#fff1d6');
      primed = true;
    },
    canvas: renderer.domElement,
    dispose() {
      disposed = true; cancelAnimationFrame(frame); observer.disconnect();
      for (const p of pawns) p.avatar.dispose();
      for (const t of textures) t.dispose();
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
