// ============================================================
//  생성 결과 화면에서 저장 전 편집 (1116 기능 2)
//  - 편집은 미리보기에만. "내 차로 저장" = 차 저장(POST /generation-jobs/{id}/save) → 이어서 PUT /me/vehicles/{id}/seat
//  - 차 저장은 작업 하나에 한 번만: 같은 작업을 다시 누르거나 편집만 다시 저장할 때 차 저장 API 를 다시 부르지 않는다
//  - 편집 저장이 실패하면 차는 그대로 두고 편집값을 보관 → "내 차" 탭에서 편집만 다시 저장
// ============================================================

import { createSeatSession } from './seatEdit.js';

export const RESULT_EDIT_MODES = Object.freeze(['GAME_DESIGN', 'REALISTIC_PHOTO']);

/** 결과 화면에 편집 패널을 열어 볼 만한 작업인지 (최종 판단은 서버 GET drafts/{jobId}/seat-editor) */
export function resultEditCandidate(options, job) {
  return !!(options?.enabled && options?.resultEditEnabled && job?.jobId && job?.artifact?.previewUrl
    && RESULT_EDIT_MODES.includes(job?.mode));
}

const noSave = async () => { throw new Error('결과 화면 편집은 "내 차로 저장" 으로 저장합니다.'); };

/** 저장 전 결과의 편집 세션 (착석 + 외형 편집이 켜졌으면 전체 색 등). 저장은 createResultSave 가 한다 */
export function createDraftSession(jobId, draft) {
  const capability = draft?.appearanceEnabled ? draft.appearanceCapability ?? null : null;
  return createSeatSession({ assetId: jobId, revision: 0, seat: null, appearance: { schemaVersion: 1, paint: { primary: null } },
    editCapability: capability }, noSave);
}

/** 편집 세션 → 저장할 편집 (바뀐 것이 없으면 null). appearance 는 외형 편집이 켜진 차만 */
export function resultEdits(session, withAppearance) {
  if (!session?.dirty?.()) return null;
  const { draft } = session.get();
  return { seat: draft ?? null, ...(withAppearance ? { appearance: session.appearance() } : {}) };
}

// ---------- 저장하지 못한 편집 (차 id → 편집) ----------
const pending = new Map();
const listeners = new Set();
const emit = () => listeners.forEach(fn => fn());
let version = 0;
export const pendingEdits = Object.freeze({
  get: assetId => pending.get(assetId) ?? null,
  all: () => [...pending.entries()].map(([assetId, value]) => ({ assetId, ...value })),
  set(assetId, value) { pending.set(assetId, value); version++; emit(); },
  remove(assetId) { if (pending.delete(assetId)) { version++; emit(); } },
  clear() { if (pending.size) { pending.clear(); version++; emit(); } },
  version: () => version,
  subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
});

/**
 * api: { saveJob(jobId), saveAppearance(assetId, revision, appearance), getSeat(assetId), saveSeat(assetId, revision, seat, appearance?) }
 * save(jobId, { wheels, edits }) → { saved, wheelFailed, edits: 'none' | 'saved' | 'failed', appearance?, error? }
 */
export function createResultSave(api, store = pendingEdits) {
  const savedCars = new Map();   // jobId → 차 저장 응답 (한 번 저장한 작업은 다시 부르지 않음)
  const inflight = new Map();    // jobId → 진행 중 저장 (중복 클릭은 같은 약속을 받음)
  const editFlights = new Map(); // assetId → 진행 중 편집 저장

  async function saveCar(jobId) {
    if (savedCars.has(jobId)) return savedCars.get(jobId);
    const saved = await api.saveJob(jobId);
    savedCars.set(jobId, saved);
    return saved;
  }

  async function writeEdits(assetId, edits) {
    // 바퀴 저장(리비전 +1)이나 다른 창 저장이 끼어 있어도 최신 리비전 · 바퀴로 보낸다 (서버는 바퀴가 같아야 받음)
    const loaded = await api.getSeat(assetId);
    let appearance;
    if (edits.appearance) {
      const { wheels: _ignored, ...rest } = edits.appearance;
      const wheels = loaded?.appearance?.wheels;
      appearance = { ...rest, ...(wheels ? { wheels } : {}) };
      if (edits.seat) appearance.seat = edits.seat; else delete appearance.seat;
    }
    return api.saveSeat(assetId, loaded.appearanceRevision, edits.seat ?? null, appearance);
  }

  function retryEdits(assetId) {
    if (editFlights.has(assetId)) return editFlights.get(assetId);
    const item = store.get(assetId);
    if (!item) return Promise.resolve(null);
    const flight = writeEdits(assetId, item.edits)
      .then(result => { store.remove(assetId); return result; })
      .catch(error => { store.set(assetId, { ...item, error: error?.message || String(error) }); throw error; })
      .finally(() => editFlights.delete(assetId));
    editFlights.set(assetId, flight);
    return flight;
  }

  function save(jobId, { wheels = 'auto', edits = null } = {}) {
    if (inflight.has(jobId)) return inflight.get(jobId);
    const flight = (async () => {
      const saved = await saveCar(jobId);
      let wheelFailed = false;
      if (typeof wheels === 'string' && wheels !== 'auto' && !savedCars.get(jobId)?.wheelsSaved) {
        try { await api.saveAppearance(saved.assetId, 0, { schemaVersion: 1, paint: { primary: null }, wheels }); savedCars.set(jobId, { ...saved, wheelsSaved: true }); }
        catch { wheelFailed = true; }
      }
      if (!edits) return { saved, wheelFailed, edits: 'none' };
      store.set(saved.assetId, { jobId, edits, error: null });
      try {
        const result = await retryEdits(saved.assetId);
        return { saved, wheelFailed, edits: 'saved', appearance: result?.appearance };
      } catch (error) {
        return { saved, wheelFailed, edits: 'failed', error };
      }
    })().finally(() => inflight.delete(jobId));
    inflight.set(jobId, flight);
    return flight;
  }

  return { save, retryEdits, savedCar: jobId => savedCars.get(jobId) ?? null };
}
