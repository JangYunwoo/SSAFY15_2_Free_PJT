// 내가 그린 보트 3D: 낮은 배 바닥(선체) 위에 그린 몸통(자동차와 같은 drawing3d 몸통)을 얹음.
//  운전 · 물 위만 다니기 · 낚시는 수상택시(watertaxi.WaterTaxi)와 같고, 보이는 모습만 바뀐다. 머리 = +z (수상택시와 같음)
import * as THREE from 'three';
import { mountBody } from '../vehicle/drawing3d/chassis.js';
import { toonMat } from './toon.js';

const box = (w, h, d, color, x, y, z, parent) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};

export const HULL = { w: 1.2, h: 0.26, d: 2.4, top: 0.13 };
const MAX_BODY = { w: 1.15, h: 1.15, d: 2.2 };

/** 그린 몸통 크기(w · h · d)를 선체에 맞추는 배율 — 선체보다 크지 않게, 너무 작지 않게 */
export function fitScale(size) {
  const k = Math.min(MAX_BODY.w / Math.max(size.w, 1e-3), MAX_BODY.h / Math.max(size.h, 1e-3), MAX_BODY.d / Math.max(size.d, 1e-3));
  return Math.max(0.05, Math.min(6, k));
}

/** 그림의 대표 색 (꾸미기 regions 첫 색) — 선체 색으로 */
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

/**
 * 저장된 그린 보트 model(loadSavedModel 결과의 model)로 배 모형을 만듦. model 이 없거나 몸통을 못 만들면 선체만 (그림 색)
 *  userData.drawn: 그린 몸통이 실제로 붙었는지 (시험 · 오류 확인용)
 */
export function makeDrawnBoat(model, look = null) {
  const g = new THREE.Group();
  g.name = 'drawn-boat';
  hull(mainColor(look || model?.look), g);
  g.userData.drawn = false;
  if (model) {
    try {
      const body = mountBody(model);
      const bb = new THREE.Box3().setFromObject(body);
      const size = bb.getSize(new THREE.Vector3());
      const k = fitScale({ w: size.x, h: size.y, d: size.z });
      body.scale.setScalar(k);
      const c = bb.getCenter(new THREE.Vector3());
      body.position.set(body.position.x - c.x * k, HULL.top + 0.05 - bb.min.y * k, body.position.z - c.z * k);
      g.add(body);
      g.userData.drawn = true;
    } catch (e) {
      console.warn('그린 보트 몸통을 못 만들어 선체만 보여요', e);
    }
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
