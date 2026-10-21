// ============================================================
//  그린 탈것 꾸미기 편집기 상태 (React 없이 도는 순수 reducer · 차 꾸미기 editorState.js 와 같은 모양)
//  - 문서(look) 변경은 commit 하나로: 기록 → 미래 지움. 같은 문서면 기록하지 않음
//  - 슬라이더·끌기처럼 잇달아 바뀌는 편집은 gestureStart … live … gestureEnd 를 되돌리기 한 번으로 묶는다
//  - 초기화 = 생성 직후 모습(initial)으로. 초기화도 되돌릴 수 있다
// ============================================================
import { HISTORY_MAX } from '../editorState.js';
import { canonicalLook, MAX_STICKERS, newSticker } from './look.js';

export { HISTORY_MAX };
const same = (a, b) => JSON.stringify(canonicalLook(a)) === JSON.stringify(canonicalLook(b));

/** initial = "처음 모양으로" 가 돌아갈 모습 (생성 직후). 다시 꾸미기로 들어오면 look 은 지금 모습 */
export function initLookEditor(look, initial = look) {
  return { look: structuredClone(look), initial: structuredClone(initial), past: [], future: [], selected: -1, gesture: null, error: null };
}

export const canUndo = (s) => s.past.length > 0;
export const canRedo = (s) => s.future.length > 0;
export const isChanged = (s) => !same(s.look, s.initial);

function commit(s, next, extra = {}) {
  if (same(next, s.look)) return { ...s, ...extra, error: null };
  const past = s.gesture ? s.past : [...s.past, s.look].slice(-HISTORY_MAX);
  return { ...s, look: next, past, future: s.gesture ? s.future : [], error: null, ...extra };
}
const clampSel = (s, i) => (Number.isInteger(i) && i >= 0 && i < s.look.stickers.length ? i : -1);

export function lookReducer(s, a) {
  const L = s.look;
  switch (a.type) {
    case 'regionColor': return commit(s, { ...L, regions: { ...L.regions, [String(a.region)]: a.color } });
    case 'edgeColor': return commit(s, { ...L, edge: a.color });
    // 팔레트 한 벌: 넓은 영역부터 차례로 색을 입힌다 (색이 모자라면 돌려 씀) · 두께 면은 첫 색을 따라감
    case 'palette': {
      const ids = Object.keys(L.regions).sort((x, y) => x - y);
      return commit(s, { ...L, regions: Object.fromEntries(ids.map((id, i) => [id, a.colors[i % a.colors.length]])), edge: null });
    }
    case 'pattern': return commit(s, { ...L, pattern: a.pattern });
    case 'finish': return commit(s, { ...L, finish: a.finish });
    case 'addSticker': {
      if (L.stickers.length >= MAX_STICKERS) return { ...s, error: 'MAX_STICKERS' };
      const st = { ...newSticker(a.stockId), ...(a.at ?? {}) };
      return commit(s, { ...L, stickers: [...L.stickers, st] }, { selected: L.stickers.length });
    }
    case 'updateSticker': {
      const i = clampSel(s, a.index);
      if (i < 0) return s;
      const stickers = L.stickers.slice();
      stickers[i] = { ...stickers[i], ...a.patch };
      return commit(s, { ...L, stickers }, { selected: i });
    }
    case 'removeSticker': {
      const i = clampSel(s, a.index);
      if (i < 0) return s;
      return commit(s, { ...L, stickers: L.stickers.filter((_, j) => j !== i) }, { selected: -1 });
    }
    case 'select': return { ...s, selected: clampSel(s, a.index) };
    case 'gestureStart': return s.gesture ? s : { ...s, gesture: { before: L } };
    case 'gestureEnd': {
      if (!s.gesture) return s;
      const changed = !same(s.gesture.before, L);
      return { ...s, gesture: null, past: changed ? [...s.past, s.gesture.before].slice(-HISTORY_MAX) : s.past, future: changed ? [] : s.future };
    }
    case 'undo': {
      if (!s.past.length) return s;
      return { ...s, look: s.past[s.past.length - 1], past: s.past.slice(0, -1), future: [L, ...s.future], selected: -1, gesture: null };
    }
    case 'redo': {
      if (!s.future.length) return s;
      return { ...s, look: s.future[0], past: [...s.past, L].slice(-HISTORY_MAX), future: s.future.slice(1), selected: -1, gesture: null };
    }
    case 'reset': return commit(s, structuredClone(s.initial), { selected: -1 });
    default: return s;
  }
}
