import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';

// 🎉 퀘스트 완료 카드 (ui.questDone · ui.questCompleted 가 띄우고 QUEST_DONE_MS 뒤 저절로 닫힘)
//  - 화면 가운데 위쪽에 '퀘스트 완료!' 카드 + 반짝이 · 클릭은 막지 않음 (pointer-events: none)
//  - 받은 냥만큼 동전 몇 개가 카드에서 HUD 냥 칸(#bell)으로 날아가고, 닿을 즈음 냥 칸이 통통 튐
const COIN_N = 7;
const FLY_DELAY_MS = 650, FLY_MS = 900;
const BULB_N = 22; // 잭팟 카드 테두리 전구 수

export default function QuestComplete() {
  const done = useUi((s) => s.questDone);
  if (!done) return null;
  return <Card key={done.id} done={done} />;
}

export function Card({ done }) {
  const { language, t } = useI18n();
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
  const jackpot = done.theme === 'jackpot'; // 🎰 숨은 미션: 보라 · 금빛 잭팟 카드 (전구 테두리 · 777 · 더 큰 반짝이)
  const burstN = jackpot ? 18 : 10;
  return <>
    <div className="quest-complete" role="status" aria-live="polite">
      <div className={`quest-complete-card${jackpot ? ' jackpot' : ''}`} ref={card}>
        {jackpot && <span className="quest-jackpot-bulbs" aria-hidden="true">{Array.from({ length: BULB_N }, (_, i) => <i key={i} style={{ '--i': i }} />)}</span>}
        <span className="quest-complete-burst" aria-hidden="true">{Array.from({ length: burstN }, (_, i) => <i key={i} style={{ '--a': `${i * (360 / burstN)}deg` }} />)}</span>
        <span className="quest-complete-icon" aria-hidden="true">{done.icon}</span>
        {jackpot && <span className="quest-jackpot-reels" aria-hidden="true"><b>7</b><b>7</b><b>7</b></span>}
        <small className="quest-complete-kicker">{done.kicker || 'QUEST CLEAR'}</small>
        <h2>{englishContent(done.heading, { language, fallback: t('questCompleteHeading') }) || t('questCompleteHeading')}</h2>
        <p className="quest-complete-title">{englishContent(done.title, { language, code: done.code, fallback: t('questCompleteTitle') })}</p>
        {done.coins > 0 && <p className="quest-complete-reward"><span className="coin" />+{done.coins.toLocaleString()}{language === 'en' ? ' ' : ''}{t('currencyNyang')}</p>}
        {!(done.coins > 0) && done.note && <p className="quest-complete-note">{done.note}</p>}
        {done.next && <p className="quest-complete-next">{t('questCompleteNext')} · {englishContent(done.next, { language, fallback: t('questCompleteNextObjective') })}</p>}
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
