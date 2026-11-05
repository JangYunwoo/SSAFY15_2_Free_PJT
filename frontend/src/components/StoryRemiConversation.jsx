import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { storyApi } from '../api/storyApi.js';
import { mainStory } from '../game/mainStory.js';
import { storyProfile, REMI_HOBBIES, REMI_RESTS } from '../game/storyReunion.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

export default function StoryRemiConversation({ engine }) {
  const open = useUi((s) => s.remiConversation);
  useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  useEffect(() => { if (open && mainStory.owner !== open.owner) engine?.closeRemiConversation?.(); }, [open, engine, mainStory.owner]);
  if (!open || mainStory.owner !== open.owner) return null;
  return <RemiDialog key={open.owner} owner={open.owner} onClose={() => engine?.closeRemiConversation?.()} />;
}

export function RemiDialog({ owner, onClose }) {
  const { t } = useI18n();
  const answer = (choices, value) => t(choices.find(([v]) => v === value)?.[1] || 'remiTalkNone');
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
    } catch (e) { setError(localizedErrorMessage(e, t, 'remiTalkSaveFailed')); }
    finally { setBusy(false); }
  };
  return <div className="main-story-celebration story-reunion" role="dialog" aria-modal="true" aria-labelledby="remi-title">
    <div className="main-story-celebration-card main-story-phone story-reunion-card">
      <header className="main-story-phone-head"><span className="main-story-phone-avatar">🎤</span><span><strong id="remi-title">{t('remiTalkName')}</strong><small>{t('remiTalkPlace')}</small></span></header>
      <ul className="main-story-phone-chat" aria-live="polite">
        <li>{t('remiTalkHello')}</li>
        {hobby && <><li className="story-reunion-me">{answer(REMI_HOBBIES, hobby)}</li><li>{t('remiTalkAskRest')}</li></>}
        {rest && <><li className="story-reunion-me">{answer(REMI_RESTS, rest)}</li><li>{t('remiTalkThanks')}</li></>}
      </ul>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <div className="story-reunion-choices">
        {stage === 'hobby' && REMI_HOBBIES.map(([v, key]) => <button type="button" className="btn" key={v} onClick={() => { setHobby(v); setStage('rest'); }}>{t(key)}</button>)}
        {stage === 'rest' && REMI_RESTS.map(([v, key]) => <button type="button" className="btn" key={v} onClick={() => { setRest(v); setStage('confirm'); }}>{t(key)}</button>)}
        {stage === 'confirm' && <><button type="button" className="btn" disabled={busy} onClick={() => { setHobby(''); setRest(''); setStage('hobby'); }}>{t('realtorTalkChooseAgain')}</button><button type="button" className="btn green" disabled={busy} onClick={submit}>{busy ? t('realtorTalkSaving') : t('remiTalkFinish')}</button></>}
        <button type="button" className="btn" disabled={busy} onClick={onClose}>{t('remiTalkLater')}</button>
      </div>
    </div>
  </div>;
}
