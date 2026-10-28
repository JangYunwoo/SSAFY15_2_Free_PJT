import { useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';
import { SurvivalRankingContent } from './SurvivalRankingPanel.jsx';
import { SEASON_RULE, seasonCaption } from '../game/gameSeasons.js';

// 🏆 폰 랭킹 앱: 미니게임별 랭킹 (서버) · 전체 / 이번 시즌
export function RankingApp({ engine }) {
  const rk = useUi((s) => s.ranking);
  const me = useUi((s) => s.player?.nickname);
  if (!rk) return <p className="phone-empty">불러오는 중…</p>;
  const season = rk.period === 'season';
  return (
    <div className="ranking-app">
      <select className="rank-select" aria-label="미니게임 고르기" value={rk.gameId} onChange={(e) => engine.openRanking(e.target.value)}>
        {engine.games().map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      {['survival', 'survivalcoop'].includes(rk.gameId) ? <SurvivalRankingContent key={rk.gameId} initialMode={rk.gameId === 'survival' ? 'solo' : 'coop'} /> : <>
        <div className="btn-row rank-period" role="group" aria-label="랭킹 기간">
          <button type="button" className={`btn ${season ? '' : 'green'}`} aria-pressed={!season} onClick={() => engine.openRanking(rk.gameId, 'all')}>전체</button>
          <button type="button" className={`btn ${season ? 'green' : ''}`} aria-pressed={season} onClick={() => engine.openRanking(rk.gameId, 'season')}>이번 시즌</button>
        </div>
        {season && <p className="rank-season">{seasonCaption(rk.season, rk.seasonEndsAt) || '이번 시즌'}<small>{SEASON_RULE}</small></p>}
        <RankingList list={rk.loading ? undefined : rk.list} me={me} online={rk.online} />
      </>}
    </div>
  );
}
