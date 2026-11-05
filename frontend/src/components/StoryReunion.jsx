import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useUi } from '../game/ui.js';
import { mainStory } from '../game/mainStory.js';
import {
  MEMORY_CHOICES, MEMORY_NONE, NICK_MAX, MEMORY_MAX,
  reunionLine, openingLines, nickReaction, memoryReaction, memoryLabel, charCount, tidy, storyProfile, needsLegacyReunion,
} from '../game/storyReunion.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

// 김싸피 재회 대화 창 (main-story-v2-script.md 1-2 · 고정 대사, LLM 미사용)
//  - story: 1장 REUNION_TALK 단계 (김싸피에게 말을 걸면 engine 이 엶) · 끝내면 광화문 산책으로
//  - legacy: 1장 시작을 지난 옛 계정에 한 번만 (건너뛰기 · 닫기도 끝낸 것으로 저장, 단계는 그대로)
export default function StoryReunion({ engine }) {
  const reunion = useUi((s) => s.reunion);
  const playerName = useUi((s) => s.player?.nickname || '');
  const covered = useUi((s) => !!s.dialog || !!s.phone || !!s.shop || !!s.garage || !!s.mapBig || !!s.tutorial || !!s.realtorConsultation || !!s.remiConversation || s.mode !== 'world');
  const snapshot = useSyncExternalStore((fn) => mainStory.subscribe(fn), mainStory.get);
  const profile = useSyncExternalStore((fn) => storyProfile.subscribe(fn), storyProfile.get, storyProfile.get);
  const offered = useRef(null); // 이번 접속에서 옛 계정 모달을 띄운 회원
  const owner = mainStory.owner;
  useEffect(() => {
    if (owner && snapshot?.enrolled) void storyProfile.load(owner).catch(() => {});
  }, [owner, snapshot?.enrolled]);
  useEffect(() => {
    if (reunion || covered || snapshot?.celebration || !owner || offered.current === owner) return;
    if (!needsLegacyReunion(snapshot, profile)) return;
    offered.current = owner;
    engine?.openReunion?.('legacy');
  }, [engine, reunion, covered, snapshot, profile, owner]);
  if (!reunion) return null;
  return <ReunionDialog key={reunion.mode} mode={reunion.mode} name={reunion.name || playerName}
    onSubmit={(choice) => storyProfile.reunion(choice)} onClose={() => engine?.closeReunion?.()} />;
}

/** 대화 창 (화면만 · 저장은 onSubmit) */
export function ReunionDialog({ mode = 'story', name = '', onSubmit, onClose }) {
  const { t } = useI18n();
  const [stage, setStage] = useState('nick'); // nick · nickInput · memory · memoryInput · closing · skipped · saved
  const [nick, setNick] = useState(null); // null = 이름 그대로
  const [memory, setMemory] = useState(null); // { code } | { text }
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const names = { name, nick: nick || name };
  const legacy = mode === 'legacy';

  const log = openingLines(names, t).map((line) => ['k', line]);
  if (stage !== 'nick' && stage !== 'nickInput' && stage !== 'skipped') {
    log.push(['me', nick || reunionLine('nameChoice', names, t)]);
    log.push(['k', nickReaction(nick, names, t)]);
    log.push(['k', reunionLine('memoryQuestion', names, t)]);
  }
  if (memory && (stage === 'closing' || stage === 'saved')) {
    log.push(['me', memory.text || memoryLabel(memory.code, t)]);
    log.push(['k', memoryReaction(memory, t)]);
    log.push(['k', reunionLine(legacy ? 'legacyClosing' : 'closing', names, t)]);
  }
  if (stage === 'skipped') log.push(['k', reunionLine('skip', names, t)]);

  const save = async (choice, next) => {
    if (busy) return;
    setBusy(true); setError('');
    try { await onSubmit?.(choice); setStage(next); if (next === 'saved') onClose?.(); }
    catch (e) {
      setError(localizedErrorMessage(e, t, 'reunionSaveFailed'));
      const field = e?.details?.field;
      if (field === 'nickname') { setStage('nickInput'); setDraft(nick || ''); }
      else if (field === 'memory' || field === 'memoryChoice') { setStage('memoryInput'); setDraft(memory?.text || ''); }
    } finally { setBusy(false); }
  };
  const skip = () => { setStage('skipped'); void save({ skip: true }, 'skipped'); };
  const submitDraft = (event) => {
    event.preventDefault();
    const text = tidy(draft);
    if (!text) return;
    setError('');
    if (stage === 'nickInput') { setNick(text); setDraft(''); setStage('memory'); }
    else { setMemory({ text }); setDraft(''); setStage('closing'); }
  };
  const inputMax = stage === 'nickInput' ? NICK_MAX : MEMORY_MAX;
  const tooLong = charCount(tidy(draft)) > inputMax;

  return <div className="main-story-celebration story-reunion" role="dialog" aria-modal="true" aria-labelledby="story-reunion-title">
    <div className="main-story-celebration-card main-story-phone story-reunion-card">
      <header className="main-story-phone-head">
        <span className="main-story-phone-avatar" aria-hidden="true">👋</span>
        <span><strong id="story-reunion-title">{t('reunionName')}</strong><small>{t(legacy ? 'reunionLegacyPlace' : 'reunionPlace')}</small></span>
        {legacy && stage !== 'skipped' && <button type="button" className="story-reunion-x" aria-label={t('reunionCloseForever')} disabled={busy} onClick={skip}>✕</button>}
      </header>
      <ul className="main-story-phone-chat" aria-label={t('reunionChatAria')} aria-live="polite">
        {log.map(([who, text], i) => <li key={i} className={who === 'me' ? 'story-reunion-me' : undefined}>{text}</li>)}
      </ul>
      {error && <p className="main-story-celebration-error" role="alert">{error}</p>}
      <div className="story-reunion-choices" role="group" aria-label={t('reunionChoicesAria')}>
        {stage === 'nick' && <>
          <button type="button" className="btn" onClick={() => { setNick(null); setStage('memory'); }}>{reunionLine('nameChoice', names, t)}</button>
          <button type="button" className="btn" onClick={() => { setDraft(''); setStage('nickInput'); }}>✍ {reunionLine('nickChoice', names, t)}</button>
        </>}
        {stage === 'memory' && <>
          {MEMORY_CHOICES.map(([code]) => <button type="button" key={code} className="btn" onClick={() => { setMemory({ code }); setStage('closing'); }}>{memoryLabel(code, t)}</button>)}
          <button type="button" className="btn" onClick={() => { setDraft(''); setStage('memoryInput'); }}>✍ {reunionLine('memoryTextChoice', names, t)}</button>
          <button type="button" className="btn" onClick={() => { setMemory({ code: MEMORY_NONE[0] }); setStage('closing'); }}>{memoryLabel(MEMORY_NONE[0], t)}</button>
        </>}
        {(stage === 'nickInput' || stage === 'memoryInput') && <form className="story-reunion-input" onSubmit={submitDraft}>
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={inputMax * 2}
            aria-label={stage === 'nickInput' ? t('reunionNickInputAria', { max: NICK_MAX }) : t('reunionMemoryInputAria', { max: MEMORY_MAX })}
            placeholder={t(stage === 'nickInput' ? 'reunionNickPlaceholder' : 'reunionMemoryPlaceholder')} />
          <small aria-live="polite">{charCount(tidy(draft))}/{inputMax}</small>
          <button type="submit" className="btn green" disabled={!tidy(draft) || tooLong}>{t('realtorTalkUseThis')}</button>
          <button type="button" className="btn" onClick={() => setStage(stage === 'nickInput' ? 'nick' : 'memory')}>{t('realtorTalkBack')}</button>
        </form>}
        {stage === 'closing' && <button type="button" className="btn green" disabled={busy} onClick={() => void save({ nick, memory }, 'saved')}>
          {busy ? t('realtorTalkSaving') : t(legacy ? 'reunionThanksBye' : 'reunionLetsGo')}
        </button>}
        {stage === 'skipped' && <button type="button" className="btn green" disabled={busy || !!error} onClick={() => onClose?.()}>{busy ? t('realtorTalkSaving') : t('reunionYesGo')}</button>}
        {stage === 'skipped' && error && <button type="button" className="btn" disabled={busy} onClick={skip}>{t('reunionSaveAgain')}</button>}
      </div>
      {!['closing', 'skipped', 'saved'].includes(stage) && <button type="button" className="story-reunion-skip" disabled={busy} onClick={skip}>{reunionLine('skipLabel', names, t)}</button>}
    </div>
  </div>;
}
