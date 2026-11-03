import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';
import { storyProfile } from '../game/storyReunion.js';

export default function StoryRemiConversation({ engine }) {
  const open = useUi((s) => s.remiConversation);
  useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  useEffect(() => { if (open && mainStory.owner !== open.owner) engine?.closeRemiConversation?.(); }, [open, engine, mainStory.owner]);
  if (!open || mainStory.owner !== open.owner) return null;
  return <RemiDialog key={open.owner} owner={open.owner} onClose={() => engine?.closeRemiConversation?.()} />;
}

export function RemiDialog({ owner, onClose }) {
  const [hobby, setHobby] = useState('');
  const [rest, setRest] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stage, setStage] = useState('hobby');
  const submit = async () => {
    if (busy || !hobby || !rest) return;
    setBusy(true); setError('');
    try {
      await storyProfile.load(owner);
      if (mainStory.owner !== owner) return;
      const result = await storyApi.remiConversation({ hobby, rest });
      if (mainStory.owner !== owner) return;
      storyProfile.adopt(result.profile, owner);
      if (result.mainStory) mainStory.adopt(result.mainStory);
      onClose?.();
    } catch (e) { setError(e?.message || '대화를 저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  };
  return <div className="main-story-celebration story-reunion" role="dialog" aria-modal="true" aria-labelledby="remi-title">
    <div className="main-story-celebration-card main-story-phone story-reunion-card">
      <header className="main-story-phone-head"><span className="main-story-phone-avatar">🎤</span><span><strong id="remi-title">레미</strong><small>홍대 코인노래방</small></span></header>
      <ul className="main-story-phone-chat" aria-live="polite">
        <li>반가워! 평소에 어떤 취미를 좋아해?</li>
        {hobby && <><li className="story-reunion-me">{hobby}</li><li>오, 그렇구나! 쉬는 날에는 주로 뭘 해?</li></>}
        {rest && <><li className="story-reunion-me">{rest}</li><li>이야기해 줘서 고마워! 이제 마음에 드는 장소에도 가 봐.</li></>}
      </ul>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <div className="story-reunion-choices">
        {stage === 'hobby' && ['노래하기', '게임하기', '산책하기', '말 안 할래'].map((v) => <button type="button" className="btn" key={v} onClick={() => { setHobby(v); setStage('rest'); }}>{v}</button>)}
        {stage === 'rest' && ['음악 듣기', '낮잠 자기', '친구 만나기', '말 안 할래'].map((v) => <button type="button" className="btn" key={v} onClick={() => { setRest(v); setStage('confirm'); }}>{v}</button>)}
        {stage === 'confirm' && <><button type="button" className="btn" disabled={busy} onClick={() => { setHobby(''); setRest(''); setStage('hobby'); }}>다시 고르기</button><button type="button" className="btn green" disabled={busy} onClick={submit}>{busy ? '저장하는 중…' : '대화 마치기'}</button></>}
        <button type="button" className="btn" disabled={busy} onClick={onClose}>나중에</button>
      </div>
    </div>
  </div>;
}
