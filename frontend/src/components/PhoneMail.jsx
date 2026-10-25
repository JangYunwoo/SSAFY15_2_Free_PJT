import { useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { mailApi } from '../api/mailApi.js';

// ✉️ 폰 메일함 (회원만, 서버 /api/v1/me/mail)
//  서버가 넣어 둔 알림을 보여 줌. 새 메일은 섬 WebSocket { t:mail } → ui.socialEvent 로 와서 다시 불러옴
//  누르면 읽음 처리 + 관련 화면으로 (친구 · 벨 내역)

const KINDS = {
  FRIEND_REQUEST: { icon: '👥', tone: 'sky' },
  FRIEND_ACCEPTED: { icon: '🤝', tone: 'sky' },
  MARKET_SOLD: { icon: '🛍️', tone: 'yellow' },
  VEHICLE_SOLD: { icon: '🚗', tone: 'red' },
  LOTTERY_RESULT: { icon: '🎱', tone: 'purple' },
  LOAN_FORECLOSED: { icon: '🏦', tone: 'gray' },
  PROPERTY_INCOME_FULL: { icon: '🏠', tone: 'green' },
  DESIGN_REVIEWED: { icon: '🎨', tone: 'coral' },
  ADMIN_NOTICE: { icon: '📢', tone: 'sky' },
  TICKET_REPLY: { icon: '🐞', tone: 'coral' },
};
const COINS = ['MARKET_SOLD', 'VEHICLE_SOLD', 'LOTTERY_RESULT'];
const why = (e) => (e?.status === 401 ? '로그인하면 볼 수 있어요' : e?.message || '불러오지 못했어요');
const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
};

export function MailApp({ engine }) {
  const account = useUi((s) => s.account);
  if (!account) return <Empty title="회원에게 오는 알림함이에요" note="로그인하면 친구 신청, 작품 판매, 로또 결과 같은 소식이 여기에 와요." />;
  return <Mailbox engine={engine} />;
}

function Empty({ title, note }) {
  return (
    <div className="mail-empty">
      <span className="phone-icon tone-pink" aria-hidden="true">💌</span>
      <b>{title}</b>
      <small>{note}</small>
    </div>
  );
}

function Mailbox({ engine }) {
  const event = useUi((s) => (s.socialEvent?.type === 'mail' ? s.socialEvent.seq : 0));
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    mailApi.list()
      .then((r) => alive && setState({ ok: true, ...r }))
      .catch((e) => alive && setState({ error: why(e) }));
    return () => { alive = false; };
  }, [event]);

  const markRead = async (m) => {
    if (m.read) return;
    setState((s) => ({ ...s, unread: Math.max(0, (s.unread || 0) - 1), items: s.items.map((x) => (x.id === m.id ? { ...x, read: true } : x)) }));
    try { await mailApi.read(m.id); } catch { /* 다음에 열 때 서버 값으로 */ }
    engine.refreshSocial();
  };
  const open = async (m) => {
    sfx.click();
    await markRead(m);
    if (m.kind === 'FRIEND_REQUEST') engine.phoneApp('friends');
    else if (m.kind === 'FRIEND_ACCEPTED' && m.data?.playerId) engine.openDm({ playerId: m.data.playerId, nickname: m.data.nickname });
    else if (m.kind === 'TICKET_REPLY') engine.phoneApp('feedback');
    else if (COINS.includes(m.kind)) engine.fromPhone(() => engine.openBag('coins'));
  };
  const readAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await mailApi.readAll();
      setState((s) => ({ ...s, unread: 0, items: s.items.map((x) => ({ ...x, read: true })) }));
      engine.refreshSocial();
    } catch (e) { sfx.miss(); toast(why(e)); }
    finally { setBusy(false); }
  };
  const more = async () => {
    const last = state.items?.[state.items.length - 1];
    if (!last || busy) return;
    setBusy(true);
    try { const r = await mailApi.list(last.id); setState((s) => ({ ...s, items: [...s.items, ...r.items], more: r.more })); }
    catch (e) { toast(why(e)); }
    finally { setBusy(false); }
  };

  if (state.loading) return <p className="phone-empty">불러오는 중…</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <Empty title="모두 확인했어요!" note="친구 신청, 작품 판매, 로또 결과, 대출, 부동산 수익, 작품 검수 결과가 여기에 와요." />;
  return (
    <div className="phone-list">
      {state.unread > 0 && <div className="mail-tools"><button type="button" className="btn" disabled={busy} onClick={readAll}>모두 읽음 ({state.unread})</button></div>}
      {state.items.map((m) => {
        const k = KINDS[m.kind] || { icon: '✉️', tone: 'pink' };
        return (
          <button key={m.id} type="button" className={`phone-row mail-row tone-${k.tone} ${m.read ? 'read' : 'unread'}`} onClick={() => open(m)}>
            <span aria-hidden="true">{k.icon}</span>
            <b>{m.title}</b>
            <time dateTime={m.at}>{ago(m.at)}</time>
            <small>{m.body}</small>
          </button>
        );
      })}
      {state.more && <button type="button" className="btn mail-more" disabled={busy} onClick={more}>이전 메일</button>}
    </div>
  );
}
