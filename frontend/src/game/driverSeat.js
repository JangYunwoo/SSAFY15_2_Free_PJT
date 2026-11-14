import * as THREE from 'three';
import { originalVisualTop } from './visualModel.js';

// ============================================================
//  차에 탄 캐릭터 크기 · 높이 (운전석 · 조수석에 앉아 얼굴이 보이게)
//  - 캐릭터(키 1.7 · 섬 배율 PERSON)가 차(섬 배율 ACTOR)보다 훨씬 커서 그대로 앉히면 차를 덮는다
//    → 탄 동안만 줄여서 턱이 그 차 지붕선(오픈카는 앞유리 · 등받이 꼭대기)에 오게 한다: 얼굴 전체가 위로 보임
//      AI 차 · 기본 차의 창은 불투명이라 머리를 지붕 아래에 두면 얼굴이 안 보인다 (선루프로 얼굴을 내민 모습)
//  - 내 화면과 다른 주민 화면이 같은 계산을 쓴다 (같은 캐릭터 · 같은 차면 같은 크기)
//  - 겉모습만: 차 성능 · 충돌 크기 · 좌석 자리(car.tpl)는 그대로
// ============================================================

export const HEAD_SHARE = 0.45;   // 앉은 키 가운데 머리(턱 위)가 차지하는 몫 (큰 머리 캐릭터)
export const HIP_SHARE = 0.32;    // 엉덩이 높이를 아직 못 쟀을 때 키 대비 (서 있는 기본 캐릭터에서 잰 값 근처)
const MIN_SHARE = 0.25;           // 원래 크기의 이 비율보다는 작게 하지 않음

const box = new THREE.Box3();
const tops = new WeakMap();
const hips = new WeakMap();

/** 차 몸통 꼭대기: 차 root 바닥에서 위로 (월드 단위). 몸통마다 한 번만 잰다 */
export function bodyTop(body) {
  if (!body) return 0;
  const original=originalVisualTop(body);
  if(Number.isFinite(original)) return original*(body.parent?.getWorldScale(new THREE.Vector3()).y ?? 1);
  if (!tops.has(body)) {
    const root = body.parent;
    root?.updateMatrixWorld(true);
    box.setFromObject(body);
    tops.set(body, box.isEmpty() ? 0 : box.max.y - (root?.position.y ?? 0));
  }
  return tops.get(body);
}

/**
 * 캐릭터 실제 키(머리카락 · 모자까지) · 엉덩이 높이 (root 배율 1 기준).
 *  서 있을 때(standing) 실제 모양으로 잰 값을 캐릭터마다 기억. 못 쟀으면 headTopY 와 키 비율로 어림
 */
export function sizeOf(avatar, standing = false) {
  if (standing && !hips.has(avatar)) {
    const k = avatar.root.scale.x || 1, hip = avatar.hipHeight() / k;
    avatar.root.updateMatrixWorld(true);
    box.setFromObject(avatar.root);
    const top = box.isEmpty() ? 0 : (box.max.y - avatar.root.position.y) / k;
    if (hip > 0 && top > hip) hips.set(avatar, { top, hip });
  }
  const head = avatar.headTopY();
  return hips.get(avatar) ?? { top: head, hip: head * HIP_SHARE };
}
export const hipOf = (avatar, standing = false) => sizeOf(avatar, standing).hip;

/**
 * 차에 탄 동안의 캐릭터 root 배율 (순수 계산 · 테스트)
 *  headTop · hip: 캐릭터 머리 꼭대기 · 엉덩이 높이 (root 배율 1) · carTop: 차 지붕 높이 · seatY: 좌석 높이 (월드) · base: 평소 배율
 */
export function seatScale({ headTop, hip, carTop, seatY, base }) {
  const seated = headTop - hip;
  if (!(seated > 0) || !(carTop > 0)) return base;
  // 좌석에서 턱까지(앉은 키 × (1 - 머리 몫)) = 좌석에서 지붕까지
  return Math.min(base, Math.max(base * MIN_SHARE, (carTop - seatY) / (seated * (1 - HEAD_SHARE))));
}
