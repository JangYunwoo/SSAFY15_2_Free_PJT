import { useEffect, useRef, useState } from 'react';
import { useUi, toast, mailPopup } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { socialApi } from '../api/socialApi.js';
import Portrait from './Portrait.jsx';

// 📱 폰 친구 앱: 친구 목록 · 신청 · 1:1 대화 (회원만, 서버 /api/v1/me/friends · /me/messages)
//  대화는 친구 앱 안에서 열림 (ui.phone.with = 대화 중인 친구)
//  새 소식은 섬 WebSocket 으로 와서 ui.socialEvent 가 바뀜 → 열려 있는 화면이 서버에서 다시 받음

const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요' : e?.message || '불러오지 못했어요');
const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
};
const time = (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });

function MembersOnly({ children }) {
  const account = useUi((s) => s.account);
  if (!account) return <p className="phone-empty">로그인한 회원끼리 친구를 맺고<br />메시지를 주고받을 수 있어요.<br /><small>시작 화면에서 로그인해 주세요</small></p>;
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

const became = (nickname) => ({ kind: 'FRIEND_ACCEPTED', title: '친구가 됐어요', body: `${nickname}님과 친구가 됐어요. 이제 메시지를 주고받을 수 있어요.` });

export function FriendsApp({ engine }) {
  const peer = useUi((s) => s.phone?.with);
  return <MembersOnly>{peer ? <Chat key={peer.playerId} engine={engine} peer={peer} /> : <Friends engine={engine} />}</MembersOnly>;
}

function Friends({ engine }) {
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
    : { kind: 'FRIEND_REQUEST', title: '친구 신청을 보냈어요', body: `${r.friend.nickname}님이 받아 주면 친구가 돼요.` }));
  const submit = (e) => { e.preventDefault(); const n = name.trim(); if (n) { ask(n); setName(''); } };

  if (state.loading) return <p className="phone-empty">불러오는 중…</p>;
  if (state.error) return <p className="phone-empty">{state.error}<br /><button type="button" className="btn" onClick={reload}>다시</button></p>;
  const known = new Set([...state.friends, ...state.incoming, ...state.outgoing].map((f) => f.nickname));
  const nearby = residents.filter((r) => r.member && !r.me && !known.has(r.member));
  return (
    <div className="phone-list">
      <form className="phone-add" onSubmit={submit}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="주민 이름으로 친구 신청" maxLength={20} autoComplete="off" spellCheck={false} aria-label="친구로 신청할 주민 이름" />
        <button type="submit" className="btn green" disabled={busy || !name.trim()}>신청</button>
      </form>

      {state.incoming.length > 0 && <>
        <h3 className="phone-sub">받은 신청 {state.incoming.length}</h3>
        {state.incoming.map((f) => (
          <div key={f.playerId} className="phone-row friend-row">
            <span>📩</span><b>{f.nickname}</b><small>{ago(f.at)}</small>
            <div className="friend-acts">
              <button type="button" className="btn green" disabled={busy} onClick={() => act(() => socialApi.accept(f.playerId), () => became(f.nickname))}>수락</button>
              <button type="button" className="btn" disabled={busy} onClick={() => act(() => socialApi.remove(f.playerId))}>거절</button>
            </div>
          </div>
        ))}
      </>}

      <h3 className="phone-sub">친구 {state.friends.length}</h3>
      {state.friends.length === 0 && <p className="phone-hint">아직 친구가 없어요. 섬에서 만난 주민에게 신청해 보세요!</p>}
      {state.friends.map((f) => (
        <div key={f.playerId} className="phone-row friend-row bonded">
          {/* 친구 캐릭터 얼굴 (꾸민 모습 그대로) · 접속 점은 얼굴 오른쪽 아래 · 캐릭터를 아직 안 만들었으면 점만 */}
          {f.look ? <span className="friend-face"><Portrait look={f.look} size={44} /><i className={`friend-dot${f.online ? ' on' : ''}`} aria-label={f.online ? '접속 중' : '접속 안 함'} /></span>
            : <span className={`friend-dot${f.online ? ' on' : ''}`} aria-label={f.online ? '접속 중' : '접속 안 함'} />}
          <b>{f.bestFriend && <span className="best-badge" title="베스트프렌드" aria-label="베스트프렌드">💗</span>}{f.nickname}</b>
          <span className={`bond-gauge${f.bestFriend ? ' best' : ''}`} title={`친한 친구 ${Math.min(f.bond || 0, target)}/${target}`} aria-label={`친한 친구 점수 ${Math.min(f.bond || 0, target)}/${target}`}>
            <i style={{ width: `${Math.min(100, ((f.bond || 0) / target) * 100)}%` }} /><em>{f.bestFriend ? '베프' : `${Math.min(f.bond || 0, target)}/${target}`}</em>
          </span>
          <small className="friend-last">{f.last ? `${f.last.mine ? '나: ' : ''}${f.last.text}` : f.online ? '동글서울에 있어요' : '접속 안 함'}</small>
          <div className="friend-acts">
            {f.online && <button type="button" className="btn" title="친구 옆으로 자동으로 걸어가요" onClick={() => engine.goToFriend(f.nickname)}>🚶</button>}
            {engine.friendHome(f.nickname) && <button type="button" className="btn" title="친구 집 앞으로 바로 놀러 가요" aria-label={`${f.nickname}님 집에 놀러 가기`} onClick={() => engine.visitFriendHome(f.nickname)}>🏠</button>}
            <button type="button" className="btn" title={f.giftedToday ? '오늘은 이미 꽃을 줬어요 · 내일 다시 줄 수 있어요' : bouquets > 0 ? `꽃다발 보내기 (가진 것 ${bouquets}개)` : '꽃다발이 없어요 · 농부의마켓 꽃 부스에서 살 수 있어요'}
              aria-label={f.giftedToday ? `${f.nickname}님에게는 오늘 이미 꽃을 줬어요` : `${f.nickname}님에게 꽃 보내기`}
              disabled={busy || f.giftedToday} onClick={async () => { setBusy(true); try { await engine.giveFlower(f.playerId, f.nickname); } finally { setBusy(false); reload(); } }}>💐</button>
            <button type="button" className="btn" title="메시지" onClick={() => engine.openDm(f)}>💬{f.unread > 0 && <em className="phone-badge inline">{f.unread}</em>}</button>
            <button type="button" className={`btn${sure === f.playerId ? ' warn' : ''}`} title="친구 끊기" disabled={busy}
              onClick={() => (sure === f.playerId ? act(() => socialApi.remove(f.playerId), () => ({ kind: 'FRIEND_REQUEST', title: '친구를 끊었어요', body: `${f.nickname}님과 더는 친구가 아니에요.` })) : setSure(f.playerId))}>
              {sure === f.playerId ? '끊기?' : '✕'}
            </button>
          </div>
        </div>
      ))}

      {state.outgoing.length > 0 && <>
        <h3 className="phone-sub">보낸 신청</h3>
        {state.outgoing.map((f) => (
          <div key={f.playerId} className="phone-row friend-row">
            <span>⏳</span><b>{f.nickname}</b><small>수락을 기다려요</small>
            <div className="friend-acts"><button type="button" className="btn" disabled={busy} onClick={() => act(() => socialApi.remove(f.playerId))}>취소</button></div>
          </div>
        ))}
      </>}

      {nearby.length > 0 && <>
        <h3 className="phone-sub">지금 섬에 있는 회원</h3>
        {nearby.map((r) => (
          <div key={r.id} className="phone-row friend-row">
            <span>🙂</span><b>{r.member}</b><small>{r.where}</small>
            <div className="friend-acts"><button type="button" className="btn" disabled={busy} onClick={() => ask(r.member)}>+ 신청</button></div>
          </div>
        ))}
      </>}
    </div>
  );
}

function Chat({ engine, peer }) {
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
        <button type="button" className="btn" onClick={() => engine.phoneApp('friends')}>‹ 친구 목록</button>
        <b><span className={`friend-dot${online ? ' on' : ''}`} aria-hidden="true" />{peer.nickname}</b>
      </div>
      <div className="chat-log" ref={logRef} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
        {more && <button type="button" className="btn chat-more" onClick={older}>이전 메시지</button>}
        {items === null && <p className="phone-hint">불러오는 중…</p>}
        {error && <p className="phone-hint">{error}</p>}
        {items?.length === 0 && !error && <p className="phone-hint">{peer.nickname}님에게 첫 인사를 보내 보세요 👋</p>}
        {items?.map((m) => (
          <div key={m.id} className={`chat-msg${m.mine ? ' mine' : ''}`}><p>{m.text}</p><time>{time(m.at)}</time></div>
        ))}
      </div>
      <form className="chat-send" onSubmit={send}>
        <input ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} placeholder="메시지 보내기" autoComplete="off" aria-label={`${peer.nickname}님에게 보낼 메시지`}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); engine.phoneApp('friends'); } }} />
        <button type="submit" className="btn green" disabled={sending || !text.trim()}>보내기</button>
      </form>
    </div>
  );
}
