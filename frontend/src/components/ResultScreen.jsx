import { ui, useUi } from '../game/ui.js';
import RankingList from './RankingList.jsx';
import { useI18n } from '../i18n.js';

// 미니게임 결과: 점수 · 최고 기록 · 받은 냥 · 이 게임 랭킹
export default function ResultScreen({ engine }) {
  const { t } = useI18n();
  const r = useUi((s) => s.result);
  const me = useUi((s) => s.player?.nickname);
  if (!r) return null;
  return (
    <section id="resultScreen" className="screen">
      <div className="panel result-panel">
        <h2>{r.title}</h2>
        <div className="result-rows">
          <div id="resultRows">{r.rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
          <div>{t('resultScore')} <b>{r.score}</b> <span id="rBest">{r.settlement ? null : r.isBest ? t('resultBest') : t('resultBestWas', { best: r.best })}</span></div>
          <div className="earn"><i className="coin" /> +<b>{r.coins}</b>{t('resultNyang')}</div>
        </div>
        {r.taste ? <p className="notice">{r.tasteMessage}</p> : <div className="result-rank">
          <h3>🏆 {t('resultRanking')} {r.myRank ? <small>{t('resultMyRank', { rank: r.myRank })}</small> : null}</h3>
          {['survival', 'survivalcoop'].includes(r.id) ? <button className="btn green" onClick={() => ui.set({ survivalRanking: { mode: r.id === 'survival' ? 'solo' : 'coop', participants: r.settlement?.participants || 2 } })}>{t('resultRankingButton')}</button> : <RankingList list={r.ranking} me={me} online={r.online} />}
        </div>}
        <div className="btn-row">
          {!r.taste && <button type="button" className="btn" onClick={() => engine.retry()}>{t('resultRetry')}</button>}
          <button type="button" className="btn big green" onClick={() => engine.exitMini()}>{t('resultBackToTown')}</button>
        </div>
      </div>
    </section>
  );
}
