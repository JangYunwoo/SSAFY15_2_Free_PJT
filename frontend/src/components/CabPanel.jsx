import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';

// 택시 부르기: 검색 → 가까운 순 목록 → 골라서 벨 내고 이동
export default function CabPanel({ engine }) {
  const cab = useUi((s) => s.cab);
  const inputRef = useRef(null), listRef = useRef(null);
  useEffect(() => { if (cab) setTimeout(() => inputRef.current?.focus(), 0); }, [!!cab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { listRef.current?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' }); }, [cab?.sel]);
  if (!cab) return null;
  const onKey = (e) => {
    if (e.key === 'Escape') engine.closeCab();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); engine.cabMove(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); engine.rideCab(); }
  };
  return (
    <div id="cabPanel" className="panel">
      <h2>🚕 택시 부르기</h2>
      <p className="subway-sub">어디로 갈까요? · 걸어서 10초 거리마다 10벨</p>
      <input id="cabSearch" ref={inputRef} type="text" placeholder="목적지 검색 (예: 남산, 롯데, 강남역, 낚시)" autoComplete="off" spellCheck={false}
        value={cab.query} onChange={(e) => engine.cabQuery(e.target.value)} onKeyDown={onKey} />
      <div className="cab-list" ref={listRef}>
        {cab.list.length ? cab.list.map((d, i) => (
          <button key={`${d.cat}-${d.name}`} type="button" className={`cab-row${i === cab.sel ? ' sel' : ''}`} disabled={d.near || d.poor} onClick={() => engine.rideCab(i)}>
            <em className={`cat-${d.cat}`}>{d.cat}</em><b>{d.name}</b>
            <span>{d.near ? '바로 근처예요' : d.poor ? '벨이 모자라요' : `걸어서 ${d.secs}초`}</span><i className="coin" /><strong>{d.fare}</strong>
          </button>
        )) : <p className="cab-empty">찾는 곳이 없어요</p>}
      </div>
      <div className="btn-row"><button type="button" className="btn" onClick={() => engine.closeCab()}>닫기 (Esc)</button></div>
    </div>
  );
}
