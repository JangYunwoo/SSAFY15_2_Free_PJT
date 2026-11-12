import { useEffect, useRef, useState } from 'react';
import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import { englishContent, localizePlace } from '../i18n/content.js';

export default function MapSearch({ engine }) {
  const { language, t } = useI18n();
  const [query, setQuery] = useState('');
  const selected = useUi((state) => state.mapSelection);
  const [active, setActive] = useState(-1);
  const mapPick = useUi((s) => s.mapPick);
  const admin = useUi((s) => s.account?.role === 'ADMIN');
  const teleportPrompt = admin && !!mapPick?.adminTeleport;
  const cancelTeleport = useRef(null);
  useEffect(() => { if (teleportPrompt) cancelTeleport.current?.focus({ preventScroll: true }); }, [teleportPrompt, mapPick?.x, mapPick?.z]);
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
    <div className="map-search" onKeyDown={keyDown}>
      <div className="map-search-bar">
        <input aria-label={t('mapSearchAria')} type="search" placeholder={t('mapSearchPlaceholder')}
          autoComplete="off" spellCheck={false} value={query}
          aria-controls={searching ? 'map-search-results' : undefined}
          onFocus={() => engine.stopMapMovement()}
          onChange={(event) => { setQuery(event.target.value); setActive(-1); engine.clearMapTarget(); engine.cancelMapPick(); }} />
        <button type="button" className="btn map-locate" aria-label={t('mapMyLocationAria')} title={t('mapMyLocationTitle')}
          onClick={() => engine.centerMapOnPlayer()}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
            <path d="M12 1v4m0 14v4M1 12h4m14 0h4" />
          </svg><span>{t('mapMyLocation')}</span>
        </button>
        <button type="button" className="btn" onClick={() => engine.toggleMap()}>{t('close')}</button>
      </div>
      {!selected && !mapPick && !searching && <p className="shop-desc">{t('mapSearchHelp')}</p>}
      {searching && <div className="map-search-results" id="map-search-results" aria-label={t('mapSearchResults')}>
        <p role="status">{results.length ? t('mapResultCount', { count: results.length }) : t('mapNoResults')}</p>
        {results.map((place, index) => <button type="button" id={`map-result-${index}`} key={place.id}
          className={`map-search-result${index === active ? ' active' : ''}`} onClick={() => choose(place)}>
          <span>{localizePlace(place, language).cat}</span><b>{localizePlace(place, language).name}</b><small>{t('mapViewLocation')}</small>
        </button>)}
      </div>}
      {selected && !mapPick && <div className="map-search-selected">
        <div role="status">📍 {localizePlace(selected, language).name} <span>{localizePlace(selected, language).cat}</span></div>
        <button type="button" className="btn green" onClick={() => engine.startNavigation(selected.id)}>{t('mapGuideSelected')}</button>
        <button type="button" className="btn green" onClick={() => engine.startAutoWalk(selected.id)}>{t('mapAutoMoveSelected')}</button>
      </div>}
      {mapPick && <div className={`map-search-selected map-pick${mapPick.error ? ' error' : ''}`}
        role={teleportPrompt ? 'alertdialog' : undefined} aria-labelledby={teleportPrompt ? 'map-teleport-title' : undefined}>
        <div role="status" aria-live="polite">
            {teleportPrompt && <strong id="map-teleport-title">{t(mapPick.sea ? 'adminMapTeleportBoatTitle' : 'adminMapTeleportTitle')}</strong>}
          {Number.isFinite(mapPick.x) && <>{teleportPrompt ? `📍 ${mapPick.x.toFixed(1)}, ${mapPick.z.toFixed(1)}` : <>📍 {localizePlace({ name: mapPick.name, cat: '', id: mapPick.name }, language).name}</>} {mapPick.snapped && <span>{t('mapSnapped')}</span>}{mapPick.sea && <span>{t('mapSeaPick')}</span>}</>}
          {mapPick.error && <em>{englishContent(mapPick.error, { language, fallback: t('mapNavigationFailed') })}</em>}
        </div>
        <div className="map-pick-actions">
          {teleportPrompt && Number.isFinite(mapPick.x) && <button type="button" className="btn green" disabled={mapPick.busy} onClick={() => engine.confirmAdminMapTeleport()}>{t(mapPick.busy ? 'adminMapTeleportPending' : 'adminMapTeleportMove')}</button>}
          {!mapPick.adminTeleport && Number.isFinite(mapPick.x) && <button type="button" className="btn green" onClick={() => engine.confirmMapPick()}>{t('mapGuideHere')}</button>}
          {!mapPick.adminTeleport && Number.isFinite(mapPick.x) && <button type="button" className="btn green" onClick={() => engine.confirmMapPick(true)}>{t('mapAutoMoveHere')}</button>}
          <button ref={cancelTeleport} type="button" className="btn" disabled={mapPick.busy} onClick={() => engine.cancelMapPick()}>{t('cancel')}</button>
        </div>
      </div>}
      {!mapPick && !selected && !searching && <p className="map-pick-hint">{t(admin ? 'adminMapTeleportHint' : 'mapPickHint')}</p>}
    </div>
  );
}
