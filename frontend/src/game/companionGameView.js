// 발표 시연 2단계 화면: 게임 속 동행 주민 (이름표 카드 + 게임 장면 안의 주민 모습).
// 진행 · 결과 계산은 companionPlay.js, 이 파일은 그리기만 한다. 끄거나 나가면 dispose() 한 번으로 모두 치운다.
import { Avatar } from './character.js';
import { npcSkin } from './minigames/npc.js';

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

/**
 * 게임 장면 안에 동행 주민 모습 (유저 옆 · 조금 뒤에서 따라다님). 게임에 유저 몸(mini.player)이 없거나 1인칭이면 만들지 않는다.
 * 게임 규칙 · 충돌에는 끼어들지 않는 그림이다.
 */
export class CompanionFigure {
  constructor(mini, look) {
    this.mini = mini;
    this.avatar = null;
    if (!mini?.scene || !mini.player || mini.firstPerson) return;
    try {
      this.avatar = new Avatar(look || npcSkin({ human: true }), { height: 1.5 });
      if (this.avatar.handProp) this.avatar.handProp.visible = false;
      this.place(true);
      mini.scene.add(this.avatar.root);
    } catch (e) {
      console.warn('동행 주민 모습을 만들지 못했어요', e);
      this.avatar = null;
    }
  }
  place(snap = false) {
    const a = this.avatar, p = this.mini?.player;
    if (!a || !p) return;
    const yaw = p.rotation.y, side = 1.25, back = 0.6;
    const x = p.position.x + Math.cos(yaw) * side - Math.sin(yaw) * back;
    const z = p.position.z - Math.sin(yaw) * side - Math.cos(yaw) * back;
    const k = snap ? 1 : 0.12;
    a.root.position.x += (x - a.root.position.x) * k;
    a.root.position.z += (z - a.root.position.z) * k;
    a.root.position.y = p.position.y;
    return Math.hypot(x - a.root.position.x, z - a.root.position.z);
  }
  update(dt, t, cheering = false) {
    const a = this.avatar;
    if (!a) return;
    if (a.root.parent !== this.mini.scene) this.mini.scene.add(a.root); // 다시 하기로 장면이 정리돼도 다시 붙임
    const far = this.place();
    const p = this.mini.player;
    a.animate(dt, t, { moving: far > 0.08, run: far > 0.6, yaw: p.rotation.y });
    if (cheering) a.root.position.y += Math.abs(Math.sin(t * 6)) * 0.12;
  }
  dispose() { this.avatar?.root.parent?.remove(this.avatar.root); this.avatar?.dispose(); this.avatar = null; }
}
