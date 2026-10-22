import { useEffect, useRef, useState } from 'react';

// 원래 서울섬 말풍선 + 이름표, 미니게임 주민은 마지막에 "할래? / 다음에" 고르기 (퀘스트는 choices 로 문구를 바꿈)
// LLM NPC(talk)는 마지막 줄에서 입력칸이 열려 아무 말이나 걸 수 있음 (Enter 보내기 · Esc 닫기)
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
      <div className="chat-input pill">
        <input ref={inputRef} type="text" maxLength={80} autoComplete="off" spellCheck={false} disabled={dialog.thinking}
          placeholder={dialog.thinking ? `${dialog.name}가 생각하는 중…` : `${dialog.name}에게 말하기 (Enter 보내기 · Esc 닫기)`}
          value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
        <button type="button" className="btn green" disabled={dialog.thinking} onMouseDown={(e) => e.preventDefault()} onClick={send}>말하기</button>
      </div>
    </div>
  );
}
