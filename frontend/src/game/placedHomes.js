// ============================================================
//  배치형 단독주택 — 섬 위 집 그리기 · 충돌체 · 문 앞 E · 놓을 자리 미리보기 (서버 GET /home-sites · 섬 알림 {t:'home'})
//  모양은 흥인지문 옆 '내 집'(shops.js myhome)과 같은 형태 · 지붕 · 벽 색은 주인이 고름 · 간판 "OO의 집"
//  자리 규칙은 homeSites.js (칸 지도는 shared/home-buildable.json — 서버와 같은 파일)
//  - 집 자리(앞마당 포함)의 나무는 숨기고 나무 충돌체도 치움 → 집이 사라지면 되살림
//  - 집이 수백 채여도 가볍게: 같은 색 조합의 집은 InstancedMesh 하나로 그림 (그리기 호출 = 쓰인 색 조합 수, 최대 30)
//    멀리 있는 집(SHOW_R 밖)은 인스턴스에서 빼고 문 앞 E 탐색에서도 숨김 (0.5초마다) · 간판 글씨 텍스처는 가까운 집만 만듦
// ============================================================
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { HOME_RULES, homeRect, homeDoor, homePoint, homeYaw, roofHex, wallHex, homeSpotError, decodeMask } from './homeSites.js';
import MASK_JSON from '../../../shared/home-buildable.json' with { type: 'json' };

export const HOME_MASK = decodeMask(MASK_JSON);
const W = 4.4, D = 3.4, H = 2.6;           // shops.js building() 과 같은 크기
const SHOW_R = 110, SIGN_IN = 40, SIGN_OUT = 60, DOOR_R = 30;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

// ---------- 모양 (색 조합마다 지오메트리 한 번) ----------
const shells = new Map();
function shell(roof, wall) {
  const key = `${roof}|${wall}`;
  if (shells.has(key)) return shells.get(key);
  const M = new Merger(), R = roofHex(roof), Wc = wallHex(wall), trim = R;
  M.box(W + 0.3, 0.2, D + 0.3, '#e8dcc8', 0, 0.1, 0);
  M.box(W, H, D, Wc, 0, H / 2 + 0.2, 0);
  M.box(W + 0.12, 0.18, D + 0.12, trim, 0, H + 0.2, 0);
  M.box(1.0, 1.85, 0.12, '#c99468', 0, 1.13, D / 2 + 0.02);           // 문
  M.box(1.16, 0.08, 0.16, trim, 0, 2.09, D / 2 + 0.06);
  M.sphere(0.07, '#ffd166', 0.32, 1.1, D / 2 + 0.1);
  M.box(1.5, 0.1, 0.42, '#d9ccb4', 0, 0.05, D / 2 + 0.36);              // 돌계단
  for (const sx of [-1, 1]) {
    M.box(1.0, 0.9, 0.08, '#ffffff', sx * 1.45, 1.35, D / 2 + 0.03);
    M.pane(0.86, 0.76, 0.06, '#bfe6f7', sx * 1.45, 1.35, D / 2 + 0.07);
  }
  M.geom(new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4).toNonIndexed(), R, 0, H + 0.2 + 0.7, 0, 0, (W + 0.9) * 0.72, 1.4, (D + 0.9) * 0.72);
  M.box(1.6, 0.08, 0.7, R, 0, 2.3, D / 2 + 0.33, 0, 0.26);             // 문 위 작은 지붕
  for (const sx of [-0.68, 0.68]) M.box(0.07, 0.3, 0.07, trim, sx, 2.16, D / 2 + 0.58);
  M.box(0.4, 1.0, 0.4, '#c99468', 1.2, 3.8, -0.6);                      // 굴뚝
  M.cyl(0.05, 0.05, 0.9, '#c99468', -2.6, 0.45, D / 2 + 0.7, 6);        // 우체통
  M.box(0.45, 0.32, 0.3, R, -2.6, 1.0, D / 2 + 0.7);
  for (let i = 0; i < 6; i++) M.sphere(0.13, [R, '#ffd166', '#ffffff'][i % 3], -2.1 + i * 0.25 + (i > 2 ? 3.0 : 0), 0.3, D / 2 + 0.35); // 꽃밭
  const g = M.geometry();
  shells.set(key, g);
  return g;
}
const wood = () => toonMat('#e9b98f');
// 간판은 집 인스턴스와 따로 섬에 놓음 (집 행렬로 옮김)
function signMesh(text, matrix) {
  const tex = signTexture(text, { w: 72, h: 17, size: 10 }), w = wood();
  const m = new THREE.Mesh(rbox(1.8, 0.42, 0.12), [w, w, w, w, toonMat({ map: tex }), w]);
  m.position.set(0, 2.72, D / 2 + 0.08);
  m.applyMatrix4(matrix);
  return m;
}
function disposeSign(m) {
  if (!m) return;
  m.removeFromParent();
  for (const mat of m.material) { mat.map?.dispose(); mat.dispose(); }
}

// 집 몸통 충돌체 (월드 축 사각형)
function bodyRect(h) {
  const s = HOME_RULES.scale, ps = [[-W / 2 - 0.15, -D / 2 - 0.15], [W / 2 + 0.15, D / 2 + 0.15]].map(([lx, lz]) => homePoint(h.x, h.z, h.rot, lx * s, lz * s));
  return { type: 'r', x0: Math.min(ps[0].x, ps[1].x), x1: Math.max(ps[0].x, ps[1].x), z0: Math.min(ps[0].z, ps[1].z), z1: Math.max(ps[0].z, ps[1].z) };
}
const inRect = (r, x, z, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
const rectHitsCollider = (r, c) => c.type === 'c'
  ? Math.hypot(Math.max(r.x0 - c.x, 0, c.x - r.x1), Math.max(r.z0 - c.z, 0, c.z - r.z1)) < c.r
  : r.x0 < c.x1 && c.x0 < r.x1 && r.z0 < c.z1 && c.z0 < r.z1;

export class PlacedHomes {
  constructor(world) {
    this.world = world;
    this.items = new Map(); // propertyId → { data, key, matrix, near, sign, collider, interaction, trees }
    this.mine = new Map();  // 내 집 propertyId → spaceId (내 부동산 목록)
    this.batches = new Map(); // 색 조합 → { mesh: InstancedMesh, cap }
    this.ghost = null; this.updateT = 0; this.px = null; this.pz = null; this.defer = false;
  }

  /** 서버 목록으로 통째로 맞춤 (인스턴스는 한 번만 다시 채움) */
  setAll(list = []) {
    const keep = new Set(list.map((h) => h.propertyId));
    this.defer = true;
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this.remove(id);
    for (const h of list) this.put(h);
    this.defer = false;
    this.rebuild();
  }
  /** 한 채 넣기 · 바꾸기 (revision 이 더 크거나 처음일 때만) */
  put(h) {
    const old = this.items.get(h.propertyId);
    if (old && old.data.revision >= h.revision) return;
    if (old) this.remove(h.propertyId);
    const w = this.world;
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(h.x, w.groundY?.(h.x, h.z) || 0, h.z),
      new THREE.Quaternion().setFromAxisAngle(UP, homeYaw(h.rot)), new THREE.Vector3().setScalar(HOME_RULES.scale));
    const near = this.px == null || Math.hypot(h.x - this.px, h.z - this.pz) < SHOW_R;
    const collider = bodyRect(h); w.addCollider(collider);
    const door = homeDoor(h.x, h.z, h.rot);
    const interaction = { x: door.x, z: door.z, r: 1.5, kind: 'placedHome', hidden: this.px != null && Math.hypot(h.x - this.px, h.z - this.pz) > DOOR_R, propertyId: h.propertyId, ownerName: h.ownerName, ret: [door.retX, door.retZ], retYaw: door.retYaw, label: '' };
    w.interactables.push(interaction);
    const entry = { data: h, key: `${h.roof}|${h.wall}`, matrix, near, sign: null, collider, interaction, trees: this.hideTrees(homeRect(h.x, h.z, h.rot)) };
    this.items.set(h.propertyId, entry);
    this.label(entry);
    if (!this.defer) this.rebuild();
  }
  remove(id) {
    const e = this.items.get(id); if (!e) return;
    const w = this.world;
    disposeSign(e.sign);
    w.removeCollider(e.collider);
    const i = w.interactables.indexOf(e.interaction); if (i >= 0) w.interactables.splice(i, 1);
    this.restoreTrees(e.trees);
    this.items.delete(id);
    if (!this.defer) this.rebuild();
  }

  // ---------- 인스턴스 (색 조합마다 하나) ----------
  /** 가까운 집만 색 조합별 InstancedMesh 에 다시 채움 · 안 쓰는 조합은 숨김 */
  rebuild() {
    const groups = new Map();
    for (const e of this.items.values()) if (e.near) (groups.get(e.key) || groups.set(e.key, []).get(e.key)).push(e);
    for (const [key, b] of this.batches) if (!groups.has(key)) { b.mesh.count = 0; b.mesh.visible = false; }
    for (const [key, list] of groups) {
      const mesh = this.batch(key, list.length);
      list.forEach((e, i) => mesh.setMatrixAt(i, e.matrix));
      mesh.count = list.length; mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere(); // 화면 밖 거르기가 인스턴스 전체 범위로 맞게
    }
  }
  batch(key, n) {
    const old = this.batches.get(key);
    if (old && old.cap >= n) return old.mesh;
    const [roof, wall] = key.split('|');
    let cap = 8; while (cap < n) cap *= 2;
    const mesh = new THREE.InstancedMesh(shell(roof, wall), vcMat(), cap);
    mesh.castShadow = mesh.receiveShadow = true;
    if (old) { old.mesh.removeFromParent(); old.mesh.dispose(); } // 지오메트리 · 재질은 같이 쓰므로 인스턴스 버퍼만 버림
    this.world.scene.add(mesh);
    this.batches.set(key, { mesh, cap });
    return mesh;
  }
  /** 내 부동산 목록에서 내 배치형 단독주택 (문 앞 E: 내 집이면 들어가기) */
  setMine(mineItems = []) {
    this.mine = new Map(mineItems.filter((m) => m.homeSite).map((m) => [String(m.propertyId), m.spaceId]));
    for (const e of this.items.values()) this.label(e);
  }
  label(e) {
    const mine = this.mine.has(e.data.propertyId);
    e.interaction.mine = mine;
    e.interaction.label = mine ? '내 집 들어가기' : `${e.data.ownerName}님의 집`;
  }
  spaceOf(id) { return this.mine.get(id) || null; }
  list() { return [...this.items.values()].map((e) => e.data); }

  // ---------- 나무 숨기기 ----------
  hideTrees(rect) {
    const w = this.world, hidden = [];
    for (const slot of w.treeSlots || []) {
      if (slot.hiddenBy || !inRect(rect, slot.x, slot.z, 0.6)) continue;
      slot.hiddenBy = rect;
      slot.im.setMatrixAt(slot.i, ZERO); slot.im.instanceMatrix.needsUpdate = true;
      slot.shadow.setMatrixAt(slot.si, ZERO); slot.shadow.instanceMatrix.needsUpdate = true;
      const cols = (w.colliders || []).filter((c) => c.type === 'c' && c.decor && c.x === slot.x && c.z === slot.z);
      for (const c of cols) w.removeCollider(c);
      hidden.push({ slot, cols });
    }
    return hidden;
  }
  restoreTrees(hidden = []) {
    for (const { slot, cols } of hidden) {
      slot.hiddenBy = null;
      slot.im.setMatrixAt(slot.i, slot.tree); slot.im.instanceMatrix.needsUpdate = true;
      slot.shadow.setMatrixAt(slot.si, slot.shade); slot.shadow.instanceMatrix.needsUpdate = true;
      for (const c of cols) this.world.addCollider(c);
    }
  }

  /** 0.5초마다: 먼 집은 인스턴스 · 문 앞 탐색에서 빼고, 가까운 집만 간판 텍스처 */
  update(dt, px, pz) {
    this.px = px; this.pz = pz;
    this.updateT -= dt; if (this.updateT > 0) return;
    this.updateT = 0.5;
    let changed = false;
    for (const e of this.items.values()) {
      const d = Math.hypot(e.data.x - px, e.data.z - pz), near = d < SHOW_R;
      if (near !== e.near) { e.near = near; changed = true; }
      e.interaction.hidden = d > DOOR_R;
      if (!e.sign && d < SIGN_IN) { e.sign = signMesh(`${e.data.ownerName}의 집`, e.matrix); this.world.scene.add(e.sign); }
      else if (e.sign && d > SIGN_OUT) { disposeSign(e.sign); e.sign = null; }
    }
    if (changed) this.rebuild();
  }

  // ---------- 놓을 자리 ----------
  /** 지을 수 없으면 이유 (homeSites.HOME_SPOT_REASONS 키), 지을 수 있으면 null. ignore: 옮기는 내 집 */
  placementError(x, z, rot, ignore = null) {
    const err = homeSpotError(HOME_MASK, x, z, rot, this.list(), ignore);
    if (err) return err;
    const w = this.world, rect = homeRect(x, z, rot), own = ignore && this.items.get(ignore);
    const seen = new Set();
    for (let gz = Math.floor(rect.z0 / 4); gz <= Math.floor(rect.z1 / 4); gz++) for (let gx = Math.floor(rect.x0 / 4); gx <= Math.floor(rect.x1 / 4); gx++) {
      for (const c of w.cgrid?.get(gx * 1000 + gz) || []) {
        if (seen.has(c) || c.decor || (own && c === own.collider)) continue;
        seen.add(c);
        if (rectHitsCollider(rect, c)) return 'BLOCKED';
      }
    }
    // 문 · 입구 같은 상호작용 자리(다른 집 문 포함)가 집 자리에 걸리면 안 됨
    if (w.interactables.some((it) => !it.hidden && it !== own?.interaction && inRect(rect, it.x, it.z, 1))) return 'BLOCKED';
    return null;
  }
  showGhost(x, z, rot, roof, wall, ok) {
    if (!this.ghost || this.ghost.key !== `${roof}|${wall}`) {
      this.hideGhost();
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false });
      g.add(new THREE.Mesh(shell(roof, wall), mat));
      const f = HOME_RULES.footprint, pad = new THREE.Mesh(new THREE.PlaneGeometry(f.x1 - f.x0, f.z1 - f.z0).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#7fcb98', transparent: true, opacity: 0.35, depthWrite: false }));
      pad.position.set((f.x0 + f.x1) / 2, 0.06, (f.z0 + f.z1) / 2); g.add(pad);
      g.scale.setScalar(HOME_RULES.scale);
      this.world.scene.add(g);
      this.ghost = { key: `${roof}|${wall}`, group: g, pad, mat };
    }
    const { group, pad } = this.ghost;
    group.position.set(x, this.world.groundY?.(x, z) || 0, z); group.rotation.y = homeYaw(rot);
    pad.material.color.set(ok ? '#7fcb98' : '#ff6b6b');
  }
  hideGhost() {
    if (!this.ghost) return;
    this.ghost.group.removeFromParent();
    this.ghost.mat.dispose(); this.ghost.pad.material.dispose(); this.ghost.pad.geometry.dispose();
    this.ghost = null;
  }
}
