import { useEffect, useRef, useState } from 'react';
import { MODE_DOT, AI_NOTICE } from '../game/npcButtons.js';

// 원래 서울섬 말풍선 + 이름표, 미니게임 주민은 마지막에 "할래? / 다음에" 고르기 (퀘스트는 choices 로 문구를 바꿈)
// 주민이 된 미니게임 주인은 [할래! · 이야기하기 · 다음에] (keys 로 무엇을 골랐는지 알림, 설계 npc-life-companion 8단계)
// LLM NPC(talk)는 마지막 줄에서 입력칸이 열려 아무 말이나 걸 수 있음 (Enter 보내기 · Esc 닫기)
// 🎤 를 누르면 말로 걸기 (다시 누르면 보냄) · 🔊 는 NPC 목소리 켜고 끄기
// LLM NPC 행동은 버튼뿐 (말로는 안 움직임): 대답 위에 뜨는 제안 버튼 + 입력칸 위 늘 있는 버튼 줄 (▸ 는 목록을 펼침)
// 늘 있는 버튼은 자리가 그대로: 지금 안 되면 회색 + 줄 아래 이유 한 줄 · 이름 옆 작은 점은 수다(대화 모드) · 조용(쉬는 모드) (설계 npc-life-companion 14-2 9단계)
// 11단계: [🙋 부탁 있어?] 단추 · 받은 부탁 한 줄 · 주민 대답 [🚩 신고] · 이름표 오른쪽 회색 `AI 대사` (캐릭터 밖 고지, 문구 초안)
// 1025 #8: 주민이 부탁 · 같이 가기를 제안하면 [수락하기 | 같이 가기] [다음에 하기] 두 버튼 (누르면 대화를 맺음) · 그동안 입력칸은 흐리게
// 14-3: 이름표 끝 작은 "편집" 칩 = 내 화면에서만 주민 꾸미기 (버튼 줄 4칸은 그대로) · 별명이면 이름표에 작은 (원래 이름)
export default function Dialog({ engine, dialog }) {
  return (
    <div id="dialog">
      <span id="dialogName" style={{ background: dialog.tag }}>{dialog.name}
        {dialog.sub && <small className="npc-orig"> ({dialog.sub})</small>}
        {dialog.npcMode && MODE_DOT[dialog.npcMode] && (
          <i className={`mode-dot ${dialog.npcMode}`} title={MODE_DOT[dialog.npcMode].title}>{MODE_DOT[dialog.npcMode].label}</i>
        )}
        {dialog.ai && <i className="ai-tag" title={AI_NOTICE}>AI 대사</i>}
        {dialog.look && (
          <button type="button" className="npc-look-btn" title="꾸미기 — 내 화면에서만 몸 · 별명 바꾸기" aria-label="주민 꾸미기"
            onMouseDown={(e) => e.preventDefault()} onClick={() => engine.openNpcLook(dialog.look)}>편집</button>
        )}
      </span>
      <button type="button" id="dialogText" onClick={() => engine.interact()}>{dialog.text}</button>
      {dialog.ask && (
        <div id="dialogChoice">
          {(dialog.choices || ['할래!', '다음에']).map((t, i) => (
            <button key={t} type="button" className={`choice${dialog.pick === i ? ' on' : ''}`}
              onMouseEnter={() => engine.pickChoice(i)} onClick={() => engine.choose(dialog.keys ? dialog.keys[i] : i ? 'no' : 'yes')}>{t}</button>
          ))}
        </div>
      )}
      {dialog.npc?.suggest.length > 0 && (
        <div id="dialogChoice" className="trip-choice">
          {dialog.npc.suggest.map((b) => (
            <button key={`${b.action}:${b.place || b.game || ''}`} type="button" className="choice" onClick={() => engine.npcButton(b)}>{b.label}</button>
          ))}
        </div>
      )}
      {dialog.onboarding && (
        <div className="npc-onboarding" aria-label="김싸피 메인 스토리 안내">
          <p className="npc-onboarding-speech">{dialog.onboarding.speech}</p>
          {dialog.onboarding.mission && <div className="story-mission-callout" role="status">
            <span>{dialog.onboarding.mission.eyebrow} · 현재 목표</span>
            <strong>{dialog.onboarding.mission.title}</strong>
            <p>{dialog.onboarding.mission.objective}</p>
            <small>{dialog.onboarding.mission.reminder}</small>
            {(dialog.onboarding.mission.checklist || dialog.onboarding.mission.jobs)?.length > 0 && <ol className="story-mission-jobs" aria-label="현재 단계 진행 체크리스트">
              {(dialog.onboarding.mission.checklist || dialog.onboarding.mission.jobs).map((job) => <li key={job.code} className={job.done ? 'done' : job.active ? 'active' : ''}>
                <span>{job.done ? '✓' : job.number}</span>{job.label}
              </li>)}
            </ol>}
          </div>}
          <div id="dialogChoice" className="trip-choice">
            {dialog.onboarding.buttons.map((b) => <button key={b.action} type="button" className="choice" onClick={() => engine.npcButton(b)}>{b.label}</button>)}
          </div>
        </div>
      )}
      {dialog.talk && <TalkInput engine={engine} dialog={dialog} />}
    </div>
  );
}

function TalkInput({ engine, dialog }) {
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
      {dialog.heard && <p className="heard"><b>나</b>{dialog.heard}</p>}
      {dialog.npc && <NpcRow engine={engine} npc={dialog.npc} />}
      <p className="talk-note">{dialog.name.split(' ')[0]}의 대답은 근처 주민에게도 말풍선으로 보여요 (내가 한 말은 안 보여요)
        {dialog.report && <button type="button" className="link-btn npc-report" title="이상한 대사를 운영팀에 알려요" onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcReport()}>🚩 신고</button>}
      </p>
      <div className={`chat-input pill${offer ? ' offer-dim' : ''}`} aria-disabled={offer || undefined}>
        <input ref={inputRef} type="text" maxLength={80} autoComplete="off" spellCheck={false} disabled={dialog.thinking || dialog.listening} readOnly={offer}
          placeholder={offer ? '위 버튼으로 골라 주세요 (Esc 닫기)' : dialog.listening ? '듣고 있어요… 다 말하면 🎤 를 다시 눌러 주세요' : dialog.thinking ? `${dialog.name}가 생각하는 중…` : `${dialog.name}에게 말하기 (Enter 보내기 · Esc 닫기)`}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        {dialog.mic && (
          <button type="button" className={`talk-icon${dialog.listening ? ' on' : ''}`} disabled={dialog.thinking || offer} title={dialog.listening ? '다 말했으면 눌러서 보내기' : '말로 걸기'}
            aria-label={dialog.listening ? '말하기 끝' : '말로 걸기'} aria-pressed={dialog.listening} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcMic()}>🎤</button>
        )}
        <button type="button" className="talk-icon" title={dialog.voice ? '목소리 끄기' : '목소리 켜기'} aria-label={dialog.voice ? '목소리 끄기' : '목소리 켜기'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcVoiceToggle()}>{dialog.voice ? '🔊' : '🔇'}</button>
        <button type="button" className="btn green" disabled={dialog.thinking || dialog.listening || offer} onMouseDown={(e) => e.preventDefault()} onClick={send}>말하기</button>
      </div>
    </div>
  );
}

// 늘 있는 버튼 줄 (4개) + 펼친 목록 (같이 갈 곳 · 같이 할 놀이 · 고른 곳에 어떻게 갈지)
function NpcRow({ engine, npc }) {
  return (
    <>
      {npc.list && (
        <div className="npc-list" role="group" aria-label={npc.open === 'games' ? '같이 할 놀이' : npc.open === 'promises' ? '약속할 곳' : '같이 갈 곳'}>
          {npc.list.map((b) => (
            <button key={`${b.action}:${b.place || b.game || ''}`} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(b)}>{b.label}</button>
          ))}
        </div>
      )}
      <div className="npc-row">
        {npc.request && (
          <button type="button" className="chip npc-ask" onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(npc.request)}>{npc.request.label}</button>
        )}
        {npc.row.map((b) => (
          <button key={b.action} type="button" className={`chip${npc.open === b.action ? ' on' : ''}${b.disabled ? ' off' : ''}`} aria-expanded={b.label.endsWith('▸') ? npc.open === b.action : undefined}
            aria-disabled={b.disabled || undefined} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcButton(b)}>{b.label}</button>
        ))}
      </div>
      {npc.hint && <p className="npc-hint">{npc.hint}</p>}
      {npc.ask && <p className="npc-hint npc-ask-line">{npc.ask}</p>}
    </>
  );
}
