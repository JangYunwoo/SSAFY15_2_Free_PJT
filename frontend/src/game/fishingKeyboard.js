import { isTextEntry } from './inputFocus.js';

// 낚시 조작은 다른 창의 버튼보다 먼저 받는다. 채팅·텍스트 입력과 OS 단축키는 유지한다.
const SPACE_PHASES = new Set(['ready', 'charge', 'bite', 'caught']);
export function createFishingSpaceInput({ context, press, release }) {
  let owned = false;
  const consume = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  return {
    down(event) {
      if (event.code !== 'Space') return false;
      const state = context();
      if (!state.active || state.blocked) return false;
      if (!owned && (!SPACE_PHASES.has(state.phase) || event.repeat || event.defaultPrevented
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
