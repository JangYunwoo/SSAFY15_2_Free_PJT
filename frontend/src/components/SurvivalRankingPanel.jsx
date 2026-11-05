import { useEffect, useState } from 'react';
import { ui, useUi } from '../game/ui.js';
import { survivalApi } from '../api/survivalApi.js';
import { seasonCaption } from '../game/gameSeasons.js';
import { localizedErrorMessage, useI18n } from '../i18n.js';

const clock = (n, t) => t('rankingClock', { minutes: Math.floor(n / 60), seconds: n % 60 });
// gameSeasons.seasonCaption 과 같은 칸 (한국 시간) · 고른 언어로
const pad = (n) => String(n).padStart(2, '0');
const caption = (season, endsAt, t, language) => {
  if (language !== 'en' || season == null) return seasonCaption(season, endsAt);
  const end = endsAt ? new Date(endsAt) : null;
  if (!end || Number.isNaN(end.getTime())) return t('rankingSeason', { season });
  const kst = new Date(end.getTime() + 9 * 3600_000);
  return t('rankingSeasonUntil', { season, month: kst.getUTCMonth() + 1, day: kst.getUTCDate(), time: `${pad(kst.getUTCHours())}:${pad(kst.getUTCMinutes())}` });
};
export function SurvivalRankingContent({ initialMode = 'solo', initialParticipants = 2 }) {
  const player = useUi((s) => s.player?.id);
  const { language, t } = useI18n();
  const [mode, setMode] = useState(initialMode), [participants, setParticipants] = useState(initialParticipants);
  const [period, setPeriod] = useState('weekly'), [retry, setRetry] = useState(0);
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let current = true;
    setState({ loading: true });
    if (player) survivalApi.rankings({ mode, participants, period }).then((data) => {
      if (current) setState({ data });
    }).catch((error) => { if (current) setState({ error: localizedErrorMessage(error, t, 'phoneLoadFailed') }); });
    return () => { current = false; };
  }, [player, mode, participants, period, retry]);
  return <div className="survival-ranking-content">
    <div className="survival-rank-filters">
      <div className="btn-row" role="group" aria-label={t('rankingSurvivalMode')}>
        <button type="button" className={`btn ${mode === 'solo' ? 'green' : ''}`} aria-pressed={mode === 'solo'} onClick={() => setMode('solo')}>{t('rankingSolo')}</button>
        <button type="button" className={`btn ${mode === 'coop' ? 'green' : ''}`} aria-pressed={mode === 'coop'} onClick={() => setMode('coop')}>{t('rankingCoop')}</button>
      </div>
      {mode === 'coop' && <select aria-label={t('rankingParticipants')} value={participants} onChange={(e) => setParticipants(Number(e.target.value))}>
        {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{t('rankingParticipantsOption', { count: n })}</option>)}
      </select>}
      <select aria-label={t('rankingPeriod')} value={period} onChange={(e) => setPeriod(e.target.value)}><option value="weekly">{t('rankingWeekly')}</option><option value="season">{t('rankingThisSeason')}</option><option value="all">{t('rankingAll')}</option></select>
    </div>
    <p className="survival-rank-rule">{t('rankingScoreRule')}<br />{t('rankingWeeklyRule')}</p>
    {period === 'season' && state.data?.season != null && <p className="survival-rank-rule">{caption(state.data.season, state.data.periodEnd, t, language)}<br />{t('rankingSeasonRule')} {t('rankingCoopSeasonRule')}</p>}
    {!player ? <p role="status">{t('rankingGuest')}</p> : state.loading ? <p role="status">{t('rankingLoading')}</p> : state.error ? <div role="status"><p>{state.error}</p><button className="btn" onClick={() => setRetry((n) => n + 1)}>{t('rankingRetry')}</button></div> : <>
      <div className="survival-my-rank">{state.data.me ? t('rankingMyBest', { rank: state.data.me.rank, score: state.data.me.score.toLocaleString() }) : t('rankingNoMine')}</div>
      <div className="survival-ranking-list" tabIndex={0} aria-label={t('rankingListLabel')}>
        {!state.data.items.length ? <p>{t('rankingFirstRecord')}</p> : state.data.items.map((r) => <div key={r.id} className={`survival-ranking-row ${r.mine ? 'mine' : ''}`}>
          <b className="survival-rank-number">{r.rank}</b><div><strong>{r.nickname}{r.mine ? t('rankingMe') : ''}</strong><small>{t('rankingRowStats', { time: clock(r.seconds, t), kills: r.kills, bosses: r.bosses })}</small></div><b>{r.score.toLocaleString()}<small>{t('rankingPoints')}</small></b>
        </div>)}
      </div>
    </>}
    <details className="survival-reward-guide"><summary>{t('rankingRewardGuide')}</summary><p>{t('rankingRewardRule', { cap: state.data?.dailyCap ?? 3000 })}</p><p>{t('rankingRewardFairness')}</p></details>
  </div>;
}

export default function SurvivalRankingPanel() {
  const selection = useUi((s) => s.survivalRanking);
  const { t } = useI18n();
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
    <div className="survival-ranking-heading"><h2 id="survivalRankingTitle">{t('rankingSurvivalTitle')}</h2><button className="btn" onClick={() => ui.set({ survivalRanking: null })}>{t('phoneClose')}</button></div>
    <SurvivalRankingContent initialMode={selection.mode} initialParticipants={selection.participants} />
  </section></div>;
}
