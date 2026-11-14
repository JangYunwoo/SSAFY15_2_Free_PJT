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


/** 휴대폰 버튼에 포커스가 남아 있어도 낚시 방향 조작을 받되 글 입력은 보호한다. */
export function createFishingTurnInput({ context, keys }) {
  const held = new Set();
  const release = code => { held.delete(code); keys.delete(code); };
  return {
    down(event) {
      if (!['KeyA', 'KeyD'].includes(event.code)) return false;
      const state = context();
      if (!state.active || state.blocked || event.defaultPrevented || event.isComposing
          || event.ctrlKey || event.altKey || event.metaKey || isTextEntry(event.target)) {
        if (held.has(event.code)) release(event.code);
        return false;
      }
      event.preventDefault(); event.stopImmediatePropagation();
      held.add(event.code); keys.add(event.code);
      return true;
    },
    up(event) {
      if (!held.has(event.code)) return false;
      release(event.code); event.preventDefault(); event.stopImmediatePropagation();
      return true;
    },
    reset() { for (const code of held) keys.delete(code); held.clear(); },
  };
}
