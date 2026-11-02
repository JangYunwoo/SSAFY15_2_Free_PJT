import { useCallback, useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { learningApi } from '../api/learningApi.js';
import { newKey } from '../api/v1.js';
import { durationLabel, learningRemaining, learningSkew, nextTitleRemaining, remainingLabel } from '../game/learningView.js';
import { invalidateDevelopmentTitles } from '../game/developmentTitles.js';

const why = (e) => e?.message || '학습 정보를 불러오지 못했어요.';
const clock = (value) => value ? new Date(value).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-';

export function LearningApp({ engine }) {
  const account = useUi((s) => s.account);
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

  if (!account) return <p className="phone-empty">로그인하면 멀티캠퍼스에서 공부할 수 있어요.</p>;
  if (!data) return <p className="phone-empty">{error || '학습 정보를 불러오는 중…'}</p>;
  const session = data.session;
  const now = Date.now() + data.skew + tick * 0;
  const left = learningRemaining(session, now);
  const nextXp = nextTitleRemaining(data.nextTitle);
  return (
    <div className="learning-app">
      <section className="learning-profile">
        <span>💻</span><div><small>현재 칭호</small><b>{data.title}</b><em>개발 경험치 {data.developmentXp.toLocaleString()}</em></div>
      </section>
      <div className="learning-daily">
        <b>오늘 {data.daily.earnedAndReserved} / {data.daily.cap} XP</b>
        <progress max={data.daily.cap} value={data.daily.earnedAndReserved} />
        <small>남은 획득 가능 경험치 {data.daily.remaining}</small>
      </div>
      {session ? <section className={`learning-session ${session.status.toLowerCase()}`}>
        <h3>{session.status === 'COMPLETED' ? '학습 완료!' : '학습 진행 중'}</h3>
        <dl>
          <div><dt>선택 시간</dt><dd>{durationLabel(session.durationMinutes)}</dd></div>
          <div><dt>시작</dt><dd>{clock(session.startedAt)}</dd></div>
          <div><dt>완료 예정</dt><dd>{clock(session.completesAt)}</dd></div>
          <div><dt>남은 시간</dt><dd>{session.status === 'COMPLETED' ? '완료' : remainingLabel(left)}</dd></div>
          <div><dt>받을 경험치</dt><dd>{session.rewardXp} XP</dd></div>
        </dl>
        {session.status === 'COMPLETED' && <button type="button" className="btn primary" disabled={busy}
          onClick={() => mutate(`claim:${session.id}`, (key) => learningApi.claim(session.id, key))}>경험치 수령</button>}
      </section> : <section className="learning-options">
        <h3>{onsite ? '학습 시간을 선택하세요' : '강의실 컴퓨터에서 시작할 수 있어요'}</h3>
        {data.options.map((option) => <button type="button" key={option.durationMinutes} disabled={!onsite || busy || data.daily.remaining <= 0}
          onClick={() => mutate(`start:${option.durationMinutes}`, (key) => learningApi.start(option.durationMinutes, key))}>
          <b>{durationLabel(option.durationMinutes)}</b><span>기본 {option.baseXp} XP</span>
        </button>)}
      </section>}
      {data.nextTitle && nextXp !== null && <p className="phone-hint">다음 칭호 ‘{data.nextTitle.title}’까지 {nextXp} XP</p>}
      {error && <p className="learning-error" role="alert">{error}</p>}
    </div>
  );
}
