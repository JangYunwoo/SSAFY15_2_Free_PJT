import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { noticeApi } from '../api/noticeApi.js';
import { NOTICE_KINDS } from '../game/gameNotices.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

// 📢 폰 공지 앱: 지난 게임 공지 기록 (로또 추첨 · 상점 새 물건). 손님도 봄 (서버 GET /api/v1/notices)
//  새 공지가 플레이 화면에 뜨면(ui.notices 가 바뀌면) 다시 불러옴
//  회원은 메일처럼 읽음 · 안 읽음: 읽기 창을 열면 읽음 (POST /me/notices/{id}/read) · [모두 읽음] · 폰 홈 배지 (ui.social.notices)

const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return i18n.t('phoneAgoNow');
  if (s < 3600) return i18n.t('phoneAgoMinutes', { count: Math.floor(s / 60) });
  if (s < 86400) return i18n.t('phoneAgoHours', { count: Math.floor(s / 3600) });
  return i18n.t('phoneAgoDays', { count: Math.floor(s / 86400) });
};

export function NoticesApp({ engine }) {
  const latest = useUi((s) => s.notices.at(-1)?.id ?? 0);
  const { t, formatDate } = useI18n();
  const [state, setState] = useState({ loading: true });
  const [reading, setReading] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    noticeApi.list()
      .then((r) => { if (alive) setState({ items: r.items, more: r.more, unread: r.unread }); })
      .catch((e) => { if (alive) setState({ error: localizedErrorMessage(e, t, 'phoneLoadFailed') }); });
    return () => { alive = false; };
  }, [latest]);

  const loadMore = async () => {
    const last = state.items?.at(-1);
    if (!last || busy) return;
    setBusy(true);
    try { const r = await noticeApi.list(last.id); setState((s) => ({ ...s, items: [...s.items, ...r.items], more: r.more })); }
    catch { /* 다시 누르면 */ }
    finally { setBusy(false); }
  };

  const markRead = async (n) => {
    if (n.read !== false) return; // 손님(read 없음) · 이미 읽음
    setState((s) => ({ ...s, unread: Math.max(0, (s.unread || 0) - 1), items: s.items.map((x) => (x.id === n.id ? { ...x, read: true } : x)) }));
    try { await noticeApi.read(n.id); } catch { /* 다음에 열 때 서버 값으로 */ }
    engine?.refreshSocial();
  };
  const open = (n) => {
    sfx.click();
    setReading(n);
    markRead(n);
  };
  const readAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await noticeApi.readAll();
      setState((s) => ({ ...s, unread: 0, items: s.items.map((x) => (x.read === false ? { ...x, read: true } : x)) }));
      engine?.refreshSocial();
    } catch (e) { sfx.miss(); toast(localizedErrorMessage(e, t, 'phoneNoticesReadFailed')); }
    finally { setBusy(false); }
  };

  if (state.loading) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <p className="phone-empty">{t('phoneNoticesEmpty')}</p>;
  return (
    <div className="phone-list">
      {state.unread > 0 && <div className="mail-tools"><button type="button" className="btn" disabled={busy} onClick={readAll}>{t('phoneReadAll', { count: state.unread })}</button></div>}
      {state.items.map((n) => {
        const k = NOTICE_KINDS[n.kind] || { icon: '📢', tone: 'sky' };
        const seen = n.read === undefined ? '' : n.read ? ' read' : ' unread';
        return (
          <button key={n.id} type="button" className={`phone-row mail-row notice-row tone-${k.tone}${seen}`}
            aria-haspopup="dialog" onClick={() => open(n)}>
            <span aria-hidden="true">{k.icon}</span>
            <b>{n.title}</b>
            <time dateTime={n.at} title={formatDate(new Date(n.at), FULL_TIME)}>{ago(n.at)}</time>
            {n.body && <small>{n.body}</small>}
          </button>
        );
      })}
      {state.more && <button type="button" className="btn" disabled={busy} onClick={loadMore}>{busy ? t('phoneNoticesLoadingMore') : t('phoneNoticesMore')}</button>}
      {reading && <NoticeReader notice={reading} onClose={() => setReading(null)} />}
    </div>
  );
}

// toLocaleString() 기본값과 같은 날짜 · 시각 칸
const FULL_TIME = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' };

function NoticeReader({ notice, onClose }) {
  const { t, formatDate } = useI18n();
  const ref = useRef(null);
  const closeRef = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    closeRef.current?.focus();
    return () => dialog.close();
  }, []);
  const k = NOTICE_KINDS[notice.kind] || { icon: '📢', tone: 'sky' };
  const close = () => { sfx.click(); onClose(); };
  return createPortal(
    <dialog ref={ref} className={`panel exit-confirm mail-reader notice-reader tone-${k.tone}`} aria-labelledby="notice-reader-title"
      onCancel={(e) => { e.preventDefault(); close(); }}
      onKeyDown={(e) => e.stopPropagation()}>
      <span className="mail-reader-icon" aria-hidden="true">{k.icon}</span>
      <h2 id="notice-reader-title">{notice.title}</h2>
      <time dateTime={notice.at}>{formatDate(new Date(notice.at), { dateStyle: 'medium', timeStyle: 'short' })} · {ago(notice.at)}</time>
      <p className="mail-reader-body">{notice.body || t('phoneNoticesNoBody')}</p>
      <div className="exit-confirm-actions">
        <button ref={closeRef} type="button" className="btn" onClick={close}>{t('phoneClose')} <kbd>Esc</kbd></button>
      </div>
    </dialog>,
    document.body,
  );
}
