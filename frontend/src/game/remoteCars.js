import * as THREE from 'three';
import { makeBody, makeWheel, DEFAULT_TEMPLATE } from './car.js';
import { loadGlb, toonify, fitBody, wheelPolicy, showTemplateWheels } from './myVehicle.js';

// ============================================================
//  다른 주민의 차 (멀티플레이)
//  - 서버가 확인해 준 차 { id, glb, tpl } 만 그림. glb 가 없거나(미검증) 못 불러오면 기본 차 모양
//  - GLB 는 차 id 하나당 한 번만 받음 (ModelCache). 주소는 보낼 때마다 새로 서명되므로 id 로 기억
//    받은 모델은 clone 으로 나눠 씀 → 같은 차가 여러 번 들어오거나 메시지가 겹쳐도 다시 안 받음
//  - 받는 사이에 차가 또 바뀌면 늦게 도착한 예전 모델은 버림 (token)
// ============================================================

const MAX_SIZE = 50; // m: 이보다 크거나 크기가 없는 GLB 는 깨진 것으로 보고 기본 차로
const OTHER_COLOR = '#8fc7ff';
const SNAP = 12; // m: 한 번에 이만큼 넘게 옮겨지면 다시 부른 것으로 보고 미끄러지지 않게 바로 옮김

// 두 차 자리 사이 (방향은 짧은 쪽으로 돎). 한쪽이 없거나 순간이동이면 나중 자리 그대로
export function lerpCar(a, b, k) {
  if (!a || !b || Math.hypot(b.x - a.x, b.z - a.z) > SNAP) return b ?? null;
  let dh = (b.h - a.h) % (Math.PI * 2);
  if (dh > Math.PI) dh -= Math.PI * 2; else if (dh < -Math.PI) dh += Math.PI * 2;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, h: a.h + dh * k, d: b.d };
}

// 그려도 되는 모델인지: 메시가 있고, 크기가 유한하고, 말도 안 되게 크지 않음
export function usableModel(obj) {
  if (!obj?.isObject3D) return false;
  let meshes = 0;
  obj.traverse((o) => { if (o.isMesh) meshes++; });
  if (!meshes) return false;
  const box = new THREE.Box3().setFromObject(obj);
  if (box.isEmpty()) return false;
  const size = box.getSize(new THREE.Vector3());
  return [size.x, size.y, size.z, box.min.y].every(Number.isFinite)
    && Math.max(size.x, size.y, size.z) > 0 && Math.max(size.x, size.y, size.z) < MAX_SIZE;
}

export class ModelCache {
  // load(url) → Promise<Object3D> (테스트에서 바꿔 끼움)
  constructor(load = loadGlb) { this.load = load; this.map = new Map(); }
  // 차 id → Promise<섬 그림체로 맞춘 모델 | null>. 실패도 기억해서 다시 요청하지 않음
  get(id, url) {
    if (!id || !url) return Promise.resolve(null);
    let p = this.map.get(id);
    if (!p) {
      p = Promise.resolve().then(() => this.load(url))
        .then((scene) => (usableModel(scene) ? fitBody(toonify(scene)) : null))
        .catch(() => null);
      this.map.set(id, p);
    }
    return p;
  }
}

// 템플릿 바퀴 자리: 서버 attachment 가 이상하면 기본 차 바퀴
function wheelSpec(tpl) {
  const a = tpl?.attachment, D = DEFAULT_TEMPLATE.attachment;
  const ok = Array.isArray(a?.wheels) && a.wheels.length && a.wheels.every((w) => Array.isArray(w) && w.length === 2 && w.every(Number.isFinite));
  const r = Number.isFinite(a?.wheelRadius) && a.wheelRadius > 0 ? a.wheelRadius : D.wheelRadius;
  return { wheels: ok ? a.wheels : D.wheels, r };
}

export class RemoteCar {
  constructor(scene, models) {
    this.scene = scene; this.models = models;
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.root.visible = false;
    this.body = null; this.wheels = [];
    this.key = null; this.token = 0; this.modelId = null; this.disposed = false;
    scene.add(this.root);
    this.setVehicle(null);
  }

  // v: { id, glb, tpl } 또는 null(기본 차). 같은 차면 아무것도 안 함
  setVehicle(v) {
    const key = v?.id ? `${v.id}|${v.glb ? 'glb' : 'none'}` : 'default';
    if (key === this.key) return;
    this.key = key;
    const token = ++this.token;
    this.modelId = null;
    this.useDefault(v?.tpl);
    if (!v?.id || !v.glb) return;
    this.models.get(v.id, v.glb).then((model) => {
      if (token !== this.token || this.disposed || !model) return; // 그사이 바뀜 · 사라짐 · 깨진 모델(기본 차 유지)
      this.useModel(model, v.id);
    });
  }

  useDefault(tpl) {
    this.swapBody(makeBody(OTHER_COLOR));
    for (const w of this.wheels) this.root.remove(w);
    const { wheels, r } = wheelSpec(tpl);
    this.wheels = wheels.map(([x, z]) => { const w = makeWheel(r); w.position.set(x, r, z); this.root.add(w); return w; });
  }

  // 캐시 모델은 나눠 쓰므로 clone (지오메트리·재질 공유). 바퀴는 내 차와 같은 정책 (wheelPolicy)
  useModel(model, id) {
    this.swapBody(model.clone(true));
    showTemplateWheels(this.wheels, wheelPolicy(model));
    this.modelId = id;
  }

  // 지오메트리·재질은 dispose 하지 않음: toon.js 캐시(rbox · toonMat)와 모델 캐시가 다른 차와 같이 씀
  swapBody(obj) {
    if (this.body) this.root.remove(this.body);
    this.body = obj;
    this.root.add(obj);
  }

  place(x, y, z, heading) { this.root.position.set(x, y, z); this.root.rotation.set(0, heading, 0); }

  dispose() {
    this.disposed = true; this.token++;
    this.scene.remove(this.root);
  }
}
