// 🚨 신고 창 열기 (다른 사람 카드 · 채팅 줄 · 말풍선) — 길게 누르기(0.6초) 또는 오른쪽 클릭
import { ui } from './ui.js';

const HOLD_MS = 600;

export function openReport(id, name) {
  if (!ui.get().account) { ui.set({ report: { id, name, guest: true } }); return; }
  ui.set({ report: { id, name } });
}

/** DOM 요소에 오른쪽 클릭 · 길게 누르기를 단다 (말풍선). target() → { id, name } | null. 떼는 함수를 돌려줌 */
export function bindReport(el, target) {
  let timer = 0;
  const fire = () => { const t = target(); if (t) openReport(t.id, t.name); };
  const onMenu = (e) => { if (!target()) return; e.preventDefault(); fire(); };
  const down = (e) => { if (e.pointerType === 'mouse') return; clearTimeout(timer); timer = setTimeout(fire, HOLD_MS); };
  const up = () => clearTimeout(timer);
  el.addEventListener('contextmenu', onMenu);
  el.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, up);
  return () => { clearTimeout(timer); el.removeEventListener('contextmenu', onMenu); el.removeEventListener('pointerdown', down); };
}

/** React 요소용 같은 손짓 */
export function reportHandlers(id, name) {
  let timer = 0;
  return {
    onContextMenu: (e) => { e.preventDefault(); openReport(id, name); },
    onPointerDown: (e) => { if (e.pointerType === 'mouse') return; clearTimeout(timer); timer = setTimeout(() => openReport(id, name), HOLD_MS); },
    onPointerUp: () => clearTimeout(timer),
    onPointerCancel: () => clearTimeout(timer),
    onPointerLeave: () => clearTimeout(timer),
  };
}
