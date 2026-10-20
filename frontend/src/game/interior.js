// ============================================================
//  가게 안 · 내 집 안 장면
//  - 문에서 E → 이 장면으로 바뀜 (engine.js 의 mode 'interior')
//  - 주인에게 E → 대화 후 사고팔기 창 (React), 문 앞 발판에서 E → 밖으로
//  - 내 집: 옷장에서 E → 옷 갈아입기, 🛋 가구 배치 → 놓기·옮기기·돌리기
// ============================================================
import * as THREE from 'three';
import { Avatar, npcLook } from './character.js';
import { box } from './world.js';
import { toonMat, basic, blobShadow } from './toon.js';
import { plankTexture, signTexture } from './textures.js';
import { makeFurniture, ghostOf } from './furniture.js';
import { ITEMS } from '../data/catalog.js';
import { DEMO_PROPERTIES, clampPlacementCenter, findFreePlacement, movePlacement, placementError } from './propertyDemo.js';

export const HOME_HALF = { x: 4.6, z: 3.6 }; // 백엔드 ShopService 와 같게
const HALF_X = 4.6, HALF_Z = 3.6;
const _camPos = new THREE.Vector3(), _camLook = new THREE.Vector3();

// 가게 판(#shopPanel)이 덮지 않는 화면 빈 곳: 가운데(NDC x, y)와 화면에서 차지하는 비율(w, h)
//  style.css: 넓은 화면은 왼쪽, 760px 이하는 아래에 붙음
function freeArea() {
  const el = document.getElementById('shopPanel');
  if (!el) return { x: 0, y: 0, w: 1, h: 1 };
  const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  if (W <= 760) return { x: 0, y: 1 - r.top / H, w: 1, h: r.top / H };
  return { x: r.right / W, y: 0, w: 1 - r.right / W, h: 1 };
}

export const SHOP_INFO = {
  boutique: {
    title: '성수 편집샵', floor: '#e9d6c0', wall: '#fff8ec', accent: '#7fcb98', panel: 'boutique',
    keeper: { name: '세련', tag: '#3B9E7A', look: npcLook({ type: 'cat', fur: '#3b3b44', shirt: '#ffffff', pants: '#3b3b44', accent: '#ffffff' }) },
    lines: ['어서 오세요, 성수 편집샵이에요!\n오늘 들어온 옷 구경하고 가세요~', '마음에 드는 옷은 입어 보고 사도 돼요.\n안 입는 옷은 반값에 사 드려요.'],
  },
  clinic: {
    title: '뷰티 성형외과', floor: '#fff0f4', wall: '#ffffff', accent: '#ff8fa3', panel: 'clinic',
    keeper: { name: '닥터 하트', tag: '#E0628A', look: npcLook({ shirt: '#ffffff', pants: '#7bc8f6', hair: '#3b2416', skin: '#ffdcbf', hairStyle: 'bob' }) },
    lines: ['뷰티 성형외과에 오신 걸 환영해요.\n눈·입·눈썹·볼을 바꿔 드릴게요.', '거울로 미리 보고 마음에 들면 결정하세요.\n한 번에 300벨이에요.'],
  },
  salon: {
    title: '홍대 헤어살롱', floor: '#f2ecff', wall: '#fff8ec', accent: '#c3a6ff', panel: 'salon',
    keeper: { name: '가위손 미미', tag: '#8A6BC7', look: npcLook({ type: 'bunny', fur: '#ffd6e0', shirt: '#c3a6ff', accent: '#ff8fa3' }) },
    lines: ['홍대 헤어살롱이에요깡총!\n오늘은 어떤 머리로 해 드릴까깡총?', '머리 모양은 150벨, 색만 바꾸면 80벨이야깡총.\n동물 친구는 털색을 바꿔 줄게!'],
  },
  furniture: {
    title: '논현 가구점', floor: '#e2c49a', wall: '#fff3d6', accent: '#ffd166', panel: 'furniture',
    keeper: { name: '목수 곰돌이', tag: '#A86F1F', look: npcLook({ type: 'bear', fur: '#9b6b43', shirt: '#7bc8f6', pants: '#4a6fa5', accent: '#e6c8a0' }) },
    lines: ['논현 가구점이다곰! 튼튼한 가구만 판다곰.', '산 가구는 북촌 내 집에 놓을 수 있다곰.\n안 쓰는 가구는 반값에 사 준다곰.'],
  },
  home: { title: '내 집', floor: '#f3d3a6', wall: '#fff8ec', accent: '#ff8fa3', panel: null },
};

export class Interior {
  constructor(kind, { look, owner = '', house = [], onLayout, propertyId = null } = {}) {
    this.kind = kind;
    this.propertyId = propertyId;
    const property = DEMO_PROPERTIES.find((entry) => entry.id === propertyId);
    this.info = property && kind === 'home' ? { ...SHOP_INFO.home, ...property, title: property.name } : SHOP_INFO[kind];
    this.onLayout = onLayout;
    const S = (this.scene = new THREE.Scene());
    S.background = new THREE.Color(this.info.wall === '#ffffff' ? '#ffe9f0' : '#f6e6cc');
    S.add(new THREE.HemisphereLight('#ffffff', '#c9a77a', 2.2));
    const sun = new THREE.DirectionalLight('#fff1d6', 1.6); sun.position.set(3, 8, 6); S.add(sun);
    S.add(new THREE.AmbientLight('#ffffff', 0.25));
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.editMode = false;
    this.editBlend = 0;
    this.editFocus = { x: 0, z: 0 };
    this.colliders = [];
    this.spots = [];
    this.buildRoom();
    // 문 앞 발판 = 나가기
    const mat = box(1.6, 0.04, 0.8, this.info.accent, 0, 0.03, HALF_Z - 0.1, S);
    mat.receiveShadow = false;
    this.spots.push({ kind: 'exit', x: 0, z: HALF_Z - 0.2, r: 1.0, label: '밖으로 나가기' });
    if (this.info.keeper) this.buildKeeper();
    this[`build_${kind}`]?.(owner);
    if (kind === 'home') { this.layout = house.map((h) => ({ ...h })); this.furn = []; this.rebuildFurniture(); }
    this.setLook(look);
    this.yaw = Math.PI;
  }

  setEditMode(enabled) {
    if (enabled && !this.editMode) {
      this.editFocus = { x: 0, z: 0 };
      this.editBasePos = this.camPos?.clone();
      this.editBaseLook = this.camLook?.clone();
    }
    if (!enabled) { this.editBasePos = null; this.editBaseLook = null; }
    this.editMode = !!enabled;
    if (this.player) this.player.visible = !this.editMode;
  }

  // ---------- 방 ----------
  buildRoom() {
    const S = this.scene, info = this.info;
    const tex = plankTexture(info.floor, '#c99468', '#ffffff'); tex.repeat.set(5, 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2 + 0.4, HALF_Z * 2 + 0.4), toonMat({ map: tex }));
    floor.rotation.x = -Math.PI / 2; S.add(floor);
    box(HALF_X * 2 + 0.6, 3.4, 0.3, info.wall, 0, 1.7, -HALF_Z - 0.35, S);
    for (const sx of [-1, 1]) box(0.3, 3.4, HALF_Z * 2 + 0.6, info.wall, sx * (HALF_X + 0.35), 1.7, 0, S);
    box(HALF_X * 2 + 0.6, 0.25, 0.32, info.accent, 0, 0.12, -HALF_Z - 0.32, S);
    for (const sx of [-1, 1]) box(0.32, 0.25, HALF_Z * 2 + 0.6, info.accent, sx * (HALF_X + 0.32), 0.12, 0, S);
    // 뒷벽 창문
    for (const sx of [-2.6, 2.6]) { box(1.3, 1.0, 0.1, '#ffffff', sx, 2.2, -HALF_Z - 0.18, S); box(1.12, 0.82, 0.08, '#bfe6f7', sx, 2.2, -HALF_Z - 0.12, S); }
    // 간판 (뒷벽 가운데)
    const t = signTexture(info.title, { w: 160, h: 40, size: 22 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), toonMat({ map: t }));
    m.position.set(0, 2.85, -HALF_Z - 0.18); S.add(m);
    this.signMesh = m;
  }
  rect(x0, x1, z0, z1) { this.colliders.push({ x0, x1, z0, z1 }); }

  buildKeeper() {
    const S = this.scene, k = this.info.keeper;
    box(2.6, 0.95, 0.7, '#fff8ec', 0, 0.48, -2.1, S);
    box(2.7, 0.1, 0.8, this.info.accent, 0, 1.0, -2.1, S);
    this.rect(-1.35, 1.35, -2.5, -1.7);
    this.keeper = new Avatar(k.look, { height: 1.5 });
    this.keeper.root.position.set(0, 0, -2.9);
    S.add(this.keeper.root);
    this.spots.push({ kind: 'keeper', x: 0, z: -1.25, r: 1.3, label: `${k.name}에게 말 걸기`, name: k.name, tag: k.tag, lines: this.info.lines });
  }

  // ---------- 가게별 꾸밈 ----------
  build_boutique() {
    const S = this.scene;
    // 옷걸이 행거 + 진열된 옷
    for (const sx of [-1, 1]) {
      const x = sx * 3.3;
      for (const dz of [-1.2, 1.2]) box(0.08, 1.7, 0.08, '#3b3b44', x, 0.85, dz, S);
      box(0.06, 0.06, 2.5, '#3b3b44', x, 1.7, 0, S);
      const tops = Object.values(ITEMS).filter((it) => it.kind === 'top');
      for (let i = 0; i < 4; i++) {
        const it = tops[(i + (sx > 0 ? 4 : 0)) % tops.length];
        box(0.12, 0.8, 0.6, it.colors[0], x, 1.2, -0.9 + i * 0.6, S);
      }
      this.rect(x - 0.3, x + 0.3, -1.4, 1.4);
    }
    // 마네킹 2개 (모자·안경)
    for (const [x, z, col] of [[-1.7, 0.6, '#ffd166'], [1.7, 0.6, '#c3a6ff']]) {
      const g = new THREE.Group(); g.position.set(x, 0, z); S.add(g);
      box(0.5, 0.08, 0.5, '#3b3b44', 0, 0.04, 0, g);
      box(0.06, 0.9, 0.06, '#3b3b44', 0, 0.5, 0, g);
      box(0.5, 0.65, 0.32, col, 0, 1.2, 0, g);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), toonMat('#fff8ec')); h.position.y = 1.75; g.add(h);
      this.colliders.push({ x0: x - 0.35, x1: x + 0.35, z0: z - 0.35, z1: z + 0.35 });
    }
    // 큰 거울
    box(0.9, 1.8, 0.1, '#e9b98f', -3.6, 1.0, -3.2, S); box(0.75, 1.6, 0.06, '#e6f6ff', -3.6, 1.0, -3.13, S);
  }
  build_clinic() {
    const S = this.scene;
    // 진료 의자 2개 + 거울
    for (const sx of [-1, 1]) {
      const x = sx * 2.9;
      box(1.0, 0.5, 1.4, '#ff9fb8', x, 0.45, 0.2, S); box(1.0, 0.9, 0.25, '#ff9fb8', x, 0.95, -0.4, S);
      box(1.1, 1.3, 0.08, '#ffffff', x, 1.5, -HALF_Z - 0.12, S); box(0.95, 1.15, 0.06, '#e6f6ff', x, 1.5, -HALF_Z - 0.06, S);
      this.rect(x - 0.55, x + 0.55, -0.6, 0.95);
    }
    // 화분 · 대기 소파
    box(1.8, 0.45, 0.7, '#ffd1dc', 0, 0.3, 1.4, S); box(1.8, 0.5, 0.2, '#ffd1dc', 0, 0.6, 1.7, S);
    this.rect(-0.95, 0.95, 1.0, 1.85);
    const p = makeFurniture(ITEMS.plant_pot); p.position.set(3.9, 0, 2.7); S.add(p);
  }
  build_salon() {
    const S = this.scene;
    for (const sx of [-1, 1]) {
      const x = sx * 3.0;
      // 미용 의자 + 큰 거울 + 드라이어
      const ch = makeFurniture({ style: 'chair', colors: ['#c3a6ff'], size: [0.7, 0.7] }); ch.position.set(x, 0, -0.6); ch.rotation.y = Math.PI; S.add(ch);
      box(1.2, 1.6, 0.08, '#ffffff', x, 1.5, -HALF_Z - 0.12, S); box(1.05, 1.45, 0.06, '#e6f6ff', x, 1.5, -HALF_Z - 0.06, S);
      box(0.6, 0.06, 0.4, '#e9b98f', x, 1.0, -HALF_Z + 0.15, S);
      this.rect(x - 0.4, x + 0.4, -1.0, -0.2);
    }
    // 샴푸대
    box(1.2, 0.8, 0.8, '#ffffff', 0, 0.4, 1.8, S); box(0.8, 0.12, 0.5, '#bfe6f7', 0, 0.85, 1.8, S);
    this.rect(-0.65, 0.65, 1.35, 2.25);
  }
  build_furniture() {
    const S = this.scene, list = Object.values(ITEMS).filter((it) => it.kind === 'furniture' && !it.flat);
    // 진열: 양옆에 가구들
    const slots = [[-3.4, -1.2], [-3.4, 0.6], [-3.4, 2.2], [3.4, -1.2], [3.4, 0.6], [3.4, 2.2], [-1.6, 1.2], [1.6, 1.2]];
    slots.forEach(([x, z], i) => {
      const it = list[i % list.length], g = makeFurniture(it);
      g.position.set(x, 0, z); g.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; if (Math.abs(x) < 2) g.rotation.y = 0;
      g.scale.setScalar(0.8); S.add(g);
      const [w, d] = it.size || [1, 1], hw = Math.max(w, d) * 0.4;
      this.rect(x - hw, x + hw, z - hw, z + hw);
    });
    const rug = makeFurniture(ITEMS.rug_round); rug.position.set(0, 0, 0.3); S.add(rug);
  }
  build_home(owner) {
    const S = this.scene;
    if (owner) {
      const t = signTexture(this.propertyId ? this.info.title : `${owner}의 집`, { w: 160, h: 40, size: 22 });
      this.signMesh.material = toonMat({ map: t });
    }
    // 옷장 (뒷벽 왼쪽) — E: 옷 갈아입기
    box(1.4, 2.1, 0.7, '#e9b98f', -3.5, 1.05, -3.1, S);
    box(0.02, 1.9, 0.02, '#a8743f', -3.5, 1.05, -2.74, S);
    for (const sx of [-0.12, 0.12]) box(0.05, 0.3, 0.05, '#ffd166', -3.5 + sx, 1.1, -2.72, S);
    this.rect(-4.25, -2.75, -3.6, -2.7);
    this.spots.push({ kind: 'closet', x: -3.5, z: -2.2, r: 1.2, label: '옷장 열기 (옷 갈아입기)' });
    this.furnRoot = new THREE.Group(); S.add(this.furnRoot);
  }

  // ---------- 내 집 가구 ----------
  rebuildFurniture() {
    this.furnRoot.clear();
    this.furn = this.layout.map((h) => {
      const it = ITEMS[h.itemId]; if (!it) return null;
      const g = makeFurniture(it); g.position.set(h.x, 0, h.z); g.rotation.y = (h.rot || 0) * Math.PI / 2;
      this.furnRoot.add(g);
      return { h, g, it };
    }).filter(Boolean);
  }
  furnColliders() {
    if (this.kind !== 'home') return [];
    return this.furn.filter((f) => !f.it.flat).map(({ h, it }) => {
      const [w, d] = it.size || [1, 1], rot = (h.rot || 0) % 2, hw = (rot ? d : w) / 2 * 0.9, hd = (rot ? w : d) / 2 * 0.9;
      return { x0: h.x - hw, x1: h.x + hw, z0: h.z - hd, z1: h.z + hd };
    });
  }
  startPlacing(itemId, from = null) {
    const it = ITEMS[itemId]; if (!it) return false;
    if (this.placing) this.cancelPlacing();
    const rot = from?.rot || 0;
    const center = this.propertyId
      ? findFreePlacement(itemId, from?.x ?? 0, from?.z ?? 0, rot, this.layout)
      : { x: 0, z: 0 };
    if (!center) return false;
    const real = makeFurniture(it), ghost = ghostOf(real);
    this.scene.add(ghost);
    ghost.position.set(center.x, 0.02, center.z);
    this.placing = { it, ghost, rot, from, ...center };
    return true;
  }
  rotatePlacing() {
    if (!this.placing) return;
    const placing = this.placing;
    const nextRot = (placing.rot + 1) % 4;
    const next = this.propertyId ? clampPlacementCenter(placing.it.id, placing.x, placing.z, nextRot) : null;
    if (this.propertyId && placementError(placing.it.id, next.x, next.z, nextRot, this.layout)) return;
    placing.rot = nextRot;
    if (next) Object.assign(placing, next);
  }
  cancelPlacing() {
    if (this.placementSaving) return;
    const p = this.placing; if (!p) return;
    this.scene.remove(p.ghost);
    if (p.from) {
      this.layout.push(p.from); this.rebuildFurniture();
      if (!this.propertyId) this.onLayout?.(this.layout); // 서버 집은 집어 든 상태를 저장하지 않았으므로 복원만 한다.
    }
    this.placing = null;
  }
  async storePlacing() {
    if (!this.placing?.from || this.placementSaving) return false;
    this.placementSaving = true;
    try {
      if (this.propertyId) {
        const saved = await this.onLayout?.(this.layout);
        if (saved?.ok === false) { this.lastPlacementError = saved.message; return false; }
      }
    } catch (error) { this.lastPlacementError = error.message; return false; }
    finally { this.placementSaving = false; }
    this.scene.remove(this.placing.ghost);
    this.placing = null;
    return true;
  }
  async confirmPlacing() {
    const p = this.placing; if (!p || this.placementSaving) return false;
    const { x, z } = p.ghost.position;
    const next = { itemId: p.it.id, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, rot: p.rot };
    if (this.propertyId) {
      this.lastPlacementError = placementError(next.itemId, next.x, next.z, next.rot, this.layout);
      if (this.lastPlacementError) return false;
      this.placementSaving = true;
      try {
        const saved = await this.onLayout?.([...this.layout, next]);
        if (saved?.ok === false) { this.lastPlacementError = saved.message; return false; }
      } catch (error) { this.lastPlacementError = error.message; return false; }
      finally { this.placementSaving = false; }
    }
    this.layout.push(next);
    this.scene.remove(p.ghost);
    this.placing = null;
    this.rebuildFurniture();
    if (!this.propertyId) this.onLayout?.(this.layout);
    return true;
  }
  pickUp(f) {
    const i = this.layout.indexOf(f.h); if (i < 0) return;
    this.layout.splice(i, 1);
    this.rebuildFurniture();
    this.startPlacing(f.h.itemId, f.h);
    if (!this.propertyId) this.onLayout?.(this.layout);
  }
  pickFurnitureAt(x, y) {
    if (!this.editMode || this.placing) return null;
    this.camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    for (const hit of ray.intersectObjects(this.furnRoot.children, true)) {
      const selected = this.furn.find(({ g }) => {
        for (let node = hit.object; node; node = node.parent) if (node === g) return true;
        return false;
      });
      if (selected) return selected;
    }
    return null;
  }
  // 가구를 더 놓을 수 있는지: 가진 개수 - 놓인 개수
  placedCount(itemId) { return this.layout.filter((h) => h.itemId === itemId).length + (this.placing?.it.id === itemId ? 1 : 0); }

  // ---------- 플레이어 ----------
  setLook(look) {
    const pos = this.player ? this.player.position.clone() : new THREE.Vector3(0, 0, HALF_Z - 1.2);
    const ry = this.player ? this.player.rotation.y : Math.PI;
    if (this.avatar) this.scene.remove(this.avatar.root);
    this.avatar = new Avatar(look, { height: 1.7 });
    this.player = this.avatar.root;
    this.player.position.copy(pos); this.player.rotation.y = ry;
    this.player.visible = !this.editMode;
    this.scene.add(this.player);
  }
  canWalk(x, z) {
    if (Math.abs(x) > HALF_X - 0.35 || z < -HALF_Z + 0.35 || z > HALF_Z - 0.05) return false;
    for (const c of [...this.colliders, ...this.furnColliders()]) if (x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3) return false;
    return true;
  }

  // 매 프레임: 움직이고 가장 가까운 대상 돌려주기
  //  mirror: 거울 보며 고르는 중 ('face' 성형외과·미용실 / 'body' 옷) → 카메라 쪽으로 돌아서고 카메라가 다가감
  update(dt, t, keys, busy, mirror = null) {
    let f = 0, r = 0;
    if (!busy) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) r -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) r += 1;
    }
    const moving = !!(f || r), p = this.player.position;
    if (moving && this.editMode && this.propertyId && this.placing) {
      const step = 3.8 * dt / Math.hypot(f, r);
      Object.assign(this.placing, movePlacement(this.placing.it.id, this.placing.x, this.placing.z,
        this.placing.rot, r * step, -f * step, this.layout));
    } else if (moving && this.editMode && this.propertyId) {
      const step = 4.8 * dt / Math.hypot(f, r);
      this.editFocus.x = THREE.MathUtils.clamp(this.editFocus.x + r * step, -HALF_X, HALF_X);
      this.editFocus.z = THREE.MathUtils.clamp(this.editFocus.z - f * step, -HALF_Z, HALF_Z);
    } else if (moving && !this.editMode) {
      const l = Math.hypot(f, r), sp = 3.8 * dt;
      const dx = (r / l) * sp, dz = (-f / l) * sp;
      if (this.canWalk(p.x + dx, p.z)) p.x += dx;
      if (this.canWalk(p.x, p.z + dz)) p.z += dz;
      this.yaw = Math.atan2(dx, dz);
    }
    if (mirror) this.yaw = 0;
    this.avatar.animate(dt, t, { moving: moving && !this.editMode, yaw: this.yaw });
    if (this.keeper) {
      const d = Math.hypot(p.x, p.z + 2.9);
      this.keeper.animate(dt, t, { yaw: Math.atan2(p.x, p.z + 2.9), wave: d < 3 && Math.sin(t * 0.9) > 0.6 });
    }
    // 집 꾸미기 모드는 선택한 가구를 직접 움직이고, 기존 내 집 모드는 캐릭터 앞에 둔다.
    if (this.placing) {
      const g = this.placing.ghost;
      const gx = this.editMode && this.propertyId ? this.placing.x : THREE.MathUtils.clamp(Math.round((p.x + Math.sin(this.yaw) * 1.4) * 2) / 2, -HALF_X + 0.5, HALF_X - 0.5);
      const gz = this.editMode && this.propertyId ? this.placing.z : THREE.MathUtils.clamp(Math.round((p.z + Math.cos(this.yaw) * 1.4) * 2) / 2, -HALF_Z + 0.5, HALF_Z - 0.6);
      g.position.set(gx, 0.02 + Math.sin(t * 5) * 0.03, gz);
      g.rotation.y = this.placing.rot * Math.PI / 2;
    }
    // 카메라: 방 앞 위에서, 플레이어를 살짝 따라감
    //  거울 보기: 앞에서 가까이. 판이 덮지 않는 빈 곳 가운데에 얼굴(또는 온몸)이 빈 곳의 65% 크기로 오게
    let wantPos, wantLook;
    if (this.editMode && this.kind === 'home') {
      const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
      const height = Math.max(9, (HALF_Z * 2 + 0.5) / (2 * Math.tan(halfFov)),
        (HALF_X * 2 + 0.5) / (2 * this.camera.aspect * Math.tan(halfFov))) * 1.35 * 1.5;
      wantPos = _camPos.set(0, height, 0);
      wantLook = _camLook.set(0, 0, 0);
    } else if (mirror) {
      const a = freeArea(), face = mirror === 'face', asp = this.camera.aspect;
      const size = face ? 1.2 : 2.1, focusY = face ? 1.45 : 0.95, fill = 0.65; // 머리+모자 / 온몸 (m)
      const half = Math.max(size / (fill * a.h), size / (fill * a.w * asp)) / 2; // 화면 절반 높이 (m)
      const d = half / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const lx = THREE.MathUtils.clamp(p.x - a.x * half * asp, -HALF_X + 0.6, HALF_X - 0.6);
      const ly = p.y + focusY - a.y * half;
      wantLook = _camLook.set(lx, ly, p.z);
      wantPos = _camPos.set(lx, ly + d * 0.12, p.z + d); // 살짝 내려다봄
    } else {
      const cx = p.x * 0.35;
      wantPos = _camPos.set(cx, 8.2, 9.6);
      wantLook = _camLook.set(cx, 0.6, -0.3);
    }
    const k = this.camPos ? 1 - Math.exp(-dt * 5) : 1;
    this.camPos ||= new THREE.Vector3(); this.camLook ||= new THREE.Vector3();
    const topDown = this.editMode && this.kind === 'home';
    if (topDown) {
      // 배치 시점으로 진입하는 움직임만 보간하고, WASD 이동량은 그대로 더한다.
      this.editBasePos ||= this.camPos.clone();
      this.editBaseLook ||= this.camLook.clone();
      this.editBasePos.lerp(wantPos, k);
      this.editBaseLook.lerp(wantLook, k);
      this.camPos.copy(this.editBasePos);
      this.camLook.copy(this.editBaseLook);
      this.camPos.x += this.editFocus.x; this.camPos.z += this.editFocus.z;
      this.camLook.x += this.editFocus.x; this.camLook.z += this.editFocus.z;
    } else {
      this.camPos.lerp(wantPos, k);
      this.camLook.lerp(wantLook, k);
    }
    this.editBlend = THREE.MathUtils.clamp(this.editBlend + (topDown ? 1 : -1) * dt * 2.5, 0, 1);
    const blend = this.editBlend * this.editBlend * (3 - 2 * this.editBlend);
    this.camera.up.set(0, 1 - blend, -blend).normalize();
    if (topDown && this.editBlend === 1 && this.editBasePos.distanceToSquared(wantPos) < 0.0001) {
      this.editBasePos.copy(wantPos);
      this.editBaseLook.copy(wantLook);
      this.camPos.copy(wantPos);
      this.camLook.copy(wantLook);
      this.camPos.x += this.editFocus.x; this.camPos.z += this.editFocus.z;
      this.camLook.x += this.editFocus.x; this.camLook.z += this.editFocus.z;
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    if (busy || (this.editMode && this.propertyId)) return null;
    let best = null, bd = Infinity;
    for (const s of this.spots) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < s.r && d < bd) { bd = d; best = s; } }
    if (!best && this.kind === 'home' && !this.placing && !this.propertyId) {
      for (const fu of this.furn) {
        const d = Math.hypot(fu.h.x - p.x, fu.h.z - p.z);
        if (d < 1.4 && d < bd) { bd = d; best = { kind: 'furn', f: fu, label: `${fu.it.name} 옮기기` }; }
      }
    }
    return best;
  }

  resize(aspect) { this.camera.aspect = aspect; this.camera.fov = aspect < 1 ? 58 : 40; this.camera.updateProjectionMatrix(); }
  dispose() { this.scene.traverse((o) => { if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose?.(); }); }
}

export { blobShadow, basic };
