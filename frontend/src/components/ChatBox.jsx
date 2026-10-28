import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { EMOTES } from '../game/others.js';
import { canReport } from '../api/playerReportApi.js';
import { reportHandlers } from '../game/reportTarget.js';

const FADE_MS = 15000;
const EMOTE_LABEL = { wave: '인사', heart: '하트', laugh: '웃음', wow: '놀람' };

// 섬 채팅: Enter로 열고 보내기 · 최근 말은 잠깐 보였다가 사라짐 · 감정 표현 버튼
export default function ChatBox({ engine }) {
  const chat = useUi((s) => s.chat);
  const open = useUi((s) => s.chatOpen);
  const status = useUi((s) => s.net.status);
  const busy = useUi((s) => !!(s.dialog || s.shop || s.placing || s.cab || s.subway || s.ranking || s.touring));
  const [text, setText] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef(null), logRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [chat, open]);

  if ((status !== 'online' || busy) && !open) return null;
  const lines = open ? chat : chat.filter((c) => !c.old && now - c.got < FADE_MS).slice(-5);

  const send = () => { if (text.trim()) engine.say(text); setText(''); engine.closeChat(); };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); setText(''); engine.closeChat(); }
  };

  return (
    <div id="chatBox" className={open ? 'open' : ''}>
      {lines.length > 0 && (
        <ul className="chat-log" ref={logRef} aria-live="polite">
          {lines.map((c) => (
            // 남의 줄: 오른쪽 클릭 · 길게 누르기 → 🚨 신고
            <li key={c.key} className={c.mine ? 'mine' : ''} title={!c.mine && canReport(c.id) ? '오른쪽 클릭 · 길게 눌러 신고' : undefined}
              {...(!c.mine && canReport(c.id) ? reportHandlers(c.id, c.name) : {})}><b>{c.name}</b>{c.text}</li>
          ))}
        </ul>
      )}
      {open ? (
        <div className="chat-input pill">
          <input ref={inputRef} type="text" maxLength={80} placeholder="섬 주민 모두에게 말하기 (Enter 보내기 · Esc 닫기)" autoComplete="off" spellCheck={false}
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={() => { if (!text.trim()) engine.closeChat(); }} />
          <button type="button" className="btn green" onMouseDown={(e) => e.preventDefault()} onClick={send}>보내기</button>
        </div>
      ) : (
        <div className="chat-bar">
          <button type="button" className="pill btn-pill" onClick={() => engine.openChat()}>💬 채팅 <small>Enter</small></button>
          {Object.entries(EMOTES).map(([id, icon]) => (
            <button key={id} type="button" className="pill btn-pill emote" title={EMOTE_LABEL[id]} aria-label={EMOTE_LABEL[id]} onClick={() => engine.emote(id)}>{icon}</button>
          ))}
        </div>
      )}
    </div>
  );
}
