import { useCallback, useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import GenerationMetrics from './GenerationMetrics.jsx';
import {
  PROFILES, STATUSES, failureText, generationAdminApi, jobActions, seconds, statusLabel,
} from './generationAdmin.js';
import { askText } from './adminDialog.js';

// ============================================================
//  AI 생성 (8번 공통 생성 플랫폼) — 모든 종류의 작업 검색 · 실패 이유 · 재시도 · 취소 · 자산 끄기
//  모두 사유 필수 · 감사 로그. 물고기 3D 승인은 '낚시 · 도감' 탭 (FishModelReview.jsx).
// ============================================================

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const why = (e) => e?.message || '요청에 실패했어요';

function useReason(onDone) {
  const [msg, setMsg] = useState('');
  const act = async (label, fn) => {
    const reason = await askText(`${label} — 사유 (기록용, 꼭 써 주세요)`, '');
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
