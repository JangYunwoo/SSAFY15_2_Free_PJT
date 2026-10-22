// 화면 배율은 계정/게임 진행과 별개인 이 기기의 표시 설정이다.
// 110%가 기본. 150%는 화면을 너무 가려서 기본에서 내렸고, 크게 보고 싶으면 설정에서 고른다.
export const HUD_SCALE_STEPS = [1, 1.1, 1.25, 1.5, 1.75, 2];
export const DEFAULT_HUD_SCALE = 1.1;
const STORAGE_KEY = 'seoul-island:hud-scale';

export function normalizeHudScale(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_HUD_SCALE;
  return HUD_SCALE_STEPS.reduce((best, step) => Math.abs(step - value) < Math.abs(best - value) ? step : best);
}

export function loadHudScale() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === null ? DEFAULT_HUD_SCALE : normalizeHudScale(Number(saved));
  } catch { return DEFAULT_HUD_SCALE; }
}

export function saveHudScale(value) {
  try { localStorage.setItem(STORAGE_KEY, String(value)); } catch { /* 저장이 막혀 있어도 현재 화면에는 적용한다. */ }
}
