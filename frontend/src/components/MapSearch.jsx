import { useState } from 'react';
import { useUi } from '../game/ui.js';
import { useStoryGates, autoMoveLockedProps } from './useStoryGates.js';
import { useI18n } from '../i18n.js';
import { localizePlace } from '../i18n/content.js';

export default function MapSearch({ engine }) {
  const { language, t } = useI18n();
  const [query, setQuery] = useState('');
  const selected = useUi((state) => state.mapSelection);
  const [active, setActive] = useState(-1);
  const mapPick = useUi((s) => s.mapPick);
  const storyTutorial = useUi((s) => s.storyMapTutorial);
  const gates = useStoryGates();
  const results = (engine?.searchMap(query) || []).map((place) => localizePlace(place, language));
  const selectedPlace = localizePlace(selected, language);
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
        <input aria-label={t('mapSearchAria')} type="search" placeholder={t('mapSearchPlaceholder')}
          autoComplete="off" spellCheck={false} value={query} disabled={!!storyTutorial}
          aria-controls={searching ? 'map-search-results' : undefined}
          onFocus={() => engine.stopMapMovement()}
          onChange={(event) => { setQuery(event.target.value); setActive(-1); engine.clearMapTarget(); engine.cancelMapPick(); }} />
        <button type="button" className="btn map-locate" aria-label={t('mapMyLocationAria')} title={t('mapMyLocationTitle')}
          disabled={!!storyTutorial}
          onClick={() => engine.centerMapOnPlayer()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
            <path d="M12 1v4m0 14v4M1 12h4m14 0h4" />
          </svg><span>{t('mapMyLocation')}</span>
        </button>
        <button type="button" className="btn" disabled={!!storyTutorial} onClick={() => engine.toggleMap()}>{t('close')}</button>
      </div>
      {storyTutorial && <p className="story-map-instruction" role="status">{t('mapStoryInstruction')}</p>}
      {!selected && !mapPick && !searching && <p className="shop-desc">{t('mapSearchHelp')}</p>}
      {searching && <div className="map-search-results" id="map-search-results" aria-label={t('mapSearchResults')}>
        <p role="status">{results.length ? t('mapResultCount', { count: results.length }) : t('mapNoResults')}</p>
        {results.map((place, index) => <button type="button" id={`map-result-${index}`} key={place.id}
          className={`map-search-result${index === active ? ' active' : ''}`} onClick={() => choose(place)}>
          <span>{place.cat}</span><b>{place.name}</b><small>{t('mapViewLocation')}</small>
        </button>)}
      </div>}
      {selected && !mapPick && <div className="map-search-selected">
        <div role="status">📍 {selectedPlace.name} <span>{selectedPlace.cat}</span></div>
        <button type="button" disabled={storyTutorial && !storyTutorial.ready} className={`btn green${storyTutorial ? ' story-map-guide-button' : ''}`} onClick={() => engine.startNavigation(selected.id)}>{t(storyTutorial && !storyTutorial.ready ? 'mapCheckingRemi' : 'mapGuideSelected')}</button>
        {!storyTutorial && <button type="button" className="btn green" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.startAutoWalk(selected.id)}>{gates.autoMove ? '' : '🔒 '}{t('mapAutoMoveSelected')}</button>}
      </div>}
      {mapPick && <div className={`map-search-selected map-pick${mapPick.error ? ' error' : ''}`}>
        <div role="status" aria-live="polite">
          {Number.isFinite(mapPick.x) && <>📍 {localizePlace({ name: mapPick.name, cat: '', id: mapPick.name }, language).name} {mapPick.snapped && <span>{t('mapSnapped')}</span>}{mapPick.sea && <span>{t('mapSeaPick')}</span>}</>}
          {mapPick.error && <em>{englishContent(mapPick.error, { language, fallback: t('mapNavigationFailed') })}</em>}
        </div>
        <div className="map-pick-actions">
          {Number.isFinite(mapPick.x) && <button type="button" className="btn green" onClick={() => engine.confirmMapPick()}>{t(mapPick.sea ? 'mapBoatGuideHere' : 'mapGuideHere')}</button>}
          {Number.isFinite(mapPick.x) && <button type="button" className="btn green" {...autoMoveLockedProps(gates.autoMove)} onClick={() => engine.confirmMapPick(true)}>{gates.autoMove ? '' : '🔒 '}{t(mapPick.sea ? 'mapBoatAutoMove' : 'mapAutoMoveHere')}</button>}
          <button type="button" className="btn" onClick={() => engine.cancelMapPick()}>{t('cancel')}</button>
        </div>
      </div>}
      {!mapPick && !selected && !searching && <p className="map-pick-hint">{t('mapPickHint')}</p>}
    </div>
  );
}
