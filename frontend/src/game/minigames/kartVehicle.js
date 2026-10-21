import * as THREE from 'three';
import { rbox, toonMat } from '../toon.js';
import { fitBody, loadVehicleGlb, wheelPolicy } from '../myVehicle.js';
import { applyVehicleAppearance, disposeVehicleAppearance, instantiateVehicleModel } from '../vehicleAppearance.js';

// ============================================================
//  레이스 카트 외형 (플레이어만 · 성능·collider 와 무관)
//  - engine 쪽 adapter 가 만든 정규화 snapshot 을 받아 레이스 전용 몸체를 만듦
//  - 캐시 GLB 원본은 instantiateVehicleModel 로 복제해서 씀 (섬 차에서 떼어 오지 않음)
//  - 3초 안에 못 받거나 실패·데이터 없음 → 기존 절차형 makeKart() 로 바로 시작 · 경기 중 교체 없음
// ============================================================

export const RACE_MODEL_TIMEOUT = 3000; // ms
// 카트 크기 (makeKart 와 같음). GLB 는 이 상자 안에 비율대로 맞춤 — 보이는 크기만 바뀌고 collider 는 kartConfig.radius 그대로
export const KART_LOOK = Object.freeze({ length: 2.0, width: 1.3, height: 0.95 });
export const DEFAULT_KART_COLOR = '#e8413a';

// 실제로 화면에 적용하는 필드 / 보존만 하는 필드 (아직 레이스 runtime 자산이 없음 — 적용한 척하지 않음)
export const APPLIED_FIELDS = Object.freeze(['vehicleId', 'bodyColor', 'modelUrl']);
export const PRESERVED_FIELDS = Object.freeze(['secondaryColor', 'finish', 'wheelId', 'parts', 'decals']);

const HEX = /^#[0-9a-f]{6}$/i;
export function normalizeAppearance(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const color = (v) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : null);
  return {
    vehicleId: r.vehicleId != null && r.vehicleId !== '' ? String(r.vehicleId) : null,
    bodyColor: color(r.bodyColor),
    secondaryColor: color(r.secondaryColor),
    finish: typeof r.finish === 'string' ? r.finish : null,
    wheelId: r.wheelId != null ? String(r.wheelId) : null,
    parts: Array.isArray(r.parts) ? r.parts.slice() : [],
    decals: Array.isArray(r.decals) ? r.decals.slice() : [],
    modelUrl: typeof r.modelUrl === 'string' && r.modelUrl ? r.modelUrl : null,
  };
}

// world.box 와 같은 상자 (world.js 를 끌어오지 않으려고 여기 둠 · geometry·재질은 toon 캐시 공유)
function box(w, h, d, color, x, y, z, parent) {
  const m = new THREE.Mesh(rbox(w, h, d), toonMat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m);
  return m;
}

export function makeKart(color = DEFAULT_KART_COLOR) {
  const g = new THREE.Group();
  box(1.1, 0.25, 1.9, color, 0, 0.28, 0, g);
  box(0.9, 0.12, 0.5, '#f4f4f4', 0, 0.42, 0.75, g);         // 앞 범퍼 줄
  box(1.3, 0.1, 0.35, '#222222', 0, 0.55, -0.95, g);         // 뒤 날개
  for (const x of [-0.45, 0.45]) box(0.08, 0.25, 0.08, '#222', x, 0.42, -0.95, g);
  box(0.5, 0.35, 0.12, '#333', 0, 0.55, 0.35, g);             // 핸들 기둥
  for (const [x, z] of [[-0.62, -0.62], [0.62, -0.62], [-0.6, 0.65], [0.6, 0.65]]) box(0.24, 0.36, 0.42, '#1a1a1a', x, 0.18, z, g);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

// 기본 GLB 경로: 자산 id 캐시(myVehicle) → 레이스 전용 인스턴스 → 색 → 카트 크기
export async function loadRaceModel(snapshot) {
  const base = await loadVehicleGlb(snapshot.vehicleId, snapshot.modelUrl);
  const inst = instantiateVehicleModel(base);
  if (snapshot.bodyColor) applyVehicleAppearance(inst, { schemaVersion: 1, paint: { primary: snapshot.bodyColor } });
  return inst;
}

function withWheels(body) {
  const g = new THREE.Group();
  g.add(fitBody(body, KART_LOOK));
  if (wheelPolicy(body) === 'template') for (const [x, z] of [[-0.62, -0.62], [0.62, -0.62], [-0.6, 0.65], [0.6, 0.65]]) box(0.24, 0.36, 0.42, '#1a1a1a', x, 0.18, z, g);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/**
 * 레이스 시작 전에 한 번: { body, source: 'model'|'fallback', reason, snapshot, applied }
 *  load · timeoutMs · setTimer 는 테스트에서 바꿔 끼움
 */
export async function buildRaceBody(raw, { load = loadRaceModel, timeoutMs = RACE_MODEL_TIMEOUT, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  const snapshot = normalizeAppearance(raw);
  const fallback = (reason) => ({ body: makeKart(snapshot.bodyColor || DEFAULT_KART_COLOR), source: 'fallback', reason, snapshot, applied: snapshot.bodyColor ? ['bodyColor'] : [] });
  if (!snapshot.modelUrl) return fallback(raw ? 'no-model' : 'no-data');
  let timer = null;
  const timeout = new Promise((resolve) => { timer = setTimer(() => resolve('timeout'), timeoutMs); });
  try {
    const out = await Promise.race([load(snapshot).then((m) => ({ m })), timeout]);
    if (out === 'timeout') return fallback('timeout'); // 늦게 오더라도 이 경기에서는 안 바꿈
    return { body: withWheels(out.m), instance: out.m, source: 'model', reason: null, snapshot, applied: ['modelUrl', ...(snapshot.bodyColor ? ['bodyColor'] : [])] };
  } catch (e) {
    return fallback(e?.code || e?.message || 'load-error');
  } finally { clearTimer(timer); }
}

// 레이스 몸체 정리: box()/rbox() 의 geometry·material 은 전역 캐시 공유라 버리지 않음
//  GLB 인스턴스가 따로 만든 칠 재질만 버림 (캐시 원본 GLB 는 섬 차·다음 경기가 다시 씀)
export function disposeRaceBody(result) {
  if (result?.source === 'model' && result.instance) disposeVehicleAppearance(result.instance);
  result?.body?.parent?.remove(result.body);
}
