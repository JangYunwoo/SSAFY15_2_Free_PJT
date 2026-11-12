// ============================================================
//  따라가기 (2026-11-12: 관리자만 → 모든 주민)
//  - 섬에서 다른 주민을 클릭(탭)하면 그 사람 뒤에 붙어 따라감. 따라가는 사람에게 알리지 않고, 막는 설정도 없음
//  - 그 사람이 뛰면 나도 뛰고, 수상택시를 타면 나도 배를 탄 모습(place 'boat')으로 뒤따라감, 차를 타면 차 뒤를 달림
//  - 걸을 때는 벽 · 물을 지나가지 않고 걸을 수 있는 길로 감 (곧게 못 가면 길찾기 · 길이 없으면 기다림, 아주 멀면 옮김)
//  - 그 사람이 건물 · 가게 · 남의 집 · 주거 건물 층 · 농장 빌딩 층으로 들어가면 나도 따라 들어가고, 나오면 따라 나옴
//  - 미니게임 · 레이싱 · 혼자 쓰는 방(손님 집 · 튜토리얼)은 따라갈 수 없어 멈춤. 지하철 · 위치가 끊긴 동안은 기다림
//  - 내가 움직이려고 하면(WASD · 조이스틱) · Esc 로 멈춤
//  - 서버는 바꾸지 않음: 내 위치를 매 프레임 옮기고 평소처럼 보냄
// ============================================================
import * as THREE from 'three';
import { SEEN_ON_ISLAND } from './islandPresence.js';
import { clearSegment, walkingStep } from './navigation.js';

export const FOLLOW_GAP = 1.6;      // m: 걸을 때 그 사람 뒤 거리
export const FOLLOW_GAP_BOAT = 2.6; // 배끼리 겹치지 않게
export const FOLLOW_GAP_CAR = 4.2;  // 차 뒤
export const FOLLOW_SNAP = 30;      // 이보다 멀면 바로 옮김 (순간이동 · 처음 붙을 때)
export const PICK_RADIUS = 48;      // px: 클릭한 곳에서 이 안의 가장 가까운 주민

export const FOLLOW_WALK = 4.2;     // m/s: 걸어서 따라갈 때
export const FOLLOW_RUN = 8.5;      // m/s: 그 사람이 뛰거나 조금 떨어졌을 때
export const FOLLOW_CATCHUP = 14;   // m/s: 멀리 떨어졌을 때 따라잡는 최고 속도
export const FOLLOW_ROUTE_EVERY = 0.5; // s: 곧게 못 갈 때 길을 다시 찾는 간격
export const FOLLOW_FAR = 90;       // m: 이보다 멀면 길을 찾지 않고 바로 옮김 (지하철에서 내린 뒤 등)
export const FOLLOW_GAP_INSIDE = 1.2; // m: 건물 안에서 그 사람과 떨어지는 거리

/** 누구나 따라가기를 쓸 수 있다 (2026-11-12 사용자 결정: 알림 없음 · 막기 없음). role 은 옛 호출 모양 그대로 받음 */
export const canFollow = () => true;

/**
 * 그 사람이 있는 장소를 따라갈 수 있는 곳으로 풀이 (engine.myPlace · interiorPlace 의 장소 문자열)
 * @returns {{ kind: 'island' } | { kind: 'wait' } | { kind: 'no' } | { kind: 'space', spaceId: string }
 *   | { kind: 'farmtower', floor: number } | { kind: 'residence', code: string, floor: number } | { kind: 'shop', shop: string }}
 */
export function followPlace(place) {
  if (!place || SEEN_ON_ISLAND.has(place)) return { kind: 'island' };
  if (place === 'train') return { kind: 'wait' }; // 지하철 · 기차: 내리면 다시 섬에 보임
  if (place.startsWith('space:')) return place.length > 6 ? { kind: 'space', spaceId: place.slice(6) } : { kind: 'no' }; // 회원 집 (남의 집 포함)
  if (place.startsWith('shop:farmtower:')) {
    const floor = Number(place.slice(15));
    return Number.isInteger(floor) && floor > 0 ? { kind: 'farmtower', floor } : { kind: 'no' };
  }
  if (place.startsWith('shop:residence:')) {
    const s = place.slice(15), i = s.lastIndexOf('-'), floor = Number(s.slice(i + 1));
    return i > 0 && Number.isInteger(floor) && floor > 0 ? { kind: 'residence', code: s.slice(0, i), floor } : { kind: 'no' };
  }
  if (place.startsWith('shop:')) {
    const shop = place.slice(5);
    if (!shop || shop === 'home' || shop.includes(':')) return { kind: 'no' }; // 손님 집 · 튜토리얼: 사람마다 다른 방
    return { kind: 'shop', shop };
  }
  return { kind: 'no' }; // 미니게임 · 레이싱 · 공사장
}

/** 따라가기를 멈출 이유 (없으면 null). r: others.list 의 주민. 'gone' 섬을 떠남 · 'blocked' 따라갈 수 없는 곳 */
export function followStopReason(r) {
  if (!r) return 'gone';
  if (followPlace(r.place).kind === 'no') return 'blocked';
  return null;
}

/**
 * 섬 위에서 걸어서 goal(그 사람 뒷자리)로 한 프레임. 벽 · 물은 지나가지 않는다.
 *  곧게 갈 수 있으면 곧게 · 아니면 route(from, to) 로 찾은 길을 따라 · 길이 없으면 제자리에서 기다림 (FOLLOW_SNAP 보다 멀면 옮김)
 * @param st 따라가기마다 하나 ({ path, index, routeT } 를 여기에 둠) · near: 이만큼 다가가면 멈춤 (뒷자리가 막혔으면 그 사람을 goal 로 · near = FOLLOW_GAP)
 * @returns { x, z, moving, run, yaw, snapped?, waiting? }
 */
export function followWalk(me, goal, st, { canWalk, route, dt, run = false, near = 0.15 }) {
  const dx = goal.x - me.x, dz = goal.z - me.z, d = Math.hypot(dx, dz);
  const snap = { x: goal.x, z: goal.z, moving: false, run: false, yaw: null, snapped: true };
  if (d > FOLLOW_FAR) { st.path = null; return snap; }
  if (d <= near) { st.path = null; return { x: me.x, z: me.z, moving: false, run: false, yaw: null }; }
  const speed = Math.min(FOLLOW_CATCHUP, Math.max(run || d > 4 ? FOLLOW_RUN : FOLLOW_WALK, d * 2));
  const fast = run || speed > FOLLOW_WALK + 1e-6;
  if (clearSegment(canWalk, me, goal)) {
    st.path = null; st.routeT = 0;
    const k = Math.min(1, speed * dt / d);
    return { x: me.x + dx * k, z: me.z + dz * k, moving: true, run: fast, yaw: Math.atan2(dx, dz) };
  }
  st.routeT = (st.routeT ?? 0) - dt;
  if (st.routeT <= 0) { st.path = route(me, goal) || null; st.index = 0; st.routeT = FOLLOW_ROUTE_EVERY; }
  if (!st.path) return d > FOLLOW_SNAP ? snap : { x: me.x, z: me.z, moving: false, run: false, yaw: null, waiting: true };
  const step = walkingStep(st.path, me, st.index ?? 0, speed * dt);
  st.index = step.index;
  if (!step.x && !step.z) { st.routeT = 0; return { x: me.x, z: me.z, moving: false, run: false, yaw: null, waiting: true }; } // 길 끝: 다음 프레임에 다시 찾음
  return { x: me.x + step.x, z: me.z + step.z, moving: true, run: fast, yaw: Math.atan2(step.x, step.z) };
}

/** 건물 안 같은 방에서 그 사람 쪽으로 한 프레임 (가구 · 벽은 canWalk 로 축마다 막힘 — interior.movePlayer 와 같은 방식) */
export function followInsideStep(me, target, dt, canWalk) {
  const dx = target.x - me.x, dz = target.z - me.z, d = Math.hypot(dx, dz);
  if (d <= FOLLOW_GAP_INSIDE) return { x: me.x, z: me.z, moving: false, yaw: null };
  const s = Math.min(d - FOLLOW_GAP_INSIDE, Math.max(FOLLOW_WALK, d * 2) * dt), mx = dx / d * s, mz = dz / d * s;
  let { x, z } = me;
  if (canWalk(x + mx, z)) x += mx;
  if (canWalk(x, z + mz)) z += mz;
  return { x, z, moving: x !== me.x || z !== me.z, yaw: Math.atan2(dx, dz) };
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
