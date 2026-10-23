import { useEffect, useRef, useState } from 'react';

// 원래 서울섬 말풍선 + 이름표, 미니게임 주민은 마지막에 "할래? / 다음에" 고르기 (퀘스트는 choices 로 문구를 바꿈)
// LLM NPC(talk)는 마지막 줄에서 입력칸이 열려 아무 말이나 걸 수 있음 (Enter 보내기 · Esc 닫기)
// 🎤 를 누르면 말로 걸기 (다시 누르면 보냄) · 🔊 는 NPC 목소리 켜고 끄기
export default function Dialog({ engine, dialog }) {
  return (
    <div id="dialog">
      <span id="dialogName" style={{ background: dialog.tag }}>{dialog.name}</span>
      <button type="button" id="dialogText" onClick={() => engine.interact()}>{dialog.text}</button>
      {dialog.ask && (
        <div id="dialogChoice">
          {(dialog.choices || ['할래!', '다음에']).map((t, i) => (
            <button key={t} type="button" className={`choice${dialog.pick === i ? ' on' : ''}`}
              onMouseEnter={() => engine.pickChoice(i)} onClick={() => engine.choose(i ? 'no' : 'yes')}>{t}</button>
          ))}
        </div>
      )}
      {dialog.trip && (
        <div id="dialogChoice" className="trip-choice">
          <button type="button" className="choice" onClick={() => engine.npcTrip('walk')}>🚶 걸어서 같이 가기</button>
          <button type="button" className="choice" onClick={() => engine.npcTrip('ride')}>🚗 내 차 타고 가기</button>
          <button type="button" className="choice" onClick={() => engine.npcTrip('talk')}>💬 다른 얘기 하기</button>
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

  const send = () => { if (!text.trim() || dialog.thinking) return; engine.npcSay(text); setText(''); };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); engine.closeDialog(); }
  };

  return (
    <div id="dialogTalk">
      {dialog.heard && <p className="heard"><b>나</b>{dialog.heard}</p>}
      <p className="talk-note">{dialog.name.split(' ')[0]}의 대답은 근처 주민에게도 말풍선으로 보여요 (내가 한 말은 안 보여요)</p>
      <div className="chat-input pill">
        <input ref={inputRef} type="text" maxLength={80} autoComplete="off" spellCheck={false} disabled={dialog.thinking || dialog.listening}
          placeholder={dialog.listening ? '듣고 있어요… 다 말하면 🎤 를 다시 눌러 주세요' : dialog.thinking ? `${dialog.name}가 생각하는 중…` : `${dialog.name}에게 말하기 (Enter 보내기 · Esc 닫기)`}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        {dialog.mic && (
          <button type="button" className={`talk-icon${dialog.listening ? ' on' : ''}`} disabled={dialog.thinking} title={dialog.listening ? '다 말했으면 눌러서 보내기' : '말로 걸기'}
            aria-label={dialog.listening ? '말하기 끝' : '말로 걸기'} aria-pressed={dialog.listening} onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcMic()}>🎤</button>
        )}
        <button type="button" className="talk-icon" title={dialog.voice ? '목소리 끄기' : '목소리 켜기'} aria-label={dialog.voice ? '목소리 끄기' : '목소리 켜기'}
          onMouseDown={(e) => e.preventDefault()} onClick={() => engine.npcVoiceToggle()}>{dialog.voice ? '🔊' : '🔇'}</button>
        <button type="button" className="btn green" disabled={dialog.thinking || dialog.listening} onMouseDown={(e) => e.preventDefault()} onClick={send}>말하기</button>
      </div>
    </div>
  );
}
