import { useUi } from '../game/ui.js';
import { FILM_SAVEPOINTS } from '../game/filmingTimeline.js';
import { FILMING_ENABLED } from '../game/filmingEnabled.js';

// 저장 지점을 고른 뒤 U로 HUD를 숨기고 F9로 재생한다.
export default function FilmingPanel({ engine }) {
  const mode = useUi((state) => state.mode);
  const filming = useUi((state) => state.filming);
  if (!FILMING_ENABLED || !engine || mode !== 'world') return null;
  return <aside className="filming-panel" aria-label="촬영 장면 설정">
    <strong>🎬 지하철 촬영</strong>
    <div className="filming-savepoints" role="group" aria-label="시작 지점">
      {FILM_SAVEPOINTS.map((point) => <button key={point.id} type="button"
        className={filming.savepoint === point.id ? 'selected' : ''}
        disabled={filming.playing}
        onClick={() => engine.selectFilmingSavepoint(point.id)}>{point.label}</button>)}
    </div>
    <div className="filming-actions">
      <button type="button" onClick={() => engine.toggleFilmingUi()}>U · UI {filming.hidden ? '표시' : '숨김'}</button>
      <span className="filming-key">F9 · 재생</span>
    </div>
    <small>UI를 숨긴 뒤 F9 · ESC로 촬영 종료</small>
  </aside>;
}
