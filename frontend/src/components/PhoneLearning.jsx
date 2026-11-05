import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { learningApi } from '../api/learningApi.js';
import { newKey } from '../api/v1.js';
import { learningRemaining, learningSkew, nextTitleRemaining } from '../game/learningView.js';
import { invalidateDevelopmentTitles } from '../game/developmentTitles.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';

const why = (e) => localizedErrorMessage(e, i18n.t, 'phoneLearningLoadFailed');
const clock = (value) => value ? i18n.formatDate(new Date(value), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';
// learningView.durationLabel · remainingLabel 과 같은 모양 · 고른 언어로
const durationLabel = (minutes, t) => (minutes < 60 ? t('phoneLearningMinutes', { count: minutes }) : t('phoneLearningHours', { count: minutes / 60 }));
const remainingLabel = (ms, t) => {
  if (ms <= 0) return t('phoneLearningChecking');
  const total = Math.ceil(ms / 1000), h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  return h ? t('phoneLearningHoursMinutes', { hours: h, minutes: m }) : m ? t('phoneLearningMinutesSeconds', { minutes: m, seconds: s }) : t('phoneLearningSeconds', { count: s });
};

export function LearningApp({ engine }) {
  const account = useUi((s) => s.account);
  const { t } = useI18n();
  const onsite = useUi((s) => !!s.phone?.onsite);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const retry = useRef(new Map());

  const load = useCallback(async () => {
    try {
      const value = await learningApi.state();
      setData({ ...value, skew: learningSkew(value.serverNow) });
      setError('');
      engine.studyStatus?.(value);
    } catch (e) { setError(why(e)); }
  }, [engine]);

  useEffect(() => { if (account) load(); }, [account, load]);
  useEffect(() => { const id = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    if (!data?.session || data.session.status !== 'STARTED') return undefined;
    const delay = learningRemaining(data.session, Date.now() + data.skew);
    const id = setTimeout(load, Math.min(Math.max(300, delay + 300), 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [data, load]);

  const mutate = async (id, action) => {
    if (busy) return;
    const key = retry.current.get(id) || newKey();
    retry.current.set(id, key); setBusy(true); setError('');
    try {
      const value = await action(key);
      retry.current.delete(id);
      setData({ ...value, skew: learningSkew(value.serverNow) });
      engine.studyStatus?.(value);
      if (value.claimedXp) { invalidateDevelopmentTitles(); engine.learningClaimed?.(value.claimedXp, value.title, value.giftItem); }
    } catch (e) {
      if (e?.status) retry.current.delete(id);
      setError(why(e));
      if (e?.status === 409) await load();
    } finally { setBusy(false); }
  };

  if (!account) return <p className="phone-empty">{t('phoneLearningLoginRequired')}</p>;
  if (!data) return <p className="phone-empty">{error || t('phoneLearningLoading')}</p>;
  const session = data.session;
  const now = Date.now() + data.skew + tick * 0;
  const left = learningRemaining(session, now);
  const nextXp = nextTitleRemaining(data.nextTitle);
  return (
    <div className="learning-app">
      <section className="learning-profile">
        <span>💻</span><div><small>{t('phoneLearningCurrentTitle')}</small><b>{data.title}</b><em>{t('phoneLearningDevXp', { xp: data.developmentXp.toLocaleString() })}</em></div>
      </section>
      <div className="learning-daily">
        <b>{t('phoneLearningToday', { earned: data.daily.earnedAndReserved, cap: data.daily.cap })}</b>
        <progress max={data.daily.cap} value={data.daily.earnedAndReserved} />
        <small>{t('phoneLearningRemainingXp', { xp: data.daily.remaining })}</small>
      </div>
      {session ? <section className={`learning-session ${session.status.toLowerCase()}`}>
        <h3>{session.status === 'COMPLETED' ? t('phoneLearningDone') : t('phoneLearningInProgress')}</h3>
        <dl>
          <div><dt>{t('phoneLearningDuration')}</dt><dd>{durationLabel(session.durationMinutes, t)}</dd></div>
          <div><dt>{t('phoneLearningStart')}</dt><dd>{clock(session.startedAt)}</dd></div>
          <div><dt>{t('phoneLearningEnds')}</dt><dd>{clock(session.completesAt)}</dd></div>
          <div><dt>{t('phoneLearningLeft')}</dt><dd>{session.status === 'COMPLETED' ? t('phoneLearningComplete') : remainingLabel(left, t)}</dd></div>
          <div><dt>{t('phoneLearningReward')}</dt><dd>{session.rewardXp} XP</dd></div>
        </dl>
        {session.status === 'COMPLETED' && <button type="button" className="btn primary" disabled={busy}
          onClick={() => mutate(`claim:${session.id}`, (key) => learningApi.claim(session.id, key))}>{t('phoneLearningClaim')}</button>}
      </section> : <section className="learning-options">
        <h3>{onsite ? t('phoneLearningChoose') : t('phoneLearningOnsiteOnly')}</h3>
        {data.options.map((option) => <button type="button" key={option.durationMinutes} disabled={!onsite || busy || data.daily.remaining <= 0}
          onClick={() => mutate(`start:${option.durationMinutes}`, (key) => learningApi.start(option.durationMinutes, key))}>
          <b>{durationLabel(option.durationMinutes, t)}</b><span>{t('phoneLearningBaseXp', { xp: option.baseXp })}</span>
        </button>)}
      </section>}
      {data.nextTitle && nextXp !== null && <p className="phone-hint">{t('phoneLearningNextTitle', { title: data.nextTitle.title, xp: nextXp })}</p>}
      {error && <p className="learning-error" role="alert">{error}</p>}
    </div>
  );
}
