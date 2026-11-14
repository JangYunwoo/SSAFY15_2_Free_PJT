// ============================================================
//  바퀴 맞춤 게이지 (꾸미기 모양 탭 · 바퀴가 보일 때만) — 부풀린 몸만
//  - sink  묻힘(높낮이): 바퀴 윗면이 몸 바닥에 바퀴 반지름의 몇 배만큼 들어가나 (0 ~ 1, 기본 0.4)
//  - track 좌우 간격 배율 (0.6 ~ 1.3, 기본 1)
//  - base  앞뒤 간격 배율 (0.6 ~ 1.3, 기본 1)
//  - 저장 문서 mesh.wheelFit (없으면 기본값 = 자동 맞춤). 서버 DrawnVehicleRules 와 같은 범위
// ============================================================
export const WHEEL_FIT = {
  sink: { min: 0, max: 1, base: 0.4, step: 0.05 },
  track: { min: 0.6, max: 1.3, base: 1, step: 0.05 },
  base: { min: 0.6, max: 1.3, base: 1, step: 0.05 },
};
export const WHEEL_FIT_KEYS = Object.keys(WHEEL_FIT);
export const DEFAULT_WHEEL_FIT = Object.freeze(Object.fromEntries(WHEEL_FIT_KEYS.map((k) => [k, WHEEL_FIT[k].base])));

const round2 = (v) => Math.round(v * 100) / 100;
const inRange = (k, v) => typeof v === 'number' && Number.isFinite(v) && v >= WHEEL_FIT[k].min - 1e-9 && v <= WHEEL_FIT[k].max + 1e-9;

/** 계산에 쓸 값: 없거나 범위 밖인 칸은 기본값 */
export function wheelFitOf(v) {
  const out = {};
  for (const k of WHEEL_FIT_KEYS) out[k] = inRange(k, v?.[k]) ? round2(v[k]) : WHEEL_FIT[k].base;
  return out;
}

export const isDefaultFit = (v) => { const f = wheelFitOf(v); return WHEEL_FIT_KEYS.every((k) => f[k] === WHEEL_FIT[k].base); };

/** 저장 문서 검사: 없음(null · undefined) 또는 { sink, track, base } 세 칸 모두 범위 안 숫자 */
export function wheelFitValid(v) {
  if (v == null) return true;
  if (typeof v !== 'object' || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  return keys.length === WHEEL_FIT_KEYS.length && keys.every((k) => WHEEL_FIT_KEYS.includes(k)) && WHEEL_FIT_KEYS.every((k) => inRange(k, v[k]));
}
