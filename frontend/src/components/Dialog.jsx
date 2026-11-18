import { useEffect, useRef, useState } from 'react';
import { MODE_DOT } from '../game/npcButtons.js';
import { PLAY_CHOICES, choiceKey } from '../game/npcResidents.js';
import { useI18n } from '../i18n.js';
import { englishContent, localizeNpcName } from '../i18n/content.js';

// 원래 동글서울 말풍선 + 이름표, 미니게임 주인은 마지막에 김싸피 대답 목록과 같은 판으로 [나도 해볼래! · 다음에 할래] (퀘스트 · 가게는 choices 로 문구를 바꿈)
// LLM NPC(talk)는 마지막 줄에서 입력칸이 열려 아무 말이나 걸 수 있음 (Enter 보내기 · Esc 닫기)
// 🎤 를 누르면 말로 걸기 (다시 누르면 보냄) · 🔊 는 NPC 목소리 켜고 끄기
// LLM NPC 행동은 버튼뿐 (말로는 안 움직임): 대답 위에 뜨는 제안 버튼 + 입력칸 위 늘 있는 버튼 줄 (▸ 는 목록을 펼침)
// 늘 있는 버튼은 자리가 그대로: 지금 안 되면 회색 + 줄 아래 이유 한 줄 · 이름 옆 작은 점은 수다(대화 모드) · 바쁨(쉬는 모드) (설계 npc-life-companion 14-2 9단계)
// 11단계: [🙋 부탁 있어?] 단추 · 받은 부탁 한 줄 · 주민 대답 [🚩 신고] · 이름표 오른쪽 MBTI 칩 (설계 ai-npc-world D2 — AI 고지 · 편집 버튼은 없앰)
// 1025 #8: 주민이 부탁 · 같이 가기를 제안하면 [수락하기 | 같이 가기] [다음에 하기] 두 버튼 (누르면 대화를 맺음) · 그동안 입력칸은 흐리게
// 게임 입구: 내 기록 · 숙련 레벨(브론즈~다이아) · 경험치 · 다음 숙련 칭호까지 (회원, progress)
// 14-3: 별명이면 이름표에 작은 (원래 이름) — 플레이어 "편집" 칩은 없앰 (설계 ai-npc-world D3)
// 김싸피 대답 (메인 스토리 안내를 대사로 말한 뒤): 말풍선 오른쪽 위에 뜬 판 하나에 목록으로 (동물의숲 고르기처럼)
export default function Dialog({ engine, dialog }) {
  const { language, t } = useI18n();
  const localized = (value, fallback, code) => englishContent(value, { language, code, fallback });
  const answers = dialog.onboarding && !dialog.onboarding.speech && dialog.onboarding.buttons?.length ? dialog.onboarding.buttons : null;
  return (
    <div id="dialog">
      <span id="dialogName" style={{ background: dialog.tag }}>{localizeNpcName(dialog.name, language)}
        {dialog.sub && <small className="npc-orig"> ({dialog.sub})</small>}
        {dialog.npcMode && MODE_DOT[dialog.npcMode] && (
          <i className={`mode-dot ${dialog.npcMode}`} title={t(`dialogMode${dialog.npcMode === 'talk' ? 'Talk' : 'Rest'}Title`)}>{t(`dialogMode${dialog.npcMode === 'talk' ? 'Talk' : 'Rest'}`)}</i>
        )}
        {dialog.mbti && <i className="mbti-tag" title={t('dialogPersonality', { mbti: dialog.mbti })}>{dialog.mbti}</i>}
        {dialog.bonus && <i className="cam-bonus-tag" title={t('dialogCameraBonus')}>{dialog.bonus}</i>}
      </span>
      <button type="button" id="dialogText" onClick={() => engine.interact()}>
        {localized(dialog.text, t('dialogResidentResponse'))}
        {dialog.advanceHint && <small className="dialog-advance-hint">{localized(dialog.advanceHint, t('dialogContinue'))}</small>}
      </button>
      {answers && <AnswerMenu key={answers.map((b) => b.action).join('|')} engine={engine} answers={answers} />}
      {dialog.progress && (
        <div className="game-progress" aria-label={t('dialogGameProgress')}>
          <b>{dialog.progress.head}</b>
          <span>{dialog.progress.xp}</span>
          <span className="game-progress-next">{dialog.progress.next}</span>
          {dialog.progress.season && <span className="game-progress-season">{dialog.progress.season}</span>}
        </div>
      )}
      {dialog.ask && <ChoiceMenu engine={engine} dialog={dialog} />}
      {dialog.npc?.suggest.length > 0 && (
        <div id="dialogChoice" className="trip-choice">
          {dialog.npc.suggest.map((b) => (
            <button key={`${b.action}:${b.place || b.game || ''}`} type="button" className="choice" onClick={() => engine.npcButton(b)}>{localized(b.label, t('dialogAction'), b.action)}</button>
          ))}
        </div>
      )}
      {dialog.onboarding && !answers && (
        <div className={`npc-onboarding${dialog.onboarding.speech ? '' : ' answer-only'}`} aria-label={t('dialogStoryGuide')}>
          {dialog.onboarding.speech && <p className="npc-onboarding-speech">{localized(dialog.onboarding.speech, t('dialogStoryInstruction'))}</p>}
          <div id="dialogChoice" className="trip-choice">
            {dialog.onboarding.buttons.map((b) => <button key={b.action} type="button" className="choice" onClick={() => engine.npcButton(b)}>{localized(b.label, t('dialogAction'), b.action)}</button>)}
          </div>
        </div>
      )}
      {dialog.talk && <TalkInput engine={engine} dialog={dialog} />}
    </div>
  );
}

// 주민 · 미니게임 주인 고르기 (김싸피 대답 목록과 같은 모양 · 말풍선 오른쪽 위 판 하나에 ▶ 목록)
//  미니게임 입구는 [나도 해볼래! · 다음에 할래] · 퀘스트 · 가게는 choices 문구 그대로 · 고른 칸은 엔진(dialog.pick, ← → ↑ ↓ · 숫자 · Esc)이 정함
function ChoiceMenu({ engine, dialog }) {
  const { language, t } = useI18n();
  const labels = dialog.choices?.map((label) => englishContent(label, { language, fallback: t('dialogAction') }))
    || PLAY_CHOICES.map((_, i) => t(i === 0 ? 'dialogPlayYes' : 'dialogPlayLater'));
  return (
    <div className="dialog-answers" role="group" aria-label={t('dialogChoose')}>
      {labels.map((t, i) => (
        <button key={t} type="button" className={`dialog-answer${dialog.pick === i ? ' on' : ''}`} aria-current={dialog.pick === i || undefined}
          onMouseEnter={() => engine.pickChoice(i)} onClick={() => engine.choose(choiceKey(dialog.keys, i))}>
          <span>{t}</span>
        </button>
      ))}
    </div>
  );
}

// 대답 목록: 처음엔 첫 대답에 ▶ + 형광펜 밑줄 · 마우스를 올리거나 ↑↓ 로 다른 대답을 고름 · 누르거나 Enter 로 결정
function AnswerMenu({ engine, answers }) {
  const { language, t } = useI18n();
  const [pick, setPick] = useState(0);
  const refs = useRef([]);
  const move = (i) => { const n = (i + answers.length) % answers.length; setPick(n); refs.current[n]?.focus(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); move(pick + (e.key === 'ArrowDown' ? 1 : -1)); }
  };
  return (
    <div className="dialog-answers" role="group" aria-label={t('dialogChooseAnswer')} onKeyDown={onKey}>
      {answers.map((b, i) => (
        <button key={b.action} ref={(el) => { refs.current[i] = el; }} type="button" className={`dialog-answer${pick === i ? ' on' : ''}`}
          aria-current={pick === i || undefined} onMouseEnter={() => setPick(i)} onFocus={() => setPick(i)} onClick={() => engine.npcButton(b)}>
          <span>{englishContent(b.label, { language, code: b.action, fallback: t('dialogAction') })}</span>
        </button>
      ))}
    </div>
  );
}

function TalkInput({ engine, dialog }) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const inputRef = useRef(null);
  useEffect(() => { if (!dialog.thinking) inputRef.current?.focus(); }, [dialog.thinking]);

  // 주민 제안 고르기 두 버튼이 떠 있으면 입력칸은 흐리게 · 읽기 전용 (Esc 는 그대로 닫기) — 버튼으로 고르고 대화를 맺게 (1025 #8)
  const offer = !!dialog.offer;
  const send = () => { if (!text.trim() || dialog.thinking || offer) return; engine.npcSay(text); setText(''); };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); engine.closeDialog(); }
  };

  return (
    <div id="dialogTalk">
      {dialog.heard && <p className="heard"><b>{t('dialogMe')}</b>{dialog.heard}</p>}
      {dialog.npc && <NpcRow engine={engine} npc={dialog.npc} />}
      <p className="talk-note">{t('dialogNearbyNote', { name: dialog.name.split(' ')[0] })}
        {dialog.report && <button type="button" className="link-btn npc-report" title={t('dialogReportTitle')} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcReport()}>{t('dialogReport')}</button>}
      </p>
      <div className={`chat-input pill${offer ? ' offer-dim' : ''}`} aria-disabled={offer || undefined}>
        <input ref={inputRef} type="text" maxLength={80} autoComplete="off" spellCheck={false} disabled={dialog.thinking || dialog.listening} readOnly={offer}
          placeholder={t(offer ? 'dialogChooseAbove' : dialog.listening ? 'dialogListening' : dialog.thinking ? 'dialogThinking' : 'dialogSpeakPlaceholder', { name: dialog.name })}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        {dialog.mic && (
          <button type="button" className={`talk-icon${dialog.listening ? ' on' : ''}`} disabled={dialog.thinking || offer} title={t(dialog.listening ? 'dialogMicSend' : 'dialogMicStart')}
            aria-label={t(dialog.listening ? 'dialogMicEnd' : 'dialogMicStart')} aria-pressed={dialog.listening} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcMic()}>🎤</button>
        )}
        <button type="button" className="talk-icon" title={t(dialog.voice ? 'dialogVoiceOff' : 'dialogVoiceOn')} aria-label={t(dialog.voice ? 'dialogVoiceOff' : 'dialogVoiceOn')}
          onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcVoiceToggle()}>{dialog.voice ? '🔊' : '🔇'}</button>
        <button type="button" className="btn green" disabled={dialog.thinking || dialog.listening || offer} onMouseDown={(e) => e.preventDefault()} onClick={send}>{t('dialogSpeak')}</button>
      </div>
    </div>
  );
}

// 늘 있는 버튼 줄 (4개) + 펼친 목록 (같이 갈 곳 · 같이 할 놀이 · 고른 곳에 어떻게 갈지)
function NpcRow({ engine, npc }) {
  const { language, t } = useI18n();
  const actionLabel = (button) => englishContent(button.label, { language, code: button.action, fallback: t('dialogAction') });
  return (
    <>
      {npc.list && (
        <div className="npc-list" role="group" aria-label={t(npc.open === 'games' ? 'dialogGamesTogether' : npc.open === 'promises' ? 'dialogPromisePlaces' : 'dialogPlacesTogether')}>
          {npc.list.map((b) => (
            <button key={`${b.action}:${b.place || b.game || ''}`} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(b)}>{actionLabel(b)}</button>
          ))}
        </div>
      )}
      <div className="npc-row">
        {npc.request && (
          <button type="button" className="chip npc-ask" onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(npc.request)}>{actionLabel(npc.request)}</button>
        )}
        {npc.row.map((b) => (
          <button key={b.action} type="button" className={`chip${npc.open === b.action ? ' on' : ''}${b.disabled ? ' off' : ''}`} aria-expanded={b.label.endsWith('▸') ? npc.open === b.action : undefined}
            aria-disabled={b.disabled || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(b)}>{actionLabel(b)}</button>
        ))}
      </div>
      {npc.hint && <p className="npc-hint">{englishContent(npc.hint, { language, fallback: t('dialogActionHint') })}</p>}
      {npc.ask && <p className="npc-hint npc-ask-line">{englishContent(npc.ask, { language, fallback: t('dialogActionHint') })}</p>}
    </>
  );
}
