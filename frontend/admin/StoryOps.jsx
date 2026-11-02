import { useCallback, useEffect, useState } from 'react';
import { moveOptions, moveTarget } from './storyChapters.js';
import { statusLabel, storyStep } from './adminWords.js';
import { askConfirm } from './adminDialog.js';

// 메인 스토리 운영 (문종빈/1031/2번작업.md 9단계): 지금 막 · 단계, 막힌 이유, 증빙 원장, 예상 다음 행동,
// 막별 신규 진입 스위치, 보상 없는 단계 재시작 · 이동 (감사 로그).
const why = (e) => e?.message || '요청에 실패했어요';

export default function StoryOps({ player, api, onDone }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [showEvidence, setShowEvidence] = useState(false);
  const load = useCallback(() => {
    api.inspectMainStory(player.id)
      .then((d) => { setData(d); setError(''); })
      .catch((e) => setError(why(e)));
  }, [api, player.id]);
  useEffect(load, [load]);

  if (error) return <section className="story-admin"><h3>메인 스토리 운영</h3><p className="muted">{error}</p></section>;
  if (!data) return null;

  const move = async () => {
    const body = moveTarget(target);
    const reasonText = reason.trim();
    if (!body) { setMsg('옮길 단계를 골라 주세요.'); return; }
    if (!reasonText) { setMsg('기록용 작업 사유를 입력해 주세요.'); return; }
    if (!(await askConfirm(`${player.nickname} 님을 ${target} 로 옮길까요?\n고른 단계와 그 뒤 단계 완료 기록만 지우고, 보상은 주지도 회수하지도 않아요.`))) return;
    setBusy(true); setMsg('');
    api.moveMainStory(player.id, body, reasonText)
      .then((r) => { setReason(''); setMsg(r.changed ? '옮겼습니다.' : '이미 그 자리예요. 바꾼 것이 없습니다.'); load(); return onDone?.(); })
      .catch((e) => setMsg(why(e)))
      .finally(() => setBusy(false));
  };

  const ev = data.evidence || {};
  const biz = data.business || {};
  return (
    <section className="story-admin">
      <h3>메인 스토리 운영</h3>
      <dl>
        <dt>지금 막</dt><dd><b>{data.actTitle}</b> <code>{data.act}</code>{data.epilogueChallenge && ' · 에필로그 도전'}</dd>
        <dt>장 · 단계</dt><dd>{data.chapter}장 · {storyStep(data.step)} <small className="muted"><code>{data.step}</code></small> ({statusLabel(data.status)})</dd>
        <dt>콘텐츠 여권</dt><dd>{data.passport.done}/{data.passport.total}</dd>
        <dt>사업</dt><dd>{biz.sector ? `${biz.sector} · 정산 ${biz.settlements}회 · 흑자 ${biz.profitable}회 · 순이익 ${biz.cumulativeNetProfit}냥` : '없음'}</dd>
        <dt>예상 다음 행동</dt><dd>{data.nextAction}</dd>
      </dl>
      <h4>막힌 이유</h4>
      {data.blockers.length === 0 ? <p className="muted">없음</p> : (
        <ul>{data.blockers.map((b) => <li key={b.code}><code>{b.code}</code> {b.message}</li>)}</ul>
      )}
      <h4>막별 신규 진입 스위치</h4>
      <p className="story-flags">{Object.entries(data.flags).map(([k, on]) => (
        <span key={k} className={on ? 'plus' : 'minus'}>{k} {on ? 'ON' : 'OFF'} </span>
      ))}</p>
      <small className="muted">스위치는 서버 환경 변수(STORY_ACT*_ENABLED)로 바꿔요. 끄면 그 막으로 새로 넘어가는 것만 막고 기록은 그대로예요.</small>
      <button type="button" className="ghost" onClick={() => setShowEvidence((v) => !v)}>{showEvidence ? '증빙 원장 숨기기' : '증빙 원장 보기'}</button>
      {showEvidence && (
        <div className="scroll-x"><table className="player-table">
          <thead><tr><th>종류</th><th>코드</th><th>증빙</th><th>시각</th></tr></thead>
          <tbody>
            {(ev.stepCompletions || []).map((r) => <tr key={`s-${r.step}`}><td>단계 {r.chapter}장</td><td>{r.step}</td><td><small>{r.evidence}</small></td><td>{r.at}</td></tr>)}
            {(ev.passportEntries || []).map((r) => <tr key={`p-${r.item}`}><td>여권</td><td>{r.item}</td><td><small>{r.type} · {r.id}</small></td><td>{r.at}</td></tr>)}
            {(ev.rewardClaims || []).map((r) => <tr key={`r-${r.code}`}><td>보상</td><td>{r.code}</td><td><small>{r.type} · {r.operation}</small></td><td>{r.at}</td></tr>)}
          </tbody>
        </table></div>
      )}
      <h4>단계 재시작 · 이동 (보상 없음)</h4>
      <div className="row">
        <select value={target} disabled={busy} onChange={(e) => { setTarget(e.target.value); setMsg(''); }} aria-label="옮길 단계">
          <option value="">옮길 단계 고르기</option>
          {moveOptions(data.moveTargets).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <input value={reason} maxLength={500} disabled={busy} placeholder="작업 사유 (감사 로그 기록 필수)"
          onChange={(e) => { setReason(e.target.value); setMsg(''); }} />
        <button type="button" className="primary" disabled={busy} onClick={move}>옮기기</button>
      </div>
      {msg && <p role="status" className="muted">{msg}</p>}
    </section>
  );
}
