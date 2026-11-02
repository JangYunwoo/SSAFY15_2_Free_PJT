import { useEffect, useMemo, useState } from 'react';
import { call } from '../src/api/v1.js';
import { generationAdminApi, metricRows } from './generationAdmin.js';
import Term from './Term.jsx';

// ============================================================
//  AI 생성 지표 (8번 5단계) — 프로필별 걸린 시간 평균 · p95, 실패율 · 재시도율, 지금 대기열, GPU 대기열 상한 제안
//  운영 상태 탭과 AI 생성 탭에 같이 보인다.
// ============================================================

export default function GenerationMetrics() {
  const api = useMemo(() => generationAdminApi(call), []);
  const [hours, setHours] = useState(24);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    api.metrics(hours).then(setData).catch((e) => setError(e?.message || '요청에 실패했어요'));
  }, [api, hours]);

  const rows = data ? metricRows(data) : [];
  const cap = data?.queueCapacity;
  return (
    <section>
      <h3>AI 생성 지표 (프로필별)</h3>
      <div className="row">
        {[1, 24, 168].map((h) => (
          <button key={h} type="button" className={hours === h ? '' : 'ghost'} onClick={() => setHours(h)}>
            {h === 1 ? '1시간' : h === 24 ? '24시간' : '7일'}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">불러오는 중…</p>}
      {data && (
        <table>
          <thead>
            <tr><th>종류</th><th>만든 수</th><th>성공</th><th>실패율</th><th><abbr className="term" title="AI가 만든 모양이 품질 검사에서 떨어져, 기본 차 모양에 그림 색만 입혀 대신 준 비율이에요. 높으면 AI가 실제로는 잘 못 만들고 있다는 뜻이에요." tabIndex={0}>기본 모양으로 대신 준 비율</abbr></th><th>재시도율</th><th>걸린 시간 평균 · <Term k="p95" /></th><th>실행 평균 · p95</th><th>지금 대기 · 실행</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.profile}>
                <td>{r.label}</td>
                <td>{r.total}</td>
                <td>{r.succeeded}</td>
                <td>{r.failureRate}</td>
                <td>{r.fallbackRate}</td>
                <td>{r.retryRate}</td>
                <td>{r.total_}</td>
                <td>{r.run}</td>
                <td>{r.queue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {cap && (
        <p className="muted">
          GPU 대기열 상한: 지금 {cap.configuredMaxQueueDepth}건
          {cap.suggestedMaxQueueDepthPerGpu != null
            ? ` · 제안(GPU 1장, ${Math.round(cap.acceptableWaitSeconds / 60)}분 안) ${cap.suggestedMaxQueueDepthPerGpu}건 (실행 p95 ${cap.gpuJobP95Seconds}초)`
            : ' · 제안 없음 (GPU 실측 없음)'}
          {' '}· GPU 메모리: worker 보고 없음
        </p>
      )}
    </section>
  );
}
