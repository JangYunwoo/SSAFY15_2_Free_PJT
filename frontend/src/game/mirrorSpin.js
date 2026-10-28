// 거울 보며 캐릭터 돌리기 (상점 · 피팅룸 · 옷장 · 성형외과 · 미용실): 상태 { yaw, spin, held } 를 바꾸는 계산만 (interior.js 가 씀)
//  끄는 동안은 손을 따라 돌고, 놓으면 놓을 때 빠르기로 돌다가 부드럽게 멈춤 · 몸 전체(옷 · 모자 · 소품이 붙은 avatar.root)를 돌리므로 모두 같이 돎
export const MIRROR_SPIN = 0.012; // 끈 1픽셀당 도는 각 (rad)
const MAX_SPIN = 14;               // 휙 밀었을 때 최대 빠르기 (rad/s)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// dx: 화면에서 옆으로 끈 픽셀 · dt: 지난 움직임부터 걸린 초
export function spinMirror(m, dx, dt) {
  const a = dx * MIRROR_SPIN;
  m.yaw = (m.yaw || 0) + a; m.held = true;
  if (dt > 0) m.spin = (m.spin || 0) * 0.5 + clamp(a / dt, -MAX_SPIN, MAX_SPIN) * 0.5;
}
// still: 멈췄다 놓았으면 그 자리에서 멈춤
export function releaseMirror(m, still = false) { m.held = false; if (still) m.spin = 0; }
// 정면: 가장 가까운 앞쪽으로 (돌린 바퀴 수만큼 되감지 않음)
export function faceFront(m) { m.spin = 0; m.yaw = Math.round((m.yaw || 0) / (Math.PI * 2)) * Math.PI * 2; }
// 매 프레임: 놓은 뒤 남은 힘으로 돌다가 줄어듦
export function stepMirror(m, dt) {
  if (m.held || !m.spin) return;
  m.yaw += m.spin * dt;
  m.spin *= Math.exp(-dt * 4);
  if (Math.abs(m.spin) < 0.02) m.spin = 0;
}
