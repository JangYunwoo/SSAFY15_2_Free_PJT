// 처음 로딩 화면의 새싹 (LoadingScreen.jsx): 진행률 p (0 ~ 1) → 씨앗 · 줄기 · 잎 세 쌍 · 꽃봉오리 · 꽃 모양
//  씨앗 → 떡잎 → 잎 → 꽃봉오리 → 꽃 (다 되면 반짝) · 순수 계산이라 테스트에서 단계를 바로 봄 (tests/loadingSproutDoor.test.js)
//  그림 좌표는 viewBox 0 0 160 160 · 흙 위 밑동 y = SPROUT_BASE

export const SPROUT_BASE = 128;
export const SPROUT_STEM_MAX = 88;   // 줄기가 가장 클 때 키 (씨앗이 갈라진 뒤부터 자람)
export const SPROUT_LIFT = 12;       // 꽃봉오리가 생길 때 줄기 끝이 더 자라 꽃이 위쪽 잎 위에서 핌
// 잎 한 쌍: [나오기 시작, 다 자람, 줄기 키에서 붙는 높이 비율]
export const SPROUT_LEAVES = Object.freeze([[0.1, 0.26, 0.24], [0.34, 0.5, 0.5], [0.56, 0.7, 0.72]].map((l) => Object.freeze(l)));

const clamp = (v) => Math.max(0, Math.min(1, v));
const ramp = (p, a, b) => clamp((p - a) / (b - a));
const ease = (t) => 1 - (1 - t) ** 3;

export function sproutPose(progress) {
  const p = clamp(Number(progress) || 0);
  const H = SPROUT_STEM_MAX * ease(ramp(p, 0.08, 0.92));
  const lift = SPROUT_LIFT * ease(ramp(p, 0.72, 0.9));
  const tipY = SPROUT_BASE - H - lift, L = H + lift;
  const bloom = ease(ramp(p, 0.9, 1));
  return {
    seed: 1 - ramp(p, 0.08, 0.2),                                                   // 씨앗 크기 (갈라지며 작아짐)
    stem: L > 0.5 ? `M80 ${SPROUT_BASE} C78 ${SPROUT_BASE - L * 0.35} 82 ${SPROUT_BASE - L * 0.7} 80 ${tipY}` : null,
    leaves: SPROUT_LEAVES.map(([a, b, at]) => ({ y: SPROUT_BASE - H * at, s: ease(ramp(p, a, b)) })),
    tipY,
    bud: ease(ramp(p, 0.74, 0.88)) * (1 - bloom),
    bloom,
    done: p >= 1,
  };
}
