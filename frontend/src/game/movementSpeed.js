import { WORLD_SCALE } from './mapConst.js';
// 서버(IslandMoveGuard, 14번 T4)와 같은 값을 쓰려고 shared/island-movement.json 에 둔다
import MOVE from '../../../shared/island-movement.json' with { type: 'json' };

// 섬을 WORLD_SCALE 배 넓힌 만큼 걷기·차도 빠르게 (장소 사이 이동 시간·택시 요금은 넓히기 전과 같게)
export const TRAVEL_WALK_SPEED = MOVE.travelWalkSpeed * WORLD_SCALE; // 택시 요금·NPC의 기존 이동 기준
export const WALK_SPEED = MOVE.walkSpeed * WORLD_SCALE;
export const TRAVEL_SCALE = WORLD_SCALE; // 차 물리값(서버 템플릿)은 그대로 두고 움직일 때만 곱함
export const ADMIN_SPRINT_MULTIPLIER = MOVE.adminSprintMultiplier;
export const SPRINT_MULTIPLIER = MOVE.sprintMultiplier;
export const QA_FAST_MOVEMENT_MULTIPLIER = MOVE.qaFastMultiplier;
export const QA_FAST_MOVEMENT_PLAYER_IDS = new Set(MOVE.qaFastPlayerIds);
export const CAR_TURBO_MULTIPLIER = MOVE.carTurboMultiplier;
export const EXPRESS_ROAD_MULTIPLIER = MOVE.expressRoadMultiplier;
export const MOVEMENT_RULES = MOVE; // 서버 이동 판정과 같은 표 (테스트가 WORLD_SCALE · ACTOR 와 맞는지 확인)
export const MAX_MOVEMENT_STEP = 0.25;
export const SPEEDOMETER_KMH_PER_UNIT = MOVE.speedometerKmhPerUnit;
export const F1_AUTO_TOP_SPEED_KMH = MOVE.f1AutoTopSpeedKmh;
export const F1_AUTO_ACCEL_MULTIPLIER = 80;
export const F1_AUTO_BRAKE_MULTIPLIER = 60;
export const F1_AUTO_SPEED = Symbol('f1-auto-speed');

export function isShiftHeld(keys) {
  return keys.has('ShiftLeft') || keys.has('ShiftRight');
}

export function adminSprint(keys, role) {
  return role === 'ADMIN' && isShiftHeld(keys);
}

export function qaFastMovement(playerId) {
  return QA_FAST_MOVEMENT_PLAYER_IDS.has(playerId);
}

export function automaticWalkSpeed(playerId) {
  return WALK_SPEED * (qaFastMovement(playerId) ? QA_FAST_MOVEMENT_MULTIPLIER : 1);
}

export function walkSpeed(keys, role, playerId) {
  return WALK_SPEED * (qaFastMovement(playerId) && isShiftHeld(keys)
    ? QA_FAST_MOVEMENT_MULTIPLIER
    : adminSprint(keys, role)
      ? ADMIN_SPRINT_MULTIPLIER
      : isShiftHeld(keys)
        ? SPRINT_MULTIPLIER
        : 1);
}

// 노면 배율: 차도 1 · 광장 physics.plaza(없으면 1) · 비포장 physics.offroad. surface 가 없으면 예전 road 불리언으로 판정
export function surfaceMultiplier(physics, surface) {
  return surface === 'plaza' ? (physics.plaza ?? 1) : surface === 'offroad' ? physics.offroad : 1;
}

// 1101 #11 등급 속도 (섬 주행 최고 속도 배율): 기본 차 = 걷기(6)보다 조금 빠르고(11 ≈ 1.8배) 커피(2배)보다 느림
//  < 고급(2단계) < 희귀(스포츠카 · 쾌적하게 빠름) < F1 보상 (레이싱 모두 완료). F1 자동 최고속(운영자)은 따로
export const GRADE_SPEED = Object.freeze({ ...MOVE.gradeSpeed });
export const gradeSpeed = (grade) => GRADE_SPEED[String(grade ?? '').toUpperCase()] ?? 1;

export function carSpeedLimit(physics, { turbo = false, express = false, road = true, surface = road ? 'road' : 'offroad', grade = null } = {}) {
  const base = turbo ? physics.boostSpeed * CAR_TURBO_MULTIPLIER : physics.maxSpeed;
  return base * gradeSpeed(grade) * (express ? EXPRESS_ROAD_MULTIPLIER : surfaceMultiplier(physics, surface));
}

export function movementSteps(distance) {
  return Math.max(1, Math.ceil(Math.abs(distance) / MAX_MOVEMENT_STEP));
}
