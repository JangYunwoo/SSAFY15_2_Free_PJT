import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { openReport, reportHandlers } from '../game/reportTarget.js';

export default function PokerRoomChat({ room, onState }) {
  const [text, setText] = useState(''), [error, setError] = useState(''), [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width:1151px)').matches);
  useEffect(() => { const media = window.matchMedia('(min-width:1151px)'); const resize = () => setExpanded(media.matches); media.addEventListener('change', resize); return () => media.removeEventListener('change', resize); }, []);
  const log = useRef(null), stick = useRef(true), flight = useRef(false);
  useLayoutEffect(() => { if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [room.chat?.at(-1)?.seq]);
  const send = async event => {
    event.preventDefault();
    if (flight.current || !text.trim()) return;
    flight.current = true; setSending(true); setError('');
    try { onState(await pokerApi.chat(room.id, text)); setText(''); }
    catch (failure) { setError(failure.message || '채팅을 보내지 못했어요.'); }
    finally { flight.current = false; setSending(false); }
  };
  return <details className="poker-room-chat" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)} onKeyDown={event => { if(event.key!=='Tab')event.stopPropagation(); }}>
    <summary>방 채팅 <span>{room.players.filter(player => !player.left).length}명</span></summary>
    <div className="poker-chat-content">
      <div className="poker-chat-log" ref={log} role="log" aria-label="게임방 채팅" aria-live="polite" tabIndex={0} onScroll={event => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
        {!room.chat?.length && <p className="poker-chat-empty">같은 방 친구들에게 인사해 보세요.</p>}
        {room.chat?.map(line => <div key={line.seq} className={`poker-chat-line${line.id === room.me ? ' mine' : ''}`} {...(line.id !== room.me ? reportHandlers(line.id, line.name, line.at) : {})}>
          <b>{line.name}</b><span>{line.text}</span>{line.id !== room.me && <button type="button" className="poker-chat-report" aria-label={`${line.name} 채팅 신고`} onClick={() => openReport(line.id, line.name, line.at)} title="채팅 신고">⋯</button>}
        </div>)}
      </div>
      {error && <p className="poker-chat-error" role="alert">{error}</p>}
      <form onSubmit={send}><input aria-label="같은 방에 말하기" placeholder="같은 방에 말하기" maxLength={80} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} /><button type="submit" disabled={sending || !text.trim()}>전송</button></form>
    </div>
  </details>;
}
