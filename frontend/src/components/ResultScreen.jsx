import { ui, useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';

// 미니게임 결과: 점수 · 최고 기록 · 받은 냥 · 이 게임 랭킹
export default function ResultScreen({ engine }) {
  const r = useUi((s) => s.result);
  const me = useUi((s) => s.player?.nickname);
  if (!r) return null;
  return (
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>점수 <b>{r.score}</b> <span id="rBest">{r.settlement ? null : r.isBest ? '최고 기록!' : `(최고 ${r.best})`}</span></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>냥</div>
        </div>
        {r.taste ? <p className="notice">{r.tasteMessage}</p> : <div className="result-rank">
          <h3>🏆 랭킹 {r.myRank ? <small>내 순위 {r.myRank}위</small> : null}</h3>
          {['survival', 'survivalcoop'].includes(r.id) ? <button className="btn green" onClick={() => ui.set({ survivalRanking: { mode: r.id === 'survival' ? 'solo' : 'coop', participants: r.settlement?.participants || 2 } })}>랭킹 · 내 최고 기록 보기</button> : <RankingList list={r.ranking} me={me} online={r.online} />}
        </div>}
        <div className="btn-row">
          {!r.taste && <button type="button" className="btn" onClick={() => engine.retry()}>다시 하기</button>}
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>동글서울로 돌아가기</button>
        </div>
      </div>
    </section>
  );
}
