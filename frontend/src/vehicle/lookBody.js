// ============================================================
//  꾸민 차 3D 한 벌 — 섬에서 타는 차(proceduralVehicle)와 편집기 "주행 모습" 미리보기가 같이 쓰는 단 하나의 함수
//  (로드맵 8단계 "편집기와 실제 주행 외형 일치": 두 화면이 같은 코드 · 같은 템플릿 · 같은 합성 결과를 쓴다)
//  - OPEN(기본 카트): 색만 (스티커는 상점 슈퍼카를 사야 붙는다 · 예전 오픈카 스티커는 카트에 안 그림)
//  - 그 밖의 차종: 스티커가 없으면 색만(차종 차체), 있으면 그 차종 옆면 템플릿으로 합성해 붙임
// ============================================================
import * as THREE from 'three';
import { compositeBoth } from './compositor.js';
import { buildChassisColoredBody, buildCustomizedBody } from './vehicleAppearance.js';
import { DEFAULT_TEMPLATE, makeWheel } from '../game/car.js';
import { chassisTemplate } from '../game/vehicleChassis.js';
import { bodyColorOf } from '../game/realCars.js';

/** template: chassisTemplateFor(bodyClass, base) · doc: Customization v1 · uploads: Map(fileId → 이미지) */
export function buildLookBody(template, doc, { uploads, grade = 'COMMON', realModel = null } = {}) {
  const cls = template.manifest.bodyClass ?? 'OPEN';
  doc = { ...doc, bodyColor: bodyColorOf(realModel, doc.bodyColor) }; // F1 은 스티커 바탕색까지 빨강
  if (cls === 'OPEN' || !doc.decals.length) return buildChassisColoredBody(cls, grade, doc, realModel);
  return buildCustomizedBody(template, doc, compositeBoth(template, doc, { uploads }), { grade, realModel });
}

/** 미리보기용: 차체 + 템플릿 바퀴 (섬에서 Car.setTemplate 이 다는 것과 같은 자리 · 크기 · 등급 휠) */
export function buildLookModel(template, doc, opts = {}) {
  const cls = template.manifest.bodyClass ?? 'OPEN', grade = opts.grade ?? 'COMMON';
  const body = buildLookBody(template, doc, opts);
  const a = chassisTemplate(cls, DEFAULT_TEMPLATE, grade, opts.realModel).attachment;
  const model = new THREE.Group();
  model.add(body);
  for (const [x, z] of a.wheels) { const w = makeWheel(a.wheelRadius, a.hub); w.position.set(x, a.wheelRadius, z); model.add(w); }
  model.userData.lookBody = body;
  return model;
}
