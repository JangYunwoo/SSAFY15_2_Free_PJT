import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { useStoryGates, autoMoveLockedProps } from './useStoryGates.js';

export default function MapSearch({ engine }) {
  const [query, setQuery] = useState('');
  const selected = useUi((state) => state.mapSelection);
  const [active, setActive] = useState(-1);
  const mapPick = useUi((s) => s.mapPick);
  const storyTutorial = useUi((s) => s.storyMapTutorial);
  const gates = useStoryGates();
  const results = engine?.searchMap(query) || [];
  const searching = !!query.trim() && !selected && !mapPick;
  const choose = (place) => {
    engine.focusMapPlace(place.id);
    setActive(-1);
  };
  const keyDown = (event) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); if (mapPick) engine.cancelMapPick(); else engine.toggleMap(); }
    else if (searching && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      setActive((index) => {
        const next = Math.max(0, Math.min(results.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
        requestAnimationFrame(() => document.getElementById(`map-result-${next}`)?.scrollIntoView({ block: 'nearest' }));
        return next;
      });
    } else if (event.key === 'Enter' && searching && results.length) {
      event.preventDefault(); choose(results[Math.max(0, active)]);
    }
  };
  return (
    <div className={`map-search${storyTutorial ? ' story-map-tutorial' : ''}`} onKeyDown={keyDown}>
      <div className="map-search-bar">
        <input aria-label="지도 요소 검색" type="search" placeholder="명소·상점·주민 검색 (예: DDP, 미용실, 김싸피)"
          autoComplete="off" spellCheck={false} value={query} disabled={!!storyTutorial}
          aria-controls={searching ? 'map-search-results' : undefined}
          onFocus={() => engine.stopMapMovement()}
          onChange={(event) => { setQuery(event.target.value); setActive(-1); engine.clearMapTarget(); engine.cancelMapPick(); }} />
        <button type="button" className="btn map-locate" aria-label="내 위치로 지도 이동" title="현재 확대 배율로 내 위치 보기"
          disabled={!!storyTutorial}
          onClick={() => engine.centerMapOnPlayer()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
            <path d="M12 1v4m0 14v4M1 12h4m14 0h4" />
          </svg><span>내 위치</span>
        </button>
        <button type="button" className="btn" disabled={!!storyTutorial} onClick={() => engine.toggleMap()}>닫기</button>
      </div>
      {storyTutorial && <p className="story-map-instruction" role="status">김싸피가 레미 위치를 골랐어요. 아래 강조된 버튼을 눌러 길 안내를 시작하세요.</p>}
      {!selected && !mapPick && !searching && <p className="shop-desc">지도의 장소를 누르거나 검색한 뒤 길 안내 또는 자동 이동을 선택하세요.</p>}
      {searching && <div className="map-search-results" id="map-search-results" aria-label="지도 검색 결과">
        <p role="status">{results.length ? `${results.length}곳 · 선택하면 지도에 표시해요` : '찾는 곳이 없어요. 다른 이름으로 검색해 보세요.'}</p>
        {results.map((place, index) => <button type="button" id={`map-result-${index}`} key={place.id}
          className={`map-search-result${index === active ? ' active' : ''}`} onClick={() => choose(place)}>
          <span>{place.cat}</span><b>{place.name}</b><small>위치 보기</small>
        </button>)}
      </div>}
      {selected && !mapPick && <div className="map-search-selected">
        <div role="status">📍 {selected.name} <span>{selected.cat}</span></div>
        <button type="button" disabled={storyTutorial && !storyTutorial.ready} className={`btn green${storyTutorial ? ' story-map-guide-button' : ''}`} onClick={() => engine.startNavigation(selected.id)}>{storyTutorial && !storyTutorial.ready ? '레미 위치 확인 중…' : '여기로 길 안내'}</button>
        {!storyTutorial && <button type="button" className="btn green" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.startAutoWalk(selected.id)}>{gates.autoMove ? '' : '🔒 '}여기로 자동 이동</button>}
      </div>}
      {mapPick && <div className={`map-search-selected map-pick${mapPick.error ? ' error' : ''}`}>
        <div role="status" aria-live="polite">
          {Number.isFinite(mapPick.x) && <>📍 {mapPick.name} {mapPick.snapped && <span>걸을 수 있는 가까운 길로 맞췄어요</span>}{mapPick.sea && <span>수상택시를 타고 가는 바다예요</span>}</>}
          {mapPick.error && <em>{mapPick.error}</em>}
        </div>
        <div className="map-pick-actions">
          {Number.isFinite(mapPick.x) && <button type="button" className="btn green" onClick={() => engine.confirmMapPick()}>{mapPick.sea ? '이곳으로 뱃길 안내' : '이곳으로 길 안내'}</button>}
          {Number.isFinite(mapPick.x) && <button type="button" className="btn green" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.confirmMapPick(true)}>{gates.autoMove ? '' : '🔒 '}{mapPick.sea ? '배로 자동 이동' : '이곳으로 자동 이동'}</button>}
          <button type="button" className="btn" onClick={() => engine.cancelMapPick()}>취소</button>
        </div>
      </div>}
      {!mapPick && !selected && !searching && <p className="map-pick-hint">지도를 눌러 가고 싶은 곳을 고를 수 있어요</p>}
    </div>
  );
}
