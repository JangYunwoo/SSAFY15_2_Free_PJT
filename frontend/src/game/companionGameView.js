// 발표 시연 2단계 화면: 게임 속 동행 주민의 진행 카드.

const CARD_ID = 'companionPlayCard';

/** 화면 왼쪽 아래 카드: "🤝 몽실 · 같이 하는 중 · 512점". 카드 하나만 쓴다 (다시 열면 같은 자리를 다시 씀). */
export function companionCard(doc = globalThis.document) {
  if (!doc?.body) return { show() {}, flash() {}, hide() {} };
  let el = doc.getElementById(CARD_ID);
  if (!el) {
    el = doc.createElement('div');
    el.id = CARD_ID;
    el.setAttribute('aria-live', 'polite');
    Object.assign(el.style, {
      position: 'fixed', left: '16px', bottom: '96px', zIndex: '60', maxWidth: 'min(320px, calc(100vw - 32px))',
      padding: '10px 14px', borderRadius: '14px', background: 'rgba(255,255,255,0.94)', color: '#3b2a1a',
      boxShadow: '0 4px 14px rgba(0,0,0,0.18)', font: '600 14px/1.4 system-ui, sans-serif', pointerEvents: 'none', display: 'none',
    });
    el.innerHTML = '<div data-k="title"></div><div data-k="line" style="font-weight:500;opacity:.85"></div><div data-k="flash" style="font-weight:500;color:#c0392b;min-height:0"></div>';
    doc.body.appendChild(el);
  }
  const part = (k) => el.querySelector(`[data-k="${k}"]`);
  let flashTimer = null;
  return {
    show({ title, line }) {
      part('title').textContent = title ?? '';
      part('line').textContent = line ?? '';
      el.style.display = '';
    },
    flash(text, ms = 1400) {
      part('flash').textContent = text;
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => { part('flash').textContent = ''; }, ms);
    },
    hide() { clearTimeout(flashTimer); el.style.display = 'none'; part('flash').textContent = ''; },
  };
}
