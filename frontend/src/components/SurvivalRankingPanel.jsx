import { useEffect, useState } from 'react';
import { ui, useUi } from '../game/ui.js';
import { survivalApi } from '../api/survivalApi.js';
import { SEASON_RULE, seasonCaption } from '../game/gameSeasons.js';

const clock = (n) => `${Math.floor(n / 60)}분 ${n % 60}초`;
export function SurvivalRankingContent({ initialMode = 'solo', initialParticipants = 2 }) {
  const player = useUi((s) => s.player?.id);
  const [mode, setMode] = useState(initialMode), [participants, setParticipants] = useState(initialParticipants);
  const [period, setPeriod] = useState('weekly'), [retry, setRetry] = useState(0);
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let current = true;
    setState({ loading: true });
    if (player) survivalApi.rankings({ mode, participants, period }).then((data) => {
      if (current) setState({ data });
    }).catch((error) => { if (current) setState({ error: error.message }); });
    return () => { current = false; };
  }, [player, mode, participants, period, retry]);
  return <div className="survival-ranking-content">
    <div className="survival-rank-filters">
      <div className="btn-row" role="group" aria-label="서바이벌 모드">
        <button type="button" className={`btn ${mode === 'solo' ? 'green' : ''}`} aria-pressed={mode === 'solo'} onClick={() => setMode('solo')}>싱글</button>
        <button type="button" className={`btn ${mode === 'coop' ? 'green' : ''}`} aria-pressed={mode === 'coop'} onClick={() => setMode('coop')}>멀티 · 팀 기록</button>
      </div>
      {mode === 'coop' && <select aria-label="랭킹 시작 인원" value={participants} onChange={(e) => setParticipants(Number(e.target.value))}>
        {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}인 시작</option>)}
      </select>}
      <select aria-label="랭킹 기간" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="weekly">이번 주</option><option value="season">이번 시즌</option><option value="all">전체</option></select>
    </div>
    <p className="survival-rank-rule">생존 1초 +1점 · 처치 +2점 · 보스 격파 +500점<br />주간 기록은 한국시간 월요일 오전 5시부터 집계해요.</p>
    {period === 'season' && state.data?.season != null && <p className="survival-rank-rule">{seasonCaption(state.data.season, state.data.periodEnd)}<br />{SEASON_RULE} 멀티는 인원 상관없이 내 최고 팀 기록으로 겨뤄요.</p>}
    {!player ? <p role="status">로그인하면 랭킹과 서버 보상을 이용할 수 있어요. 손님은 연습만 가능해요.</p> : state.loading ? <p role="status">기록을 불러오는 중…</p> : state.error ? <div role="status"><p>{state.error}</p><button className="btn" onClick={() => setRetry((n) => n + 1)}>다시 불러오기</button></div> : <>
      <div className="survival-my-rank">{state.data.me ? `내 최고 기록 · ${state.data.me.rank}위 · ${state.data.me.score.toLocaleString()}점` : '아직 이 조건에 해당하는 내 기록이 없어요.'}</div>
      <div className="survival-ranking-list" tabIndex={0} aria-label="서바이벌 순위 목록">
        {!state.data.items.length ? <p>첫 번째 생존 기록을 남겨 보세요!</p> : state.data.items.map((r) => <div key={r.id} className={`survival-ranking-row ${r.mine ? 'mine' : ''}`}>
          <b className="survival-rank-number">{r.rank}</b><div><strong>{r.nickname}{r.mine ? ' (나)' : ''}</strong><small>{clock(r.seconds)} · 처치 {r.kills} · 보스 {r.bosses}</small></div><b>{r.score.toLocaleString()}<small>점</small></b>
        </div>)}
      </div>
    </>}
    <details className="survival-reward-guide"><summary>벨 보상 안내</summary><p>활동 30초당 10벨 · 기여한 보스 격파당 50벨 · 매일 첫 60초 이상 정상 완료 시 100벨. 한 판 최대 500벨이며 하루 게임 보상 한도는 {state.data?.dailyCap ?? 3000}벨이에요.</p><p>전투나 구조에 기여하며 조작한 시간만 인정돼요. 강화 선택·기절·대기 시간과 중도 이탈은 보상에서 제외해요. 멀티 랭킹은 전원이 30초 이상 활동하고 끝까지 참가해야 저장돼요. 같은 팀은 최고 기록 한 개만 표시해요.</p></details>
  </div>;
}

export default function SurvivalRankingPanel() {
  const selection = useUi((s) => s.survivalRanking);
  const mode = useUi((s) => s.mode);
  const player = useUi((s) => s.player?.id);
  useEffect(() => { ui.set({ survivalRanking: null }); }, [mode, player]);
  useEffect(() => {
    if (!selection) return;
    const previous = document.activeElement;
    const dialog = document.getElementById('survivalRankingDialog'); dialog?.focus();
    const key = (event) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); ui.set({ survivalRanking: null }); }
      if (event.key === 'Tab') {
        const nodes = [...dialog.querySelectorAll('button, select, summary, [tabindex="0"]')];
        const first = nodes[0], last = nodes.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('keydown', key, true); previous?.isConnected && previous.focus(); };
  }, [selection]);
  if (!selection) return null;
  return <div className="survival-ranking-overlay"><section id="survivalRankingDialog" className="panel survival-ranking-panel" role="dialog" aria-modal="true" aria-labelledby="survivalRankingTitle" tabIndex={-1}>
    <div className="survival-ranking-heading"><h2 id="survivalRankingTitle">서바이벌 랭킹</h2><button className="btn" onClick={() => ui.set({ survivalRanking: null })}>닫기</button></div>
    <SurvivalRankingContent initialMode={selection.mode} initialParticipants={selection.participants} />
  </section></div>;
}
