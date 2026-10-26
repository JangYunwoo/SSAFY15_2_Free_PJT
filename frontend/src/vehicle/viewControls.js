// ============================================================
//  3D 차 미리보기 카메라: 돌려 보기 · 확대 · 정면/옆/뒤 보기 (ChassisPreview interactive)
//  차는 앞이 +Z, 위가 +Y (vehicleChassis). 카메라가 차 둘레를 돈다 — 차 자체는 돌리지 않는다
//  앞을 +Z 로 보면 차의 왼쪽 옆면은 +X 쪽, 오른쪽 옆면은 -X 쪽이다
// ============================================================

// 카메라 방위각 (차 중심에서 카메라 쪽, +Z 에서 +X 로 잰 각)
export const VIEWS = { front: 0, left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI };
export const VIEW_LABEL = { front: '정면', left: '왼쪽 측면', right: '오른쪽 측면', rear: '후면' };
// 예전 고정 카메라(1.25R, 0.7R, 1.5R)와 같은 처음 모습
export const START_AZIMUTH = Math.atan2(1.25, 1.5);
export const ZOOM = { min: 0.6, max: 1.8, step: 0.2, start: 1 };
const DIST = Math.hypot(1.25, 1.5);
const HEIGHT = 0.7;

export const clampZoom = (z) => Math.min(ZOOM.max, Math.max(ZOOM.min, Number.isFinite(z) ? z : ZOOM.start));

/** 확대 배율이 클수록 가깝다. reach = 가장 긴 차 크기 */
export function orbitCamera(azimuth, zoom, reach) {
  const d = (DIST * reach) / clampZoom(zoom);
  return { x: Math.sin(azimuth) * d, y: (HEIGHT * reach) / clampZoom(zoom), z: Math.cos(azimuth) * d };
}

/** 끌기: 미리보기 폭만큼 끌면 반 바퀴보다 조금 더 (오른쪽으로 끌면 차가 오른쪽으로 도는 것처럼 보이게 카메라는 반대로) */
export const dragAzimuth = (dxPx, widthPx) => (widthPx > 0 ? (-dxPx / widthPx) * Math.PI * 1.2 : 0);

/** 두 손가락 벌리기: 거리 비율만큼 확대 */
export const pinchZoom = (zoom, startDist, nowDist) => (startDist > 0 && nowDist > 0 ? clampZoom(zoom * (nowDist / startDist)) : clampZoom(zoom));

/** 휠 한 칸(위로 = 확대) */
export const wheelZoom = (zoom, deltaY) => clampZoom(zoom * (deltaY < 0 ? 1 + ZOOM.step / 2 : 1 / (1 + ZOOM.step / 2)));
