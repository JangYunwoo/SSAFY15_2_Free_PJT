import { useEffect, useState } from 'react';
import { useUi, toast } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { noticeApi } from '../api/noticeApi.js';
import { NOTICE_KINDS } from '../game/gameNotices.js';

// 📢 폰 공지 앱: 지난 게임 공지 기록 (로또 추첨 · 상점 새 물건). 손님도 봄 (서버 GET /api/v1/notices)
//  새 공지가 플레이 화면에 뜨면(ui.notices 가 바뀌면) 다시 불러옴
//  회원은 메일처럼 읽음 · 안 읽음: 펼치면 읽음 (POST /me/notices/{id}/read) · [모두 읽음] · 폰 홈 배지 (ui.social.notices)

const ago = (at) => {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
};

export function NoticesApp({ engine }) {
  const latest = useUi((s) => s.notices.at(-1)?.id ?? 0);
  const [state, setState] = useState({ loading: true });
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    noticeApi.list()
      .then((r) => { if (alive) setState({ items: r.items, more: r.more, unread: r.unread }); })
      .catch((e) => { if (alive) setState({ error: e?.message || '불러오지 못했어요' }); });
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
  const toggle = (n) => {
    if (open === n.id) { setOpen(null); return; }
    setOpen(n.id);
    markRead(n);
  };
  const readAll = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await noticeApi.readAll();
      setState((s) => ({ ...s, unread: 0, items: s.items.map((x) => (x.read === false ? { ...x, read: true } : x)) }));
      engine?.refreshSocial();
    } catch (e) { sfx.miss(); toast(e?.message || '읽음 처리를 못 했어요'); }
    finally { setBusy(false); }
  };

  if (state.loading) return <p className="phone-empty">불러오는 중…</p>;
  if (state.error) return <p className="phone-empty">{state.error}</p>;
  if (!state.items.length) return <p className="phone-empty">아직 공지가 없어요. 로또 추첨이나 상점에 새 물건이 들어오면 여기에 남아요.</p>;
  return (
    <div className="phone-list">
      {state.unread > 0 && <div className="mail-tools"><button type="button" className="btn" disabled={busy} onClick={readAll}>모두 읽음 ({state.unread})</button></div>}
      {state.items.map((n) => {
        const k = NOTICE_KINDS[n.kind] || { icon: '📢', tone: 'sky' };
        const shown = open === n.id;
        const seen = n.read === undefined ? '' : n.read ? ' read' : ' unread';
        return (
          <button key={n.id} type="button" className={`phone-row mail-row notice-row tone-${k.tone}${seen}${shown ? ' open' : ''}`}
            aria-expanded={shown} onClick={() => toggle(n)}>
            <span aria-hidden="true">{k.icon}</span>
            <b>{n.title}</b>
            <time dateTime={n.at} title={new Date(n.at).toLocaleString('ko-KR')}>{ago(n.at)}</time>
            {n.body && <small>{n.body}</small>}
          </button>
        );
      })}
      {state.more && <button type="button" className="btn" disabled={busy} onClick={loadMore}>{busy ? '불러오는 중' : '더 보기'}</button>}
    </div>
  );
}
