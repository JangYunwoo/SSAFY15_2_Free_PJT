// 물고기 도감 3D (GET /api/v1/fish-models — 관리자가 승인한 결과만, 8번 생성 플랫폼 물고기 프로필).
// 승인본이 없는 어종은 목록에 없다 → 2D 실루엣으로 대신한다 (지금은 35종 모두 3D 대기).

import { fishingApi } from '../api/fishingApi.js';

let cached = null;

/** 승인된 물고기 모델 목록 (한 번 받아 두고 다시 씀, 실패하면 다음에 다시 시도) */
export function loadFishModels(api = fishingApi) {
  if (!cached) {
    cached = Promise.resolve().then(() => api.fishModels()).then((r) => r?.models || []).catch((e) => { cached = null; throw e; });
  }
  return cached;
}

export function resetFishModels() { cached = null; }

/** 어종 코드의 승인 모델 (없으면 null) */
export const fishModelFor = (models, code) => (models || []).find((m) => m.contentKey === code) || null;

/** 모바일은 낮은 LOD(월드 LOD ≤ 500KB)를, 없으면 상세 모델을 쓴다 */
export function fishModelUrl(model, { mobile = false } = {}) {
  if (!model) return null;
  return (mobile && model.lodUrl) || model.modelUrl || model.lodUrl || null;
}

/** 휴대폰 · 터치 화면이면 true (낮은 LOD · 낮은 픽셀 비율) */
export function isMobileView(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try {
    return !!win.matchMedia?.('(pointer: coarse)').matches || (win.innerWidth || 1024) < 700;
  } catch { return false; }
}
