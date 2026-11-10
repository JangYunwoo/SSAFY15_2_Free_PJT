import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import { useI18n } from '../i18n.js';
import { localizePlace } from '../i18n/content.js';

// 🚕 폰 택시 앱: 검색 → 가까운 순 목록 → 골라서 냥 내고 이동 (T 키로도 바로 열림)
export function CabApp({ engine }) {
  const cab = useUi((s) => s.cab);
  const { language, t } = useI18n();
  const inputRef = useRef(null), listRef = useRef(null);
  useEffect(() => { if (cab) setTimeout(() => inputRef.current?.focus(), 0); }, [!!cab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { listRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }, [cab?.sel]);
  if (!cab) return <p className="phone-empty">{t('phoneLoading')}</p>;
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); engine.phoneApp(null); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); engine.cabMove(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); engine.rideCab(); }
  };
  return (
    <div className="cab-app">
      <p className="phone-hint">{t('phoneCabHint')}</p>
      {cab.propertyError&&<p role="status">{cab.propertyError}</p>}
      <input id="cabSearch" ref={inputRef} type="text" placeholder={t('phoneCabSearchPlaceholder')} autoComplete="off" spellCheck={false}
        aria-label={t('phoneCabSearchLabel')} value={cab.query} onChange={(e) => engine.cabQuery(e.target.value)} onKeyDown={onKey} />
      <div className="cab-list" ref={listRef}>
        {cab.list.length ? cab.list.map((d, i) => { const place = localizePlace(d, language); return (
          <button key={`${d.cat}-${d.parcelId||d.name}`} type="button" className={`cab-row${i === cab.sel ? ' sel' : ''}`} disabled={d.near || d.poor || d.unplaced} onClick={() => engine.rideCab(i)}>
            <em className={`cat-${d.cat}`}>{place.cat}</em><b>{place.name}</b>
            <span>{d.unplaced ? t('phoneCabUnplaced') : d.near ? t('phoneCabNear') : d.poor ? t('phoneCabPoor') : t('phoneCabSeconds', { count: d.secs })}</span>{!d.free&&<i className="coin" />}<strong>{d.free ? t('phoneCabFree') : d.fare}</strong>
          </button>
        ); }) : <p className="cab-empty">{t('phoneCabEmpty')}</p>}
      </div>
    </div>
  );
}
