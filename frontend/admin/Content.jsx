import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { askText, askConfirm } from './adminDialog.js';
import { autoReason } from './adminActions.js';

// ============================================================
//  디자인 심사 · 콘텐츠 신고 (F-7)
//  - 디자인 심사: 검수 대기 마켓 디자인 → 승인 / 거절 (기존 /admin/design-versions)
//  - 콘텐츠 신고: 디자인 신고 → 숨기기(SUSPENDED) · 거절 / 그린 차(그림으로 만든 탈것) 숨기기 · 되돌리기 / 배치한 단독주택 철거 · 놓기 금지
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
  const act = async (label, fn) => {
    const reason = autoReason(label); // 이유 입력 없음 (작업지시 6번)
    setMsg('');
    fn(reason).then(() => { setMsg(`${label} 했어요.`); onDone?.(); }).catch((e) => setMsg(why(e)));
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
                      <button type="button" onClick={() => act('신고 확인', (why_) => api.moderate(r.designVersionId, 'SUSPENDED', why_, r.id))}>신고 확인 · 사용 중지 유지</button>
                      <button type="button" className="ghost" onClick={() => act('신고 기각', (why_) => api.moderate(r.designVersionId, 'APPROVED', why_, r.id))}>신고 기각 · 사용 복원</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <DrawnVehicles api={api} playerId={focusPlayer} />
      <FarmLots api={api} />
      <PlacedHomes api={api} playerId={focusPlayer} />
    </section>
  );
}

/** 텃밭은 작물·확장 상태와 묶인 자산이라 관리자만 소유자를 옮긴다. */
export function FarmLots({ api }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.farmLots({ q }).then((r) => setList(r.farms)).catch((e) => setError(why(e)));
  }, [api, q]);
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const transfer = async (farm) => {
    if (farm.loanActive) { setMsg('대출 담보 텃밭은 먼저 대출을 정리해야 해요.'); return; }
    const target = await askText(`'${farm.name}'을(를) 받을 주민 닉네임`, '');
    if (target === null) return;
    if (!(await askConfirm(`'${farm.name}'의 작물·확장 상태까지 ${target}님에게 넘길까요?`, { title: '텃밭 소유자 변경', danger: true, twice: true }))) return;
    const reason = autoReason(`'${farm.name}' 텃밭 소유자 변경`);
    api.transferFarmLot(farm.assetId, target.trim(), reason)
      .then((r) => { setMsg(`${r.from}님의 텃밭을 ${r.to}님에게 넘겼어요.`); load(); })
      .catch((e) => setMsg(why(e)));
  };
  return (
    <div className="card inner">
      <h3>🌱 텃밭 소유자 변경</h3>
      <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="현재 주인 · 텃밭 이름" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit">찾기</button>
      </form>
      <p className="muted">이미 텃밭을 가진 주민도 받을 수 있어요. 작물·확장 상태는 함께 이전되고, 대출 담보로 잡힌 텃밭은 대출을 정리한 뒤 이전할 수 있어요.</p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {list && list.length === 0 && <p className="muted">조건에 맞는 텃밭이 없어요.</p>}
      {list && list.length > 0 && <table>
        <thead><tr><th>텃밭</th><th>현재 주인</th><th>상태</th><th /></tr></thead>
        <tbody>{list.map((farm) => <tr key={farm.assetId} className={farm.loanActive ? 'warn' : ''}>
          <td>{farm.name}<br /><small>{farm.lotNo}번 · {farm.plotCount}칸</small></td>
          <td>{farm.owner}</td>
          <td>{farm.growingCount ? `자라는 작물 ${farm.growingCount}개` : '비어 있음'}{farm.loanActive && <><br /><small>대출 담보</small></>}</td>
          <td><button type="button" disabled={farm.loanActive} onClick={() => transfer(farm)}>소유자 변경</button></td>
        </tr>)}</tbody>
      </table>}
    </div>
  );
}

/** 그린 차 숨기기 · 되돌리기. playerId 가 있으면 그 사람 것만 (유저 화면에서도 씀) */
export function DrawnVehicles({ api, playerId, compact = false }) {
  const [q, setQ] = useState('');
  const [hiddenOnly, setHiddenOnly] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [administrators, setAdministrators] = useState([]);
  const [copyTargets, setCopyTargets] = useState({});
  const [copying, setCopying] = useState(null);
  const [copyMessage, setCopyMessage] = useState('');
  const load = useCallback(() => {
    setError('');
    api.drawnVehicles({ playerId, q: playerId ? '' : q, hidden: hiddenOnly ? 'true' : '' }).then((r) => setList(r.vehicles)).catch((e) => setError(why(e)));
  }, [api, playerId, q, hiddenOnly]);
  useEffect(() => { load(); }, [playerId, hiddenOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!compact || !playerId) return;
    let active = true;
    api.drawnVehicleRecipients().then((r) => { if (active) setAdministrators(r.administrators || []); })
      .catch((e) => { if (active) setError(why(e)); });
    return () => { active = false; };
  }, [api, compact, playerId]);
  const [msg, act] = useReasonAction(load);
  const hide = (v) => act('그린 차 숨기기', (reason) => api.hideDrawn(v.id, reason));
  const unhide = (v) => act('그린 차 되돌리기', (reason) => api.unhideDrawn(v.id, reason));
  const copy = async (v) => {
    const targetPlayerId = copyTargets[v.id];
    if (!targetPlayerId || copying) return;
    setCopying(v.id);
    setCopyMessage('');
    try {
      await api.copyDrawnVehicle(v.id, targetPlayerId);
      const recipient = administrators.find((a) => a.id === targetPlayerId);
      setCopyMessage(`'${v.name}'을(를) ${recipient?.nickname || '선택한 관리자'} 차고에 복사했어요.`);
    } catch (e) {
      setCopyMessage(why(e));
    } finally {
      setCopying(null);
    }
  };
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
      {copyMessage && <p role="status">{copyMessage}</p>}
      {list && list.length === 0 && <p className="muted">그린 차가 없어요.</p>}
      <div className="cards">
        {(list || []).map((v) => (
          <div key={v.id} className={`card inner${v.hiddenAt ? ' warn' : ''}`}>
            {v.sourceUrl && <img className="thumb" src={v.sourceUrl} alt={v.name} />}
            <b>{v.name}</b> <small>{v.owner} · {when(v.createdAt)}{v.selected ? ' · 타는 중' : ''}</small>
            {compact && playerId && (
              <div className="drawn-copy-row">
                <select aria-label={`${v.name} 복사할 관리자`} value={copyTargets[v.id] || ''}
                  onChange={(e) => setCopyTargets((prev) => ({ ...prev, [v.id]: e.target.value }))}>
                  <option value="">관리자 선택</option>
                  {administrators.map((a) => <option key={a.id} value={a.id}>{a.nickname}</option>)}
                </select>
                <button type="button" disabled={!copyTargets[v.id] || !!copying || !!v.hiddenAt}
                  onClick={() => copy(v)}>{copying === v.id ? '복사 중…' : '복사하기'}</button>
              </div>
            )}
            <div className="drawn-hide-row">{v.hiddenAt ? (
              <p><small>숨김 {when(v.hiddenAt)} · {v.hiddenBy} · {v.hiddenReason}</small><br />
                <button type="button" className="ghost" onClick={() => unhide(v)}>되돌리기</button></p>
            ) : <button type="button" onClick={() => hide(v)}>숨기기</button>}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 배치형 단독주택 철거 (괴롭힘 배치: 역 입구 · 남의 집 앞 막기 등). playerId 가 있으면 그 사람 집만 (유저 화면에서도 씀) */
export function PlacedHomes({ api, playerId, compact = false }) {
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => {
    setError('');
    api.homeSites({ playerId, q: playerId ? '' : q }).then((r) => setList(r.homes)).catch((e) => setError(why(e)));
  }, [api, playerId, q]);
  useEffect(() => { load(); }, [playerId]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = async (h) => {
    if (!(await askConfirm(`'${h.name}' (${h.owner}) 을(를) 섬에서 철거할까요?`, { title: '집 철거', danger: true, twice: true }))) return;
    const reason = autoReason(`'${h.name}' (${h.owner}) 철거`);
    const message = await askText('주인에게 보일 말 (100자, 비워도 돼요)', '') ?? '';
    const hours = await askText('집 새로 놓기 금지 시간 (0 = 막지 않음, 최대 720)', '0');
    if (hours === null) return;
    const banHours = Number(hours);
    if (!Number.isInteger(banHours) || banHours < 0 || banHours > 720) { setMsg('금지 시간은 0~720 사이 정수예요.'); return; }
    setMsg('');
    api.removeHomeSite(h.propertyId, reason, message.trim(), banHours)
      .then(() => { setMsg(`'${h.name}'을(를) 섬에서 내렸어요${banHours ? ` · ${banHours}시간 놓기 금지` : ''}.`); load(); })
      .catch((e) => setMsg(why(e)));
  };
  const lift = async (h) => {
    const reason = autoReason(`${h.owner} 놓기 금지 풀기`);
    api.liftHomeBan(h.ownerId, reason).then(() => { setMsg('놓기 금지를 풀었어요.'); load(); }).catch((e) => setMsg(why(e)));
  };
  return (
    <div className={compact ? '' : 'card inner'}>
      <h3>🏡 배치한 단독주택</h3>
      {!playerId && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }}>
          <input placeholder="주인 닉네임 · 집 이름" value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="submit">찾기</button>
        </form>
      )}
      <p className="muted">철거하면 섬에서 집이 내려가요 (주인은 집 · 가구를 그대로 갖고 다른 자리에 무료로 다시 놓을 수 있고 메일을 받아요). 놓기 금지를 걸면 그동안 새로 놓거나 옮길 수 없어요.</p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="muted">{msg}</p>}
      {list && list.length === 0 && <p className="muted">섬에 놓인 집이 없어요.</p>}
      {list && list.length > 0 && (
        <table>
          <thead><tr><th>집</th><th>주인</th><th>자리 (x, z)</th><th>놓은 · 옮긴 때</th><th /></tr></thead>
          <tbody>
            {list.map((h) => (
              <tr key={h.propertyId} className={h.banUntil ? 'warn' : ''}>
                <td>{h.name}<br /><small>{h.style || 'gable'} · {h.roof} 지붕 · {h.wall} 벽</small></td>
                <td>{h.owner}{h.banUntil && <><br /><small>놓기 금지 ~{when(h.banUntil)}</small></>}</td>
                <td><code>{h.x.toFixed(1)}, {h.z.toFixed(1)}</code></td>
                <td>{when(h.placedAt)}<br /><small>{when(h.updatedAt)}</small></td>
                <td>
                  <button type="button" onClick={() => remove(h)}>철거</button>
                  {h.banUntil && <button type="button" className="ghost" onClick={() => lift(h)}>금지 풀기</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
