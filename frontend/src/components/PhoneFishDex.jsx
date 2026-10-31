import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { fishingApi } from '../api/fishingApi.js';
import { fishSilhouette } from '../fishdex/fishSilhouette.js';
import { fishModelFor, fishModelUrl, isMobileView, loadFishModels } from '../fishdex/fishModels.js';
import {
  ACCESS_LABEL, GRADES, GRADE_COLOR, GRADE_LABEL, SIZE_LABEL, SORTS, WATER_LABEL,
  cardTitle, filterSpecies, hintText, rate, sortSpecies,
} from '../fishdex/fishDexView.js';

// 🐟 폰 물고기 도감 앱 (회원만, 서버 /api/v1/fishing/collection)
//  직접 낚아 올린 물고기만 등록된다. 미획득은 실루엣 + 힌트 (이름 · 3D 비노출).
//  2D 는 저장소 안에서 코드로 그린 단순 실루엣 (fishSilhouette.js) — 최종 그림은 아직 없음.

// 3D 는 상세를 열 때만 불러온다 (three · GLTFLoader 묶음을 목록에서 받지 않게)
const FishModelView = lazy(() => import('./FishModelView.jsx'));

const why = (e) => (e?.status === 401 ? '로그인하면 쓸 수 있어요'
  : e?.code === 'FISH_COLLECTION_OFF' ? '물고기 도감이 잠시 꺼져 있어요' : e?.message || '잠시 뒤에 다시 해 주세요');

export function FishDexApp({ engine }) {
  const account = useUi((s) => s.account);
  if (!account) {
    return (
      <div className="mail-empty">
        <span className="phone-icon tone-sky" aria-hidden="true">🐟</span>
        <b>회원 전용 도감이에요</b>
        <small>로그인하고 바다 · 한강에서 물고기를 낚으면 도감에 올라가요.</small>
      </div>
    );
  }
  return <FishDex engine={engine} />;
}

export function FishPicture({ species, size = 'card' }) {
  const shape = fishSilhouette(species.shape);
  const known = species.obtained;
  const fill = known ? species.color || '#7a8b99' : '#2b3440';
  return (
    <svg className={`fishdex-pic ${size}${known ? '' : ' unknown'}`} viewBox="0 0 120 60" role="img"
      aria-label={known ? `${species.name} 그림` : '아직 낚지 않은 물고기 실루엣'}>
      <path d={shape.tail} fill={fill} opacity={known ? 0.9 : 0.75} />
      {shape.fin && <path d={shape.fin} fill={fill} opacity={known ? 0.85 : 0.75} />}
      <path d={shape.body} fill={fill} opacity={known ? 1 : 0.8} />
      {known && <circle cx={shape.eye[0]} cy={shape.eye[1]} r={shape.eye[2]} fill="#fff" />}
      {known && <circle cx={shape.eye[0] + 0.4} cy={shape.eye[1]} r={shape.eye[2] * 0.55} fill="#1c1c1c" />}
      {known && shape.whiskers && <path d={shape.whiskers} stroke="#3a2f25" strokeWidth="1" fill="none" />}
      {!known && <text x="60" y="36" textAnchor="middle" fontSize="16" fill="#9fb0bf">?</text>}
    </svg>
  );
}

function FishDex({ engine }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState({ grade: '', zone: '', water: '', owned: 'all' });
  const [sort, setSort] = useState('price');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let alive = true;
    fishingApi.collection().then((r) => { if (alive) { setData(r); setError(null); } }).catch((e) => { if (alive) setError(why(e)); });
    return () => { alive = false; };
  }, []);

  const shown = useMemo(() => sortSpecies(filterSpecies(data?.species, filter), sort), [data, filter, sort]);
  if (error && !data) return <p className="phone-empty">{error}</p>;
  if (!data) return <p className="phone-empty">불러오는 중…</p>;
  if (open) return <FishDetail engine={engine} code={open} zones={data.zones} onBack={() => setOpen(null)} />;

  const total = rate(data.obtained, data.total);
  const set = (k) => (e) => { sfx.click(); setFilter((f) => ({ ...f, [k]: e.target.value })); };
  return (
    <div className="fishdex">
      <div className="fishdex-rate" aria-label={`전체 수집률 ${total.pct}%`}>
        <b>{total.obtained} / {total.total}종</b>
        <span className="fishdex-bar"><i style={{ width: `${total.pct}%` }} /></span>
        <small>{total.pct}%</small>
      </div>
      <div className="fishdex-zones" role="list" aria-label="구역별 수집률">
        {Object.entries(data.zones || {}).map(([code, z]) => (
          <span key={code} role="listitem" className={z.obtained >= z.total ? 'done' : ''}>{z.name} {z.obtained}/{z.total}</span>
        ))}
      </div>
      <div className="fishdex-filters">
        <select aria-label="등급" value={filter.grade} onChange={set('grade')}>
          <option value="">모든 등급</option>
          {GRADES.map((g) => <option key={g} value={g}>{g} {GRADE_LABEL[g]}</option>)}
        </select>
        <select aria-label="구역" value={filter.zone} onChange={set('zone')}>
          <option value="">모든 구역</option>
          {Object.entries(data.zones || {}).map(([code, z]) => <option key={code} value={code}>{z.name}</option>)}
        </select>
        <select aria-label="물" value={filter.water} onChange={set('water')}>
          <option value="">바다 · 민물</option>
          <option value="SEA">바다</option>
          <option value="FRESH">민물</option>
        </select>
        <select aria-label="획득 여부" value={filter.owned} onChange={set('owned')}>
          <option value="all">전체</option>
          <option value="yes">획득</option>
          <option value="no">미획득</option>
        </select>
        <select aria-label="정렬" value={sort} onChange={(e) => { sfx.click(); setSort(e.target.value); }}>
          {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>
      {!shown.length && <p className="phone-empty">조건에 맞는 물고기가 없어요</p>}
      <div className="fishdex-grid" role="list" aria-label="물고기 목록">
        {shown.map((s) => (
          <button key={s.code} type="button" role="listitem" className={`fishdex-card${s.obtained ? '' : ' unknown'}`}
            onClick={() => { sfx.click(); setOpen(s.code); }}>
            <span className="fishdex-grade" style={{ background: GRADE_COLOR[s.grade] }}>{s.grade}</span>
            <FishPicture species={s} />
            <b>{cardTitle(s)}</b>
            <small>{s.obtained ? `최고 ${s.bestCm}cm · ${s.count}마리` : hintText(s, data.zones)}</small>
          </button>
        ))}
      </div>
      <ul className="fishdex-steps" aria-label="수집 보상">
        {(data.milestones || []).map((m) => (
          <li key={m.count} className={m.reached ? 'done' : ''}>
            {m.reached ? '✅' : '⬜'} {m.count}종 {m.title ? `· 「${m.title}」` : ''}{m.coins ? ` · ${m.coins}냥` : ''}{m.note ? ` (${m.note})` : ''}
          </li>
        ))}
      </ul>
      <p className="phone-hint">그림은 임시 실루엣이에요 (최종 그림 준비 중)</p>
    </div>
  );
}

export function FishDetail({ code, zones, onBack }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    fishingApi.collectionDetail(code).then((r) => { if (alive) setD(r); }).catch((e) => { if (alive) setError(why(e)); });
    return () => { alive = false; };
  }, [code]);
  const back = <button type="button" className="fishdex-back" onClick={() => { sfx.click(); onBack(); }}>← 목록</button>;
  if (error) return <div className="fishdex-detail">{back}<p className="phone-empty">{error}</p></div>;
  if (!d) return <div className="fishdex-detail">{back}<p className="phone-empty">불러오는 중…</p></div>;
  if (!d.obtained) {
    return (
      <div className="fishdex-detail">
        {back}
        <FishPicture species={d} size="big" />
        <h3>???</h3>
        <p>{d.grade} {GRADE_LABEL[d.grade]} · {WATER_LABEL[d.water]}</p>
        <p className="phone-hint">힌트: {hintText(d, zones)}에서 낚을 수 있어요</p>
      </div>
    );
  }
  const when = new Date(d.firstCaughtAt);
  return (
    <div className="fishdex-detail">
      {back}
      <FishPicture species={d} size="big" />
      <Fish3D code={d.code} name={d.name} />
      <h3>{d.name} <span className="fishdex-grade" style={{ background: GRADE_COLOR[d.grade] }}>{d.grade} {GRADE_LABEL[d.grade]}</span></h3>
      {d.sci && <p className="fishdex-sci"><i>{d.sci}</i></p>}
      {d.traits && <p>{d.traits}</p>}
      {d.toxic && <p className="phone-hint">⚠️ 독이 있는 물고기예요. 설명만 실어요.</p>}
      <dl className="fishdex-facts">
        <dt>사는 곳</dt><dd>{(d.zones || []).map((z) => zones?.[z]?.name || z).join(' · ')} ({WATER_LABEL[d.water]})</dd>
        <dt>추천</dt><dd>{ACCESS_LABEL[d.minAccess]}부터</dd>
        <dt>크기</dt><dd>{d.cm?.[0]}~{d.cm?.[1]}cm</dd>
        <dt>기준가</dt><dd>{d.basePrice}냥</dd>
        <dt>첫 획득</dt><dd>{when.toLocaleString('ko-KR')} · {zones?.[d.firstZone]?.name || d.firstZone || '-'} ({ACCESS_LABEL[d.firstAccess] || '물가'})</dd>
        <dt>잡은 수</dt><dd>{d.count}마리</dd>
        <dt>내 최고</dt><dd>{d.bestCm}cm{d.bestSizeClass ? ` (${SIZE_LABEL[d.bestSizeClass] || d.bestSizeClass})` : ''}</dd>
        <dt>서버 기록</dt><dd>{d.serverBestCm ?? '-'}cm</dd>
        <dt>판매</dt><dd>{d.sales?.sold ?? 0}마리 · {(d.sales?.earned ?? 0).toLocaleString()}냥</dd>
        {d.bestByBait?.length > 0 && <><dt>미끼별 최고</dt><dd>{d.bestByBait.map((b) => `${b.bait} ${b.bestCm}cm`).join(' · ')}</dd></>}
        {d.bestByAccess?.length > 0 && <><dt>방식별 최고</dt><dd>{d.bestByAccess.map((b) => `${ACCESS_LABEL[b.access] || b.access} ${b.bestCm}cm`).join(' · ')}</dd></>}
      </dl>
      {d.sources?.length > 0 && <p className="phone-hint">사실 자료 출처: {d.sources.join(' · ')} (확인 필요)</p>}
    </div>
  );
}

/** 승인된 3D 가 있으면 지연 로드해 보여 주고, 없거나 못 불러오면 2D 그대로 (미획득 상세에서는 부르지 않음) */
export function Fish3D({ code, name, models = loadFishModels, mobile = isMobileView() }) {
  const [model, setModel] = useState(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    models().then((list) => { if (alive) setModel(fishModelFor(list, code)); }).catch(() => { if (alive) setModel(null); });
    return () => { alive = false; };
  }, [code, models]);
  const onFail = useCallback(() => setFailed(true), []);
  if (model === undefined) return null;
  const url = fishModelUrl(model, { mobile });
  if (!url || failed) return <p className="phone-hint">🧊 3D 모델은 아직 준비 중이에요 · 2D 그림으로 보여 줘요</p>;
  return (
    <Suspense fallback={<p className="phone-hint">3D 불러오는 중…</p>}>
      <FishModelView url={url} name={name} mobile={mobile} onFail={onFail} />
    </Suspense>
  );
}
