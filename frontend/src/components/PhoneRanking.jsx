import { useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';
import { SurvivalRankingContent } from './SurvivalRankingPanel.jsx';

// 🏆 폰 랭킹 앱: 미니게임별 랭킹 (서버)
export function RankingApp({ engine }) {
  const rk = useUi((s) => s.ranking);
  const me = useUi((s) => s.player?.nickname);
  if (!rk) return <p className="phone-empty">불러오는 중…</p>;
  return (
    <div className="ranking-app">
      <select className="rank-select" aria-label="미니게임 고르기" value={rk.gameId} onChange={(e) => engine.openRanking(e.target.value)}>
        {engine.games().map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      {['survival', 'survivalcoop'].includes(rk.gameId) ? <SurvivalRankingContent key={rk.gameId} initialMode={rk.gameId === 'survival' ? 'solo' : 'coop'} /> : <RankingList list={rk.loading ? undefined : rk.list} me={me} online={rk.online} />}
    </div>
  );
}
