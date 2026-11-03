import { useCallback, useEffect, useState } from 'react';
import { call, newKey } from '../src/api/v1.js';
import { useOnceKey } from './useOnceKey.js';
import { adminApi, maintenanceEndText } from './adminApi.js';
import { when, why } from './adminFormat.js';
import { askReason } from './adminActions.js';
import { noticeKind } from './adminWords.js';
import { askConfirm } from './adminDialog.js';

const { callOnce } = adminApi(call, newKey);

// 공지 보내기 · 점검 예약/끝/연장

export default function Notices() {
  const [list, setList] = useState([]);
  const [maint, setMaint] = useState([]);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call('GET', '/admin/announcements').then((r) => setList(r.announcements)).catch((e) => setError(why(e)));
    call('GET', '/admin/maintenance').then((r) => setMaint(r.maintenance)).catch((e) => setError(why(e)));
  }, []);
  useEffect(load, [load]);
  const act = (p) => p.then(load).catch((e) => setError(why(e)));
  const open = maint.find((m) => !m.endedAt);
  return (
    <section>
      {error && <p className="error">{error}</p>}
      <div className="split">
        <AnnounceForm onDone={load} />
        <MaintenanceForm open={open} onDone={load} act={act} />
      </div>
      <h3>최근 공지</h3>
      <table>
        <thead><tr><th>종류</th><th>제목</th><th>기간</th><th>상태</th><th /></tr></thead>
        <tbody>
          {list.map((a) => (
            <tr key={a.id}>
              <td>{noticeKind(a.kind)}</td><td>{a.title}<br /><small>{a.body}</small></td><td>{when(a.startsAt)} ~ {when(a.endsAt)}</td>
              <td>{a.cancelledAt ? '내림' : '게시'}</td>
              <td>{!a.cancelledAt && a.kind === 'BANNER' && <button type="button" className="ghost" onClick={async () => { const reason = await askReason(`'${a.title}' 배너 내리기`); if (reason) act(call('POST', `/admin/announcements/${a.id}/cancel`, { reason })); }}>내리기</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>점검 기록</h3>
      <table>
        <thead><tr><th>기간 (예상)</th><th>안내</th><th>자동 종료</th><th>상태</th><th>끝난 시각</th></tr></thead>
        <tbody>{maint.map((m) => (
          <tr key={m.id}>
            <td>{when(m.startsAt)} ~ {when(m.endsAt)}</td><td>{m.message}</td><td>{m.autoEnd ? '예' : '손으로만'}</td>
            <td>{!m.endedAt && m.active ? '🔴 ' : ''}{maintenanceEndText(m)}</td><td>{m.endedAt ? when(m.endedAt) : ''}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

function AnnounceForm({ onDone }) {
  const [kind, setKind] = useState('TOAST');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [msg, setMsg] = useState('');
  const [onceKey, nextKey] = useOnceKey();
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !(await askConfirm(`${kind === 'TOAST' ? '지금 접속한 모두에게' : '배너로'} 보낼까요?`))) return;
    callOnce('POST', '/admin/announcements', { kind, title, body, endsAt: endsAt ? new Date(endsAt).toISOString() : null }, onceKey)
      .then(() => { setMsg('보냈어요'); setTitle(''); setBody(''); nextKey(); onDone(); })
      .catch((err) => { if (err?.code === 'IDEMPOTENCY_KEY_REUSED') nextKey(); setMsg(why(err)); });
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>📢 공지 보내기</h3>
      <div className="row">
        <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="TOAST">한 번 알림</option><option value="BANNER">위 띠 배너</option></select>
        <input placeholder="제목 (40자)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={40} />
      </div>
      <input placeholder="내용 (200자, 선택)" value={body} onChange={(e) => setBody(e.target.value)} maxLength={200} />
      {kind === 'BANNER' && <label>끝나는 시각 (선택)<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>}
      <button type="submit">보내기</button>
      {msg && <p className="muted">{msg}</p>}
    </form>
  );
}

function MaintenanceForm({ open, onDone, act }) {
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [autoEnd, setAutoEnd] = useState(true);
  const [extendTo, setExtendTo] = useState('');
  const [message, setMessage] = useState('동글서울 점검 중이에요. 잠시 뒤에 다시 들어와 주세요.');
  const [msg, setMsg] = useState('');
  if (open) {
    return (
      <div className="card warn">
        <h3>🛠️ {open.active ? '점검 진행 중' : '점검 예약됨'}</h3>
        <p>{when(open.startsAt)} ~ {when(open.endsAt)} (예상){open.autoEnd ? ' — 예상 종료에 자동으로 끝나요' : ' — 손으로 끝내야 해요'}</p>
        <p>{open.message}</p>
        <div className="row">
          <input type="datetime-local" value={extendTo} onChange={(e) => setExtendTo(e.target.value)} aria-label="새 예상 종료" />
          <button type="button" className="ghost" disabled={!extendTo} onClick={async () => {
            const reason = await askReason('점검 연장 (24시간 이내)');
            if (reason) act(call('POST', `/admin/maintenance/${open.id}/extend`, { endsAt: new Date(extendTo).toISOString(), reason }).then(() => setExtendTo('')));
          }}>연장</button>
        </div>
        <button type="button" onClick={async () => { const reason = await askReason(open.active ? '점검 끝 (유저를 다시 들여보내요)' : '점검 예약 취소'); if (reason) act(call('POST', `/admin/maintenance/${open.id}/end`, { reason })); }}>
          {open.active ? '점검 끝' : '예약 취소'}
        </button>
      </div>
    );
  }
  const submit = async (e) => {
    e.preventDefault();
    if (!endsAt || !(await askConfirm(startsAt ? '점검을 예약할까요?' : '지금 바로 점검을 시작할까요? 관리자 빼고 모두 내보내져요.', { danger: true, twice: true, confirmText: startsAt ? '예약' : '점검 시작' }))) return;
    call('POST', '/admin/maintenance', { startsAt: startsAt ? new Date(startsAt).toISOString() : null, endsAt: new Date(endsAt).toISOString(), message, autoEnd })
      .then(() => { setMsg(''); onDone(); })
      .catch((err) => setMsg(why(err)));
  };
  return (
    <form className="card" onSubmit={submit}>
      <h3>🛠️ 점검</h3>
      <label>시작 (비우면 지금)<input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
      <label>예상 종료 (필수)<input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></label>
      <input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={200} />
      <label className="row"><input type="checkbox" checked={autoEnd} onChange={(e) => setAutoEnd(e.target.checked)} /> 예상 종료에 자동으로 끝내기 (끄면 &quot;점검 끝&quot; 을 눌러야 풀려요 — 배포가 길어질 때)</label>
      <p className="muted">시작 30 · 10 · 1분 전에 자동으로 알려요. 진행 중에 예상 종료를 늦출 수 있어요 (연장).</p>
      <button type="submit">{startsAt ? '예약' : '지금 시작'}</button>
      {msg && <p className="error">{msg}</p>}
    </form>
  );
}

