import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { homeSiteApi } from '../api/homeSiteApi.js';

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

const why = (e) => e?.message || '우체통을 열지 못했어요';
const when = (at) => {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function Guestbook({ engine, box }) {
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
      sfx.miss(); setError(err?.message || '방명록을 넣지 못했어요');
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
    <div id="guestbook" className="panel" role="dialog" aria-label={mine ? '내 우체통' : `${owner}님의 우체통`}>
      <div className="bag-head"><b>📮 {mine ? '내 우체통 · 받은 방명록' : `${owner}님의 우체통`}</b><button type="button" className="btn shop-x" onClick={close}>닫기</button></div>
      {state.loading ? <p className="guestbook-note">우체통을 여는 중…</p>
        : state.error ? <p className="guestbook-note" role="alert">{state.error}</p>
        : <>
          {!mine && (
            <form className="guestbook-write" onSubmit={send}>
              <p className="guestbook-note">{owner}님에게 방명록을 남겨 보세요. 접속해 있으면 바로, 아니면 다음에 들어올 때 메일로 알려 드려요.</p>
              <textarea className="guestbook-input" value={text} onChange={(e) => { setText(e.target.value); setSent(false); }} rows={4}
                placeholder="놀러 왔어요! 집이 정말 예뻐요 🏡" aria-label="방명록 내용" maxLength={max * 2} autoFocus disabled={state.remaining === 0} />
              <div className="guestbook-foot">
                <small className={left < 0 ? 'over' : ''}>{left}자 남음 · 오늘 이 집에 {state.remaining ?? 0}통 더 넣을 수 있어요</small>
                <button type="submit" className="btn green" disabled={busy || !text.trim() || left < 0 || state.remaining === 0}>{busy ? '넣는 중…' : '📮 우체통에 넣기'}</button>
              </div>
              {sent && <p className="guestbook-sub" role="status">우체통에 넣었어요! {owner}님에게 메일로 알려 드릴게요.</p>}
              {error && <p className="guestbook-sub" role="alert">{error}</p>}
            </form>
          )}
          <h4 className="guestbook-title">{mine ? '받은 방명록' : `${owner}님이 받은 방명록`}</h4>
          {!state.items?.length
            ? <p className="guestbook-sub">{mine ? '아직 받은 방명록이 없어요. 이웃이 놀러 오면 여기에 쌓여요.' : '아직 아무도 방명록을 남기지 않았어요. 첫 방명록을 남겨 보세요!'}</p>
            : <ul className="guestbook-list">
              {state.items.map((g) => (
                <li key={g.id}>
                  <div><b>{g.authorName}</b><time dateTime={g.at}>{when(g.at)}</time></div>
                  <p>{g.body}</p>
                </li>
              ))}
            </ul>}
          {state.more && <button type="button" className="btn" disabled={busy} onClick={more}>이전 방명록</button>}
          {mine && error && <p className="guestbook-sub" role="alert">{error}</p>}
        </>}
    </div>
  );
}
