import { useCallback, useEffect, useState } from 'react';
import { call } from '../src/api/v1.js';
import {
  OVERVIEW_REFRESH_MS, hasIslandSync, islandSyncCards, levelClass, levelLabel, nodeCards, nodeTitle, shouldRefresh, sortedWarnings,
} from './opsOverview.js';

// 운영 상태 한 화면 (9번 2-e): 꺼진 기능 스위치 빨간 띠 → 경고 목록 → 노드 × 칸 카드 격자.
// 10초마다 다시 부르되 브라우저 탭이 안 보이면 건너뛴다. 등급은 서버가 정한다 (화면은 색만).

const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-');

function OpsCell({ c }) {
  return (
    <div className={`ops-cell ${c.level ? levelClass(c.level) : ''}`}>
      <small className="muted">{c.label}</small>
      <strong>{c.text}</strong>
      {c.sub && <small className="muted">{c.sub}</small>}
    </div>
  );
}

export default function OpsOverview({ onOpenTab, battleTabReady = false }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    call('GET', '/admin/ops/overview').then((r) => { setData(r); setError(''); }).catch((e) => setError(e?.message || '운영 개요를 불러오지 못했어요.'));
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (shouldRefresh()) load(); }, OVERVIEW_REFRESH_MS);
    const onVisible = () => { if (shouldRefresh()) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  if (!data) return <section><h3>운영 개요</h3>{error ? <p className="error">{error}</p> : <p>불러오는 중…</p>}</section>;
  const warnings = sortedWarnings(data.warnings);
  const off = data.featureSwitchesOff || [];
  return (
    <section className="ops-overview">
      <h3>
        운영 개요 <span className={`ops-badge ${levelClass(data.status)}`}>{levelLabel(data.status)}</span>
        <small className="muted"> {when(data.generatedAt)} · 10초마다</small>
      </h3>
      {error && <p className="error">{error} (마지막 값 표시 중)</p>}
      {data.maintenance?.active && (
        <div className="maint-banner" role="alert">🛠️ 점검 중 · {when(data.maintenance.startsAt)} ~ {when(data.maintenance.endsAt)} (예상)</div>
      )}
      {off.length > 0 && (
        <div className="maint-banner" role="alert">
          ⛔ 꺼진 기능: {off.map((s) => `${s.code} (${s.description})`).join(' · ')}
        </div>
      )}
      {warnings.length > 0 && (
        <ul className="ops-warnings">
          {warnings.map((w, i) => (
            <li key={`${w.node}-${w.code}-${i}`} className={levelClass(w.level)}>
              <b>{levelLabel(w.level)}</b> {w.message} <small>({w.node === 'self' ? '이 서버' : w.node} · {w.code})</small>
            </li>
          ))}
        </ul>
      )}
      {(data.nodes || []).map((node) => (
        <div key={node.url} className={`card inner ops-node ${levelClass(node.status)}`}>
          <b>{nodeTitle(node)} · {node.ok ? levelLabel(node.status) : `응답 없음${node.error ? ` (${node.error})` : ''}`}{node.draining ? ' · drain 중' : ''}</b>
          {node.ok && (
            <div className="ops-grid">
              {nodeCards(node).map((c) => <OpsCell key={c.key} c={c} />)}
            </div>
          )}
          {node.ok && hasIslandSync(node) && (
            <>
              <small className="muted">섬 동기화 (14번 T8 · 카운터는 이 서버가 켜진 뒤 누적)</small>
              <div className="ops-grid">
                {islandSyncCards(node).map((c) => <OpsCell key={c.key} c={c} />)}
              </div>
            </>
          )}
        </div>
      ))}
      <p className="muted">
        NPC 대화: {data.npc ? `${data.npc.control ?? '-'} · 차단기 ${data.npc.breaker ?? '-'}${data.npc.relayMode ? ` · 릴레이 ${data.npc.relayCount ?? 0}대` : ''}` : '-'}
        {' · '}섬 인원 {data.islandOnline ?? '-'}
        {' · '}배틀 방 {data.battle?.rooms ?? '-'} · 인원 {data.battle?.players ?? '-'}{' '}
        {battleTabReady && onOpenTab
          ? <button type="button" className="ghost" onClick={() => onOpenTab(data.battle?.adminTab || 'battle')}>배틀 관리 화면으로</button>
          : <small>(배틀 상세 화면은 준비 중)</small>}
      </p>
    </section>
  );
}
