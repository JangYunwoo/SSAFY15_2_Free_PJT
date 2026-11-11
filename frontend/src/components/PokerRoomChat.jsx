import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pokerApi } from '../api/pokerApi.js';
import { useI18n } from '../i18n.js';
import { openReport, reportHandlers } from '../game/reportTarget.js';

export default function PokerRoomChat({ room, onState }) {
  const { t } = useI18n();
  const [text, setText] = useState(''), [error, setError] = useState(''), [sending, setSending] = useState(false);
  const [expanded, setExpanded] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width:1151px)').matches);
  useEffect(() => { const media = window.matchMedia('(min-width:1151px)'); const resize = () => setExpanded(media.matches); media.addEventListener('change', resize); return () => media.removeEventListener('change', resize); }, []);
  const log = useRef(null), stick = useRef(true), flight = useRef(false);
  useLayoutEffect(() => { if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [room.chat?.at(-1)?.sequence]);
  const send = async event => {
    event.preventDefault();
    if (flight.current || !text.trim()) return;
    flight.current = true; setSending(true); setError('');
    try { onState(await pokerApi.chat(room.id, text)); setText(''); }
    catch (failure) { setError(failure.message || t('casinoFriendsChatFailed')); }
    finally { flight.current = false; setSending(false); }
  };
  return <section className="poker-room-chat" data-open={expanded || undefined} aria-label={t('casinoFriendsChatLog')} onKeyDown={event => { if(event.key!=='Tab')event.stopPropagation(); }}>
    <button type="button" className="poker-chat-toggle" aria-expanded={expanded} aria-controls={`poker-chat-${room.id}`} onClick={() => setExpanded(value => !value)}>{t('casinoFriendsChat')} <span>{(room.players || []).filter(player => !player.left).length}{t('casinoFriendsPeople')}{room.spectatorCount ? ` · ${t('casinoFriendsSpectate')} ${room.spectatorCount}${t('casinoFriendsPeople')}` : ''}</span></button>
    <div id={`poker-chat-${room.id}`} className="poker-chat-content">
      <div className="poker-chat-log" ref={log} role="log" aria-label={t('casinoFriendsChatLog')} aria-live="polite" tabIndex={0} onScroll={event => { const el = event.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
        {!room.chat?.length && <p className="poker-chat-empty">{t('casinoFriendsChatEmpty')}</p>}
        {room.chat?.map(line => <div key={line.sequence} className={`poker-chat-line${line.playerId === room.me ? ' mine' : ''}`} {...(line.playerId !== room.me ? reportHandlers(line.playerId, line.name, line.at) : {})}>
          <b>{line.name}</b><span>{line.text}</span>{line.playerId !== room.me && <button type="button" className="poker-chat-report" aria-label={t('casinoFriendsReportPlayer', { v0: line.name })} onClick={() => openReport(line.playerId, line.name, line.at)} title={t('casinoFriendsReportChat')}>⋯</button>}
        </div>)}
      </div>
      {error && <p className="poker-chat-error" role="alert">{error}</p>}
      <form onSubmit={send}><input aria-label={t('casinoFriendsChatInput')} placeholder={t('casinoFriendsChatInput')} maxLength={80} value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault(); }} /><button type="submit" disabled={sending || !text.trim()}>{t('casinoFriendsSend')}</button></form>
    </div>
  </section>;
}
