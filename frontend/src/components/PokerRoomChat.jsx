import { useLayoutEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import '../styles/poker-room-chat.css';

export default function PokerRoomChat({ room }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const trigger = useRef(null);
  const input = useRef(null);
  const log = useRef(null);
  const messages = room.chat || [];

  useLayoutEffect(() => {
    if (!open) return;
    input.current?.focus({ preventScroll: true });
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, messages.length]);

  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }); };
  const send = async (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError('');
    try {
      await pokerApi.chat(room.id, text);
      setDraft('');
    } catch (cause) {
      setError(cause.message || '채팅을 보내지 못했어요.');
    } finally { setSending(false); }
  };

  return <aside className={`poker-room-chat${open ? ' open' : ''}`} aria-label="홀덤 방 채팅"
    onKeyDown={(event) => {
      if (!open) return;
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }}>
    {open && <div className="poker-room-chat-card">
      <header><strong>방 채팅</strong><button type="button" onClick={close} aria-label="채팅 닫기">×</button></header>
      <ul ref={log} className="poker-room-chat-log" aria-live="polite" aria-label="방 채팅 내역">
        {messages.length ? messages.map((line) => <li key={line.id} className={line.playerId === room.me ? 'mine' : ''}>
          <b>{line.name}</b><span>{line.text}</span>
        </li>) : <li className="empty">아직 대화가 없어요.</li>}
      </ul>
      {error && <p className="poker-room-chat-error" role="alert">{error}</p>}
      <form onSubmit={send}>
        <input ref={input} value={draft} maxLength={80} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }}
          aria-label="방 채팅 입력" placeholder="이 방에 메시지 보내기" />
        <button type="submit" disabled={sending || !draft.trim()}>전송</button>
      </form>
    </div>}
    <button ref={trigger} type="button" className="poker-room-chat-trigger" aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}>💬 <span>채팅</span></button>
  </aside>;
}
