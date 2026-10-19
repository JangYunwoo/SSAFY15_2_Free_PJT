import { useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';

// 🏆 미니게임별 랭킹 (서버)
export default function RankingPanel({ engine }) {
  const rk = useUi((s) => s.ranking);
  const me = useUi((s) => s.player?.nickname);
  if (!rk || !engine) return null;
  const games = engine.games();
  return (
    <div id="rankingPanel" className="panel">
      <h2>🏆 서울섬 랭킹</h2>
      <select className="rank-select" value={rk.gameId} onChange={(e) => engine.openRanking(e.target.value)}>
        {games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      <RankingList list={rk.loading ? undefined : rk.list} me={me} online={rk.online} />
      <div className="btn-row"><button type="button" className="btn" onClick={() => engine.closeRanking()}>닫기 (Esc)</button></div>
    </div>
  );
}
