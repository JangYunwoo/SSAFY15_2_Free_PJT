// ============================================================
//  이름표 가림 판정 — 건물 · 나무 뒤에 있는 주민 이름표를 흐리게
//  - 이름표는 DOM(#nameTags)이라 WebGL 깊이와 상관없이 늘 캔버스 위에 그려짐 → 건물 뒤 주민 이름표도 다 보였다
//  - 메시 레이캐스트(삼각형마다) 대신 "상자"로만 판정: 카메라 → 이름표 선분이 상자를 지나면 가려진 것
//  - 상자는 걷기 충돌체(world.colliders · world.cgrid 4m 칸)를 다시 씀
//    · 나무: 나무 자리 충돌 원(decor) → treeList 의 종류 · 크기로 잎 덩어리 상자 (집이 숨긴 나무는 충돌 원도 빠져서 같이 빠짐)
//    · 건물: 장식이 아닌 큰 충돌체 → 충돌체엔 높이가 없어서, 섬 메시 정점을 프레임마다 조금씩 읽어 1m 칸 지붕 높이 지도를 만듦
//      (메시 레이캐스트는 합친 메시 삼각형을 다 돌아 한 번에 18ms 쯤 걸려 버림). 다 만들기 전 · 2m 보다 낮으면(담 · 화단 · 분수 턱) 안 가림
//      못 재면 가리지 않음 → 잘못되면 예전처럼 보이기만 함
//  - 주민마다 0.12초쯤에 한 번만 다시 검사 (Others.placeTag)
//  - 끄기: localStorage 'nameTagOcclusion' = '0'
// ============================================================
import * as THREE from 'three';
import { treeGeometry } from './city.js';

const CELL = 4; // world.addCollider 의 cgrid 칸 크기와 같음
const MIN_HEIGHT = 2.0; // 이보다 낮은 건물 충돌체는 가리지 않음
const MIN_RECT_SIDE = 1.0, MIN_CIRCLE_R = 0.8; // 가로등 · 벤치 · 얇은 담 같은 작은 충돌체는 빼고
const ROOF_VERTS_PER_FRAME = 40000; // 지붕 높이 칸을 만들 때 프레임당 읽는 정점 수
const ROOF_SETTLE_MS = 3000; // 새 충돌체가 생기고 이만큼 뒤 새 메시를 읽음 (모델이 늦게 붙는 집 · 공사장)
const SKIP = null;
const IDENT = new THREE.Matrix4(), mat = new THREE.Matrix4();
const roofKey = (ix, iz) => (ix + 50000) * 100000 + (iz + 50000);

export function nameTagOcclusionEnabled() {
  try { return globalThis.localStorage?.getItem('nameTagOcclusion') !== '0'; } catch { return true; }
}

// 선분 a → b (t: 0~tMax) 가 상자 [x0,x1]×[y0,y1]×[z0,z1] 를 지나는지 (slab)
export function segmentHitsBox(ax, ay, az, bx, by, bz, box, tMax = 0.97) {
  let t0 = 0, t1 = tMax;
  const o = [ax, ay, az], d = [bx - ax, by - ay, bz - az];
  const lo = [box.x0, box.y0, box.z0], hi = [box.x1, box.y1, box.z1];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) return false; continue; }
    let u = (lo[k] - o[k]) / d[k], v = (hi[k] - o[k]) / d[k];
    if (u > v) { const w = u; u = v; v = w; }
    if (u > t0) t0 = u;
    if (v < t1) t1 = v;
    if (t0 > t1) return false;
  }
  return true;
}

const inside = (box, x, y, z) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1 && z > box.z0 && z < box.z1;

// xz 평면에서 a → b 가 지나는 cgrid 칸 (Amanatides-Woo). key 는 world.addCollider 와 같은 gx * 1000 + gz
export function cellsAlong(ax, az, bx, bz, visit) {
  let gx = Math.floor(ax / CELL), gz = Math.floor(az / CELL);
  const ex = Math.floor(bx / CELL), ez = Math.floor(bz / CELL);
  const dx = bx - ax, dz = bz - az;
  const sx = Math.sign(dx), sz = Math.sign(dz);
  const tdx = sx ? Math.abs(CELL / dx) : Infinity, tdz = sz ? Math.abs(CELL / dz) : Infinity;
  let tx = sx ? ((sx > 0 ? (gx + 1) * CELL : gx * CELL) - ax) / dx : Infinity;
  let tz = sz ? ((sz > 0 ? (gz + 1) * CELL : gz * CELL) - az) / dz : Infinity;
  for (let n = 0; n < 512; n++) {
    if (visit(gx * 1000 + gz)) return true;
    if (gx === ex && gz === ez) return false;
    if (tx < tz) { gx += sx; tx += tdx; } else { gz += sz; tz += tdz; }
  }
  return false;
}

// 나무 종류마다 잎 덩어리 상자 (크기 1 기준) — 줄기 아래쪽 · 둥근 잎 모서리는 비움
const canopyCache = new Map();
export function canopyOf(kind) {
  if (canopyCache.has(kind)) return canopyCache.get(kind);
  let c = null;
  try {
    const g = treeGeometry(kind);
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox;
    const r = Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z) * 0.7;
    c = { r, y0: Math.max(b.min.y, b.max.y * 0.4), y1: b.max.y * 0.95 };
  } catch { c = null; }
  canopyCache.set(kind, c);
  return c;
}

export class NameTagOcclusion {
  constructor(world) {
    this.world = world;
    this.boxes = new WeakMap(); // 충돌체 → 상자 | SKIP (못 가림) · 없으면 아직 모름
    this.trees = null; // "x,z" → 나무
    this.roofs = null; // 다 만든 지붕 높이 칸 (1m 칸 → 가장 높은 정점 y)
    this.scan = null; // 만드는 중인 것 { list, i, k, map }
    this.scanned = new WeakSet(); // 이미 읽은 메시 (나중에 생긴 메시만 더 읽음)
    this.colliderCount = -1; this.scanAt = 0; // 충돌체 수가 바뀌면(배치형 집 · 공사장 같은 새 건물) 조금 뒤 새 메시만 더 읽음
    this.seen = new Set();
  }

  // 프레임마다: 지붕 높이 칸을 정점 ROOF_VERTS_PER_FRAME 개씩 조금씩 만듦 (한 번에 다 하면 섬이 커서 끊김 · 섬 전체 약 4초)
  frame(now = 0) {
    if (!this.scan) {
      const n = this.world.colliders?.length ?? 0;
      if (n !== this.colliderCount) { this.colliderCount = n; this.scanAt = this.roofs ? now + ROOF_SETTLE_MS : now; }
      if (this.scanAt !== null && now >= this.scanAt) {
        this.scanAt = null;
        const list = this.collectTargets().filter((o) => !this.scanned.has(o));
        if (list.length || !this.roofs) this.scan = { list, i: 0, k: 0, map: this.roofs || new Map() };
      }
    }
    if (this.scan) this.scanStep(ROOF_VERTS_PER_FRAME);
  }

  scanStep(budget) {
    const s = this.scan, e = mat.elements;
    while (budget > 0 && s.i < s.list.length) {
      const o = s.list[s.i], pos = o.geometry?.attributes?.position;
      if (s.k === 0) this.scanned.add(o);
      if (!pos) { s.i++; s.k = 0; continue; }
      const ident = o.matrixWorld.equals(IDENT);
      if (!ident) mat.copy(o.matrixWorld);
      const end = Math.min(pos.count, s.k + budget);
      for (let k = s.k; k < end; k++) {
        let x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
        if (!ident) {
          const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
          x = X; y = Y; z = Z;
        }
        const key = roofKey(Math.floor(x), Math.floor(z)), had = s.map.get(key);
        if (had === undefined || y > had) s.map.set(key, y);
      }
      budget -= end - s.k;
      if (end >= pos.count) { s.i++; s.k = 0; } else s.k = end;
    }
    if (s.i >= s.list.length) { // 다 만듦 → 쓰기 시작 (처음엔 다 만들기 전 반쪽 지도를 안 씀) · 잰 건물 상자는 새 칸으로 다시 잼
      this.roofs = s.map; this.scan = null; this.boxes = new WeakMap();
    }
  }

  // 지붕 높이를 잴 메시: 나무 · 인스턴스 소품 · 투명(유리 · 그림자 원판 · 빛) · 캐릭터는 빼고
  collectTargets() {
    const trees = new Set(this.world.treeMeshes || []), list = [];
    this.world.scene?.traverseVisible?.((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || trees.has(o)) return;
      if (o.material?.transparent) return;
      list.push(o);
    });
    return list;
  }

  treeAt(c) {
    if (!this.trees || this.trees.size !== (this.world.treeList?.length || 0)) {
      this.trees = new Map();
      for (const t of this.world.treeList || []) this.trees.set(`${t.x},${t.z}`, t);
    }
    return this.trees.get(`${c.x},${c.z}`);
  }

  boxOf(c) {
    const had = this.boxes.get(c);
    if (had !== undefined) return had;
    let box = SKIP;
    if (c.pool || c.vehicle) box = SKIP;
    else if (c.decor) {
      const t = c.type === 'c' && this.treeAt(c), k = t && canopyOf(t.kind);
      if (k) {
        const gy = this.world.groundY?.(t.x, t.z) || 0, r = k.r * t.s;
        box = { x0: t.x - r, x1: t.x + r, z0: t.z - r, z1: t.z + r, y0: gy + k.y0 * t.s, y1: gy + k.y1 * t.s };
      }
    } else {
      const big = c.type === 'c' ? c.r >= MIN_CIRCLE_R : Math.min(c.x1 - c.x0, c.z1 - c.z0) >= MIN_RECT_SIDE;
      if (big) {
        if (!this.roofs) return undefined; // 지붕 칸을 아직 만드는 중 — 그동안은 안 가림
        box = this.measure(c);
      }
    }
    this.boxes.set(c, box);
    return box;
  }

  // 충돌체 바닥 안 1m 칸들의 지붕 높이 중 위쪽 75% 값 (첨탑 · 깃대 하나로 상자가 치솟지 않게)
  measure(c) {
    const [x0, x1, z0, z1] = c.type === 'c' ? [c.x - c.r * 0.85, c.x + c.r * 0.85, c.z - c.r * 0.85, c.z + c.r * 0.85] : [c.x0, c.x1, c.z0, c.z1];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, gy = this.world.groundY?.(cx, cz) || 0;
    const ys = [];
    const ix0 = Math.floor(x0 + 0.3), ix1 = Math.floor(x1 - 0.3), iz0 = Math.floor(z0 + 0.3), iz1 = Math.floor(z1 - 0.3);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) { const y = this.roofs.get(roofKey(ix, iz)); if (y !== undefined) ys.push(y); }
    if (!ys.length) { const y = this.roofs.get(roofKey(Math.floor(cx), Math.floor(cz))); if (y !== undefined) ys.push(y); }
    if (!ys.length) return SKIP;
    ys.sort((a, b) => a - b);
    const top = ys[Math.floor((ys.length - 1) * 0.75)];
    if (!(top - gy >= MIN_HEIGHT)) return SKIP;
    return { x0, x1, z0, z1, y0: gy, y1: top };
  }

  // 카메라 자리(cam) → 이름표 자리(x, y, z) 가 건물 · 나무 상자에 막히는지
  occluded(cam, x, y, z, now) {
    const cgrid = this.world.cgrid;
    if (!cgrid) return false;
    const seen = this.seen; seen.clear();
    return cellsAlong(cam.x, cam.z, x, z, (key) => {
      const list = cgrid.get(key);
      if (!list) return false;
      for (const c of list) {
        if (seen.has(c)) continue;
        seen.add(c);
        const box = this.boxOf(c);
        if (!box) continue;
        if (inside(box, cam.x, cam.y, cam.z) || inside(box, x, y, z)) continue; // 카메라가 잎 속 · 주민이 그 안
        if (segmentHitsBox(cam.x, cam.y, cam.z, x, y, z, box)) return true;
      }
      return false;
    });
  }
}
