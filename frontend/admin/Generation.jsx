import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import GenerationMetrics from './GenerationMetrics.jsx';
import {
  PROFILES, STATUSES, contentLabel, failureText, generationAdminApi, jobActions, seconds, statusLabel,
} from './generationAdmin.js';

// ============================================================
//  AI 생성 (8번 공통 생성 플랫폼) — 모든 종류의 작업 검색 · 실패 이유 · 재시도 · 취소 · 자산 끄기
//  + 운영자 미리 만들기(물고기) 2D · 3D 비교 승인. 모두 사유 필수 · 감사 로그.
// ============================================================

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';

function useReason(onDone) {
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

export default function Generation() {
  const api = useMemo(() => generationAdminApi(call), []);
  return (
    <>
      <GenerationMetrics />
      <Jobs api={api} />
      <ContentReview api={api} />
    </>
  );
}

function Jobs({ api }) {
  const [filters, setFilters] = useState({ player: '', profile: '', status: '', from: '', to: '' });
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setError('');
    api.jobs(filters).then((r) => setJobs(r.jobs)).catch((e) => setError(why(e)));
  }, [api, filters]);
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, act] = useReason(load);
  const set = (key) => (e) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <section>
      <h3>AI 생성 작업</h3>
      <form className="row" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="유저 id 또는 닉네임" value={filters.player} onChange={set('player')} />
        <select value={filters.profile} onChange={set('profile')} aria-label="종류">
          {PROFILES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={filters.status} onChange={set('status')} aria-label="상태">
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <input type="date" value={filters.from} onChange={set('from')} aria-label="부터" />
        <input type="date" value={filters.to} onChange={set('to')} aria-label="까지" />
        <button type="submit">찾기</button>
      </form>
      {msg && <p className="muted">{msg}</p>}
      {error && <p className="error">{error}</p>}
      {!jobs && !error && <p className="muted">불러오는 중…</p>}
      {jobs && jobs.length === 0 && <p className="muted">조건에 맞는 작업이 없어요.</p>}
      {jobs && jobs.length > 0 && (
        <table>
          <thead>
            <tr><th>만든 때</th><th>유저</th><th>종류</th><th>상태</th><th>걸린 시간</th><th>시도</th><th>실패 이유</th><th /></tr>
          </thead>
          <tbody>
            {jobs.map((j) => {
              const can = jobActions(j);
              return (
                <tr key={j.jobId}>
                  <td>{when(j.createdAt)}</td>
                  <td>{j.nickname}</td>
                  <td>{j.profile || j.jobType}{j.contentKey ? ` · ${j.contentKey}` : ''}</td>
                  <td>{statusLabel(j.status)}{j.cancelRequested ? ' (취소 요청)' : ''}{j.assetDisabled ? ' · 자산 꺼 둠' : ''}</td>
                  <td>{seconds(j.totalSeconds)}</td>
                  <td>{j.attemptCount} / 재생성 {j.userRetryCount}</td>
                  <td><small>{failureText(j)}</small></td>
                  <td className="row">
                    {can.retry && <button type="button" onClick={() => act('다시 돌리기', (r) => api.retry(j.jobId, r))}>다시</button>}
                    {can.cancel && <button type="button" className="ghost" onClick={() => act('취소', (r) => api.cancel(j.jobId, r))}>취소</button>}
                    {can.disable && <button type="button" className="ghost" onClick={() => act('자산 끄기', (r) => api.disableAsset(j.assetId, r))}>자산 끄기</button>}
                    {can.enable && <button type="button" className="ghost" onClick={() => act('자산 켜기', (r) => api.enableAsset(j.assetId, r))}>자산 켜기</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ContentReview({ api }) {
  const [status, setStatus] = useState('PENDING_REVIEW');
  const [items, setItems] = useState(null);
  const [open, setOpen] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.contentAssets('FISH', status).then((r) => setItems(r.assets)).catch((e) => setError(why(e)));
  }, [api, status]);
  useEffect(load, [load]);
  const [msg, act] = useReason(() => { setOpen(null); load(); });
  const show = (id) => api.contentAsset(id).then(setOpen).catch((e) => setError(why(e)));

  return (
    <section>
      <h3>물고기 3D 미리 만들기 — 2D · 3D 비교 승인</h3>
      <div className="row">
        {['PENDING_REVIEW', 'APPROVED', 'GENERATING', 'FAILED', 'REJECTED', 'DISABLED'].map((s) => (
          <button key={s} type="button" className={status === s ? '' : 'ghost'} onClick={() => setStatus(s)}>{contentLabel(s)}</button>
        ))}
      </div>
      {msg && <p className="muted">{msg}</p>}
      {error && <p className="error">{error}</p>}
      {items && items.length === 0 && <p className="muted">해당하는 결과가 없어요.</p>}
      {items && items.length > 0 && (
        <table>
          <thead><tr><th>어종</th><th>상태</th><th>만든 때</th><th>모델</th><th>실패 이유</th><th /></tr></thead>
          <tbody>
            {items.map((a) => (
              <tr key={a.assetId}>
                <td>{a.contentKey}</td>
                <td>{contentLabel(a.status)}</td>
                <td>{when(a.createdAt)}</td>
                <td><small>{a.modelName} {a.modelVersion}</small></td>
                <td><small>{failureText(a)}</small></td>
                <td><button type="button" className="ghost" onClick={() => show(a.assetId)}>비교</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {open && (
        <div className="card inner">
          <b>{open.contentKey}</b> <small>{contentLabel(open.status)} · {open.sourceKind} · 프롬프트 {open.promptVersion || '-'}</small>
          <div className="row">
            {open.sourceUrl && <figure><img className="thumb" src={open.sourceUrl} alt="2D 기준 그림" /><figcaption>2D 기준 그림</figcaption></figure>}
            {open.thumbnailUrl && <figure><img className="thumb" src={open.thumbnailUrl} alt="3D 미리보기" /><figcaption>3D 미리보기</figcaption></figure>}
          </div>
          <p><small>
            {open.modelUrl && <a href={open.modelUrl} target="_blank" rel="noreferrer">상세 GLB</a>}
            {open.lodUrl && <> · <a href={open.lodUrl} target="_blank" rel="noreferrer">월드 LOD GLB</a></>}
            {' '}· sha256 {open.modelSha256 ? `${open.modelSha256.slice(0, 12)}…` : '-'} · 2D 모델 {open.imageModel || '-'} ({open.imageModelLicense || '라이선스 없음'})
          </small></p>
          {open.prompt && <p><small>{open.prompt}</small></p>}
          <div className="row">
            {open.status === 'PENDING_REVIEW' && <button type="button" onClick={() => act('승인', (r) => api.approve(open.assetId, r))}>승인</button>}
            {open.status === 'PENDING_REVIEW' && <button type="button" className="ghost" onClick={() => act('반려', (r) => api.reject(open.assetId, r))}>반려</button>}
            {open.status === 'APPROVED' && <button type="button" className="ghost" onClick={() => act('끄기', (r) => api.disableContent(open.assetId, r))}>끄기 (기본 모양으로)</button>}
            {open.status === 'DISABLED' && <button type="button" className="ghost" onClick={() => act('다시 켜기', (r) => api.enableContent(open.assetId, r))}>다시 켜기</button>}
            <button type="button" className="ghost" onClick={() => setOpen(null)}>닫기</button>
          </div>
        </div>
      )}
    </section>
  );
}
