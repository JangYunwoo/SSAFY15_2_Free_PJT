import { useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import { capacityLines } from './adminApi.js';
import { why } from './adminFormat.js';
import { TABS } from './adminNav.js';
import OpsOverview from './OpsOverview.jsx';
import Term from './Term.jsx';

// 운영 상태: 서버 노드 · 기능 스위치 · AI 생성 대기열

export default function Ops({ onOpenTab }) {
  const [ops, setOps] = useState(null);
  const [funnel, setFunnel] = useState(null);
  const [nodes, setNodes] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    call('GET', '/admin/ops/status').then(setOps).catch((e) => setError(why(e)));
    call('GET', '/admin/analytics/funnel').then(setFunnel).catch((e) => setError(why(e)));
    call('GET', '/admin/ops/nodes').then((r) => setNodes(r.nodes)).catch(() => setNodes([]));
  }, []);
  return (
    <section>
      <OpsOverview onOpenTab={onOpenTab} battleTabReady={TABS.some(([id]) => id === 'battle')} />
      {error && <p className="error">{error}</p>}
      <p className="muted">기능 끄기 · 켜기는 <button type="button" className="link" onClick={() => onOpenTab?.('switches')}>기능 스위치</button> 탭에 모았어요.</p>
      <h3>서버 노드 · 방 소유</h3>
      {!nodes ? <p>불러오는 중…</p> : (
        <table>
          <thead><tr><th>노드</th><th>상태</th><th>역할</th><th>색</th><th><Term k="drain" /></th><th>방</th><th>게임별 방 (소유)</th><th>서버 한도 (사용/한도)</th></tr></thead>
          <tbody>
            {nodes.map((n) => (
              <tr key={n.url}>
                <td>{n.url}</td>
                <td>{n.ok ? '정상' : `응답 없음${n.error ? ` (${n.error})` : ''}`}</td>
                <td>{n.roles ?? '-'}</td>
                <td>{n.color ?? '-'}</td>
                <td>{n.draining ? '중' : '-'}</td>
                <td>{n.rooms ?? '-'}</td>
                <td>{Object.entries(n.games || {}).map(([g, c]) => `${g} ${c}${n.owned?.[g] ? ` [${n.owned[g].map((id) => String(id).slice(0, 8)).join(', ')}]` : ''}`).join(' · ') || '-'}</td>
                <td>{capacityLines(n.capacity).map((l) => <div key={l.server} className={l.full ? 'error' : undefined}>{l.text}</div>)}{!n.capacity || !Object.keys(n.capacity).length ? '-' : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>AI Worker · 생성 대기열</h3>
      <pre>{ops ? JSON.stringify(ops, null, 2) : '불러오는 중…'}</pre>
      <h3>차량 생성 퍼널 (최근 7일)</h3>
      <pre>{funnel ? JSON.stringify(funnel.funnel, null, 2) : '불러오는 중…'}</pre>
    </section>
  );
}

