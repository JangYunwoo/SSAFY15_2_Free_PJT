import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';

// 🎉 퀘스트 완료 카드 (ui.questDone · ui.questCompleted 가 띄우고 QUEST_DONE_MS 뒤 저절로 닫힘)
//  - 화면 가운데 위쪽에 '퀘스트 완료!' 카드 + 반짝이 · 클릭은 막지 않음 (pointer-events: none)
//  - 받은 냥만큼 동전 몇 개가 카드에서 HUD 냥 칸(#bell)으로 날아가고, 닿을 즈음 냥 칸이 통통 튐
const COIN_N = 7;
const FLY_DELAY_MS = 650, FLY_MS = 900;

export default function QuestComplete() {
  const done = useUi((s) => s.questDone);
  if (!done) return null;
  return <Card key={done.id} done={done} />;
}

export function Card({ done }) {
  const card = useRef(null);
  const [fly, setFly] = useState(null); // { x, y, tx, ty } 카드 가운데 → 냥 칸
  useLayoutEffect(() => {
    const bell = document.getElementById('bell')?.getBoundingClientRect();
    const box = card.current?.getBoundingClientRect();
    if (!bell || !box || !done.coins || !bell.width) return;
    const x = box.left + box.width / 2, y = box.top + box.height * 0.72;
    setFly({ x, y, tx: bell.left + 22 - x, ty: bell.top + bell.height / 2 - y });
  }, [done]);
  useEffect(() => {
    if (!fly) return;
    const bell = document.getElementById('bell');
    const on = setTimeout(() => bell?.classList.add('coin-bump'), FLY_DELAY_MS + FLY_MS - 120);
    const off = setTimeout(() => bell?.classList.remove('coin-bump'), FLY_DELAY_MS + FLY_MS + 520);
    return () => { clearTimeout(on); clearTimeout(off); bell?.classList.remove('coin-bump'); };
  }, [fly]);
  return <>
    <div className="quest-complete" role="status" aria-live="polite">
      <div className="quest-complete-card" ref={card}>
        <span className="quest-complete-burst" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ '--a': `${i * 36}deg` }} />)}</span>
        <span className="quest-complete-icon" aria-hidden="true">{done.icon}</span>
        <small className="quest-complete-kicker">{done.kicker || 'QUEST CLEAR'}</small>
        <h2>{done.heading || '퀘스트 완료!'}</h2>
        <p className="quest-complete-title">{done.title}</p>
        {done.coins > 0 && <p className="quest-complete-reward"><span className="coin" />+{done.coins.toLocaleString()}냥</p>}
        {!(done.coins > 0) && done.note && <p className="quest-complete-note">{done.note}</p>}
        {done.next && <p className="quest-complete-next">다음 · {done.next}</p>}
      </div>
    </div>
    {fly && <div className="quest-coin-fly" aria-hidden="true" style={{ left: fly.x, top: fly.y }}>
      {Array.from({ length: COIN_N }, (_, i) => <span key={i} className="coin" style={{
        '--tx': `${fly.tx}px`, '--ty': `${fly.ty}px`, '--sx': `${(i - (COIN_N - 1) / 2) * 16}px`, '--sy': `${-18 - (i % 3) * 10}px`,
        animationDelay: `${FLY_DELAY_MS + i * 55}ms`, animationDuration: `${FLY_MS}ms`,
      }} />)}
    </div>}
  </>;
}
