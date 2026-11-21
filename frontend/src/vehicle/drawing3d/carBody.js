// ============================================================
//  🚗 자동차 그림 = 섬 차 차체 + 그림 색 (2판 4단계 · docs/designs/drawn-vehicle-front-view.md §5)
//  - 그림 모양을 쓰지 않고 차종 차체(vehicleChassis.makeChassisBody)에 그림에서 찾은 색 두 가지를 입힌다
//    카트(OPEN) · 슈퍼카(SPORTS = 상점 슈퍼카 차체, 산 사람만)
//  - 차체 · 보조 색 = 넓은 영역부터, 아주 어두운 영역(윤곽선 · 바퀴)과 흰 바탕 번짐은 뺀다
//  - 차체 조각의 칠 재질(body · secondary)만 이 탈것 전용 재질로 바꿔 끼운다: 툰 재질 캐시는 다른 차와 같이 쓰므로 고치지 않음
//    → 꾸미기는 이 두 재질 색만 바꾼다 (미리보기 · 섬에서 복제한 차체도 같은 재질이라 같이 바뀜)
//  - 지오메트리는 차체 캐시 · 실제 차 GLB 와 같이 쓰므로 놓지 않는다
// ============================================================
import * as THREE from 'three';
import { makeChassisBody } from '../../game/vehicleChassis.js';
import { applyFinish, finishMat } from './finish.js';
import { regionColor } from './look.js';
import { DONGLE, DONGLE_RED, dongleTint, makeDongleBody } from './dongleCar.js';

// DONGLE = 동글 세단 (dongleCar.js) — 차고에서 그린 자동차는 늘 이 차 (GaragePanel)
export const CAR_BODIES = ['OPEN', 'SPORTS', DONGLE];
export const CAR_LABEL = { OPEN: '🛻 카트', SPORTS: '🏎️ 슈퍼카', [DONGLE]: '🚗 동글 세단' };
const DARK = 70, PAPER = 235;   // 밝기: 이보다 어두우면 윤곽선 · 바퀴, 이보다 밝으면 흰 바탕 번짐
const lum = (hex) => parseInt(hex.slice(1, 3), 16) * 0.3 + parseInt(hex.slice(3, 5), 16) * 0.59 + parseInt(hex.slice(5, 7), 16) * 0.11;

const usable = (r) => { const l = lum(r.color); return l >= DARK && l <= PAPER; };

/** 차체 · 보조 색으로 쓸 영역 번호 { body, secondary } (보조가 없으면 null). 영역은 이미 넓은 순
 *  동글 세단은 차체 색만 그림에서 (범퍼는 흰색 그대로) */
export function carSlots(paint, cls = null) {
  const ok = paint.regions.filter(usable).map((r) => r.id);
  const body = ok[0] ?? 0;
  return { body, secondary: cls === DONGLE ? null : ok.find((id) => id !== body) ?? null };
}

/** 동글 세단 처음 겉모습: 차체 영역 색을 동글서울 파스텔로 (그림에 쓸 만한 색이 없으면 기본 빨강) */
export function dongleLook(paint, slots, look) {
  const r = paint.regions[slots.body];
  return { ...look, regions: { ...look.regions, [String(slots.body)]: r && usable(r) ? dongleTint(r.soft) : DONGLE_RED } };
}

/** 차체 한 벌 + 이 탈것 전용 칠 재질. 반환 { body(Group), mats:{ body, sec }, size } */
export function buildCarBody(cls, paint, slots) {
  const mats = { body: finishMat({ color: paint.regions[slots.body]?.soft ?? '#ffffff' }), sec: finishMat({ color: '#ffffff' }) };
  const body = cls === DONGLE ? makeDongleBody() : makeChassisBody(CAR_BODIES.includes(cls) ? cls : 'OPEN', '#ffffff');
  body.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.meshTag === 'body') o.material = mats.body;
    else if (o.userData.meshTag === 'secondary') o.material = mats.sec;
  });
  const s = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3());
  return { body, mats, size: { width: s.x, height: s.y, length: s.z } };
}

/** 꾸미기 → 차체 · 보조 색 · 재질 마감 */
export function applyCarLook(model, look) {
  const { mats, slots, paint } = model;
  mats.body.color.set(regionColor(paint, look, slots.body));
  mats.sec.color.set(slots.secondary === null ? '#ffffff' : regionColor(paint, look, slots.secondary));
  applyFinish(mats.body, look.finish); applyFinish(mats.sec, look.finish);
}
