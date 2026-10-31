import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { finaleEnding, buildEndingScenes, endingSummary, FINALE_TITLE } from '../game/finaleEnding.js';

// 🎬 피날레 엔딩 창: 첫 튜토리얼 컷신과 같은 모양 (위아래 검은 띠 · 아래 자막 · 오른쪽 위 건너뛰기)
//  - 처음부터 건너뛸 수 있다 (Esc). 화면을 누르면 다음 장면.
//  - 장면 그림 묶음(FinaleScenes)을 못 불러오면 정적 요약으로 바꾼다. 어느 쪽이든 완료 · 보상은 서버에 이미 확정돼 있다.
//  - 끝까지 보면 WATCHED, 건너뛰면 SKIPPED, 대체 화면이면 FALLBACK 을 알린다. 폰 「엔딩」 앱에서 언제든 다시 본다.
const FinaleScene = lazy(() => import('./FinaleScenes.jsx'));

class SceneBoundary extends Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail?.(); }
  render() { return this.state.failed ? null : this.props.children; }
}

/** 정적 요약 (영상 대체 · 건너뛴 뒤 · 끝난 뒤 같은 화면) */
export function FinaleSummary({ snapshot, reason, onClose }) {
  const rows = endingSummary(snapshot);
  return (
    <div className="panel finale-summary" role="dialog" aria-modal="true" aria-labelledby="finale-summary-title">
      <b id="finale-summary-title">🎬 {FINALE_TITLE}</b>
      {reason && <p className="finale-summary-note">{reason}</p>}
      <ul>{rows.map((r) => <li key={r.id}><span aria-hidden="true">{r.badge}</span><strong>{r.title}</strong><small>{r.caption}</small></li>)}</ul>
      <p className="finale-summary-note">본편 완료와 보상은 이미 저장됐어요. 폰의 🎬 엔딩 앱에서 언제든 다시 볼 수 있어요.</p>
      <button type="button" className="btn green" autoFocus onClick={onClose}>자유 플레이 시작</button>
    </div>
  );
}

/** 컷신 한 장면 (화면만). Scene 은 장면 그림 컴포넌트 (없으면 그림 없이 자막만). */
export function FinaleEndingView({ scenes, index, onNext, onSkip, Scene, onSceneFail }) {
  const shot = scenes[index];
  if (!shot) return null;
  return (
    <div className="first-tut cutscene finale-ending" onClick={onNext}>
      {Scene && <SceneBoundary onFail={onSceneFail}><Suspense fallback={null}><Scene scene={shot.scene} n={index} /></Suspense></SceneBoundary>}
      <div className="ft-bar top" /><div className="ft-bar bottom" />
      <div key={`fade-${index}`} className="ft-fade" />
      {shot.badge && <div key={`badge-${index}`} className="ft-badge">{shot.badge} {shot.title}</div>}
      <div key={`cap-${index}`} className="ft-caption" role="status" aria-live="polite">
        <b>{FINALE_TITLE}</b>
        <div className="ft-line"><span className="ft-line-typed">{shot.caption}</span></div>
        <small className="ft-advance-hint">{index + 1}/{scenes.length} · 화면을 누르면 다음 장면</small>
      </div>
      <button type="button" className="ft-skip" onClick={(e) => { e.stopPropagation(); onSkip(); }}>건너뛰기<small> Esc</small></button>
    </div>
  );
}

export default function FinaleEnding() {
  const state = useSyncExternalStore(finaleEnding.subscribe, finaleEnding.get, finaleEnding.get);
  if (!state.open || !state.ending) return null;
  return <FinaleEndingPlayer key={state.ending.completedAt} snapshot={state.ending.snapshot} onClose={() => finaleEnding.close()} />;
}

/** 재생기: play → (끝 · 건너뛰기 · 실패) summary */
export function FinaleEndingPlayer({ snapshot, onClose, report = (s) => finaleEnding.report(s), Scene = FinaleScene }) {
  const scenes = useMemo(() => buildEndingScenes(snapshot), [snapshot]);
  const [index, setIndex] = useState(0);
  const [end, setEnd] = useState(null); // null(재생 중) · { reason }
  const reported = useRef(false);
  const finish = (status, reason) => {
    if (end) return;
    if (!reported.current) { reported.current = true; void report(status); }
    setEnd({ reason });
  };
  const next = () => (index + 1 >= scenes.length ? finish('WATCHED', null) : setIndex(index + 1));
  useEffect(() => {
    if (end) return undefined;
    const t = setTimeout(next, scenes[index]?.ms || 8_000);
    return () => clearTimeout(t);
  });
  useEffect(() => {
    if (end) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); finish('SKIPPED', null); } };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });
  if (end) return <div className="finale-ending-back"><FinaleSummary snapshot={snapshot} reason={end.reason} onClose={onClose} /></div>;
  return <FinaleEndingView scenes={scenes} index={index} onNext={next} onSkip={() => finish('SKIPPED', null)} Scene={Scene}
    onSceneFail={() => finish('FALLBACK', '엔딩 영상을 불러오지 못해 기록 요약으로 보여 드려요.')} />;
}
