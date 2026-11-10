import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { homeSiteApi } from '../api/homeSiteApi.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 📮 집 앞 우체통 · 방명록 (서버 /home-sites/{id}/guestbook)
//  ui.guestbook = { propertyId, ownerName, mine }
//  - 남의 집: 방명록 쓰기 (한 집에 하루 3통) + 이 집에 쌓인 방명록 (다른 사람 것도). 집주인이 섬에 있으면 바로, 없으면 다음 접속 때 메일로 알림
//  - 내 집: 받은 방명록
//  - 둘 다 30통씩 · 이전 방명록
export default function GuestbookPanel({ engine }) {
  const box = useUi((s) => s.guestbook);
  if (!box || !engine) return null;
  return <Guestbook key={box.propertyId} engine={engine} box={box} />;
}

const why = (e) => localizedErrorMessage(e, i18n.t, 'guestbookOpenFailed');
const when = (at) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : i18n.formatDate(d, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function Guestbook({ engine, box }) {
  const { t } = useI18n();
  const [state, setState] = useState({ loading: true });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const alive = useRef(true);
  const close = () => { sfx.click(); engine.closeGuestbook(); };

  useEffect(() => {
    alive.current = true;
    homeSiteApi.guestbook(box.propertyId)
      .then((r) => alive.current && setState({ ok: true, ...r }))
      .catch((e) => alive.current && setState({ error: why(e) }));
    return () => { alive.current = false; };
  }, [box.propertyId]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !e.repeat) { e.preventDefault(); close(); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [engine]);

  const max = state.maxLength || 200;
  const left = max - [...text].length;
  const send = async (e) => {
    e.preventDefault();
    if (busy || !text.trim() || left < 0) return;
    setBusy(true); setError('');
    try {
      const r = await homeSiteApi.writeGuestbook(box.propertyId, text.trim());
      if (!alive.current) return;
      sfx.coin(); setText(''); setSent(true);
      setState((s) => ({ ...s, remaining: r.remaining, items: [r.item, ...(s.items || [])] }));
    } catch (err) {
      if (!alive.current) return;
      sfx.miss(); setError(localizedErrorMessage(err, t, 'guestbookSendFailed'));
      if (err?.code === 'GUESTBOOK_LIMIT') setState((s) => ({ ...s, remaining: 0 }));
    } finally { if (alive.current) setBusy(false); }
  };
  const more = async () => {
    const last = state.items?.[state.items.length - 1];
    if (!last || busy) return;
    setBusy(true);
    try { const r = await homeSiteApi.guestbook(box.propertyId, last.id); if (alive.current) setState((s) => ({ ...s, items: [...s.items, ...r.items], more: r.more })); }
    catch (e) { if (alive.current) setError(why(e)); }
    finally { if (alive.current) setBusy(false); }
  };

  const mine = state.ok ? state.mine : box.mine;
  const owner = state.ownerName || box.ownerName;
  return (
    <div id="guestbook" className="panel" role="dialog" aria-label={mine ? t('guestbookMine') : t('guestbookOwner', { owner })}>
      <div className="bag-head"><b>📮 {mine ? t('guestbookMineHeading') : t('guestbookOwner', { owner })}</b><button type="button" className="btn shop-x" onClick={close}>{t('phoneClose')}</button></div>
      {state.loading ? <p className="guestbook-note">{t('guestbookOpening')}</p>
        : state.error ? <p className="guestbook-note" role="alert">{state.error}</p>
        : <>
          {!mine && (
            <form className="guestbook-write" onSubmit={send}>
              <p className="guestbook-note">{t('guestbookWriteNote', { owner })}</p>
              <textarea className="guestbook-input" value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} rows={4}
                placeholder={t('guestbookPlaceholder')} aria-label={t('guestbookBodyLabel')} maxLength={max * 2} autoFocus disabled={state.remaining === 0} />
              <div className="guestbook-foot">
                <small className={left < 0 ? 'over' : ''}>{t('guestbookLeft', { left, remaining: state.remaining ?? 0 })}</small>
                <button type="submit" className="btn green" disabled={busy || !text.trim() || left < 0 || state.remaining === 0}>{busy ? t('guestbookSending') : t('guestbookSend')}</button>
              </div>
              {sent && <p className="guestbook-sub" role="status">{t('guestbookSent', { owner })}</p>}
              {error && <p className="guestbook-sub" role="alert">{error}</p>}
            </form>
          )}
          <h4 className="guestbook-title">{mine ? t('guestbookReceived') : t('guestbookOwnerReceived', { owner })}</h4>
          {!state.items?.length
            ? <p className="guestbook-sub">{mine ? t('guestbookMineEmpty') : t('guestbookOwnerEmpty')}</p>
            : <ul className="guestbook-list">
              {state.items.map((g) => (
                <li key={g.id}>
                  <div><b>{g.authorName}</b><time dateTime={g.at}>{when(g.at)}</time></div>
                  <p>{g.body}</p>
                </li>
              ))}
            </ul>}
          {state.more && <button type="button" className="btn" disabled={busy} onClick={more}>{t('guestbookOlder')}</button>}
          {mine && error && <p className="guestbook-sub" role="alert">{error}</p>}
        </>}
    </div>
  );
}
