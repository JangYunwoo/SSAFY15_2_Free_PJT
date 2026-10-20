import { useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';

// 미니게임 결과: 점수 · 최고 기록 · 받은 벨 · 이 게임 랭킹
export default function ResultScreen({ engine }) {
  const r = useUi((s) => s.result);
  const me = useUi((s) => s.player?.nickname);
  if (!r) return null;
  if (r.multi) return ( // 여럿이 한 판: 순위·보상은 서버가 정한 그대로
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>내 점수 <b>{r.score}</b></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>벨 <small>(서버가 한 번만 지급)</small></div>
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => engine.retry()}>게임방 목록</button>
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>서울섬으로 돌아가기</button>
        </div>
      </div>
    </section>
  );
  return (
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>점수 <b>{r.score}</b> <span id="rBest">{r.isBest ? '최고 기록!' : `(최고 ${r.best})`}</span></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>벨</div>
        </div>
        <div className="result-rank">
          <h3>🏆 랭킹 {r.myRank ? <small>내 순위 {r.myRank}위</small> : null}</h3>
          <RankingList list={r.ranking} me={me} online={r.online} />
        </div>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => engine.retry()}>다시 하기</button>
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>서울섬으로 돌아가기</button>
        </div>
      </div>
    </section>
  );
}
