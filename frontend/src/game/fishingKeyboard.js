import { isTextEntry } from './inputFocus.js';

// 게임 화면은 모든 낚시 Space를 받고, 다른 창에서는 입질 연타만 먼저 받는다. 텍스트 입력은 유지한다.
export function createFishingSpaceInput({ context, press, release }) {
  let owned = false;
  const consume = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  return {
    down(event) {
      if (event.code !== 'Space') return false;
      const state = context();
      if (!state.active || state.blocked) return false;
      const direct = state.direct !== false && event.target?.id === 'view';
      if (!owned && ((!direct && state.phase !== 'bite') || event.repeat || event.defaultPrevented
          || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || isTextEntry(event.target))) return false;
      consume(event);
      if (!owned) { owned = true; press(); }
      return true;
    },
    up(event) {
      if (event.code !== 'Space' || !owned) return false;
      owned = false;
      consume(event);
      // 마지막 연타로 claim 단계가 되거나 누르는 동안 포커스가 바뀌어도 held를 푼다.
      if (context().active) release();
      return true;
    },
    reset() { owned = false; },
  };
}
