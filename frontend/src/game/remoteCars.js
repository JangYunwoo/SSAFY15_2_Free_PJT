import * as THREE from 'three';
import { CAR_SCALE, DEFAULT_CAR_COLOR, makeWheel, DEFAULT_TEMPLATE } from './car.js';
import { chassisOf, chassisTemplate, hubStyle, makeChassisBody } from './vehicleChassis.js';
import { LICENSE_RENTAL_COLOR } from './licenseTest.js';
import { loadGlb, toonify, fitBody, showTemplateWheels } from './myVehicle.js';
import { applyVehicleAppearance, disposeVehicleAppearance, instantiateVehicleModel, readAppView, wheelsOf } from './vehicleAppearance.js';
import { applyWheelChoice, releaseWheelChoice } from './wheelChoice.js';
import { buildChassisColoredBody, buildCustomizedBody, disposeCustomizedBody } from '../vehicle/vehicleAppearance.js';
import { decodeVerified, fetchBytes, sharedTemplate } from '../vehicle/template.js';
import { chassisTemplateFor } from '../vehicle/chassisSides.js';
import { chassisFor, mountBody } from '../vehicle/drawing3d/chassis.js';
import { disposeModel } from '../vehicle/drawing3d/generate.js';
import { loadSavedModel } from '../vehicle/drawing3d/savedModel.js';
import { sharedDrawnVehicle } from '../api/drawnVehicleApi.js';
import { markBodyClass } from './riderRoof.js';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const FINISHES = new Set(['matte', 'glossy', 'metallic']);
// 섬 카드 tpl.look { b, s, f, k } (절차형 차의 장착 꾸미기 색) → { bodyColor, secondaryColor, finish, key } · 이상하면 null (기본색)
export function readLook(look) {
  if (!look || !HEX.test(look.b) || !HEX.test(look.s)) return null;
  const side = (a) => (a && typeof a.u === 'string' && /^[0-9a-f]{64}$/.test(a.h) ? { url: a.u, hash: a.h } : null);
  const l = side(look.art?.l), r = side(look.art?.r);
  return { bodyColor: look.b, secondaryColor: look.s, finish: FINISHES.has(look.f) ? look.f : 'matte', key: String(look.k ?? `${look.b}${look.s}${look.f}`),
    art: l && r ? { left: l, right: r } : null };
}

// ============================================================
//  다른 주민의 차 (멀티플레이)
//  - 서버가 확인해 준 차 { id, glb, tpl } 만 그림. glb 가 없거나(미검증) 못 불러오면 기본 차 모양
//  - GLB 는 차 id 하나당 한 번만 받음 (ModelCache). 주소는 보낼 때마다 새로 서명되므로 id 로 기억
//    받은 모델은 clone 으로 나눠 씀 → 같은 차가 여러 번 들어오거나 메시지가 겹쳐도 다시 안 받음
//  - 받는 사이에 차가 또 바뀌면 늦게 도착한 예전 모델은 버림 (token)
//  - 외형(차체 색)은 리비전이 더 클 때만 바꿈. 늦게 온 · 같은 알림은 무시하고, 색만 바꾸지 GLB 는 다시 안 받음
//    p:null(원본 색)도 더 새 리비전이면 똑같이 적용
//  - 차종: 서버 카드 tpl.bodyClass · tpl.grade (서버가 인정한 성능 모델). GLB 가 없거나 못 받으면 그 차종 절차형 차로
//  - 그린 탈것: 서버가 소환 선택으로 확인한 dv { id, r } 가 있으면 AI 차 · 기본 차 대신 그 몸통 (DrawnCache 로 id@r 당 한 번만 받음)
//    받는 동안 · 못 받으면 원래 차 그대로. dv 가 없어지면 마지막으로 받은 차 카드로 돌아감
// ============================================================

const MAX_SIZE = 50; // m: 이보다 크거나 크기가 없는 GLB 는 깨진 것으로 보고 기본 차로
// 두 차 자리 사이 (방향은 짧은 쪽으로 돎). 한쪽이 없거나 순간이동이면 나중 자리 그대로
export { lerpCar } from './remoteMotion.js'; // 보간은 remoteMotion.js (가벼운 모듈)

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

// 다른 주민의 그린 탈것 몸통: `${id}@${revision}` 당 한 번만 받아 만든 model 을 나눠 씀 (mountBody 가 Mesh 를 clone)
//  쓰는 차가 없어진 몸통은 개수가 넘칠 때 GPU 자원까지 놓아 줌. 실패는 기억하지 않음 (다음 알림 · 다시 접속 때 다시)
const DRAWN_MAX = 16;
export class DrawnCache {
  // load(id) → Promise<{ mesh, look }> · build(saved) → Promise<model> (테스트에서 바꿔 끼움)
  constructor(load = sharedDrawnVehicle, build = async (saved) => (await loadSavedModel(saved, { symmetric: true })).model, dispose = disposeModel) {
    this.load = load; this.build = build; this.dispose = dispose; this.map = new Map();
  }
  acquire(id, revision) {
    const key = `${id}@${revision}`;
    let e = this.map.get(key);
    if (!e) {
      e = { users: 0, model: null };
      e.promise = Promise.resolve().then(() => this.load(id)).then((saved) => this.build(saved))
        .then((model) => { e.model = model; return model; })
        .catch(() => { if (this.map.get(key) === e) this.map.delete(key); return null; });
      this.map.set(key, e);
    }
    e.users++;
    return { key, promise: e.promise };
  }
  release(key) {
    const e = this.map.get(key);
    if (!e) return;
    e.users = Math.max(0, e.users - 1);
    if (this.map.size <= DRAWN_MAX) return;
    for (const [k, x] of this.map) {
      if (this.map.size <= DRAWN_MAX) break;
      if (x.users === 0 && x.model) { this.map.delete(k); this.dispose(x.model); }
    }
  }
}
const sharedDrawnCache = new DrawnCache();

// 템플릿 바퀴 자리: 서버 attachment 가 이상하면 기본 차 바퀴
function wheelSpec(tpl) {
  const a = tpl?.attachment, D = DEFAULT_TEMPLATE.attachment;
  const ok = Array.isArray(a?.wheels) && a.wheels.length && a.wheels.every((w) => Array.isArray(w) && w.length === 2 && w.every(Number.isFinite));
  const r = Number.isFinite(a?.wheelRadius) && a.wheelRadius > 0 ? a.wheelRadius : D.wheelRadius;
  return { wheels: ok ? a.wheels : D.wheels, r };
}

export class RemoteCar {
  // art: 스티커 그림(cache PNG) 받기 · 템플릿 — 테스트에서 바꿔 끼움
  constructor(scene, models, art = { load: fetchBytes, template: sharedTemplate }, drawnModels = sharedDrawnCache) {
    this.scene = scene; this.models = models; this.art = art; this.drawnModels = drawnModels;
    this.drawn = null; this.lastV = null; // 지금 그린 탈것 { key } · 그린 탈것을 내리면 돌아갈 마지막 차 카드
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.root.visible = false;
    this.root.scale.setScalar(CAR_SCALE);
    this.body = null; this.wheels = [];
    this.key = null; this.token = 0; this.modelId = null; this.disposed = false;
    this.vehicleId = null; this.app = null; // 지금 차 id · 가진 외형 { revision, appearance }
    scene.add(this.root);
    this.setVehicle(null);
  }

  // v: { id|vehicleAssetId, glb, tpl, app } 또는 null(기본 차). 같은 차면 모델은 그대로 두고 외형만 (리비전 규칙대로)
  //  차종·등급이 바뀌면(성능 모델 적용) 다시 그린다. GLB 는 모델 캐시라 다시 받지 않는다
  setVehicle(v) {
    // 12단계: 서버 순서 번호(seq)가 지금보다 작으면 늦게 온 예전 모습 → 버림 (번호 없는 예전 서버 메시지는 그대로 받음)
    if (Number.isFinite(v?.seq)) {
      if (Number.isFinite(this.seq) && v.seq < this.seq) return false;
      this.seq = v.seq;
    }
    this.lastV = v ?? null;
    if (this.drawn || this.rental) return; // 그린 탈것을 띄운 동안은 기억만 (내리면 이 카드로)
    this.render(v);
  }

  render(v) {
    const id = v?.vehicleAssetId ?? v?.id ?? null, c = chassisOf(v?.tpl), look = readLook(v?.tpl?.look);
    const key = id ? `${id}|${v.glb ? 'glb' : 'none'}|${c.bodyClass}|${c.grade}|${c.realModel ?? ''}|${look?.key ?? ''}` : 'default';
    if (key === this.key) { if (id) this.setAppearance(id, v.app); return; }
    this.key = key;
    const token = ++this.token;
    this.modelId = null;
    this.vehicleId = id;
    this.app = readAppView(v?.app); // 다른 차로 바뀌면 그 차의 외형부터 새로
    this.tpl = v?.tpl ?? null;
    this.useDefault(v?.tpl);
    if (!id || !v.glb) return;
    this.models.get(id, v.glb).then((model) => {
      if (token !== this.token || this.disposed || !model) return; // 그사이 바뀜 · 사라짐 · 깨진 모델(기본 차 유지)
      this.useModel(model, id);
    });
  }

  // 그린 탈것 dv { id, r } 또는 null(내림). 같은 id · revision 이면 그대로. 받는 동안 · 못 받으면 원래 차
  setDrawn(dv) {
    const want = typeof dv?.id === 'string' && Number.isFinite(dv?.r) ? dv : null;
    this.lastDv = want;
    if (this.rental) return; // 노란 연습차를 반납하면 이 탈것으로
    if ((want ? `${want.id}@${want.r}` : null) === (this.drawn?.key ?? null)) return;
    if (this.drawn) this.drawnModels.release(this.drawn.key);
    this.drawn = null;
    if (!want) { this.key = null; this.render(this.lastV); return; }
    const token = ++this.token, got = this.drawnModels.acquire(want.id, want.r);
    this.drawn = { key: got.key };
    got.promise.then((model) => {
      if (token !== this.token || this.disposed) return;
      if (model) { this.useDrawn(model); return; }
      // 못 받음(주인이 그새 내림 · 네트워크): 원래 차로
      this.drawnModels.release(got.key); this.drawn = null; this.key = null; this.render(this.lastV);
    });
  }

  // 🚕 면허시험 노란 연습차 (주인 화면과 같은 경차 · 노란색). 반납하면 원래 탈것 · 차로
  setRental(on) {
    on = !!on;
    if (on === !!this.rental) return;
    this.rental = on;
    if (on) {
      if (this.drawn) { this.drawnModels.release(this.drawn.key); this.drawn = null; }
      ++this.token; this.key = 'rental'; this.modelId = null; this.vehicleId = null; this.app = null; this.tpl = null;
      this.swapBody(makeChassisBody('KEI', LICENSE_RENTAL_COLOR, { grade: 'COMMON' }));
      const a = chassisTemplate('KEI', DEFAULT_TEMPLATE, 'COMMON').attachment;
      this.setWheels(a.wheels, a.wheelRadius, a.hub);
      showTemplateWheels(this.wheels, 'template');
      return;
    }
    this.key = null;
    if (this.lastDv) { const dv = this.lastDv; this.lastDv = null; this.setDrawn(dv); }
    else this.render(this.lastV);
  }

  // 주인 화면과 같은 공통 섀시 (바퀴 자리 · 띄움 · 무게중심), 몸통 Mesh 는 캐시 model 과 공유
  useDrawn(model) {
    const tpl = chassisFor(model);
    this.modelId = null;
    this.swapBody(mountBody(model, tpl));
    this.setWheels(tpl.attachment.wheels, tpl.attachment.wheelRadius);
    showTemplateWheels(this.wheels, tpl.attachment.hideWheels ? 'none' : 'template');   // 앞모습 캐릭터는 바퀴 없이
  }

  // 외형 알림 { v, r, p }: 지금 이 차이고 리비전이 더 클 때만. 못 읽거나 늦은 · 같은 알림이면 false (예전 색 유지)
  setAppearance(vehicleAssetId, app) {
    if (!vehicleAssetId || vehicleAssetId !== this.vehicleId) return false;
    const next = readAppView(app);
    if (!next || (this.app && next.revision <= this.app.revision)) return false;
    const previousColor = this.app?.appearance?.paint?.primary ?? DEFAULT_CAR_COLOR;
    this.app = next;
    if (this.lastV) this.lastV = { ...this.lastV, app };
    if (this.modelId) {
      applyVehicleAppearance(this.body, next.appearance);
      showTemplateWheels(this.wheels, applyWheelChoice(this.body, wheelsOf(next.appearance)).templateWheels);
    } else if (!this.rental && !this.drawn && previousColor !== (next.appearance?.paint?.primary ?? DEFAULT_CAR_COLOR)) {
      this.useDefault(this.tpl);
    }
    return true;
  }

  // 차종 절차형 차 (기본 차 · 기준 차 · GLB 를 아직 못 받았거나 못 받는 차). 바퀴도 차종 자리
  //  주인이 장착한 꾸미기 색(tpl.look)이 있으면 그 차체색·보조색·마감, 없으면 주인 화면과 같은 기본색
  useDefault(tpl) {
    const { bodyClass, grade, realModel } = chassisOf(tpl), look = readLook(tpl?.look);
    const color = this.app?.appearance?.paint?.primary ?? DEFAULT_CAR_COLOR;
    this.swapBody(look ? buildChassisColoredBody(bodyClass, grade, look, realModel) : makeChassisBody(bodyClass, color, { grade, realModel }));
    const a = chassisTemplate(bodyClass, DEFAULT_TEMPLATE, grade, realModel).attachment;
    this.setWheels(a.wheels, a.wheelRadius, a.hub);
    if (look?.art) this.artReady = this.useArt(bodyClass, grade, look, this.token, realModel);
  }

  // 스티커: 서버가 확인해 다시 저장한 합성 cache PNG(그 차종으로 합성) 두 면을 받아 해시를 확인하고 차체 옆면에 붙인다.
  //  원본 업로드는 받지 않는다. 늦게 온 결과(그사이 차 · 꾸미기 바뀜)는 버리고, 실패하면 색만 남긴다
  async useArt(bodyClass, grade, look, token, realModel = null) {
    try {
      const template = chassisTemplateFor(bodyClass, await this.art.template(), realModel);
      const [left, right] = await Promise.all([look.art.left, look.art.right].map((s) =>
        artImage(s, template.size, this.art.load)));
      if (token !== this.token || this.disposed) return false;
      this.swapBody(buildCustomizedBody(template, { ...look, decals: [] }, { left: left.data, right: right.data }, { grade, realModel }));
      return true;
    } catch {
      return false;
    }
  }

  setWheels(wheels, r, hub) {
    for (const w of this.wheels) this.root.remove(w);
    this.wheels = wheels.map(([x, z]) => { const w = makeWheel(r, hub); w.position.set(x, r, z); this.root.add(w); return w; });
  }

  // 캐시 모델은 나눠 쓰므로 인스턴스로 (지오메트리 공유 · 칠할 재질만 이 차 것). 바퀴는 내 차와 같은 정책 (wheelPolicy)
  //  GLB 차의 바퀴 자리는 서버 템플릿(붙임새) 그대로 · 휠 색만 등급
  useModel(model, id) {
    const body = instantiateVehicleModel(model);
    if (this.app) applyVehicleAppearance(body, this.app.appearance);
    this.swapBody(markBodyClass(body, chassisOf(this.tpl).bodyClass)); // 차종 표시: 뚜껑 있는 차면 탄 주민을 숨김 (riderRoof.js)
    const { wheels, r } = wheelSpec(this.tpl), c = chassisOf(this.tpl);
    this.setWheels(wheels, r, this.tpl?.bodyClass ? hubStyle(c.grade) : null);
    // 바퀴는 주인 화면과 같은 방식 (외형의 바퀴 선택 · 4단계) — 한 벌만
    showTemplateWheels(this.wheels, applyWheelChoice(body, wheelsOf(this.app?.appearance)).templateWheels);
    this.modelId = id;
  }

  // 지오메트리·공유 재질은 dispose 하지 않음: toon.js 캐시(rbox · toonMat)와 모델 캐시가 다른 차와 같이 씀
  // 이 차 인스턴스가 복제해 가진 칠 재질만 놓아 줌
  swapBody(obj) {
    if (this.body) { this.root.remove(this.body); releaseBody(this.body); }
    this.body = obj;
    this.root.add(obj);
  }

  place(x, y, z, heading) { this.root.position.set(x, y, z); this.root.rotation.set(0, heading, 0); }

  dispose() {
    this.disposed = true; this.token++;
    if (this.drawn) { this.drawnModels.release(this.drawn.key); this.drawn = null; }
    releaseBody(this.body);
    this.scene.remove(this.root);
  }
}

// 스티커 그림(cache PNG): 주소는 보낼 때마다 새로 서명되지만 내용 해시는 같다 → 해시로 기억해 다시 접속 · 늦게 들어옴 ·
//  같은 디자인을 여러 차가 써도 한 번만 받는다. 실패는 기억하지 않는다 (만료된 주소였다면 다음 메시지의 새 주소로 다시)
const ART_MAX = 32;
const artCache = new Map(); // `${hash}|${w}x${h}` → Promise<{ data }>
export function artImage(side, size, load) {
  const key = `${side.hash}|${size?.width}x${size?.height}`;
  let hit = artCache.get(key);
  if (hit) { artCache.delete(key); artCache.set(key, hit); return hit; }
  hit = Promise.resolve().then(() => load(side.url)).then((bytes) => decodeVerified('remote decal', bytes, side.hash, size));
  hit.catch(() => artCache.delete(key));
  artCache.set(key, hit);
  while (artCache.size > ART_MAX) artCache.delete(artCache.keys().next().value);
  return hit;
}
export const clearArtCache = () => artCache.clear();

// 이 차만 가진 재질만 놓아 줌: GLB 인스턴스의 칠 재질 · 꾸미기 색 차의 차체색·보조색 재질 (공유 geometry · 재질은 그대로)
function releaseBody(body) {
  if (!body) return;
  releaseWheelChoice(body);
  disposeVehicleAppearance(body);
  if (body.userData?.customization) disposeCustomizedBody(body);
}
