import { useEffect, useRef, useState } from 'react';
import { useUi, toast, mailPopup } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { socialApi } from '../api/socialApi.js';
import Portrait from './Portrait.jsx';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 📱 폰 친구 앱: 친구 목록 · 신청 · 1:1 대화 (회원만, 서버 /api/v1/me/friends · /me/messages)
//  대화는 친구 앱 안에서 열림 (ui.phone.with = 대화 중인 친구)
//  새 소식은 섬 WebSocket 으로 와서 ui.socialEvent 가 바뀜 → 열려 있는 화면이 서버에서 다시 받음

const why = (e) => (e?.status === 401 ? i18n.t('phoneLoginToUse') : localizedErrorMessage(e, i18n.t, 'phoneLoadFailed'));
const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return i18n.t('phoneAgoNow');
  if (s < 3600) return i18n.t('phoneAgoMinutes', { count: Math.floor(s / 60) });
  if (s < 86400) return i18n.t('phoneAgoHours', { count: Math.floor(s / 3600) });
  return i18n.t('phoneAgoDays', { count: Math.floor(s / 86400) });
};
const time = (at) => i18n.formatDate(new Date(at), { hour: 'numeric', minute: '2-digit' });

function MembersOnly({ children }) {
  const account = useUi((s) => s.account);
  const { t } = useI18n();
  if (!account) return <p className="phone-empty">{t('socialMembersLine1')}<br />{t('socialMembersLine2')}<br /><small>{t('socialMembersSignIn')}</small></p>;
  return children;
}

// 친구 목록 · 받은 신청을 불러오고 새 소식이 오면 다시 불러옴
function useFriends() {
  const event = useUi((s) => s.socialEvent?.seq);
  const [state, setState] = useState({ loading: true });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let alive = true;
    socialApi.friends()
      .then((r) => alive && setState({ ok: true, ...r }))
      .catch((e) => alive && setState({ error: why(e) }));
    return () => { alive = false; };
  }, [event, again]);
  return [state, () => setAgain((n) => n + 1)];
}

const became = (nickname) => ({ kind: 'FRIEND_ACCEPTED', title: i18n.t('socialBecameTitle'), body: i18n.t('socialBecameBody', { nickname }) });

export function FriendsApp({ engine }) {
  const peer = useUi((s) => s.phone?.with);
  return <MembersOnly>{peer ? <Chat key={peer.playerId} engine={engine} peer={peer} /> : <Friends engine={engine} />}</MembersOnly>;
}

function Friends({ engine }) {
  const { t } = useI18n();
  const [state, reload] = useFriends();
  const bouquets = useUi((s) => s.bouquets);
  const target = state.bestFriendPoints || 7;
  const residents = useUi((s) => s.residents);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(null); // 친구 끊기 한 번 더 누르기
  // ok(r): 된 일 { kind, title, body } → 오른쪽 위 팝업 (받는 메일 팝업과 같은 모양 · 누르면 친구 앱) · 실패는 위 가운데 알림
  const act = async (fn, ok) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn(), say = ok?.(r);
      if (say) mailPopup({ ...say, app: 'friends' });
      sfx.gold();
    }
    catch (e) { sfx.miss(); toast(why(e)); }
    finally { setBusy(false); setSure(null); reload(); engine.refreshSocial(); }
  };
  const ask = (nickname) => act(() => socialApi.request(nickname), (r) => (r.status === 'ACCEPTED' ? became(r.friend.nickname)
    : { kind: 'FRIEND_REQUEST', title: t('socialRequestSentTitle'), body: t('socialRequestSentBody', { nickname: r.friend.nickname }) }));
  const submit = (e) => { e.preventDefault(); const n = name.trim(); if (n) { ask(n); setName(''); } };

  if (state.loading) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (state.error) return <p className="phone-empty">{state.error}<br /><button type="button" className="btn" onClick={reload}>{t('socialRetry')}</button></p>;
  const known = new Set([...state.friends, ...state.incoming, ...state.outgoing].map((f) => f.nickname));
  const nearby = residents.filter((r) => r.member && !r.me && !known.has(r.member));
  return (
    <div className="phone-list">
      <form className="phone-add" onSubmit={submit}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('socialAddPlaceholder')} maxLength={20} autoComplete="off" spellCheck={false} aria-label={t('socialAddLabel')} />
        <button type="submit" className="btn green" disabled={busy || !name.trim()}>{t('socialRequest')}</button>
      </form>

      {state.incoming.length > 0 && <>
        <h3 className="phone-sub">{t('socialIncoming', { count: state.incoming.length })}</h3>
        {state.incoming.map((f) => (
          <div key={f.playerId} className="phone-row friend-row">
            <span>📩</span><b>{f.nickname}</b><small>{ago(f.at)}</small>
            <div className="friend-acts">
              <button type="button" className="btn green" disabled={busy} onClick={() => act(() => socialApi.accept(f.playerId), () => became(f.nickname))}>{t('socialAccept')}</button>
              <button type="button" className="btn" disabled={busy} onClick={() => act(() => socialApi.remove(f.playerId))}>{t('socialDecline')}</button>
            </div>
          </div>
        ))}
      </>}

      <h3 className="phone-sub">{t('socialFriends', { count: state.friends.length })}</h3>
      {state.friends.length === 0 && <p className="phone-hint">{t('socialNoFriends')}</p>}
      {state.friends.map((f) => (
        <div key={f.playerId} className="phone-row friend-row bonded">
          {/* 친구 캐릭터 얼굴 (꾸민 모습 그대로) · 접속 점은 얼굴 오른쪽 아래 · 캐릭터를 아직 안 만들었으면 점만 */}
          {f.look ? <span className="friend-face"><Portrait look={f.look} size={44} /><i className={`friend-dot${f.online ? ' on' : ''}`} aria-label={f.online ? t('socialOnline') : t('socialOffline')} /></span>
            : <span className={`friend-dot${f.online ? ' on' : ''}`} aria-label={f.online ? t('socialOnline') : t('socialOffline')} />}
          <b>{f.bestFriend && <span className="best-badge" title={t('socialBestFriend')} aria-label={t('socialBestFriend')}>💗</span>}{f.nickname}</b>
          <span className={`bond-gauge${f.bestFriend ? ' best' : ''}`} title={t('socialBond', { bond: Math.min(f.bond || 0, target), target })} aria-label={t('socialBondScore', { bond: Math.min(f.bond || 0, target), target })}>
            <i style={{ width: `${Math.min(100, ((f.bond || 0) / target) * 100)}%` }} /><em>{f.bestFriend ? t('socialBestFriendShort') : `${Math.min(f.bond || 0, target)}/${target}`}</em>
          </span>
          <small className="friend-last">{f.last ? `${f.last.mine ? t('socialMe') : ''}${f.last.text}` : f.online ? t('socialInTown') : t('socialOffline')}</small>
          <div className="friend-acts">
            {f.online && <button type="button" className="btn" title={t('socialWalkTo')} onClick={() => engine.goToFriend(f.nickname)}>🚶</button>}
            {engine.friendHome(f.nickname) && <button type="button" className="btn" title={t('socialVisitHome')} aria-label={t('socialVisitHomeLabel', { nickname: f.nickname })} onClick={() => engine.visitFriendHome(f.nickname)}>🏠</button>}
            <button type="button" className="btn" title={f.giftedToday ? t('socialFlowerGiven') : bouquets > 0 ? t('socialFlowerSend', { count: bouquets }) : t('socialFlowerNone')}
              aria-label={f.giftedToday ? t('socialFlowerGivenLabel', { nickname: f.nickname }) : t('socialFlowerSendLabel', { nickname: f.nickname })}
              disabled={busy || f.giftedToday} onClick={async () => { setBusy(true); try { await engine.giveFlower(f.playerId, f.nickname); } finally { setBusy(false); reload(); } }}>💐</button>
            <button type="button" className="btn" title={t('socialMessage')} onClick={() => engine.openDm(f)}>💬{f.unread > 0 && <em className="phone-badge inline">{f.unread}</em>}</button>
            <button type="button" className={`btn${sure === f.playerId ? ' warn' : ''}`} title={t('socialUnfriend')} disabled={busy}
              onClick={() => (sure === f.playerId ? act(() => socialApi.remove(f.playerId), () => ({ kind: 'FRIEND_REQUEST', title: t('socialUnfriendedTitle'), body: t('socialUnfriendedBody', { nickname: f.nickname }) })) : setSure(f.playerId))}>
              {sure === f.playerId ? t('socialUnfriendConfirm') : '✕'}
            </button>
          </div>
        </div>
      ))}

      {state.outgoing.length > 0 && <>
        <h3 className="phone-sub">{t('socialOutgoing')}</h3>
        {state.outgoing.map((f) => (
          <div key={f.playerId} className="phone-row friend-row">
            <span>⏳</span><b>{f.nickname}</b><small>{t('socialWaiting')}</small>
            <div className="friend-acts"><button type="button" className="btn" disabled={busy} onClick={() => act(() => socialApi.remove(f.playerId))}>{t('phoneCancel')}</button></div>
          </div>
        ))}
      </>}

      {nearby.length > 0 && <>
        <h3 className="phone-sub">{t('socialNearby')}</h3>
        {nearby.map((r) => (
          <div key={r.id} className="phone-row friend-row">
            <span>🙂</span><b>{r.member}</b><small>{r.where}</small>
            <div className="friend-acts"><button type="button" className="btn" disabled={busy} onClick={() => ask(r.member)}>{t('socialRequestPlus')}</button></div>
          </div>
        ))}
      </>}
    </div>
  );
}

function Chat({ engine, peer }) {
  const { t } = useI18n();
  const event = useUi((s) => s.socialEvent);
  const [items, setItems] = useState(null);
  const [more, setMore] = useState(false);
  const [online, setOnline] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const logRef = useRef(null), inputRef = useRef(null), stick = useRef(true);

  const load = async () => {
    try {
      const r = await socialApi.messages(peer.playerId);
      setItems(r.items); setMore(r.more); setOnline(r.friend.online); setError('');
      engine.refreshSocial(); // 열어 보면 읽음 → 배지 다시
    } catch (e) { setError(why(e)); setItems((v) => v || []); }
  };
  useEffect(() => { load(); inputRef.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 이 친구가 보낸 새 메시지 · 친구 끊김
  useEffect(() => {
    if (!event || event.from?.playerId !== peer.playerId) return;
    if (event.type === 'dm' || event.type === 'friend' && event.kind === 'remove') load();
  }, [event?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (stick.current) logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [items]);

  const older = async () => {
    if (!items?.length) return;
    try {
      const r = await socialApi.messages(peer.playerId, items[0].id);
      stick.current = false;
      setItems((v) => [...r.items, ...v]); setMore(r.more);
    } catch (e) { toast(why(e)); }
  };
  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      const m = await socialApi.send(peer.playerId, t);
      stick.current = true;
      setItems((v) => [...(v || []), m]); setText(''); sfx.click();
    } catch (err) { sfx.miss(); toast(why(err)); }
    finally { setSending(false); inputRef.current?.focus(); }
  };

  return (
    <div className="chat">
      <div className="chat-peer">
        <button type="button" className="btn" onClick={() => engine.phoneApp('friends')}>‹ {t('socialFriendList')}</button>
        <b><span className={`friend-dot${online ? ' on' : ''}`} aria-hidden="true" />{peer.nickname}</b>
      </div>
      <div className="chat-log" ref={logRef} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {more && <button type="button" className="btn chat-more" onClick={older}>{t('socialOlderMessages')}</button>}
        {items === null && <p className="phone-hint">{t('phoneLoading')}</p>}
        {error && <p className="phone-hint">{error}</p>}
        {items?.length === 0 && !error && <p className="phone-hint">{t('socialFirstHello', { nickname: peer.nickname })}</p>}
        {items?.map((m) => (
          <div key={m.id} className={`chat-msg${m.mine ? ' mine' : ''}`}><p>{m.text}</p><time>{time(m.at)}</time></div>
        ))}
      </div>
      <form className="chat-send" onSubmit={send}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder={t('socialMessagePlaceholder')} autoComplete="off" aria-label={t('socialMessageLabel', { nickname: peer.nickname })}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); engine.phoneApp('friends'); } }} />
        <button type="submit" className="btn green" disabled={sending || !text.trim()}>{t('socialSend')}</button>
      </form>
    </div>
  );
}
