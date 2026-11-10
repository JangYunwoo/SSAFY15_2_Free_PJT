// ============================================================
//  관리자 따라가기 (ADMIN 만)
//  - 섬에서 다른 주민을 클릭(탭)하면 그 사람 뒤에 붙어 따라감
//  - 그 사람이 뛰면 나도 뛰고, 수상택시를 타면 나도 배를 탄 모습(place 'boat')으로 뒤따라감, 차를 타면 차 뒤를 달림
//  - 내가 움직이려고 하면(WASD · 조이스틱) · Esc · 그 사람이 건물 · 미니게임으로 들어가거나 나가면 멈춤
//  - 서버는 바꾸지 않음: 내 위치를 매 프레임 그 사람 뒤로 옮기고 평소처럼 보냄 (벽 · 물은 무시하고 지나감)
// ============================================================
import * as THREE from 'three';
import { SEEN_ON_ISLAND } from './islandPresence.js';

export const FOLLOW_GAP = 1.6;      // m: 걸을 때 그 사람 뒤 거리
export const FOLLOW_GAP_BOAT = 2.6; // 배끼리 겹치지 않게
export const FOLLOW_GAP_CAR = 4.2;  // 차 뒤
export const FOLLOW_SNAP = 30;      // 이보다 멀면 바로 옮김 (순간이동 · 처음 붙을 때)
export const PICK_RADIUS = 48;      // px: 클릭한 곳에서 이 안의 가장 가까운 주민

export const canFollow = (role) => role === 'ADMIN';

/** 따라가기를 멈출 이유 (없으면 null). r: others.list 의 주민 */
export function followStopReason(r) {
  if (!r) return 'gone';
  if (!SEEN_ON_ISLAND.has(r.place) || r.far) return 'away';
  return null;
}

/**
 * 이번 프레임에 내가 설 자리.
 * @param me     { x, z }
 * @param target { x, y, z, yaw, anim, place, driving }
 * @returns { x, y, z, yaw, moving, run, boat }
 */
export function followStep(me, target, dt) {
  const boat = target.place === 'boat';
  const gap = boat ? FOLLOW_GAP_BOAT : target.driving ? FOLLOW_GAP_CAR : FOLLOW_GAP;
  const gx = target.x - Math.sin(target.yaw) * gap, gz = target.z - Math.cos(target.yaw) * gap;
  const dx = gx - me.x, dz = gz - me.z, d = Math.hypot(dx, dz);
  if (d > FOLLOW_SNAP) return { x: gx, y: target.y, z: gz, yaw: target.yaw, moving: false, run: false, boat };
  const k = 1 - Math.exp(-6 * dt);
  const moving = d > 0.15;
  const run = moving && (target.anim === 'run' || !!target.driving || boat || d > 4);
  return {
    x: me.x + dx * k, y: target.y, z: me.z + dz * k,
    yaw: moving ? Math.atan2(dx, dz) : target.yaw,
    moving, run, boat,
  };
}

/** 화면 점들 [{ id, sx, sy }] 중 (cx, cy) 에서 radius 안의 가장 가까운 id (없으면 null) */
export function pickNearest(points, cx, cy, radius = PICK_RADIUS) {
  let best = null, bd = radius;
  for (const p of points) {
    const d = Math.hypot(p.sx - cx, p.sy - cy);
    if (d <= bd) { bd = d; best = p.id; }
  }
  return best;
}

const _v = new THREE.Vector3();
/** 월드 점 → 화면 px (휘는 지평선 셰이더와 같은 계산 · others.placeTag). 카메라 뒤면 null */
export function screenOf(pos, height, camera, curve, w, h) {
  _v.set(pos.x, pos.y + height, pos.z).applyMatrix4(camera.matrixWorldInverse);
  if (_v.z > -0.5) return null;
  _v.y -= _v.z * _v.z * curve;
  _v.applyMatrix4(camera.projectionMatrix);
  return { sx: (_v.x * 0.5 + 0.5) * w, sy: (-_v.y * 0.5 + 0.5) * h };
}
