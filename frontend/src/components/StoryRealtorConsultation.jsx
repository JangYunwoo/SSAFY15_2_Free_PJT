import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';

export const REASONS = Object.freeze([
  ['FRESH_START', '새 출발', '좋네요. 새 출발엔 볕 잘 드는 집이 최고예요.'],
  ['WORK', '일', '그럼 지하철 가까운 데가 낫겠어요. 출퇴근이 반이에요.'],
  ['DREAM', '꿈', '꿈이 있으면 넓더라도 자기 공간은 있어야 해요.'],
  ['FOLLOW_FRIEND', '친구 따라', '호호, 김싸피가 자랑하던 친구가 진짜 당신이었구나.'],
  ['CURIOUS', '그냥 궁금해서', '그런 사람이 서울 제일 오래 살아요. 온 이유가 그래요.'],
  ['NONE', '말 안 할래', '괜찮아요. 집은 이유 없이 사도 돼요.'],
]);

export default function StoryRealtorConsultation({ engine }) {
  const open = useUi((s) => s.realtorConsultation);
  if (!open) return null;
  return <ConsultationDialog onClose={() => engine?.closeRealtorConsultation?.()} />;
}

export function ConsultationDialog({ onClose }) {
  const [choice, setChoice] = useState(null);
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = REASONS.find(([code]) => code === choice);
  const clean = text.trim().replace(/\s+/g, ' ');
  const length = [...clean].length;
  const answered = selected || (!custom && clean);
  const submit = async () => {
    if (busy || (!choice && !clean) || length > 30) return;
    setBusy(true); setError('');
    try {
      const result = await storyApi.consultRealtor(clean ? { reasonText: clean } : { reasonChoice: choice });
      if (result?.mainStory) mainStory.adopt(result.mainStory);
      onClose?.();
    } catch (e) { setError(e?.message || '상담 내용을 저장하지 못했어요.'); }
    finally { setBusy(false); }
  };
  return <div className="main-story-celebration story-reunion" role="dialog" aria-modal="true" aria-labelledby="realtor-title">
    <div className="main-story-celebration-card main-story-phone story-reunion-card">
      <header className="main-story-phone-head"><span className="main-story-phone-avatar">🏠</span><span><strong id="realtor-title">몽실 사장</strong><small>광화문 골목 복덕방 · 집 상담</small></span></header>
      <ul className="main-story-phone-chat" aria-live="polite">
        <li>김싸피가 ‘제 친구 집 좀 봐 주세요’ 하고 세 번이나 왔어요. 그 친구가 당신이구나.</li>
        <li>집 고르기 전에 하나만 물어볼게요. 어쩌다 서울섬까지 왔어요? 그래야 맞는 동네를 권하죠.</li>
        {answered && <li className="story-reunion-me">{selected?.[1] || clean}</li>}
        {answered && <li>{selected?.[2] || '그 마음이면 여기에 자리 잡아도 제가 장담해요.'}</li>}
        {answered && <>
          <li>집 살 때 은행 대출을 조금 끼는 걸 권해요. 딱 세 가지만 기억해요.</li>
          <li>① 집값 일부를 빌린다 ② 하루마다 이자가 조금 붙는다 ③ 기한 안에 조금씩 갚는다.</li>
          <li>처음엔 100냥만 빌려서 갚는 연습부터 해요. 하루 이자 1냥이에요. 구매는 부동산 건물 너구리한테 가요, 말해 둘게요.</li>
        </>}
      </ul>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <div className="story-reunion-choices">
        {!selected && !clean && !custom && <>{REASONS.map(([code, label]) => <button key={code} type="button" className="btn" onClick={() => setChoice(code)}>{label}</button>)}<button type="button" className="btn" onClick={() => setCustom(true)}>✍ 직접 입력</button></>}
        {custom && <form className="story-reunion-input" onSubmit={(e) => { e.preventDefault(); if (clean && length <= 30) setCustom(false); }}><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="서울에 온 이유" maxLength={60} /><small>{length}/30</small><button className="btn green" disabled={!clean || length > 30}>이걸로</button><button type="button" className="btn" onClick={() => { setCustom(false); setText(''); }}>뒤로</button></form>}
        {answered && <><button type="button" className="btn" disabled={busy} onClick={() => { setChoice(null); setText(''); setCustom(false); }}>다시 고르기</button><button type="button" className="btn green" disabled={busy} onClick={submit}>{busy ? '저장하는 중…' : '너구리에게 가 볼게요'}</button></>}
      </div>
    </div>
  </div>;
}
