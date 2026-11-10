// 내가 그린 보트 3D: 그린 몸통(자동차와 같은 drawing3d 몸통)만 물에 띄운다 (2026-11-10: 밑에 깔던 기본 선체 판을 없앰).
//  몸통을 못 만들 때만 기본 선체(그림 색)로 대신 — 탈 수는 있게.
//  운전 · 물 위만 다니기 · 낚시는 수상택시(watertaxi.WaterTaxi)와 같고, 보이는 모습만 바뀐다. 머리 = +z (수상택시와 같음)
//  userData.riderY: 배 기준 캐릭터 높이 (그린 몸통 윗면에 앉게). WaterTaxi.update 가 씀
import * as THREE from 'three';
import { mountBody } from '../vehicle/drawing3d/chassis.js';
import { toonMat } from './toon.js';

const box = (w, h, d, color, x, y, z, parent) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};

export const HULL = { w: 1.2, h: 0.26, d: 2.4, top: 0.13 };
const MAX_BODY = { w: 1.15, h: 1.15, d: 2.2 };
/** 그린 몸통 바닥 (배 기준) — 수상택시 선체 바닥과 비슷하게 물에 살짝 잠김 */
export const BODY_BOTTOM = -0.15;
/** 앉은 캐릭터 원점 ↔ 엉덩이(앉는 면) 높이 차. 수상택시: 선체 윗면 0.18 · 캐릭터 -0.3 */
export const SIT_DROP = 0.48;
export const TAXI_RIDER_Y = -0.3;

/** 그린 몸통 크기(w · h · d)를 배 크기에 맞추는 배율 — 너무 크지 않게, 너무 작지 않게 */
export function fitScale(size) {
  const k = Math.min(MAX_BODY.w / Math.max(size.w, 1e-3), MAX_BODY.h / Math.max(size.h, 1e-3), MAX_BODY.d / Math.max(size.d, 1e-3));
  return Math.max(0.05, Math.min(6, k));
}

/** 그림의 대표 색 (꾸미기 regions 첫 색) — 대신 쓰는 선체 색으로 */
export function mainColor(look, fallback = '#f28c28') {
  const regions = look?.regions;
  const first = regions && Object.values(regions).find((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
  return first || fallback;
}

function hull(color, g) {
  box(HULL.w, HULL.h, HULL.d, color, 0, 0, 0, g);
  box(HULL.w + 0.05, 0.06, HULL.d + 0.05, '#f6f3ea', 0, HULL.top + 0.02, 0, g);           // 갑판 테두리
  box(0.7, 0.22, 0.45, color, 0, 0, HULL.d / 2 + 0.12, g).rotation.x = 0.35;             // 뱃머리
  box(0.28, 0.08, 0.28, '#3a3f46', 0, 0.08, -HULL.d / 2 - 0.05, g);                       // 모터
}

const down = new THREE.Vector3(0, -1, 0);
/**
 * 캐릭터가 앉을 높이 (배 기준): 캐릭터 자리(가운데) 앞뒤 몇 곳에서 위에서 아래로 쏴 맞은 윗면 중 가장 낮은 것.
 *  돛 · 깃대처럼 가는 것 꼭대기에 앉지 않게 가장 낮은 윗면을 고른다. 아무것도 안 맞으면 몸통 높이 절반
 */
export function seatHeight(g, body) {
  g.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const tops = [];
  for (const [x, z] of [[0, 0], [0, 0.35], [0, -0.35], [0.25, 0], [-0.25, 0]]) {
    ray.set(new THREE.Vector3(x, 50, z), down);
    const hit = ray.intersectObject(body, true)[0];
    if (hit) tops.push(hit.point.y);
  }
  const bb = new THREE.Box3().setFromObject(body);
  return tops.length ? Math.min(...tops) : (bb.min.y + bb.max.y) / 2;
}

/**
 * 저장된 그린 보트 model(loadSavedModel 결과의 model)로 배 모형을 만듦. model 이 없거나 몸통을 못 만들면 선체만 (그림 색)
 *  userData.drawn: 그린 몸통이 실제로 붙었는지 (시험 · 오류 확인용)
 */
export function makeDrawnBoat(model, look = null) {
  const g = new THREE.Group();
  g.name = 'drawn-boat';
  g.userData.drawn = false;
  g.userData.riderY = TAXI_RIDER_Y;
  if (model) {
    try {
      const body = mountBody(model);
      const bb = new THREE.Box3().setFromObject(body);
      const size = bb.getSize(new THREE.Vector3());
      const k = fitScale({ w: size.x, h: size.y, d: size.z });
      body.scale.setScalar(k);
      const c = bb.getCenter(new THREE.Vector3());
      body.position.set(body.position.x - c.x * k, BODY_BOTTOM - bb.min.y * k, body.position.z - c.z * k);
      g.add(body);
      g.userData.drawn = true;
      g.userData.riderY = seatHeight(g, body) - SIT_DROP;
    } catch (e) {
      console.warn('그린 보트 몸통을 못 만들어 기본 선체로 보여요', e);
      g.clear();
    }
  }
  if (!g.userData.drawn) { hull(mainColor(look || model?.look), g); g.userData.riderY = TAXI_RIDER_Y; }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
