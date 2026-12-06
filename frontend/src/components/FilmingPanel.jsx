import { useUi } from '../game/ui.js';
import { FILM_SAVEPOINTS } from '../game/filmingTimeline.js';
import { FILMING_ENABLED } from '../game/filmingEnabled.js';
import { filmingDistanceLimitLabel, filmingPerformanceRows } from '../game/filmingPerformance.js';

export default function FilmingPanel({ engine }) {
  const mode = useUi((state) => state.mode);
  const filming = useUi((state) => state.filming);
  if (!FILMING_ENABLED || !engine || mode !== 'world' || filming.panel === 'none') return null;
  if (filming.panel === 'performance') {
    const performance = filming.performance;
    return <aside className="filming-panel performance-panel" aria-label="렌더링 성능">
      <strong>📊 렌더링 성능</strong>
      <dl className="performance-metrics">
        {filmingPerformanceRows(performance).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <button type="button" aria-pressed={filming.distanceLimitEnabled !== false}
        onClick={() => engine.toggleFilmingDistanceLimit()}>
        {filmingDistanceLimitLabel(filming.distanceLimitEnabled)}
      </button>
      <span className="filming-panel-shortcut">F2 · 패널 숨기기</span>
    </aside>;
  }
  return <aside className="filming-panel" aria-label="촬영 장면 설정">
    <strong>🎬 지하철 촬영</strong>
    <span className="filming-panel-shortcut">F2 · 성능 패널로 전환</span>
    <div className="filming-savepoints" role="group" aria-label="시작 지점">
      {FILM_SAVEPOINTS.map((point) => <button key={point.id} type="button"
        className={filming.savepoint === point.id ? 'selected' : ''}
        disabled={filming.playing}
        onClick={() => engine.selectFilmingSavepoint(point.id)}>{point.label}</button>)}
    </div>
    <div className="filming-actions" aria-label="촬영 조작 안내">
      <span>U · UI 숨김/표시</span>
      <span>F9 · 장면 재생</span>
      <span>F4 · 녹화 시작/종료</span>
      <div className="filming-camera-row">
        <span>F7 · 자유 카메라 켜기/끄기</span>
        <label className="filming-camera-speed">
          <input type="number" min="0" max="360" step="1" inputMode="numeric"
            aria-label="방향키 회전 속도"
            value={filming.lookSpeed ?? '80'}
            onChange={(event) => engine.setFilmingLookSpeed(event.target.value)}
            onBlur={() => engine.normalizeFilmingLookSpeed()} />
          <span>°/초</span>
        </label>
      </div>
      <div className="filming-settings">
        <label className="filming-time-setting">
          <span>시간 설정</span>
          <input type="time" aria-label="촬영 시간" value={filming.time ?? ''}
            onChange={(event) => engine.setFilmingTime(event.target.value)} />
        </label>
        <button type="button" onClick={() => engine.toggleFilmingSnow()}>
          {filming.snowOverride === true ? '눈 끄기' : '눈 켜기'}
        </button>
      </div>
    </div>
  </aside>;
}
