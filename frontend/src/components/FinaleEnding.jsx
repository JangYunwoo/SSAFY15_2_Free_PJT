import { Component, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { finaleEnding, endingSummary, FINALE_TITLE, bindFinaleEscape } from '../game/finaleEnding.js';
import { buildFinaleRecap, REEL_MS } from '../game/finaleReel.js';
import { useUi } from '../game/ui.js';
import FinaleReel from './FinaleReel.jsx';

// 🎬 피날레 창: 약 5초 애니메이션(지금까지 한 일 → 성공한 지금 모습) → 기록 요약 카드 (1101 #22)
//  - 첫 튜토리얼 컷신과 같은 모양 (위아래 검은 띠 · 오른쪽 위 건너뛰기). 처음부터 건너뛸 수 있다 (Esc).
//  - 그림 묶음(FinaleReel)을 못 불러오면 기록 요약으로 바꾼다. 완료 · 보상은 서버에 이미 확정돼 있다.
//  - 5막 본편 엔딩이면 끝까지 본 WATCHED · 건너뛴 SKIPPED · 대체 화면 FALLBACK 을 알린다.
//  - 요약 카드에서 다시 보기 · 폰 「엔딩」 앱 · 미션 카드에서 언제든 다시 본다.
//  - 그림 묶음은 따로 떼지 않는다 (1102 "엔딩 트레일러 나올 때 튕긴다"): 따로 떼면 재배포 뒤 열어 둔 화면이 지워진 파일을 찾다 실패하고,
//    chunkReload 가 그 실패를 받아 페이지를 새로 고친다 → 엔딩이 나오는 순간 시작 화면으로 튕김. 쓰는 것(avatarFace · Portrait)은 이미 본 묶음에 있어 작다.
//  - Esc 는 창이 먼저 받는다 (capture). 안 그러면 섬 엔진이 같은 Esc 로 "시작 화면으로 돌아갈까요?" 창을 연다.

class ReelBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const prefersReducedMotion = () => {
  try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches; } catch { return false; }
};

/** 요약 카드 (애니메이션 뒤 · 불러오기 실패 대체 화면). story = 6장 피날레 · ending = 5막 본편 엔딩 */
export function FinaleSummary({ snapshot, mode = 'ending', reason, onClose, onReplay }) {
  const rows = mode === 'ending' ? endingSummary(snapshot)
    : buildFinaleRecap(snapshot).chips.map((c) => ({ id: c.id, badge: c.icon, title: c.text, caption: null }));
  return (
    <div className="panel finale-summary" role="dialog" aria-modal="true" aria-labelledby="finale-summary-title">
      <b id="finale-summary-title">🎬 {FINALE_TITLE}</b>
      {reason && <p className="finale-summary-note">{reason}</p>}
      <ul>{rows.map((r) => <li key={r.id}><span aria-hidden="true">{r.badge}</span><strong>{r.title}</strong>{r.caption && <small>{r.caption}</small>}</li>)}</ul>
      <p className="finale-summary-note">{mode === 'ending'
        ? '본편 완료와 보상은 이미 저장됐어요. 폰의 🎬 엔딩 앱에서 언제든 다시 볼 수 있어요.'
        : '메인 스토리를 모두 끝냈어요. 폰의 🎬 엔딩 앱에서 언제든 다시 볼 수 있어요.'}</p>
      <div className="finale-summary-actions">
        {onReplay && <button type="button" className="btn" onClick={onReplay}>다시 보기</button>}
        <button type="button" className="btn green" autoFocus onClick={onClose}>{mode === 'ending' ? '자유 플레이 시작' : '계속하기'}</button>
      </div>
    </div>
  );
}

/** 애니메이션 화면 (화면만). Reel 은 그림 컴포넌트 (없으면 글자만). */
export function FinaleReelView({ recap, look, onSkip, Reel, onReelFail, reducedMotion = false }) {
  return (
    <div className={`first-tut cutscene finale-ending${reducedMotion ? ' reduced' : ''}`} style={{ '--reel-ms': `${REEL_MS}ms` }}>
      {Reel && <ReelBoundary onFail={onReelFail}><Reel recap={recap} look={look} reducedMotion={reducedMotion} /></ReelBoundary>}
      <div className="ft-bar top" /><div className="ft-bar bottom" />
      <p className="finale-sr" role="status" aria-live="polite">{recap.title} · {recap.subtitle} · {recap.chips.map((c) => c.text).join(', ')}</p>
      <div className="finale-progress" aria-hidden="true"><i /></div>
      <button type="button" className="ft-skip" onClick={(e) => { e.stopPropagation(); onSkip(); }}>건너뛰기<small> Esc</small></button>
    </div>
  );
}

export default function FinaleEnding() {
  const state = useSyncExternalStore(finaleEnding.subscribe, finaleEnding.get, finaleEnding.get);
  const player = useUi((s) => s.player);
  if (!state.open || !state.stats) return null;
  return <FinaleEndingPlayer key={state.playId} mode={state.mode} stats={state.stats} look={player?.look} nickname={player?.nickname}
    onClose={() => finaleEnding.close()} report={state.mode === 'ending' ? (s) => finaleEnding.report(s) : null} />;
}

/** 재생기: reel(5초) → (끝 · 건너뛰기 · 실패) 요약 카드 → 다시 보기 */
export function FinaleEndingPlayer({ mode = 'ending', stats, look, nickname, onClose, report = null, Reel = FinaleReel, reducedMotion = prefersReducedMotion() }) {
  const recap = useMemo(() => buildFinaleRecap(stats, { nickname }), [stats, nickname]);
  const [run, setRun] = useState(0);
  const [end, setEnd] = useState(null); // null(재생 중) · { reason }
  const reported = useRef(false);
  const finish = (status, reason) => {
    setEnd((cur) => cur || { reason });
    if (report && !reported.current) { reported.current = true; void report(status); }
  };
  useEffect(() => {
    if (end) return bindFinaleEscape(globalThis, () => onClose?.()); // 요약 카드: Esc = 닫기 (섬의 나가기 창으로 새지 않게)
    const t = setTimeout(() => finish('WATCHED', null), REEL_MS);
    const unbind = bindFinaleEscape(globalThis, () => finish('SKIPPED', null));
    return () => { clearTimeout(t); unbind(); };
  }, [end, run]); // eslint-disable-line react-hooks/exhaustive-deps
  if (end) {
    return <div className="finale-ending-back"><FinaleSummary snapshot={stats} mode={mode} reason={end.reason} onClose={onClose}
      onReplay={end.reason ? null : () => { setEnd(null); setRun((n) => n + 1); }} /></div>;
  }
  return <FinaleReelView key={run} recap={recap} look={look} Reel={Reel} reducedMotion={reducedMotion} onSkip={() => finish('SKIPPED', null)}
    onReelFail={() => finish('FALLBACK', '피날레 애니메이션을 불러오지 못해 기록 요약으로 보여 드려요.')} />;
}
