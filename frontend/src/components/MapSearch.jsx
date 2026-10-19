import { useState } from 'react';

export default function MapSearch({ engine }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [active, setActive] = useState(-1);
  const results = engine?.searchMap(query) || [];
  const searching = !!query.trim() && !selected;
  const choose = (place) => {
    engine.focusMapPlace(place.id);
    setSelected(place); setActive(-1);
  };
  const keyDown = (event) => {
    event.stopPropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') { event.preventDefault(); engine.toggleMap(); }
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
    <div className="map-search" onKeyDown={keyDown}>
      <div className="map-search-bar">
        <input aria-label="지도 요소 검색" type="search" placeholder="명소·미니게임·상점 검색 (예: DDP, 축구, 미용실)"
          autoComplete="off" spellCheck={false} value={query}
          aria-controls={searching ? 'map-search-results' : undefined}
          onFocus={() => engine.stopMapMovement()}
          onChange={(event) => { setQuery(event.target.value); setSelected(null); setActive(-1); engine.clearMapTarget(); }} />
        <button type="button" className="btn" onClick={() => engine.toggleMap()}>닫기</button>
      </div>
      {searching && <div className="map-search-results" id="map-search-results" aria-label="지도 검색 결과">
        <p role="status">{results.length ? `${results.length}곳 · 선택하면 지도에 표시해요` : '찾는 곳이 없어요. 다른 이름으로 검색해 보세요.'}</p>
        {results.map((place, index) => <button type="button" id={`map-result-${index}`} key={place.id}
          className={`map-search-result${index === active ? ' active' : ''}`} onClick={() => choose(place)}>
          <span>{place.cat}</span><b>{place.name}</b><small>위치 보기</small>
        </button>)}
      </div>}
      {selected && <div className="map-search-selected">
        <div role="status">📍 {selected.name} <span>{selected.cat}</span></div>
        <button type="button" className="btn green" onClick={() => engine.startNavigation(selected.id)}>여기로 길 안내</button>
      </div>}
    </div>
  );
}
