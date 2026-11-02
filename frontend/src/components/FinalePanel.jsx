import { useCallback, useEffect, useState } from 'react';
import { storyApi } from '../api/storyApi.js';
import { finaleEnding } from '../game/finaleEnding.js';

// 7막 '서울의 부자가 되다' 최종 자격 (서버 막 코드 ACT5 · 6장 다음이라 화면은 7막) (2번작업 8단계): 조건 7개의 지금 값 · 목표 · 막힌 이유. 판정과 보상은 서버가 한다.
// 모든 게임 최고 숙련은 게임별 레벨 목록(qualification.masteries)을 접어서 보여 준다.
const amount = (c) => `${Number(c.current || 0).toLocaleString()}/${Number(c.target || 0).toLocaleString()}${c.unit === 'Lv' ? '' : c.unit}`;

/** 게임별 숙련: 덜 오른 게임부터. 다 채운 게임은 ✅. */
export function MasteryList({ games }) {
  const sorted = [...games].sort((a, b) => Number(a.met) - Number(b.met) || a.level - b.level);
  return <details className="finale-mastery">
    <summary>게임별 숙련 보기</summary>
    <ul aria-label="게임별 숙련">
      {sorted.map((g) => <li key={g.gameId} className={g.met ? 'met' : 'todo'}>
        <span aria-hidden="true">{g.met ? '✅' : '🎮'}</span>
        <span>{g.title}</span>
        <small>Lv {g.level}</small>
        <progress max={g.targetXp || 1} value={Math.min(g.xp, g.targetXp || 1)} aria-label={`${g.title} 숙련`} />
      </li>)}
    </ul>
  </details>;
}

export function FinalePanelView({ data, busy = false, onComplete = () => {}, onReplay = () => {} }) {
  if (!data) return null;
  const q = data.qualification;
  if (data.completed) return <section className="finale-panel done" aria-label="본편 완료">
    <strong>🎬 본편 완료 · 서울에서 살아낸 나의 이야기</strong>
    <p>이제 자유 플레이예요. 엔딩은 언제든 다시 볼 수 있어요.</p>
    <button type="button" className="btn" onClick={onReplay}>엔딩 다시 보기</button>
  </section>;
  if (!q?.eligibleAct) return null;
  const done = q.conditions.filter((c) => c.met).length;
  return <section className="finale-panel" aria-label="7막 최종 조건">
    <header><strong>🌃 7막 · 서울의 부자가 되다</strong><small>최종 조건 {done}/{q.conditions.length}</small></header>
    <ul>
      {q.conditions.map((c) => <li key={c.code} className={c.met ? 'met' : 'todo'}>
        <span aria-hidden="true">{c.met ? '✅' : '⬜'}</span>
        <strong>{c.title}</strong>
        <small>{c.unit === 'Lv' ? `Lv ${c.current}/${c.target}` : amount(c)}</small>
        {!c.met && c.blocker && <em>{c.blocker}</em>}
        {c.code === 'GAME_MASTERY' && q.masteries?.length > 0 && <MasteryList games={q.masteries} />}
      </li>)}
    </ul>
    {q.qualified && (data.enabled
      ? <button type="button" className="btn green" disabled={busy} onClick={onComplete}>본편 완료하고 엔딩 보기</button>
      : <small>지금은 본편 완료를 잠시 멈췄어요. 진행 기록은 그대로 남아 있어요.</small>)}
  </section>;
}

/** 최종 자격 불러오기 · 본편 완료. enabled 가 꺼져 있으면 부르지 않는다. refreshKey 가 바뀌면 다시 판정한다 (서버가 조건을 채우면 FINALE 로 즉시 갱신). */
export function useFinale(enabled, refreshKey, api = storyApi) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(() => api.finale().then((view) => { setData(view); finaleEnding.sync(view); })
    .catch(() => setMessage('최종 조건을 불러오지 못했어요.')), [api]);
  useEffect(() => { if (enabled) void load(); }, [enabled, load, refreshKey]);
  const complete = async () => {
    setBusy(true);
    setMessage('');
    try {
      const result = await api.completeFinale();
      await load();
      // 서버가 완료 · 보상을 확정한 뒤에만 엔딩을 튼다
      finaleEnding.play(result.ending);
      if (result.newlyCompleted && result.ending?.rewardCoins) setMessage(`본편 완료 보상 +${Number(result.ending.rewardCoins).toLocaleString()}냥`);
    } catch (error) {
      setMessage(error?.message || '본편 완료를 처리하지 못했어요.');
    } finally {
      setBusy(false);
    }
  };
  return { data, busy, message, complete, replay: () => finaleEnding.play(data?.ending) };
}

/** 7막 패널 (단독 사용). */
export default function FinalePanel({ refreshKey, api = storyApi }) {
  const { data, busy, message, complete, replay } = useFinale(true, refreshKey, api);
  return <div className="finale-panel-wrap">
    <FinalePanelView data={data} busy={busy} onComplete={complete} onReplay={replay} />
    {message && <p role="status">{message}</p>}
  </div>;
}
