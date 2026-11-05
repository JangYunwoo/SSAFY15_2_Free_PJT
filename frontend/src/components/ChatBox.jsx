import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ui, useUi } from '../game/ui.js';
import { nearBottom } from '../game/chatScroll.js';
import { EMOTE_LIST } from '../game/emotes.js';
import { canReport, chatLineReport } from '../api/playerReportApi.js';
import { openReport, reportHandlers } from '../game/reportTarget.js';

const FADE_MS = 60000; // 닫힌 채팅: 최근 말을 1분 동안 보여 줌
const SHOWN_LINES = 8; // 닫힌 채팅에 보이는 줄 수
const MAIN_EMOTES = EMOTE_LIST.filter((e) => e.main), MORE_EMOTES = EMOTE_LIST.filter((e) => !e.main); // 늘 보이는 4개 · 더보기

// 섬 채팅: Enter로 열고 보내기 · 최근 말은 잠깐 보였다가 사라짐 · 감정 표현 버튼
export default function ChatBox({ engine }) {
  const chat = useUi((s) => s.chat);
  const open = useUi((s) => s.chatOpen);
  const hidden = useUi((s) => s.chatHidden);
  const status = useUi((s) => s.net.status);
  const busy = useUi((s) => !!(s.dialog || s.shop || s.placing || s.cab || s.subway || s.touring));
  const member = useUi((s) => !!s.account);
  const [text, setText] = useState('');
  const [more, setMore] = useState(false); // 감정 표현 더보기 펼침
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef(null), logRef = useRef(null), stick = useRef(true);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // 열 때 · 닫힌 HUD 는 늘 최신(맨 아래). 열린 창에서는 아래 근처일 때만 새 말을 따라감 (위 기록 읽는 중이면 그대로)
  useLayoutEffect(() => { stick.current = true; }, [open]);
  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && (stick.current || !open)) el.scrollTop = el.scrollHeight;
  }, [chat, open]);

  if ((status !== 'online' || busy) && !open) return null;
  if (hidden) return <div id="chatBox" className="hidden"><button type="button" className="pill btn-pill" onClick={() => engine.openChat()}>채팅 켜기 <small>Enter</small></button></div>;
  const lines = open ? chat : chat.filter((c) => !c.old && now - c.got < FADE_MS).slice(-SHOWN_LINES);

  const send = () => { if (text.trim()) engine.say(text); setText(''); engine.closeChat(); };
  // 빈 입력창에서 포커스가 나가면 닫는다. 채팅창 안 버튼(신고 · 보내기)으로 옮기거나 신고 창이 열릴 때는 그대로 둔다
  const onBlur = (e) => {
    if (text.trim() || e.currentTarget.closest('#chatBox')?.contains(e.relatedTarget) || ui.get().report) return;
    engine.closeChat();
  };
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return; // 한글 입력 중 Enter는 글자 확정
    if (e.key === 'Enter') { e.preventDefault(); send(); }
    else if (e.key === 'Escape') { e.preventDefault(); setText(''); engine.closeChat(); }
  };

  return (
    <div id="chatBox" className={open ? 'open' : ''} onKeyDown={(e) => {
      if (!open) return;
      e.stopPropagation();
      if (e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
        e.preventDefault(); setText(''); engine.closeChat();
      }
    }}>
      {open && <div className="chat-history-heading">
        <span>최근 채팅 · {chat.length}/30</span>
        <button type="button" onClick={() => { setText(''); engine.hideChat(); }}>채팅 숨기기</button>
        <button type="button" onClick={() => { setText(''); engine.closeChat(); }}>닫기 <small>Esc</small></button>
      </div>}
      {open && lines.length === 0 && <p className="chat-history-empty">아직 채팅이 없어요. 섬 주민에게 인사를 건네 보세요.</p>}
      {lines.length > 0 && (
        <ul className="chat-log" ref={logRef} aria-live="polite" aria-label="최근 채팅 기록" tabIndex={open ? 0 : -1} onScroll={(e) => { if (open) stick.current = nearBottom(e.currentTarget); }}>
          {lines.map((c) => {
            // 남의 줄: 오른쪽 클릭 · 길게 누르기 → 🚨 신고. 열린 창에서는 [신고] 버튼도 (닫힌 HUD 에는 없음)
            const pick = chatLineReport(c, { open, member });
            return (
              <li key={c.key} className={c.mine ? 'mine' : ''} title={!c.mine && canReport(c.id) ? '오른쪽 클릭 · 길게 눌러 신고' : undefined}
                {...(!c.mine && canReport(c.id) ? reportHandlers(c.id, c.name, c.at) : {})}>
                <span className="chat-say"><b>{c.name}</b>{c.text}</span>
                {pick && (
                  <button type="button" className="chat-report" aria-label={`${c.name} 님 채팅 신고`}
                    onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.stopPropagation()}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    onClick={(e) => { e.stopPropagation(); openReport(pick.id, pick.name, pick.messageAt); }}>신고</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open ? (
        <div className="chat-input pill">
          <input ref={inputRef} type="text" maxLength={80} placeholder="섬 주민 모두에게 말하기 (Enter 보내기 · Esc 닫기)" autoComplete="off" spellCheck={false}
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={onBlur} />
          <button type="button" className="btn green" onMouseDown={(e) => e.preventDefault()} onClick={send}>보내기</button>
        </div>
      ) : (
        <div className="chat-bar">
          <button type="button" className="pill btn-pill" onClick={() => engine.openChat()}>💬 채팅 <small>Enter</small></button>
          {MAIN_EMOTES.map(({ id, icon, label }) => (
            <button key={id} type="button" className="pill btn-pill emote" title={label} aria-label={label} onClick={() => engine.emote(id)}>{icon}</button>
          ))}
          <button type="button" className={`pill btn-pill emote emote-toggle${more ? ' on' : ''}`} title="감정 표현 더보기" aria-label="감정 표현 더보기" aria-expanded={more} onClick={() => setMore((v) => !v)}>{more ? '✕' : '⋯'}</button>
          {more && (
            <div className="emote-more pill" role="group" aria-label="감정 표현 더보기">
              {MORE_EMOTES.map(({ id, icon, label }) => (
                <button key={id} type="button" className="emote-pick" title={label} aria-label={label} onClick={() => { engine.emote(id); setMore(false); }}>
                  <span>{icon}</span><small>{label}</small>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
