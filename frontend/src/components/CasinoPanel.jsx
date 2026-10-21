import { useUi } from '../game/ui.js';

export default function CasinoPanel({ engine }) {
  const state = useUi((s) => s.casino);
  const coins = useUi((s) => s.player?.coins ?? 0);
  if (!state) return null;
  const reels = state.reels || ['?', '?', '?'];
  return <><div id="casinoScrim" aria-hidden="true" /><section id="casinoPanel" className="panel" role="dialog" aria-modal="true" aria-label="강원 아일랜드 카지노 777">
    <div className="shop-head">
      <h2>🎰 크림슨 카지노 · 777</h2>
      <button type="button" className="btn shop-x" disabled={state.busy} onClick={() => engine?.closeCasino()}>닫기</button>
    </div>
    {state.loading ? <p>게임 규칙을 불러오는 중…</p> : state.wager == null
      ? <p role="alert">{state.error || '카지노를 열 수 없어요.'}</p>
      : <>
        <p className="casino-rules">개발 테스트 규칙 · 1회 {state.wager.toLocaleString()}벨 · 7-7-7 당첨 {state.jackpot.toLocaleString()}벨 · 다른 조합 0벨</p>
        <div className="casino-reels" aria-label={`결과 ${reels.join(' ')}`}>{reels.map((digit, i) => <span key={i}>{state.busy ? '◆' : digit}</span>)}</div>
        <p className="casino-result" aria-live="polite">{state.busy ? '릴을 돌리는 중…' : state.payout == null ? '777을 맞혀 보세요!' : state.payout > 0 ? `잭팟! +${state.payout.toLocaleString()}벨` : '이번에는 당첨되지 않았어요'}</p>
        <p>보유 벨 {coins.toLocaleString()}개</p>
        {state.error && <p role="alert" className="casino-error">{state.error}</p>}
        <button type="button" className="btn green casino-spin" disabled={state.busy || coins < state.wager} onClick={() => engine?.spinCasino()}>
          {state.busy ? '결과 확인 중…' : coins < state.wager ? '벨이 모자라요' : `${state.wager.toLocaleString()}벨로 돌리기`}
        </button>
      </>}
  </section></>;
}
