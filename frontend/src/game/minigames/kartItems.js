import { grantBoost, cancelDrift, PHASE } from './kartPhysics.js';

// ============================================================
//  아이템전 효과 (19단계 · 순수): 아이템은 서버가 주고(상자) 서버 이벤트로만 효과가 남
//  - 내 화면은 이벤트를 받아 내 카트에만 적용: 부스터(가속) · 맞음(감속 + 짧은 회전) · 방패 · 막힘 · 빗나감
//  - 확률 · 대상은 서버가 정함. 여기서 난수를 쓰지 않음
// ============================================================

export const ITEM_LABEL = Object.freeze({ BOOST: '🚀 부스터', SHIELD: '🛡️ 방패', MISSILE: '🎯 미사일' });
export const ITEM_KEY = 'KeyQ';

/** 이벤트 하나를 내 카트에 → HUD 문구 (없으면 null) */
export function applyItemEvent(kart, e, me, names = {}) {
  const mine = e.who === me, aimed = e.target === me, who = names[e.who] ?? '누군가', target = names[e.target] ?? '앞 카트';
  switch (e.type) {
    case 'got': return mine ? `${ITEM_LABEL[e.item] ?? e.item} 획득! (Q 로 사용)` : null;
    case 'boost': if (mine) { grantBoost(kart, e.seconds); return '부스터!'; } return null;
    case 'shield': return mine ? `방패 ${e.seconds}초` : null;
    case 'hit':
      if (aimed) {
        kart.velocity.x *= 0.3; kart.velocity.z *= 0.3; kart.boost.remaining = 0;
        cancelDrift(kart, null, 'item');
        Object.assign(kart.drift, { phase: PHASE.SPIN, spinTime: e.seconds, phaseTime: 0, dir: kart.drift.dir || 1 });
        return `${who}의 미사일에 맞았어요!`;
      }
      return mine ? `${target}을(를) 맞혔어요!` : null;
    case 'blocked': return aimed ? '방패로 막았어요!' : mine ? '방패에 막혔어요' : null;
    case 'miss': return mine ? '앞에 아무도 없어요' : null;
    default: return null;
  }
}
