// ============================================================
//  👁️ 1인칭 시점 — 내 주민 눈높이에서 보는 카메라 계산 (three 없이 숫자만 → 테스트 가능)
//  - F 로 켜고 끔 · 휠을 끝까지 당긴 채 더 굴리면 1인칭, 1인칭에서 휠을 밀면 3인칭
//  - 폰 설정 "1인칭 막기"(fpBlock.js) 면 휠은 가장 가까운 3인칭에서 멈춤 (noFp)
//  - 걸을 때만: 차·수상택시·열차·옷장·망원경에선 3인칭으로 돌아갔다가 내리면 다시 1인칭
// ============================================================
export const FP_EYE = 1.155;                // 눈높이 (주민 키 1.7 기준 · ACTOR 곱하기 전) · 캐릭터의 그려진 눈 높이 EYE_HEIGHT 와 같게
export const FP_FWD = 0.2;                  // 눈을 목 축보다 앞으로 (ACTOR 곱하기 전) · 큰 머리라 목 위에 두면 내려다볼 때 어깨만 보임 → 끝까지 내려다보면 배·흔드는 손·신발이 보임
export const FP_LOOK = { min: -1.2, max: 1.2, start: 0.12 }; // 위아래 보기 (+ 가 아래)
export const FP_CURVE = 0.35;               // 지평선 휨 배율 (눈높이에선 멀리가 덜 가라앉게 · 남산타워 전망대는 tour.js VIEW)
export const FP_WHEEL_PUSH = 240;           // 가장 가까이 당긴 뒤 휠을 이만큼 더 굴리면 1인칭

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// 눈 위치와 바라보는 점. yaw 는 3인칭 카메라와 같은 값이라 앞 = (-sin yaw, -cos yaw) (WASD 이동 방향과 같음)
export function fpEye(pos, yaw, look, actor) {
  const ey = pos.y + FP_EYE * actor, cl = Math.cos(look), fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  const ex = pos.x + fx * FP_FWD * actor, ez = pos.z + fz * FP_FWD * actor;
  return { x: ex, y: ey, z: ez, lx: ex + fx * cl, ly: ey - Math.sin(look), lz: ez + fz * cl };
}

// 1인칭일 때 몸은 보는 쪽을 향함 (Math.atan2(이동 x, 이동 z) 와 같은 기준)
export const fpBodyYaw = (camYaw) => camYaw + Math.PI;

// 드래그로 위아래 보기 (아래로 끌면 아래를 봄 · 3인칭에서 아래로 끌면 내려다보는 것과 같은 느낌)
export const fpLook = (look, dy) => clamp(look + dy * 0.004, FP_LOOK.min, FP_LOOK.max);

// 휠 한 번: { fp, dist, push } → 새 값. step = 휠 1당 거리, min·max = 3인칭 거리 범위 · noFp = 1인칭 막기
export function wheelView({ fp, dist, push = 0 }, deltaY, { min, max, step, noFp = false }) {
  if (fp && noFp) return { fp: false, dist: deltaY > 0 ? clamp(dist + deltaY * step, min, max) : min, push: 0 };
  if (fp) return deltaY > 0 ? { fp: false, dist: min, push: 0 } : { fp, dist, push: 0 };
  if (deltaY < 0 && dist <= min) {
    if (noFp) return { fp, dist: min, push: 0 };
    const more = push - deltaY;
    return more >= FP_WHEEL_PUSH ? { fp: true, dist: min, push: 0 } : { fp, dist: min, push: more };
  }
  return { fp, dist: clamp(dist + deltaY * step, min, max), push: 0 };
}
