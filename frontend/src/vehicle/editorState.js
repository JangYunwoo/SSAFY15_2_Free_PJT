// ============================================================
//  꾸미기 편집기 상태 (React 없이 도는 순수 reducer)
//  - 정본은 서버 JSON. 여기는 "지금 고치는 중인 사본" + 되돌리기 기록 + 저장 안 한 표시만
//  - 모든 문서 변경은 commit() 하나로: source 전이(image → mixed)·decal 숫자 정리·기록을 한곳에서
//  - 끌기처럼 잇달아 바뀌는 편집은 gestureStart … live 변경 … gestureEnd 를 한 번의 되돌리기로 묶는다
// ============================================================
import { canonicalDecal, defaultCustomization, MAX_DECALS, meaningfulChange, nextSource } from './customization.js';

export const HISTORY_MAX = 50;

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = (d) => structuredClone(d);

/** 편집기 처음 상태. saved = 서버에 있는 그대로(새 preset 이면 null) */
export function initEditor(doc, { saved = doc } = {}) {
  return { doc: clone(doc), opened: clone(doc), saved: saved ? clone(saved) : null, past: [], future: [], selected: doc.decals.length ? doc.decals.length - 1 : -1, compare: false, gesture: null, error: null };
}

export const isDirty = (s) => !s.saved || !same(s.doc, s.saved);
export const canUndo = (s) => s.past.length > 0;
export const canRedo = (s) => s.future.length > 0;

// 문서 바꾸기: source 전이 → 기록(끌기 중이 아니면) → 미래 지움
//  끌기(gesture) 중 변경은 기록하지 않고 gestureEnd 에 시작 전 문서를 한 번만 남긴다.
//  gesture 없이 온 live 변경도 기록은 남긴다 (되돌릴 수 없는 편집을 만들지 않음)
function commit(s, next, { selected = s.selected } = {}) {
  if (same(next, s.doc)) return { ...s, selected, error: null };
  const meaningful = meaningfulChange(s.doc, next);
  const doc = { ...next, source: nextSource(s.doc.source, meaningful) };
  const past = s.gesture ? s.past : [...s.past, s.doc].slice(-HISTORY_MAX);
  return { ...s, doc, past, future: s.gesture ? s.future : [], selected, error: null };
}

// mixed 는 되돌아가지 않는다: undo·redo 로 image 시절 문서를 다시 꺼내도 source 는 mixed 로 둔다
const sticky = (s, doc) => (s.doc.source === 'mixed' && doc.source === 'image' ? { ...doc, source: 'mixed' } : doc);

const withDecals = (s, decals) => ({ ...s.doc, decals });
const clampIndex = (s, i) => (Number.isInteger(i) && i >= 0 && i < s.doc.decals.length ? i : -1);

export function editorReducer(s, a) {
  switch (a.type) {
    case 'open': return initEditor(a.doc, { saved: a.saved === undefined ? a.doc : a.saved });
    case 'bodyColor': return commit(s, { ...s.doc, bodyColor: a.color });
    case 'secondaryColor': return commit(s, { ...s.doc, secondaryColor: a.color });
    case 'palette': return commit(s, { ...s.doc, bodyColor: a.bodyColor, secondaryColor: a.secondaryColor });
    case 'finish': return commit(s, { ...s.doc, finish: a.finish });
    // 원래 색: 연 preset 의 색으로 (decal 은 그대로)
    case 'restoreColors': return commit(s, { ...s.doc, bodyColor: s.opened.bodyColor, secondaryColor: s.opened.secondaryColor, finish: s.opened.finish });
    case 'addDecal': {
      if (s.doc.decals.length >= MAX_DECALS) return { ...s, error: 'MAX_DECALS' };
      const d = canonicalDecal({ ref: a.ref, side: a.side, x: a.x ?? 0.5, y: a.y ?? 0.6, scale: a.scale ?? 0.2, rotation: 0, flipX: false, opacity: 1 });
      return commit(s, withDecals(s, [...s.doc.decals, d]), { selected: s.doc.decals.length });
    }
    case 'updateDecal': {
      const i = clampIndex(s, a.index);
      if (i < 0) return s;
      const decals = s.doc.decals.slice();
      decals[i] = canonicalDecal({ ...decals[i], ...a.patch });
      return commit(s, withDecals(s, decals), { selected: i });
    }
    case 'gestureStart': return s.gesture ? s : { ...s, gesture: s.doc };
    case 'gestureEnd': {
      if (!s.gesture) return s;
      if (same(s.gesture, s.doc)) return { ...s, gesture: null };
      return { ...s, gesture: null, past: [...s.past, s.gesture].slice(-HISTORY_MAX), future: [] };
    }
    case 'zOrder': {
      const i = clampIndex(s, a.index);
      if (i < 0) return s;
      const n = s.doc.decals.length;
      const to = { up: Math.min(n - 1, i + 1), down: Math.max(0, i - 1), top: n - 1, bottom: 0 }[a.to];
      if (to === undefined || to === i) return s;
      const decals = s.doc.decals.slice(), [d] = decals.splice(i, 1);
      decals.splice(to, 0, d);
      return commit(s, withDecals(s, decals), { selected: to });
    }
    case 'duplicate': {
      const i = clampIndex(s, a.index);
      if (i < 0) return s;
      if (s.doc.decals.length >= MAX_DECALS) return { ...s, error: 'MAX_DECALS' };
      const src = s.doc.decals[i];
      const copy = canonicalDecal({ ...src, ref: { ...src.ref }, x: Math.min(1, src.x + 0.03), y: Math.min(1, src.y + 0.03) });
      return commit(s, withDecals(s, [...s.doc.decals, copy]), { selected: s.doc.decals.length });
    }
    case 'remove': {
      const i = clampIndex(s, a.index);
      if (i < 0) return s;
      const decals = s.doc.decals.filter((_, k) => k !== i);
      return commit(s, withDecals(s, decals), { selected: decals.length ? Math.min(i, decals.length - 1) : -1 });
    }
    // 차종 바꾸기: 새 차종에 안 맞는 스티커를 뺀 목록으로 (되돌리기 기록에 남음 · editorFlow.keepCompatible)
    case 'keepDecals': return commit(s, withDecals(s, a.decals), { selected: -1 });
    case 'select': return { ...s, selected: clampIndex(s, a.index) };
    case 'undo': {
      if (!s.past.length) return s;
      const prev = sticky(s, s.past[s.past.length - 1]);
      return { ...s, doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future].slice(0, HISTORY_MAX), selected: Math.min(s.selected, prev.decals.length - 1), gesture: null };
    }
    case 'redo': {
      if (!s.future.length) return s;
      const next = sticky(s, s.future[0]);
      return { ...s, doc: next, past: [...s.past, s.doc].slice(-HISTORY_MAX), future: s.future.slice(1), selected: Math.min(s.selected, next.decals.length - 1), gesture: null };
    }
    // 되돌리기 기록에 남기므로 reset 도 undo 할 수 있다
    case 'resetToOpened': return commit(s, clone(s.opened), { selected: -1 });
    case 'resetToDefault': {
      const d = defaultCustomization(s.doc.vehicleAssetId);
      return commit(s, d, { selected: -1 });
    }
    case 'compare': return { ...s, compare: a.on ?? !s.compare };
    // 저장 성공: 서버가 돌려준 data 를 새 기준으로 (기록은 그대로 두어 저장 뒤에도 되돌릴 수 있음)
    case 'saved': return { ...s, doc: clone(a.doc), saved: clone(a.doc), opened: clone(a.doc), error: null };
    case 'clearError': return { ...s, error: null };
    default: throw new Error(`모르는 편집 동작 ${a.type}`);
  }
}

// ---------- 저장 안 한 사본 (이 탭에서만 · 편의 기능) ----------
//  서버 JSON 이 정본이다. 새로고침 뒤 "저장 안 한 편집이 있어요" 를 보여 줄 때만 쓴다.
//  저장소를 못 쓰는 환경(비공개 창 등)이면 조용히 메모리로만 남긴다 — 편집 자체는 멈추지 않음
const memory = new Map();
const storage = () => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch { return null; } };
const draftKey = (owner, id) => `vc-draft:${owner ?? 'guest'}:${id}`;

export const drafts = {
  save(owner, id, value) {
    const key = draftKey(owner, id), text = JSON.stringify(value);
    memory.set(key, text);
    try { storage()?.setItem(key, text); } catch { /* 용량·비공개 창: 메모리 사본으로 충분 */ }
  },
  load(owner, id) {
    const key = draftKey(owner, id);
    let text = memory.get(key) ?? null;
    try { text = storage()?.getItem(key) ?? text; } catch { /* 위와 같음 */ }
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
  },
  clear(owner, id) {
    const key = draftKey(owner, id);
    memory.delete(key);
    try { storage()?.removeItem(key); } catch { /* 위와 같음 */ }
  },
};
