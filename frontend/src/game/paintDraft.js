import { normalizeVehicleAppearance, ORIGINAL, SCHEMA_VERSION } from './vehicleAppearance.js';

// ============================================================
//  차고 색 바꾸기 한 번의 상태 (차체 단일 색상 MVP)
//  - baseline: 서버가 마지막으로 확인해 준 { revision, appearance }
//  - draft: 미리보기에 보이는 초안. 고르기 · 초기화(null)는 draft 만 바꿈
//  - 취소: draft = baseline · 저장 실패: draft 를 버리고 baseline 으로 되돌림
//  - 409 충돌: 서버의 현재 상태를 새 baseline 으로 받고 알려 줌
//  - 저장 중에는 다시 저장하지 않음 (중복 제출 막기)
//  React 와 떼어 두어 테스트에서 상태 변화만 따로 확인함
// ============================================================

export const SWATCHES = ['#FF6B6B', '#FF9F43', '#FECA57', '#A3CB38', '#1DD1A1', '#48DBFB',
  '#5AA9E6', '#5F27CD', '#FF9FF3', '#F8F9FA', '#8395A7', '#2F3542'];

export const UNSUPPORTED_REASON = 'This vehicle model does not support body-color editing yet.';
export const CONFLICT_NOTE = '다른 곳에서 먼저 색을 바꿨어요. 지금 저장된 색으로 맞췄어요.';
export const SAVE_NOTE = '색을 저장했어요!';

// 색만 바꾸고 바퀴 방식은 지금 저장된 것 그대로 (색을 바꿨다고 바퀴 선택이 풀리면 안 됨)
const appearanceOf = (primary, keep) => normalizeVehicleAppearance({ schemaVersion: SCHEMA_VERSION, paint: { primary }, wheels: keep?.wheels });

export function createPaintSession(item, save) {
  const supported = item?.appearanceCapability?.primaryPaint === 'vertex-weight-v1';
  let state = {
    vehicleAssetId: item?.assetId ?? null,
    supported,
    reason: supported ? '' : UNSUPPORTED_REASON,
    baseline: { revision: Number.isInteger(item?.appearanceRevision) ? item.appearanceRevision : 0, appearance: normalizeVehicleAppearance(item?.appearance ?? ORIGINAL) },
    draft: normalizeVehicleAppearance(item?.appearance ?? ORIGINAL),
    saving: false,
    note: '',
    error: '',
  };
  const listeners = new Set();
  const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((fn) => fn()); };

  return {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get dirty() { return state.draft.paint.primary !== state.baseline.appearance.paint.primary; },

    // 미리보기 모델이 칠할 수 없다고 하면 (서버 능력과 상관없이) 막음: 깨진 마스크로 일부만 칠하지 않음
    modelPaint(kind) {
      if (kind === 'unsupported' && state.supported) set({ supported: false, reason: UNSUPPORTED_REASON, draft: state.baseline.appearance });
    },
    pick(hex) {
      if (!state.supported || state.saving) return;
      set({ draft: appearanceOf(hex, state.baseline.appearance), note: '', error: '' });
    },
    reset() {
      if (!state.supported || state.saving) return;
      set({ draft: appearanceOf(null, state.baseline.appearance), note: '', error: '' });
    },
    // 다른 곳(바퀴 고르기)에서 저장된 새 외형을 이어받음: 고르던 색이 있으면 색만 남기고 바퀴 · 리비전은 서버 것으로
    adopt(baseline) {
      if (!baseline || state.saving) return;
      const dirty = state.draft.paint.primary !== state.baseline.appearance.paint.primary;
      set({ baseline, draft: dirty ? appearanceOf(state.draft.paint.primary, baseline.appearance) : baseline.appearance });
    },
    cancel() {
      if (state.saving) return;
      set({ draft: state.baseline.appearance, note: '', error: '' });
    },

    // 저장. 돌려주는 값: 서버가 확정한 { revision, appearance } 또는 null(실패 · 중복 · 막힘)
    async save() {
      if (!state.supported || state.saving) return null;
      const draft = state.draft;
      set({ saving: true, note: '', error: '' });
      try {
        const res = await save(state.vehicleAssetId, state.baseline.revision, draft);
        const baseline = { revision: res.appearanceRevision, appearance: normalizeVehicleAppearance(res.appearance) };
        set({ saving: false, baseline, draft: baseline.appearance, note: SAVE_NOTE });
        return baseline;
      } catch (e) {
        if (e?.code === 'APPEARANCE_REVISION_CONFLICT' && Number.isInteger(e.details?.appearanceRevision)) {
          const baseline = { revision: e.details.appearanceRevision, appearance: normalizeVehicleAppearance(e.details.appearance) };
          set({ saving: false, baseline, draft: baseline.appearance, error: CONFLICT_NOTE });
          return null;
        }
        if (e?.code === 'APPEARANCE_NOT_SUPPORTED') {
          set({ saving: false, supported: false, reason: UNSUPPORTED_REASON, draft: state.baseline.appearance, error: '' });
          return null;
        }
        set({ saving: false, draft: state.baseline.appearance, error: e?.message || '색을 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.' });
        return null;
      }
    },
  };
}
