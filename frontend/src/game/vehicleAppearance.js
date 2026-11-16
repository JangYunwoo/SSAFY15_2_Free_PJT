import { readSeat } from './seatEdit.js';
import * as THREE from 'three';
import { soft } from './toon.js';
import { readVisual, readParts, SLOT_KIND, PART_SLOTS } from './visualEdit.js';
import { editRole, registerVisualModel, applyVisualModel } from './visualModel.js';

// ============================================================
//  차 외형 레이어 (차체 단일 색상 MVP · docs/designs/vehicle-customization-mvp.md)
//  - 외형은 원본 차 위에 얹는 층: { schemaVersion: 1, paint: { primary: '#RRGGBB' | null } }
//    null = 원본 색 (GLB COLOR_0 · 기본 차 재질 색 그대로)
//  - 칠할 자리는 계약으로만 정함. 추측(색 · 법선 · 위치)으로 고르지 않음
//      기본 차: mesh.userData.seoulislandPaintSlot = 'primary' 인 메시 전체 (uniform 가중치 1)
//      생성 GLB: 장면 extras 가 primaryPaint { kind: 'vertex-weight-v1', attribute: '_SI_PAINT_0' } 를 선언하고
//               모든 메시에 _si_paint_0 (0..1 정점 가중치) 가 있을 때만. 아니면 unsupported → 색 그대로
//  - 셰이더에서 원본 색과 고른 색을 가중치로 섞음 (COLOR_0 · 툰 셰이딩 · 지평선 휨은 그대로)
//  - 모델(지오메트리 · 원본 재질)은 캐시에서 같이 쓰고, 칠할 재질만 차마다 복제해서 그 차가 가짐
//    → 한 차의 색을 바꿔도 다른 차 · 캐시 원본은 안 바뀜 · 색 바꾸기는 GLB 를 다시 받지 않음
// ============================================================

export const SCHEMA_VERSION = 1;
export const PAINT_KIND = 'vertex-weight-v1';
export const PAINT_ATTRIBUTE = '_SI_PAINT_0';
// AI 생성 몸통(정점 색만, 칠할 자리 마스크 없음) 전체를 고른 색으로 물들임 (1116 기능 2). 밝고 어두운 무늬는 남긴다
export const TINT_KIND = 'vertex-tint-v1';
export const BODY_PAINT_KINDS = Object.freeze(['vertex-weight-v1', 'material-role-v1', TINT_KIND, SLOT_KIND]);
export { SLOT_KIND };
const GEOMETRY_ATTRIBUTE = '_si_paint_0'; // GLTFLoader 는 모르는 속성 이름을 소문자로 바꿔 둠
const HEX = /^#[0-9A-Fa-f]{6}$/;

export const ORIGINAL = Object.freeze({ schemaVersion: SCHEMA_VERSION, paint: Object.freeze({ primary: null }) });

// 바퀴 방식 (4단계): auto 자동 선택 · generated 생성된 바퀴 유지 · default 안정적인 기본 바퀴. 겉모습만 바꾼다
export const WHEEL_CHOICES = ['auto', 'generated', 'default'];
const wheelOf = (w) => (WHEEL_CHOICES.includes(w) && w !== 'auto' ? w : null);

// 서버 · 소켓에서 온 외형을 읽기 (관대하게): 모르는 키는 버리고, 이상하면 원본 색 · 모르는 바퀴 값은 auto
export function normalizeVehicleAppearance(raw) {
  const primary = raw?.paint?.primary, wheels = wheelOf(raw?.wheels);
  if (raw?.schemaVersion !== SCHEMA_VERSION) return ORIGINAL;
  const parts = readParts(raw?.paint?.parts);
  const paint = { primary: typeof primary === 'string' && HEX.test(primary) ? primary.toUpperCase() : null, ...(parts ? { parts } : {}) };
  const seat = readSeat(raw.seat);
  const visual = readVisual(raw.visual);
  if (visual) return { schemaVersion:SCHEMA_VERSION, paint, ...(wheels?{wheels}:{}), ...(seat?{seat}:{}), visual };
  if (seat) return { schemaVersion: SCHEMA_VERSION, paint, ...(wheels ? { wheels } : {}), seat };
  if (!wheels && !paint.primary && !parts) return ORIGINAL;
  return wheels ? { schemaVersion: SCHEMA_VERSION, paint, wheels } : { schemaVersion: SCHEMA_VERSION, paint };
}
export const wheelsOf = (appearance) => wheelOf(appearance?.wheels) ?? 'auto';

// 소켓의 짧은 외형 { v, r, p } → { revision, appearance } · 못 읽으면 null (적용하지 않음)
export function readAppView(app) {
  if (!app || app.v !== SCHEMA_VERSION || !Number.isInteger(app.r) || app.r < 0) return null;
  if (app.p !== null && (typeof app.p !== 'string' || !HEX.test(app.p))) return null;
  return { revision: app.r, appearance: normalizeVehicleAppearance({ schemaVersion: SCHEMA_VERSION, paint: { primary: app.p, ...(app.c ? { parts: app.c } : {}) }, wheels: app.w, seat: app.s, visual:app.e }) };
}

// ---------- 칠할 수 있는 모델인지 ----------
function declaredPaint(root) {
  let declared = null;
  root?.traverse?.((o) => { if (!declared) declared = o.userData?.seoulislandVehicle?.appearance?.primaryPaint ?? null; });
  return declared;
}

// worker 가 장면 extras 에 남기는 몸통 출처: body 'model' = AI 생성 몸통, 또는 AI v2 생성 모드 (template 차는 마스크가 있음)
const AI_MODES = ['GAME_DESIGN', 'REALISTIC_PHOTO'];
function aiModelBody(root) {
  let found = false;
  root?.traverse?.((o) => { const v = o.userData?.seoulislandVehicle; if (!found && v && v.body !== 'template' && (v.body === 'model' || AI_MODES.includes(v.generationMode))) found = true; });
  return found;
}

function validMask(geometry) {
  const mask = geometry?.attributes?.[GEOMETRY_ATTRIBUTE], position = geometry?.attributes?.position;
  if (!mask || !position || mask.itemSize !== 1 || mask.count !== position.count) return false;
  for (let i = 0; i < mask.count; i++) {
    const w = mask.getX(i);
    if (!Number.isFinite(w) || w < 0 || w > 1) return false;
  }
  return true;
}

// 'uniform'(기본 차 표시 메시) · 'vertex-weight-v1'(검증된 GLB 마스크) · 'material-role-v1'
// · 'vertex-tint-v1'(마스크 없는 AI 몸통 전체) · 'unsupported'
// 마스크가 하나라도 깨졌으면 전부 unsupported: 일부만 칠하지 않음
export function getVehiclePaintCapability(root) {
  if (!root?.isObject3D) return 'unsupported';
  const meshes = [];
  root.traverse((o) => { if (o.isMesh) meshes.push(o); });
  if (meshes.some((m) => m.userData?.seoulislandPaintSlot === 'primary')) return 'uniform';
  // 미리 만든 차 (1116): toonify 가 재질에 부위 이름을 남김 → 부위마다 따로 칠함
  if (meshes.some((m) => (Array.isArray(m.material) ? m.material : [m.material]).some((x) => x?.userData?.seoulislandSlot === 'body'))) return SLOT_KIND;
  const declared = declaredPaint(root);
  if (!declared) {
    if (meshes.some(mesh => (Array.isArray(mesh.material)?mesh.material:[mesh.material]).some(m => editRole(m,'body') && !m.transparent && !(m.transmission>0)))) return 'material-role-v1';
    return meshes.length && aiModelBody(root) ? TINT_KIND : 'unsupported';
  }
  if (declared.kind !== PAINT_KIND || declared.attribute !== PAINT_ATTRIBUTE) return 'unsupported';
  if (!meshes.length || !meshes.every((m) => validMask(m.geometry))) return 'unsupported';
  return PAINT_KIND;
}

// ---------- 셰이더 ----------
function paintMaterial(base, mode) {
  const m = base.clone(); // Material.copy 는 onBeforeCompile 을 옮기지 않으므로 원본 것을 이어서 부름
  const prior = base.onBeforeCompile, priorKey = base.customProgramCacheKey.call(base);
  const uniforms = { uSiPrimary: { value: new THREE.Color(1, 1, 1) }, uSiPaintEnabled: { value: 0 } };
  m.onBeforeCompile = (sh, renderer) => {
    prior.call(m, sh, renderer);
    Object.assign(sh.uniforms, uniforms);
    const weight = mode === 'vertex' ? 'vSiPaint' : '1.0';
    // tint: 원본 밝기(선형 → 감마)에 비례해 고른 색을 입힘 → 창문 · 선 · 그림자 무늬가 남는다
    const target = mode === 'tint' ? 'uSiPrimary * clamp(pow(max(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.0), 0.4545) * 1.6, 0.12, 1.25)' : 'uSiPrimary';
    if (mode === 'vertex') {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nattribute float ${GEOMETRY_ATTRIBUTE};\nvarying float vSiPaint;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSiPaint = ${GEOMETRY_ATTRIBUTE};`);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSiPrimary;\nuniform float uSiPaintEnabled;${mode === 'vertex' ? '\nvarying float vSiPaint;' : ''}`)
      // 원본 색(재질 색 x COLOR_0)이 정해진 직후, 빛 계산 전에 섞음 → 툰 명암은 고른 색 위에 그대로
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, ${target}, clamp(${weight}, 0.0, 1.0) * uSiPaintEnabled);`);
  };
  // 프로그램 캐시 열쇠는 차마다가 아니라 칠하는 방식마다 하나 (색은 uniform 이라 다시 컴파일 안 함)
  const key = `${priorKey}|paint-${mode === 'vertex' ? 'vertex-v1' : mode === 'tint' ? 'tint-v1' : 'uniform'}`;
  m.customProgramCacheKey = () => key;
  m.userData = { seoulislandOwnedMaterial: true, seoulislandPaint: uniforms };
  return m;
}

// ---------- 차 한 대 ----------
// 인스턴스 루트 → { kind, owned(이 차가 가진 재질), appearance }. userData 에 두면 clone 때 JSON 으로 복사되므로 따로 둠
const instances = new WeakMap();

// 캐시 모델(base)에서 이 차만의 렌더 인스턴스를 만든다. 지오메트리는 같이 씀, 칠할 재질만 복제.
// 칠할 수 없는 모델이면 재질을 복제하지 않음 (원본 그대로 보임)
export function instantiateVehicleModel(base) {
  const root = base.clone(true);
  const kind = getVehiclePaintCapability(base);
  const owned = [];
  if (kind !== 'unsupported') {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const mode = kind === 'uniform' ? (o.userData?.seoulislandPaintSlot === 'primary' ? 'uniform' : null) : kind === 'material-role-v1' || kind === SLOT_KIND ? 'material' : kind === TINT_KIND ? 'tint' : 'vertex';
      if (!mode) return;
      const swap = (mat) => {
        if (kind === SLOT_KIND) {
          const slot = mat?.userData?.seoulislandSlot;
          if (slot !== 'body' && !PART_SLOTS.includes(slot)) return mat;
          const m = paintMaterial(mat, mode); m.userData.seoulislandSlot = slot; owned.push(m); return m;
        }
        if(mode==='material' && !editRole(mat,'body'))return mat; const m = paintMaterial(mat, mode); owned.push(m); return m; };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
    });
  }
  instances.set(root, { kind, owned, appearance: ORIGINAL });
  registerVisualModel(root);
  return root;
}

/** 클릭한 메시 · 재질의 부위 (미리 만든 차). 칠할 수 없는 곳이면 null */
export function paintSlotOf(object, materialIndex = null) {
  const mats = Array.isArray(object?.material) ? object.material : [object?.material];
  const mat = materialIndex != null && Array.isArray(object?.material) ? object.material[materialIndex] : mats[0];
  const slot = mat?.userData?.seoulislandSlot;
  return slot === 'body' || PART_SLOTS.includes(slot) ? slot : null;
}

export function vehiclePaintKind(root) {
  return instances.get(root)?.kind ?? 'unsupported';
}

// 외형 적용 (uniform 값만 바꿈 · 다시 컴파일 · 다시 다운로드 없음). 칠할 수 없는 차면 false
const _c = new THREE.Color();
export function applyVehicleAppearance(root, appearance) {
  const state = instances.get(root);
  if (!state) return false;
  const next = normalizeVehicleAppearance(appearance);
  const visualApplied = applyVisualModel(root,next.visual);
  state.appearance = next;
  if(state.kind === 'unsupported') return visualApplied;
  const primary = next.paint.primary;
  if (state.kind === SLOT_KIND) { // 부위마다: body = primary, 나머지 = parts (없으면 원래 색)
    for (const m of state.owned) {
      const slot = m.userData.seoulislandSlot, color = slot === 'body' ? primary : next.paint.parts?.[slot] ?? null;
      const u = m.userData.seoulislandPaint;
      u.uSiPaintEnabled.value = color ? 1 : 0;
      if (color) u.uSiPrimary.value.set(color);
    }
    return true;
  }
  if (primary) { if(state.kind==='material-role-v1') _c.set(primary); else soft(primary, _c); }
  for (const m of state.owned) {
    const u = m.userData.seoulislandPaint;
    u.uSiPaintEnabled.value = primary ? 1 : 0;
    if (primary) u.uSiPrimary.value.copy(_c);
  }
  state.appearance = next;
  return true;
}

export function currentVehicleAppearance(root) {
  return instances.get(root)?.appearance ?? ORIGINAL;
}

// 이 인스턴스가 가진 재질만 놓아 줌. 지오메트리 · 캐시 원본 재질은 다른 차가 같이 쓰므로 건드리지 않음
export function disposeVehicleAppearance(root) {
  const state = instances.get(root);
  if (!state) return 0;
  const n = state.owned.length;
  for (const m of state.owned) m.dispose();
  state.owned = [];
  state.kind = 'unsupported';
  return n;
}

/** Preview sources come from a fresh GLB load. Dispose only their owned materials, never global toon caches. */
export function disposeVehicleSourceMaterials(root) {
  const materials=new Set(), textures=new Set();
  root?.traverse(node=>{
    for(const material of (Array.isArray(node.material)?node.material:[node.material])) {
      if(material?.userData.nativePhotoMaterial || material?.userData.seoulislandOwnedSourceMaterial) {
        materials.add(material);for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
      }
    }
  });
  materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
  return {materials:materials.size,textures:textures.size};
}
