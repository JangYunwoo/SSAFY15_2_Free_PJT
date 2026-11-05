import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

/** 서울에 온 이유 [서버 코드, 선택지 번역 키, 몽실 고정 리액션 번역 키] — 서버에는 코드만 보낸다 */
export const REASONS = Object.freeze([
  ['FRESH_START', 'realtorTalkFreshStart', 'realtorTalkFreshStartReply'],
  ['WORK', 'realtorTalkWork', 'realtorTalkWorkReply'],
  ['DREAM', 'realtorTalkDream', 'realtorTalkDreamReply'],
  ['FOLLOW_FRIEND', 'realtorTalkFriend', 'realtorTalkFriendReply'],
  ['CURIOUS', 'realtorTalkCurious', 'realtorTalkCuriousReply'],
  ['NONE', 'realtorTalkNone', 'realtorTalkNoneReply'],
]);

export default function StoryRealtorConsultation({ engine }) {
  const open = useUi((s) => s.realtorConsultation);
  if (!open) return null;
  return <ConsultationDialog onClose={() => engine?.closeRealtorConsultation?.()} />;
}

export function ConsultationDialog({ onClose }) {
  const { t } = useI18n();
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
    } catch (e) { setError(localizedErrorMessage(e, t, 'realtorTalkSaveFailed')); }
    finally { setBusy(false); }
  };
  return <div className="main-story-celebration story-reunion" role="dialog" aria-modal="true" aria-labelledby="realtor-title">
    <div className="main-story-celebration-card main-story-phone story-reunion-card">
      <header className="main-story-phone-head"><span className="main-story-phone-avatar">🏠</span><span><strong id="realtor-title">{t('realtorTalkName')}</strong><small>{t('realtorTalkPlace')}</small></span></header>
      <ul className="main-story-phone-chat" aria-live="polite">
        <li>{t('realtorTalkLine1')}</li>
        <li>{t('realtorTalkLine2')}</li>
        {answered && <li className="story-reunion-me">{selected ? t(selected[1]) : clean}</li>}
        {answered && <li>{t(selected ? selected[2] : 'realtorTalkCustomReply')}</li>}
        {answered && <>
          <li>{t('realtorTalkLoan1')}</li>
          <li>{t('realtorTalkLoan2')}</li>
          <li>{t('realtorTalkLoan3')}</li>
        </>}
      </ul>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <div className="story-reunion-choices">
        {!selected && !clean && !custom && <>{REASONS.map(([code, label]) => <button key={code} type="button" className="btn" onClick={() => setChoice(code)}>{t(label)}</button>)}<button type="button" className="btn" onClick={() => setCustom(true)}>✍ {t('realtorTalkCustom')}</button></>}
        {custom && <form className="story-reunion-input" onSubmit={(e) => { e.preventDefault(); if (clean && length <= 30) setCustom(false); }}><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('realtorTalkPlaceholder')} maxLength={60} /><small>{length}/30</small><button className="btn green" disabled={!clean || length > 30}>{t('realtorTalkUseThis')}</button><button type="button" className="btn" onClick={() => { setCustom(false); setText(''); }}>{t('realtorTalkBack')}</button></form>}
        {answered && <><button type="button" className="btn" disabled={busy} onClick={() => { setChoice(null); setText(''); setCustom(false); }}>{t('realtorTalkChooseAgain')}</button><button type="button" className="btn green" disabled={busy} onClick={submit}>{busy ? t('realtorTalkSaving') : t('realtorTalkGoRaccoon')}</button></>}
      </div>
    </div>
  </div>;
}
