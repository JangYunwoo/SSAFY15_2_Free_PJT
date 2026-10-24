// ============================================================
//  공통 섀시: 겉모습(그린 몸통)과 주행(바퀴·조향·충돌·무게중심·좌석)을 나눈다
//  - 그린 탈것은 겉모습만 만든다. 달리는 일은 모두 섬의 Car(car.js) 가 템플릿으로 한다 (같은 조향·같은 substep 충돌)
//  - chassisFor(model, { physics }) → Car.setTemplate 에 그대로 넣는 템플릿
//      바퀴: 실루엣 앞·뒤 끝에서 안쪽으로 · 무게중심 앞뒤로 같은 거리 · 축간 1.2~1.9
//      충돌: 폭 1.50 고정 · 길이 2.22~2.60 (차종 스펙 범위 → 기본 차가 가는 길은 다 간다)
//      좌석: 무게중심 근처 몸통 윗면 (귀·굴뚝 같은 뾰족한 곳은 피함)
//  - mountBody(model, template) → Car.setBody 에 그대로 넣는 몸통 (무게중심이 두 바퀴 가운데 오게 앞뒤로 옮김)
//  - 성능(physics)은 겉모습과 무관: 차종 성능 프리셋을 따로 받는다 (기본 = 기본 차 성능)
//  - 어떤 그림이 와도 탈 수 있게: 계산 값이 이상하면(NaN·빈 윤곽) 기본 차 값으로
// ============================================================
import * as THREE from 'three';
import { DEFAULT_TEMPLATE } from '../../game/car.js';
import { rbox } from '../../game/toon.js';
import { CHASSIS, chassisTemplate } from '../../game/vehicleChassis.js';
import { fitBody } from './extrude.js';
import { finishMat } from './finish.js';

export const CHASSIS_CODE = 'drawn-silhouette';
export const COLLIDER_WIDTH = 1.5;           // 모든 차 같은 폭 (vehicle-visual-style-spec §4)
export const COLLIDER_LENGTH = [2.22, 2.6];  // 차종 스펙의 가장 짧은 차(KEI) ~ 기본 차
export const WHEELBASE = [1.2, 1.9];
export const WHEEL_RADIUS = [0.22, 0.34];
export const TRACK = 0.72;                   // 바퀴 좌우 자리 (기본 차와 같음)
export const MAX_TOP = 1.36;                 // 몸통 + 띄움 상한 (고가 아래 통과 확인값)
const COLUMNS = 48;
const SEAT_SINK = 0.28;                      // 윗면에서 이만큼 파묻혀 앉음: 다리가 몸통에 가려 '타고 있는' 모습 (위에 서 있지 않게)

// 앞모습 몸(2판)은 기본 카트(OPEN) 위에 올린다: 바퀴 · 충돌 · 좌석 높이가 이미 도로 · 고가 · 다리에서 검증된 값
//  카트 몸통 대신 낮은 둥근 판(받침)만 그리고, 몸은 판 위 앞쪽 · 내 캐릭터는 몸 뒤에 앉는다 (타고 다니는 탈것)
export const BASE = { length: 2.3, width: 1.3, thick: 0.16, lift: 0.12 };
export const BODY_ON_BASE = { y: BASE.lift + BASE.thick, z: 0.35 };   // 몸 바닥 · 몸 앞뒤 가운데
const SEAT_BEHIND = [-0.75, -0.85];                                   // 내 캐릭터 좌석 z: 보통 · 작은 몸(머리가 몸 뒤를 덜 가리게)
const SMALL_BODY = 0.7;

/** 받침 Mesh (지오메트리는 rbox 공유 · 재질은 몸마다) */
export function makeBase(color = '#c8b89a') {
  const m = new THREE.Mesh(rbox(BASE.width, BASE.thick, BASE.length), finishMat({ color }));
  m.position.set(0, BASE.lift + BASE.thick / 2, 0);
  m.castShadow = true;
  m.userData.meshTag = 'drawn-base';
  m.userData.drawnBase = true;
  return m;
}

const finite = (...v) => v.every((x) => Number.isFinite(x));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 실루엣 세로줄마다 몸통 위·아래 (v, 0=위 1=아래). 다각형 변이 그 줄을 지나는 곳들 중 가장 위·아래 */
export function profile(parts, columns = COLUMNS) {
  const cols = [];
  for (let c = 0; c < columns; c++) {
    const u = (c + 0.5) / columns;
    let top = Infinity, bottom = -Infinity;
    for (const { polygon } of parts) {
      for (let i = 0; i < polygon.length; i++) {
        const [u0, v0] = polygon[i], [u1, v1] = polygon[(i + 1) % polygon.length];
        if ((u0 <= u && u1 > u) || (u1 <= u && u0 > u)) {
          const v = v0 + (v1 - v0) * (u - u0) / (u1 - u0);
          if (v < top) top = v;
          if (v > bottom) bottom = v;
        }
      }
    }
    cols.push(top === Infinity ? null : { u, top, bottom });
  }
  return cols;
}

/** 넓이 무게중심 (u, v) — 덩어리 여럿이면 넓이로 섞음 */
export function centroid(parts) {
  let A = 0, cu = 0, cv = 0;
  for (const { polygon: p } of parts) {
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], k = x0 * y1 - x1 * y0;
      A += k; cu += (x0 + x1) * k; cv += (y0 + y1) * k;
    }
  }
  if (Math.abs(A) < 1e-9) return null;
  return { u: cu / (3 * A), v: cv / (3 * A), area: Math.abs(A) / 2 };
}

/**
 * 그린 몸통 → 섀시 배치 (모델 좌표 m). 반환 { wheels:[[x,z]...], wheelRadius, wheelbase, comZ, comY, ride, seat:[x,y,z], length, safe }
 * safe=false 면 계산을 못 해서 기본 차 배치를 쓴 것
 */
export function layout(model) {
  if (model?.kind === 'chassis') return carLayout(model);
  if (model?.kind === 'inflate' && model.view === 'front') return baseLayout(model);
  const D = DEFAULT_TEMPLATE.attachment;
  const fallback = { wheels: D.wheels.map((w) => [...w]), wheelRadius: D.wheelRadius, wheelbase: 1.7, comZ: 0, comY: 0.5, ride: 0.12, seat: [0, 0.9, -0.2], length: DEFAULT_TEMPLATE.size.length, safe: false };
  try {
    const parts = model?.parts;
    if (!Array.isArray(parts) || !parts.length) return fallback;
    const { length: L, height: H } = fitBody(parts, model.aspect);   // 몸통과 같은 크기 (자동 확대 포함)
    const bevel = Math.max(0, ((model.size?.height ?? H) - H) / 2);
    const z = (u) => (0.5 - u) * L, y = (v) => (1 - v) * H + bevel;   // 그림 좌표 → 몸통 좌표 (앞 +z)
    const com = centroid(parts);
    const cols = profile(parts).filter(Boolean);
    if (!com || cols.length < 3 || !finite(L, H, com.u, com.v)) return fallback;

    // 바퀴 크기: 몸통 높이의 1/4 (작은 몸통엔 작은 바퀴) · 범위 안
    const wheelRadius = clamp(H * 0.25, ...WHEEL_RADIUS);
    // 앞·뒤 바퀴: 몸통 끝에서 바퀴 반지름만큼 안쪽, 무게중심 앞뒤로 같은 거리 (축간 범위 안)
    const comZ = z(com.u);
    const front = Math.max(...cols.map((c) => z(c.u))), back = Math.min(...cols.map((c) => z(c.u)));
    const reach = Math.min(front - comZ, comZ - back) - wheelRadius * 0.6;
    const wheelbase = clamp(reach * 2, ...WHEELBASE);
    // 띄움: 바퀴 위 몸통 바닥이 바퀴 가운데쯤 오게. 몸통 + 띄움이 상한을 넘지 않게
    // 몸통 꼭대기: 세로줄 샘플은 줄 사이 봉우리를 놓치므로 실제 메시 높이(둥근 모서리 포함)와 큰 쪽
    const bodyTop = Math.max(model.size?.height ?? 0, ...cols.map((c) => y(c.top)));
    const ride = clamp(Math.min(wheelRadius * 0.55, MAX_TOP - bodyTop), 0, 0.2);
    // 좌석: 무게중심 근처(몸통 가운데 60%)의 윗면 높이 중 아래쪽 40% 값 → 귀·굴뚝 꼭대기에 앉지 않음
    const middle = cols.filter((c) => Math.abs(z(c.u) - comZ) <= 0.3 * L);
    const tops = (middle.length ? middle : cols).map((c) => ({ z: z(c.u), y: y(c.top) })).sort((a, b) => a.y - b.y);
    const seatTop = tops[Math.floor(tops.length * 0.4)];
    const seatZ = clamp(seatTop.z - comZ, -0.6, 0.4);   // 몸통을 무게중심 기준으로 옮긴 뒤의 자리
    const seatY = clamp(ride + seatTop.y - SEAT_SINK, 0.3, MAX_TOP);
    const half = wheelbase / 2;
    const track = model.kind === 'inflate' ? trackOf(model) : TRACK;
    const out = {
      wheels: [[-track, half], [track, half], [-track, -half], [track, -half]],
      wheelRadius, wheelbase, comZ, comY: ride + y(com.v), ride,
      seat: [0, seatY, seatZ],
      length: clamp(Math.max(front - back, wheelbase + wheelRadius * 2), ...COLLIDER_LENGTH),
      safe: true,
    };
    return finite(out.wheelRadius, out.wheelbase, out.comZ, out.ride, seatY, seatZ, out.length) ? out : fallback;
  } catch {
    return fallback;
  }
}

/**
 * 부풀린 옆모습 몸의 바퀴 좌우 자리: 바닥 20% 높이에서의 몸 반폭 + 0.05 (몸이 좁으면 바퀴도 안쪽 → 떠 보이지 않음)
 * 범위 0.45 ~ 0.72 (기본 차). 지오메트리가 없으면 기본 차 자리
 */
export function trackOf(model) {
  const pos = model.mesh?.geometry?.attributes?.position, h = model.size?.height;
  if (!pos || !(h > 0)) return TRACK;
  let half = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) <= h * 0.2) half = Math.max(half, Math.abs(pos.getX(i)));
  return clamp(half + 0.05, 0.45, TRACK);
}

/** 자동차(차체 + 그림 색): 그 차종 차와 같은 바퀴 · 충돌 · 좌석 (슈퍼카는 받아 둔 실제 차 치수) */
export function carLayout(model) {
  const t = chassisTemplate(model.chassisClass);
  const [, zf] = t.attachment.wheels[0], [, zb] = t.attachment.wheels[2];
  return {
    wheels: t.attachment.wheels.map((w) => [...w]), wheelRadius: t.attachment.wheelRadius, hub: t.attachment.hub, wheelbase: zf - zb,
    comZ: 0, comY: 0.5, ride: 0, seat: [...t.attachment.seat], length: t.size.length, width: t.size.width, safe: true, car: true,
  };
}

/** 앞모습 몸 + 받침: 바퀴 · 충돌 · 좌석 높이 = 기본 카트, 좌석은 몸 뒤 */
export function baseLayout(model) {
  const K = CHASSIS.OPEN, h = model.size?.height ?? 1;
  const back = BODY_ON_BASE.z - (model.mesh?.geometry?.boundingBox ? -model.mesh.geometry.boundingBox.min.z : 0.6);
  const seatZ = Math.min(h < SMALL_BODY ? SEAT_BEHIND[1] : SEAT_BEHIND[0], back - 0.15);
  return {
    wheels: [[-K.wheelX, K.wheelZ[0]], [K.wheelX, K.wheelZ[0]], [-K.wheelX, K.wheelZ[1]], [K.wheelX, K.wheelZ[1]]],
    wheelRadius: K.wheelRadius, wheelbase: K.wheelZ[0] - K.wheelZ[1], comZ: 0, comY: BODY_ON_BASE.y + h * 0.45, ride: 0,
    seat: [0, K.seat[1], clamp(seatZ, -1.05, -0.6)], length: K.size.length, safe: true, base: true,
  };
}

/**
 * 그린 탈것 → 섀시 템플릿 (Car.setTemplate). physics 를 주면 그 성능 (차종 프리셋), 없으면 기본 차 성능
 * lean: 무게중심이 높을수록 돌 때 더 기울어 보이게 (car.js sync 의 기울기 배율, 주행값에는 영향 없음)
 */
export function chassisFor(model, { physics = DEFAULT_TEMPLATE.physics } = {}) {
  const D = DEFAULT_TEMPLATE, g = layout(model);
  return {
    code: CHASSIS_CODE,
    version: 'v1',
    physics: { ...D.physics, ...physics },
    size: { width: g.width ?? COLLIDER_WIDTH, length: g.length },
    attachment: { seat: g.seat, wheels: g.wheels, wheelRadius: g.wheelRadius, ...(g.hub ? { hub: g.hub } : {}) },
    lean: g.car ? 1 : clamp(0.6 + g.comY, 0.8, 1.8),
    layout: g,
  };
}

/** 몸통을 섀시 위에 올린다: 무게중심이 두 바퀴 가운데(z=0)에 오게 앞뒤로 옮기고 띄움만큼 올림. 몸통 Mesh 는 공유 */
export function mountBody(model, template = chassisFor(model)) {
  const g = new THREE.Group();
  g.name = 'drawn-vehicle-body';
  if (model.kind === 'chassis') {   // 차체는 그대로 (재질 · 지오메트리 공유)
    g.add(model.body.clone());
    g.userData.chassis = template.code;
    return g;
  }
  const body = model.mesh.clone();
  const lay = template.layout ?? layout(model);
  if (model.base) {
    body.position.set(0, BODY_ON_BASE.y, BODY_ON_BASE.z);
    g.add(model.base.clone(), body);
  } else {
    body.position.set(0, lay.ride, -lay.comZ);
    g.add(body);
  }
  g.userData.chassis = template.code;
  return g;
}
