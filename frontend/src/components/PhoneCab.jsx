import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';

// 🚕 폰 택시 앱: 검색 → 가까운 순 목록 → 골라서 냥 내고 이동 (T 키로도 바로 열림)
export function CabApp({ engine }) {
  const cab = useUi((s) => s.cab);
  const inputRef = useRef(null), listRef = useRef(null);
  useEffect(() => { if (cab) setTimeout(() => inputRef.current?.focus(), 0); }, [!!cab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { listRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }, [cab?.sel]);
  if (!cab) return <p className="phone-empty">불러오는 중…</p>;
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); engine.phoneApp(null); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); engine.cabMove(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); engine.rideCab(); }
  };
  return (
    <div className="cab-app">
      <p className="phone-hint">어디로 갈까요? · 내 부동산 앞까지 무료</p>
      {cab.propertyError&&<p role="status">{cab.propertyError}</p>}
      <input id="cabSearch" ref={inputRef} type="text" placeholder="목적지 검색 (예: 남산, 롯데, 강남역)" autoComplete="off" spellCheck={false}
        aria-label="택시 목적지 검색" value={cab.query} onChange={(e) => engine.cabQuery(e.target.value)} onKeyDown={onKey} />
      <div className="cab-list" ref={listRef}>
        {cab.list.length ? cab.list.map((d, i) => (
          <button key={`${d.cat}-${d.parcelId||d.name}`} type="button" className={`cab-row${i === cab.sel ? ' sel' : ''}`} disabled={d.near || d.poor || d.unplaced} onClick={() => engine.rideCab(i)}>
            <em className={`cat-${d.cat}`}>{d.cat}</em><b>{d.name}</b>
            <span>{d.unplaced?'위치 등록 전':d.near ? '바로 근처' : d.poor ? '냥 모자람' : `${d.secs}초`}</span>{!d.free&&<i className="coin" />}<strong>{d.free?'무료':d.fare}</strong>
          </button>
        )) : <p className="cab-empty">찾는 곳이 없어요</p>}
      </div>
    </div>
  );
}
