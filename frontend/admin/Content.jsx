import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';

// ============================================================
//  디자인 심사 · 콘텐츠 신고 (F-7)
//  - 디자인 심사: 검수 대기 마켓 디자인 → 승인 / 거절 (기존 /admin/design-versions)
//  - 콘텐츠 신고: 디자인 신고 → 숨기기(SUSPENDED) · 거절 / 그린 차(그림으로 만든 탈것) 숨기기 · 되돌리기
//  모두 사유 필수 · 감사 로그
// ============================================================

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';
const MOD = { PENDING_REVIEW: '검수 대기', APPROVED: '승인', REJECTED: '거절', SUSPENDED: '숨김' };
// 미리보기는 로그인이 필요하다. <img src> 는 콘솔 세션 헤더를 못 보내서 call 로 받아 blob 주소로 보여 준다
function Preview({ id, className, alt }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let live = true, made = null;
    call('GET', `/design-versions/${id}/preview`, null, null, 10000, { responseType: 'blob' })
      .then((b) => { if (live) { made = URL.createObjectURL(b); setUrl(made); } }).catch(() => {});
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [id]);
  return url ? <img className={className} src={url} alt={alt} /> : null;
}

function useReasonAction(onDone) {
  const [msg, setMsg] = useState('');
  const act = (label, fn) => {
    const reason = window.prompt(`${label} — 사유 (기록용, 꼭 써 주세요)`, '');
    if (reason === null) return;
    if (!reason.trim()) { setMsg('사유를 써야 해요.'); return; }
    setMsg('');
    fn(reason.trim()).then(() => { setMsg(`${label} 했어요.`); onDone?.(); }).catch((e) => setMsg(why(e)));
  };
  return [msg, act];
}

export function DesignReview({ api }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api.designQueue().then((r) => setItems(r.items)).catch((e) => setError(why(e))); }, [api]);
  useEffect(load, [load]);
  const [msg, act] = useReasonAction(load);
  if (error) return <p className="error">{error}</p>;
  if (!items) return <p className="muted">불러오는 중…</p>;
  return (
    <section>
      <h3>검수 대기 디자인 ({items.length})</h3>
      {msg && <p className="muted">{msg}</p>}
      {items.length === 0 && <p className="muted">기다리는 디자인이 없어요.</p>}
      <div className="cards">
        {items.map((v) => (
          <div key={v.id} className="card inner">
            {v.hasPreview && <Preview className="thumb" id={v.id} alt={v.title} />}
            <b>{v.title}</b> <small>v{v.versionNo} · {v.category} · {when(v.createdAt)}</small>
            {v.description && <p><small>{v.description}</small></p>}
            <div className="row">
              <button type="button" onClick={() => act('승인', (r) => api.moderate(v.id, 'APPROVED', r))}>승인</button>
              <button type="button" className="ghost" onClick={() => act('거절', (r) => api.moderate(v.id, 'REJECTED', r))}>거절</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ContentReports({ api, focusPlayer }) {
  const [reports, setReports] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => { api.contentReports().then((r) => setReports(r.items)).catch((e) => setError(why(e))); }, [api]);
  useEffect(load, [load]);
  const [msg, act] = useReasonAction(load);
  return (
    <section>
      <h3>디자인 신고</h3>
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {!reports ? <p className="muted">불러오는 중…</p> : reports.length === 0 ? <p className="muted">신고가 없어요.</p> : (
        <table>
          <thead><tr><th>시각</th><th>디자인</th><th>까닭</th><th>상태</th><th /></tr></thead>
          <tbody>
            {reports.map((r) => (
              <tr key={r.id}>
                <td>{when(r.createdAt)}</td>
                <td><Preview className="thumb small" id={r.designVersionId} alt="" /><br /><code>{String(r.designVersionId).slice(0, 8)}</code></td>
                <td>{r.reason}</td>
                <td>{r.status === 'OPEN' ? '열림' : '처리됨'}</td>
                <td>
                  {r.status === 'OPEN' && (
                    <>
                      <button type="button" onClick={() => act('디자인 숨기기', (why_) => api.moderate(r.designVersionId, 'SUSPENDED', why_, r.id))}>숨기기 (승인된 것)</button>
                      <button type="button" className="ghost" onClick={() => act('검수 거절', (why_) => api.moderate(r.designVersionId, 'REJECTED', why_, r.id))}>거절 (검수 대기)</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <DrawnVehicles api={api} playerId={focusPlayer} />
    </section>
  );
}

/** 그린 차 숨기기 · 되돌리기. playerId 가 있으면 그 사람 것만 (유저 화면에서도 씀) */
export function DrawnVehicles({ api, playerId, compact = false }) {
  const [q, setQ] = useState('');
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.drawnVehicles({ playerId, q: playerId ? '' : q, hidden: hiddenOnly ? 'true' : '' }).then((r) => setList(r.vehicles)).catch((e) => setError(why(e)));
  }, [api, playerId, q, hiddenOnly]);
  useEffect(() => { load(); }, [playerId, hiddenOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, act] = useReasonAction(load);
  const hide = (v) => act('그린 차 숨기기', (reason) => api.hideDrawn(v.id, reason));
  const unhide = (v) => act('그린 차 되돌리기', (reason) => api.unhideDrawn(v.id, reason));
  return (
    <div className={compact ? '' : 'card inner'}>
      <h3>🖍️ 그린 차 (그림으로 만든 탈것)</h3>
      {!playerId && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <input placeholder="주인 닉네임 · 차 이름" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="check"><input type="checkbox" checked={hiddenOnly} onChange={(e) => setHiddenOnly(e.target.checked)} /> 숨긴 것만</label>
          <button type="submit">찾기</button>
        </form>
      )}
      <p className="muted">숨기면 다른 주민 화면에서 안 보여요 (주인은 그대로 갖고 있고 메일을 받아요). 되돌릴 수 있어요.</p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {list && list.length === 0 && <p className="muted">그린 차가 없어요.</p>}
      <div className="cards">
        {(list || []).map((v) => (
          <div key={v.id} className={`card inner${v.hiddenAt ? ' warn' : ''}`}>
            {v.sourceUrl && <img className="thumb" src={v.sourceUrl} alt={v.name} />}
            <b>{v.name}</b> <small>{v.owner} · {when(v.createdAt)}{v.selected ? ' · 타는 중' : ''}</small>
            {v.hiddenAt ? (
              <p><small>숨김 {when(v.hiddenAt)} · {v.hiddenBy} · {v.hiddenReason}</small><br />
                <button type="button" className="ghost" onClick={() => unhide(v)}>되돌리기</button></p>
            ) : <button type="button" onClick={() => hide(v)}>숨기기</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
