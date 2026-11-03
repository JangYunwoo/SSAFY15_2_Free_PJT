// ============================================================
//  가구점 '내 집에 놓아 보기' (옷가게 피팅룸처럼): 내 집을 본뜬 방에 가구를 놓아 봄 — 저장하지 않음
//  방 = 진짜 집 꾸미기(Interior 꾸미기 모드) 그대로: 같은 크기 · 벽지 · 바닥 · 놓인 가구 · 배치 판정 (벽걸이 · 천장걸이 포함)
//  모자란 가구 = 놓아 본 개수 − 이 집에 놓을 수 있는 개수(allowance) · 사기 · 이대로 내 집에 놓기는 engine 이 서버로
// ============================================================
import * as THREE from 'three';
import { Interior } from './interior.js';
import { decorOf } from './homeDecor.js';
import { ITEMS } from '../data/catalog.js';
import { clampPlacementCenter, fitShelf } from './propertyDemo.js';

const plain = (items) => items.map(({ itemId, x, z, rot, floor, shelf }) => ({ itemId, x, z, rot: rot || 0, ...(floor ? { floor } : {}), ...(shelf ? { shelf } : {}) }));
const _ray = new THREE.Raycaster(), _floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3();

export class FurnitureTryRoom {
  // home: { spaceId (없으면 예전 내 집), name, layoutVersion, items, allowance, homeLevel, wallpaper, floor, wallpaperPattern, floorPattern, door, stairs, exteriorStyle }
  constructor(look, home) {
    this.home = { ...home, allowance: { ...(home.allowance || {}) } };
    this.saved = plain(home.items || []); // 서버에 있는 배치 (처음으로 · 바뀌었나)
    this.room = new Interior('home', { look, house: this.saved, propertyId: 'try-room', canEdit: true, homeLevel: home.homeLevel || 1,
      wallpaper: home.wallpaper || null, floorColor: home.floor || null, decor: decorOf(home), exteriorStyle: home.exteriorStyle,
      propertyName: `${home.name} · 놓아 보기`, front: null, onLayout: async () => ({ ok: true }) }); // front: null = 입구 벽 없이 (앞 가구가 가리지 않게)
    this.room.setEditMode(true);
    this.room.editAngle = 0.72; // 위에서가 아니라 앞 위에서 비스듬히 (방 미리보기처럼 가구 앞모습이 보이게)
    this.room.editZoom = 0.88; // 꾸미기 시점보다 가까이 (방이 화면 오른쪽 빈 곳을 채우게)
    this.inset = 0; this.aimed = false;
  }
  // inset: 화면 왼쪽을 가린 가구 목록 판의 몫 (0..1) → 방을 남은 곳 가운데로 (카메라 높이가 잡힌 뒤 한 번 · WASD 로 둘러보면 그대로)
  aim(inset) { this.inset = inset; this.aimed = false; }

  get placing() { return this.room.placing; }
  // 가구마다 놓인 개수 (놓는 중인 것 포함)
  counts() {
    const out = {};
    for (const h of this.room.layout) out[h.itemId] = (out[h.itemId] || 0) + 1;
    if (this.room.placing) out[this.room.placing.it.id] = (out[this.room.placing.it.id] || 0) + 1;
    return out;
  }
  // 화면 왼쪽 목록에 보일 요약: 놓은 가구 · 모자란 개수 · 합계
  summary() {
    const rows = Object.entries(this.counts()).map(([id, count]) => {
      const it = ITEMS[id], have = this.home.allowance[id] || 0;
      return { id, name: it?.name || id, price: it?.price || 0, count, have, need: Math.max(0, count - have) };
    }).sort((a, b) => b.need - a.need || a.name.localeCompare(b.name));
    const changed = JSON.stringify(plain(this.room.layout)) !== JSON.stringify(this.saved) || !!this.room.placing;
    return { spaceId: this.home.spaceId || null, name: this.home.name, rows, cost: rows.reduce((s, r) => s + r.need * r.price, 0),
      missing: rows.reduce((s, r) => s + r.need, 0), placing: this.room.placing?.it.name || null, tabletop: !!this.room.placing?.it.tabletop, changed };
  }
  // 목록에서 고른 가구를 빈자리에 띄움 (놓는 중인 게 있으면 그건 버림)
  place(itemId) {
    if (this.room.placing) this.discard();
    return this.room.startPlacing(itemId) ? null : '이 집에는 더 놓을 빈자리가 없어요';
  }
  rotate() { this.room.rotatePlacing(); }
  // 선반장 위 소품: 다음 단으로 → { shelf, shelves } · 단이 하나뿐이면 null
  shelf() { return this.room.shelfPlacing(); }
  async confirm() { return (await this.room.confirmPlacing()) ? null : this.room.lastPlacementError || '여기에는 놓을 수 없어요'; }
  // Esc: 옮기던 가구는 제자리로 · 새로 띄운 가구는 치움
  cancel() { this.room.cancelPlacing(); }
  // Delete: 놓는 중인 가구를 방에서 뺌 (옮기던 가구도)
  discard() {
    const p = this.room.placing; if (!p) return;
    this.room.scene.remove(p.ghost);
    this.room.placing = null;
  }
  // 화면 클릭 (nx, ny: -1..1): 놓는 중이면 그 바닥으로 옮김 · 아니면 놓인 가구를 집어 듦
  click(nx, ny) {
    const room = this.room;
    if (room.placing) {
      room.camera.updateMatrixWorld();
      _ray.setFromCamera(new THREE.Vector2(nx, ny), room.camera);
      if (!_ray.ray.intersectPlane(_floor, _hit)) return false;
      const p = room.placing;
      Object.assign(p, clampPlacementCenter(p.it.id, Math.round((_hit.x - room.ox) * 4) / 4, Math.round(_hit.z * 4) / 4, p.rot, room.placementLimits));
      p.shelf = Math.max(0, fitShelf(p.it.id, p.x, p.z, p.rot, room.floorLayout(), room.placementLimits, p.shelf)); // 선반장 위면 빈 단으로
      return true;
    }
    const f = room.pickFurnitureAt(nx, ny);
    if (!f) return false;
    room.pickUp(f);
    return true;
  }
  reset() { this.room.setLayout(this.saved); }
  layout() { return plain(this.room.layout); }
  // 이대로 내 집에 놓은 뒤: 서버 배치 · 버전 · 놓을 수 있는 개수를 새로
  applySaved(items, layoutVersion, allowance) {
    this.saved = plain(items); this.home.layoutVersion = layoutVersion;
    if (allowance) this.home.allowance = { ...allowance };
    this.room.setLayout(this.saved);
  }
  bought(itemId, count) { this.home.allowance[itemId] = (this.home.allowance[itemId] || 0) + count; }

  update(dt, t, keys) {
    this.room.update(dt, t, keys, false);
    const cam = this.room.camera;
    if (!this.aimed && cam.position.y > 1) {
      this.aimed = true;
      const seen = 2 * cam.position.distanceTo(this.room.camLook) * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect; // 바라보는 곳에서 보이는 가로 폭
      this.room.editFocus.x = -this.inset / 4 * seen; // 꾸미기 카메라는 editFocus 를 두 번 더함 (보간 목표 + WASD 이동량) → 반만
    }
  }
  resize(aspect) { this.room.resize(aspect); this.aimed = false; }
  dispose() { this.room.dispose(); }
}
