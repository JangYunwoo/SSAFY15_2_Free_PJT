// ============================================================
//  🚗 동글 세단 — 차고에서 자동차를 그리면 늘 나오는 동글서울 그림체 차 (그린 자동차 chassisClass 'DONGLE')
//  - 그림 모양은 쓰지 않는다: 어떤 자동차 그림이 와도 이 차 한 대 (색만 그림의 대표 색 · carBody.applyCarLook)
//  - 둥근 상자 조각(동글서울 툰 재질)로 만든다: 통통한 몸통 · 큰 유리 캐빈 · 동그란 눈 전조등 · 웃는 그릴
//  - 앞 +Z · 바닥 y=0 · 바퀴 제외 (바퀴는 dongleTemplate 의 템플릿 바퀴 · 섬의 Car 가 붙이고 돌린다)
//  - 칠 재질 자리 meshTag: body(차체 색) · secondary(범퍼) — carBody.buildCarBody 가 이 탈것 전용 재질로 바꿔 끼운다
//  - 지오메트리는 이 모듈이 한 번만 만들어 모든 동글 세단이 같이 쓴다 (userData.shared → 버리지 않음)
// ============================================================
import * as THREE from 'three';
import { basic, toonMat } from '../../game/toon.js';
import { roundedBox } from '../../game/roundedBox.js';
import { DEFAULT_TEMPLATE } from '../../game/car.js';
import { hubStyle } from '../../game/vehicleChassis.js';

export const DONGLE = 'DONGLE';
/** 그림에서 쓸 색을 못 찾았을 때 차체 색 (동글서울 딸기 빨강) */
export const DONGLE_RED = '#ff6f6f';

/** 그림 색 → 동글서울 파스텔 차체 색: 너무 진하면 밝히고 채도를 조금 뺀다 (같은 색상 · 흰 · 회색은 그대로) */
export function dongleTint(hex) {
  const c = new THREE.Color(hex), hsl = {};
  c.getHSL(hsl, THREE.SRGBColorSpace);
  if (hsl.s < 0.12) return `#${c.getHexString(THREE.SRGBColorSpace)}`;
  c.setHSL(hsl.h, Math.min(hsl.s, 0.78), Math.min(0.78, Math.max(hsl.l, 0.62)), THREE.SRGBColorSpace);
  return `#${c.getHexString(THREE.SRGBColorSpace)}`;
}

// 차체 치수 (m) · 바퀴 자리 — 기본 차(2.6 × 1.5)와 같은 충돌 크기라 기본 차가 가는 길은 다 간다
export const DONGLE_DIMS = {
  size: { width: 1.5, length: 2.6 },
  wheelRadius: 0.31, wheelX: 0.7, wheelZ: [0.84, -0.84],
  seat: [0, 0.34, -0.2],
};

/** 섬 Car 템플릿 (chassis.carLayout 이 바퀴 · 좌석 · 충돌 크기를 읽음). 성능은 base 그대로 */
export function dongleTemplate(base = DEFAULT_TEMPLATE) {
  const { wheelX: x, wheelZ: [zf, zb], wheelRadius, seat, size } = DONGLE_DIMS;
  return {
    ...base, bodyClass: DONGLE, grade: 'COMMON',
    physics: { ...(base?.physics ?? DEFAULT_TEMPLATE.physics) },
    size: { ...size },
    attachment: { seat: [...seat], wheels: [[-x, zf], [x, zf], [-x, zb], [x, zb]], wheelRadius, hub: hubStyle('COMMON') },
  };
}

// ---------- 조각 (공유 지오메트리) ----------
const GEO = new Map();
function geo(key, make) {
  let g = GEO.get(key);
  if (!g) { g = make(); g.userData.shared = true; GEO.set(key, g); }
  return g;
}
// 많이 둥근 상자 (섬 rbox 는 반지름 0.16 상한이라 동글 차에는 덜 둥금)
const round = (w, h, d, r) => geo(`box:${w},${h},${d},${r}`, () => roundedBox(w, h, d, 4, r));
const lens = (r, depth) => geo(`lens:${r},${depth}`, () => new THREE.CylinderGeometry(r, r, depth, 20).rotateX(Math.PI / 2));

let LOOK = null;   // 칠하지 않는 부분 재질 (유리 · 등 · 그릴 · 눈 반짝이) — 모든 동글 세단이 같이 씀
const looks = () => (LOOK ??= {
  glass: basic({ color: '#a9dcf3' }),
  head: basic({ color: '#fff6c8' }),
  tail: basic({ color: '#ff8a8a' }),
  shine: basic({ color: '#ffffff' }),
  trim: toonMat('#3a3640'),
});

/**
 * 동글 세단 차체 한 벌 (바퀴 제외). mats = { body, sec } (없으면 기본 빨강 · 흰 범퍼 툰 재질)
 * 반환 Group — 자식 Mesh 의 userData.meshTag 로 칠할 자리를 구분한다
 */
export function makeDongleBody(mats = {}) {
  const body = mats.body ?? toonMat(DONGLE_RED), sec = mats.sec ?? toonMat('#ffffff'), L = looks();
  const g = new THREE.Group();
  g.name = 'dongle-sedan';
  const add = (geometry, mat, tag, [x, y, z], rx = 0) => {
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; m.userData.meshTag = tag;
    if (tag === 'body') m.userData.seoulislandPaintSlot = 'primary';
    g.add(m);
    return m;
  };

  // 몸통: 통통하고 많이 둥근 아랫몸 (그림의 세단 옆모습: 앞이 길고 캐빈이 가운데보다 살짝 뒤)
  add(round(1.5, 0.62, 2.5, 0.3), body, 'body', [0, 0.56, 0]);
  // 캐빈: 동글한 지붕 + 사방 유리 띠 (앞 · 옆 · 뒤 창)
  add(round(1.26, 0.6, 1.34, 0.3), body, 'body', [0, 1.0, -0.18]);
  // 유리 띠 = 캐빈 모양을 납작하게 · 조금 크게 (위에서 본 둥근 모서리가 캐빈과 같아 모서리가 튀어나오지 않음)
  add(round(1.26, 0.6, 1.34, 0.3), L.glass, 'protected-glass', [0, 1.0, -0.18]).scale.set(1.025, 0.64, 1.03);
  add(round(1.31, 0.36, 0.09, 0.04), body, 'body', [0, 1.0, -0.16]);   // 가운데 기둥 (앞 · 뒤 창 나눔)
  // 범퍼 (보조 색): 앞 · 뒤 둥근 띠 + 옆 아래 띠
  add(round(1.44, 0.18, 0.24, 0.09), sec, 'secondary', [0, 0.33, 1.2]);
  add(round(1.44, 0.18, 0.24, 0.09), sec, 'secondary', [0, 0.33, -1.2]);
  for (const s of [-1, 1]) add(round(0.06, 0.08, 1.1, 0.03), sec, 'secondary', [s * 0.75, 0.42, 0]);
  // 얼굴: 동그란 눈 전조등 (반짝이 점) · 웃는 입 · 후미등 · 옆 거울
  for (const s of [-1, 1]) {
    add(lens(0.13, 0.08), L.head, 'protected-light', [s * 0.45, 0.66, 1.235]);
    add(lens(0.045, 0.02), L.shine, 'protected-light', [s * 0.45 + 0.04, 0.71, 1.28]);
    add(round(0.26, 0.12, 0.06, 0.05), L.tail, 'protected-light', [s * 0.48, 0.66, -1.25]);
    add(round(0.07, 0.09, 0.15, 0.03), body, 'body', [s * 0.69, 0.92, 0.38]);   // 옆 거울
  }
  const smile = add(geo('smile', () => new THREE.TorusGeometry(0.11, 0.028, 6, 16, Math.PI)), L.trim, 'protected-wheel', [0, 0.6, 1.25]);
  smile.rotation.z = Math.PI;   // 아래로 휜 웃는 입
  g.userData.chassis = { bodyClass: DONGLE, grade: 'COMMON' };
  return g;
}

// ---------- 차고 그림 → 동글 세단 ----------
/** 스위치: 차고에서 자동차(target 'car')를 그리면 그림 모양 대신 늘 동글 세단. null 이면 예전처럼 그림 모양(부풀린 몸) */
export const DRAWN_CAR_BODY = DONGLE;

/** DrawnVehicleBuild 요청 → generateVehicle 의 category · chassisClass (자동차 그림만 동글 세단, 탈것 · 보트는 그대로) */
export function drawnBodyOptions(request, body = DRAWN_CAR_BODY) {
  if (request?.target === 'car' && body) return { category: 'car', chassisClass: body };
  return { category: request?.category ?? 'character', chassisClass: request?.chassisClass ?? 'OPEN' };
}

/** 동글 세단은 그림을 거의 안 읽어 바로 나온다 → 만드는 느낌이 나게 진행 단계를 이 시간(ms)에 걸쳐 보여 준다 */
export const DONGLE_BUILD_MS = 2500;

/** generateVehicle 옵션 → 진행 화면을 최소 몇 ms 보여 줄지 (동글 세단만 · 그 밖은 0 = 만들어지는 대로) */
export const drawnBuildMinMs = (options) => (options?.chassisClass === DONGLE ? DONGLE_BUILD_MS : 0);

/** 최소 시간 진행 화면: 지난 시간 → 보여 줄 단계 번호 (0 ~ total-1, 단계마다 같은 시간) */
export const pacedStep = (elapsedMs, minMs, total) => Math.min(total - 1, Math.max(0, Math.floor((elapsedMs / minMs) * total)));
