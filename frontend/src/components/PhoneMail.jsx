import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { mailApi } from '../api/mailApi.js';
import { mainStory } from '../game/mainStory.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// ✉️ 폰 메일함 (회원만, 서버 /api/v1/me/mail)
//  서버가 넣어 둔 알림을 보여 줌. 새 메일은 섬 WebSocket { t:mail } → ui.socialEvent 로 와서 다시 불러옴
//  누르면 읽음 처리 + 화면 가운데 읽기 창 (전체 내용) → 관련 화면 버튼 (친구 · 냥 내역)
//  냥이 첨부된 메일은 읽기 창의 [받기] 로 지갑에 넣는다 (서버 POST /me/mail/{id}/claim)
//  단 attachment.claimAt === 'cityhall' (생활 정착 지원금) 은 서울시청 민원실에서 받는다 → [받기] 대신 「시청으로 길 안내」

export const MAIL_KINDS = {
  FRIEND_REQUEST: { icon: '👥', tone: 'sky' },
  FRIEND_ACCEPTED: { icon: '🤝', tone: 'sky' },
  MARKET_SOLD: { icon: '🛍️', tone: 'yellow' },
  VEHICLE_SOLD: { icon: '🚗', tone: 'red' },
  LOTTERY_RESULT: { icon: '🎱', tone: 'purple' },
  LOAN_FORECLOSED: { icon: '🏦', tone: 'gray' },
  LOAN_REMINDER: { icon: '🏦', tone: 'yellow' },
  PROPERTY_INCOME_FULL: { icon: '🏠', tone: 'green' },
  DESIGN_REVIEWED: { icon: '🎨', tone: 'coral' },
  ADMIN_NOTICE: { icon: '📢', tone: 'sky' },
  TICKET_REPLY: { icon: '🐞', tone: 'coral' },
  STORY_REWARD: { icon: '🎁', tone: 'green' },
  FLOWER_GIFT: { icon: '💐', tone: 'pink' },
  BEST_FRIEND: { icon: '💗', tone: 'pink' },
  GUESTBOOK: { icon: '📮', tone: 'coral' },
  NPC_LETTER: { icon: '💌', tone: 'pink' }, // 새 퀘스트 1차: 주민이 보낸 짧은 편지 (data.sender · data.action)
};
const KINDS = MAIL_KINDS;
const COINS = ['MARKET_SOLD', 'VEHICLE_SOLD', 'LOTTERY_RESULT'];
// 읽기 창 아래 '바로 가기' 버튼 (없으면 닫기만) · label(t)
const GO = {
  FRIEND_REQUEST: { label: (t) => t('mailGoFriendRequests'), run: (e) => e.phoneApp('friends') },
  FLOWER_GIFT: { label: (t) => t('mailGoFriends'), run: (e) => e.phoneApp('friends') },
  BEST_FRIEND: { label: (t) => t('mailGoFriends'), run: (e) => e.phoneApp('friends') },
  FRIEND_ACCEPTED: { label: (t) => <><span style={{ whiteSpace: 'nowrap' }}>{t('mailGoMessage')}</span><br />{t('mailGoMessageSend')}</>, run: (e, m) => e.openDm({ playerId: m.data.playerId, nickname: m.data.nickname }) },
  TICKET_REPLY: { label: (t) => t('mailGoReply'), run: (e) => e.phoneApp('feedback') },
  NPC_LETTER: { label: (t) => t('mailGoLetter'), run: (e, m) => e.fromPhone(() => e.runLetterAction(m.data?.action)) },
  ...Object.fromEntries(COINS.map((k) => [k, { label: (t) => t('mailGoCoins'), run: (e) => e.fromPhone(() => e.openBag('coins')) }])),
};
const why = (e) => (e?.status === 401 ? i18n.t('mailLoginToView') : localizedErrorMessage(e, i18n.t, 'phoneLoadFailed'));
const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return i18n.t('phoneAgoNow');
  if (s < 3600) return i18n.t('phoneAgoMinutes', { count: Math.floor(s / 60) });
  if (s < 86400) return i18n.t('phoneAgoHours', { count: Math.floor(s / 3600) });
  return i18n.t('phoneAgoDays', { count: Math.floor(s / 86400) });
};

export function MailApp({ engine }) {
  const account = useUi((s) => s.account);
  const { t } = useI18n();
  if (!account) return <Empty title={t('mailMembersTitle')} note={t('mailMembersNote')} />;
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
  const { t } = useI18n();
  const event = useUi((s) => (s.socialEvent?.type === 'mail' ? s.socialEvent.seq : 0));
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(null);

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
  const open = (m) => {
    sfx.click();
    setReading(m);
    markRead(m);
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
  // 첨부 냥 받기: 지갑 · 메인 스토리(4/4 농사 다음 순서) 새로 고침
  const claim = async (m) => {
    if (busy || !m.attachment || m.attachment.claimed || m.attachment.claimAt === 'cityhall') return;
    setBusy(true);
    const patch = (x) => (x && x.id === m.id ? { ...x, read: true, attachment: { ...x.attachment, claimed: true } } : x);
    try {
      const r = await mailApi.claim(m.id);
      setState((s) => ({ ...s, unread: r.unread, items: s.items.map(patch) }));
      setReading(patch);
      sfx.coin(); toast(t('mailClaimed', { amount: Number(r.coins).toLocaleString() }));
      void engine.refreshWallet?.()?.catch?.(() => {});
      void mainStory.refresh().catch(() => {});
      engine.refreshSocial();
    } catch (e) {
      sfx.miss(); toast(why(e));
      if (e?.code === 'MAIL_ALREADY_CLAIMED') { setState((s) => ({ ...s, items: s.items.map(patch) })); setReading(patch); }
    } finally { setBusy(false); }
  };
  const more = async () => {
    const last = state.items?.[state.items.length - 1];
    if (!last || busy) return;
    setBusy(true);
    try { const r = await mailApi.list(last.id); setState((s) => ({ ...s, items: [...s.items, ...r.items], more: r.more })); }
    catch (e) { toast(why(e)); }
    finally { setBusy(false); }
  };

  if (state.loading) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <Empty title={t('mailAllCaughtUp')} note={t('mailEmptyNote')} />;
  return (
    <div className="phone-list">
      {state.unread > 0 && <div className="mail-tools"><button type="button" className="btn" disabled={busy} onClick={readAll}>{t('phoneReadAll', { count: state.unread })}</button></div>}
      {state.items.map((m) => {
        const k = KINDS[m.kind] || { icon: '✉️', tone: 'pink' };
        return (
          <button key={m.id} type="button" className={`phone-row mail-row tone-${k.tone} ${m.read ? 'read' : 'unread'}`} onClick={() => open(m)}>
            <span aria-hidden="true">{k.icon}</span>
            <b>{m.title}</b>
            <time dateTime={m.at}>{ago(m.at)}</time>
            <small>{m.body}</small>
            {m.attachment && <em className={`mail-attach${m.attachment.claimed ? ' claimed' : ''}`}>🎁 {t('phoneCoins', { amount: Number(m.attachment.coins).toLocaleString() })} {m.attachment.claimed ? t('mailAttachClaimed') : m.attachment.claimAt === 'cityhall' ? t('mailAttachCityHall') : t('mailAttachUnclaimed')}</em>}
          </button>
        );
      })}
      {state.more && <button type="button" className="btn mail-more" disabled={busy} onClick={more}>{t('mailOlder')}</button>}
      {reading && <MailReader engine={engine} mail={reading} busy={busy} onClaim={() => claim(reading)} onClose={() => setReading(null)} />}
    </div>
  );
}

// 화면 가운데 읽기 창 — 폰 안 작은 칸 대신 큰 글씨로 전체 내용 (HUD 밖 body 에 띄움)
function MailReader({ engine, mail, busy, onClaim, onClose }) {
  const { t, formatDate } = useI18n();
  const ref = useRef(null);
  const closeRef = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    closeRef.current?.focus();
    return () => dialog.close();
  }, []);
  const k = KINDS[mail.kind] || { icon: '✉️', tone: 'pink' };
  const go = mail.kind === 'FRIEND_ACCEPTED' && !mail.data?.playerId ? null : GO[mail.kind];
  const close = () => { sfx.click(); onClose(); };
  const jump = () => { sfx.click(); onClose(); go.run(engine, mail); };
  const atCityHall = mail.attachment?.claimAt === 'cityhall';
  return createPortal(
    <dialog ref={ref} className={`panel exit-confirm mail-reader tone-${k.tone}`} aria-labelledby="mail-reader-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => e.stopPropagation() /* Esc 가 폰까지 닫지 않게 · 읽는 동안 캐릭터 안 움직이게 */}>
      <span className="mail-reader-icon" aria-hidden="true">{k.icon}</span>
      <h2 id="mail-reader-title">{mail.title}</h2>
      <time dateTime={mail.at}>{formatDate(new Date(mail.at), { dateStyle: 'medium', timeStyle: 'short' })} · {ago(mail.at)}</time>
      <p className="mail-reader-body">{mail.body}</p>
      {mail.attachment && <p className={`mail-attach${mail.attachment.claimed ? ' claimed' : ''}`}>
        🎁 {t('mailAttachment')} <i className="coin" />{t('phoneCoins', { amount: Number(mail.attachment.coins).toLocaleString() })}{mail.attachment.claimed ? t('mailReaderClaimed') : atCityHall ? t('mailReaderCityHall') : ''}
      </p>}
      <div className="exit-confirm-actions">
        <button ref={closeRef} type="button" className="btn" onClick={close}>{t('phoneClose')} <kbd>Esc</kbd></button>
        {mail.attachment && !mail.attachment.claimed && (atCityHall
          ? <button type="button" className="btn green" onClick={() => { sfx.click(); onClose(); engine.guideCityHallFund?.(); }}>{t('mailGuideCityHall')}</button>
          : <button type="button" className="btn green" disabled={busy} onClick={() => { sfx.click(); onClaim(); }}>
            🎁 {t('mailClaim', { amount: Number(mail.attachment.coins).toLocaleString() })}
          </button>)}
        {go && <button type="button" className="btn green" onClick={jump}>{go.label(t)}</button>}
      </div>
    </dialog>,
    document.body,
  );
}
