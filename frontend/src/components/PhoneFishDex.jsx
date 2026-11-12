import { useEffect, useMemo, useState } from 'react';
import { useUi } from '../game/ui.js';
import { sfx } from '../game/sfx.js';
import { fishingApi } from '../api/fishingApi.js';
import { FISH_VIEWS, fishSilhouetteSvg, fishSvg } from '../fishdex/fishArt.js';
import { fishPhotoUrl } from '../fishdex/fishPhoto.js';

export { Fish3D } from './Fish3D.jsx'; // 관리자 낚시 화면이 여기서 가져다 쓴다 (도감은 쓰지 않음)
import {
  ACCESS_LABEL, GRADES, GRADE_COLOR, GRADE_LABEL, KINDS, KIND_LABEL, SIZE_LABEL, SORTS, WATER_LABEL,
  cardTitle, filterSpecies, hintText, kindOf, rate, sortSpecies,
} from '../fishdex/fishDexView.js';
import { i18n, localizedErrorMessage, useI18n } from '../i18n.js';
import { localizeItemName } from '../i18n/content.js';

// 🐟 폰 물고기 도감 앱 (회원만, 서버 /api/v1/fishing/collection)
//  직접 낚아 올린 물고기만 등록된다. 미획득은 실루엣 + 힌트 (이름 비노출).
//  수산생물 200종 (물고기 · 갑각류 · 두족류). 낚은 것은 그림 (옆모습 · 앞모습, fishPhoto.js — 게임 3D 모델과 같은 생김새),
//  앞모습은 납작한 정면이 아니라 3D 모델을 비스듬히 찍은 입체 그림. 그림을 못 불러오면 fishArt.js 코드 그림.

const why = (e) => (e?.status === 401 ? i18n.t('phoneLoginToUse')
  : e?.code === 'FISH_COLLECTION_OFF' ? i18n.t('fishDexOff') : localizedErrorMessage(e, i18n.t, 'phoneTryLater'));
// 코드 이름표 (fishDexView 의 한국어 이름표 → 고른 언어 · 모르는 코드는 원래 이름표)
const lbl = (t, key, fallback) => { const text = t(key); return text === key ? fallback : text; };
const grade = (t, g) => lbl(t, `fishDexGrade_${g}`, GRADE_LABEL[g]);
const water = (t, w) => lbl(t, `fishDexWater_${w}`, WATER_LABEL[w]);
const kind = (t, s) => lbl(t, `fishDexKind_${kindOf(s)}`, KIND_LABEL[kindOf(s)]);
const access = (t, a) => (ACCESS_LABEL[a] ? lbl(t, `fishDexAccess_${a}`, ACCESS_LABEL[a]) : undefined);
// hintText 와 같은 모양 · 고른 언어로
const hint = (s, zones, t, language) => {
  if (language !== 'en') return hintText(s, zones);
  const where = (s.zones || []).map((z) => zones?.[z]?.name || z).slice(0, 2).join(' · ');
  const how = s.water === 'FRESH' && s.minAccess === 'COASTAL_BOAT' ? t('fishDexSmallBoat') : access(t, s.minAccess);
  return [where, how].filter(Boolean).join(' · ');
};
const fishName = (s, language) => (s.obtained ? localizeItemName(cardTitle(s), s.code, language) : cardTitle(s));

export function FishDexApp({ engine }) {
  const account = useUi((s) => s.account);
  const { t } = useI18n();
  if (!account) {
    return (
      <div className="mail-empty">
        <span className="phone-icon tone-sky" aria-hidden="true">🐟</span>
        <b>{t('fishDexMembersTitle')}</b>
        <small>{t('fishDexMembersNote')}</small>
      </div>
    );
  }
  return <FishDex engine={engine} />;
}

export function FishPicture({ species, size = 'card', view = 'side' }) {
  // 잡은 물고기: 포획 카드와 같은 그림. 아직 못 잡은 물고기: 체형만 보이는 실루엣 (이름 · 색 없음)
  const { language, t } = useI18n();
  const art = species.obtained ? fishSvg(species, `dex-${size}-${view}-${species.code}`, view) : fishSilhouetteSvg(species.shape, view);
  // 그림 이름(aria-label)은 fishArt 가 한국어로 붙인다 → 영어 화면에서만 바꿔 끼움
  const label = !species.obtained ? t('fishDexSilhouette')
    : t(view === 'front' ? 'fishDexPictureFront' : 'fishDexPictureSide', { name: localizeItemName(species.name || t('fishDexFish'), species.code, language) });
  const html = language === 'en' ? art.replace(/aria-label="[^"]*"/, `aria-label="${String(label).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)}"`) : art;
  // 낚은 수산생물은 그림 (fishPhoto.js: 옆모습 · 입체 앞모습). 못 불러오면 코드 그림으로
  const [photoFailed, setPhotoFailed] = useState('');
  const photo = species.obtained && photoFailed !== view ? fishPhotoUrl(species.code, view) : null;
  if (photo) {
    return <span className={`fishdex-pic ${size} ${view} photo`}>
      <img src={photo} alt={label} loading="lazy" decoding="async" draggable="false" onError={() => setPhotoFailed(view)} />
    </span>;
  }
  return <span className={`fishdex-pic ${size} ${view}${species.obtained ? '' : ' unknown'}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** 상세 그림: 옆모습 · 앞모습 바꿔 보기 */
export function FishViews({ species, initial = 'side' }) {
  const [view, setView] = useState(initial);
  const { t } = useI18n();
  return (
    <div className={`fishdex-stage grade-${String(species.grade || 'C').replace('+', 'p')}`}>
      <FishPicture species={species} size="big" view={view} />
      <div className="fishdex-views" role="tablist" aria-label={t('fishDexViews')}>
        {FISH_VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={`chip${view === v.id ? ' on' : ''}`}
            onClick={() => { sfx.click(); setView(v.id); }}>{lbl(t, `fishDexView_${v.id}`, v.label)}</button>
        ))}
      </div>
    </div>
  );
}

export function FishDexMilestones({ milestones }) {
  const { t } = useI18n();
  return <ul className="fishdex-steps" aria-label={t('fishDexRewards')}>
    {(milestones || []).map((m) => (
      <li key={`${m.legacy ? 'legacy' : 'tier'}-${m.count}`} className={m.reached ? 'done' : ''}>
        {m.reached ? '✅' : '⬜'} {t('fishDexSpecies', { count: m.count })} {m.title ? `· 「${m.title}」` : ''}{m.coins ? ` · ${t('phoneCoins', { amount: m.coins })}` : ''}{m.legacy ? ` · ${t('fishDexLegacy')}` : ''}
      </li>
    ))}
  </ul>;
}

export function FishWaterFilters({ value, onChange }) {
  const { t } = useI18n();
  return <div className="fishdex-zones fishdex-waters" role="group" aria-label={t('fishDexWater')}>
    {['', 'SEA', 'FRESH'].map((code) => <button key={code} type="button" aria-pressed={value === code}
      onClick={() => onChange(value === code ? '' : code)}>{code ? water(t, code) : t('fishDexAllWaters')}</button>)}
  </div>;
}

/** 지역별 수집 현황을 눌러 같은 지역의 물고기만 확인한다. */
export function FishZoneFilters({ zones, value, onChange }) {
  const { t } = useI18n();
  return <div className="fishdex-zones" role="group" aria-label={t('fishDexZone')}>
    <button type="button" aria-pressed={!value} onClick={() => onChange('')}>{t('fishDexAllZones')}</button>
    {Object.entries(zones || {}).map(([code, z]) => <button key={code} type="button"
      aria-pressed={value === code} className={z.total > 0 && z.obtained >= z.total ? 'done' : ''}
      onClick={() => onChange(value === code ? '' : code)}>
      {z.name} <small>{z.obtained}/{z.total}</small>
    </button>)}
  </div>;
}

export function FishDex({ engine }) {
  const { language, t } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState({ grade: '', zone: '', water: '', kind: '', owned: 'all' });
  const [sort, setSort] = useState('price');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let alive = true;
    fishingApi.collection().then((r) => { if (alive) { setData(r); setError(null); } }).catch((e) => { if (alive) setError(why(e)); });
    return () => { alive = false; };
  }, []);

  const shown = useMemo(() => sortSpecies(filterSpecies(data?.species, filter), sort), [data, filter, sort]);
  if (error && !data) return <p className="phone-empty">{error}</p>;
  if (!data) return <p className="phone-empty">{t('phoneLoading')}</p>;
  if (open) return <FishDetail engine={engine} code={open} zones={data.zones} onBack={() => setOpen(null)} />;

  const total = rate(data.obtained, data.total);
  const set = (k) => (e) => { sfx.click(); setFilter((f) => ({ ...f, [k]: e.target.value })); };
  return (
    <div className="fishdex">
      <div className="fishdex-rate" aria-label={t('fishDexTotalRate', { pct: total.pct })}>
        <b>{t('fishDexTotal', { obtained: total.obtained, total: total.total })}</b>
        <span className="fishdex-bar"><i style={{ width: `${total.pct}%` }} /></span>
        <small>{total.pct}%</small>
      </div>
      <FishZoneFilters zones={data.zones} value={filter.zone} onChange={(zone) => { sfx.click(); setFilter((f) => ({ ...f, zone })); }} />
      <FishWaterFilters value={filter.water} onChange={(water) => { sfx.click(); setFilter((f) => ({ ...f, water })); }} />
      <div className="fishdex-filters">
        <select aria-label={t('fishDexGrade')} value={filter.grade} onChange={set('grade')}>
          <option value="">{t('fishDexAllGrades')}</option>
          {GRADES.map((g) => <option key={g} value={g}>{g} {grade(t, g)}</option>)}
        </select>
        <select aria-label={t('fishDexKind')} value={filter.kind} onChange={set('kind')}>
          <option value="">{t('fishDexAllKinds')}</option>
          {KINDS.map((k) => <option key={k} value={k}>{kind(t, { kind: k })}</option>)}
        </select>
        <select aria-label={t('fishDexOwned')} value={filter.owned} onChange={set('owned')}>
          <option value="all">{t('fishDexOwnedAll')}</option>
          <option value="yes">{t('fishDexOwnedYes')}</option>
          <option value="no">{t('fishDexOwnedNo')}</option>
        </select>
        <select aria-label={t('fishDexSort')} value={sort} onChange={(e) => { sfx.click(); setSort(e.target.value); }}>
          {SORTS.map((s) => <option key={s.id} value={s.id}>{lbl(t, `fishDexSort_${s.id}`, s.label)}</option>)}
        </select>
      </div>
      <small role="status" aria-live="polite">{t('fishDexSpecies', { count: shown.length })}</small>
      {!shown.length && <p className="phone-empty">{t('fishDexNoMatch')}</p>}
      <div className="fishdex-grid" role="list" aria-label={t('fishDexList')}>
        {shown.map((s) => (
          <button key={s.code} type="button" role="listitem" className={`fishdex-card${s.obtained ? '' : ' unknown'}`}
            onClick={() => { sfx.click(); setOpen(s.code); }}>
            <span className="fishdex-grade" style={{ background: GRADE_COLOR[s.grade] }}>{s.grade}</span>
            <FishPicture species={s} />
            <b>{fishName(s, language)}</b>
            <small className="fishdex-habitat" title={(s.zones || []).map((z) => data.zones?.[z]?.name || z).join(' · ')}>{water(t, s.water)} · {(s.zones || []).map((z) => data.zones?.[z]?.name || z).join(' · ')}</small>
            {s.obtained && <small>{t('fishDexCardBest', { cm: s.bestCm, count: s.count })}</small>}
          </button>
        ))}
      </div>
      <ul className="fishdex-steps" aria-label={t('fishDexRewards')}>
        {(data.milestones || []).map((m) => (
          <li key={`${m.legacy ? 'legacy' : 'tier'}-${m.count}`} className={m.reached ? 'done' : ''}>
            {m.reached ? '✅' : '⬜'} {t('fishDexSpecies', { count: m.count })} {m.title ? `· 「${m.title}」` : ''}{m.coins ? ` · ${t('phoneCoins', { amount: m.coins })}` : ''}{m.legacy ? ` · ${t('fishDexLegacy')}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

// toLocaleString() 기본값과 같은 날짜 · 시각 칸
const FULL_TIME = { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' };

export function FishDetail({ code, zones, onBack }) {
  const { language, t, formatDate } = useI18n();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let alive = true;
    fishingApi.collectionDetail(code).then((r) => { if (alive) setD(r); }).catch((e) => { if (alive) setError(why(e)); });
    return () => { alive = false; };
  }, [code]);
  const back = <button type="button" className="fishdex-back" onClick={() => { sfx.click(); onBack(); }}>← {t('fishDexBack')}</button>;
  if (error) return <div className="fishdex-detail">{back}<p className="phone-empty">{error}</p></div>;
  if (!d) return <div className="fishdex-detail">{back}<p className="phone-empty">{t('phoneLoading')}</p></div>;
  if (!d.obtained) {
    return (
      <div className="fishdex-detail">
        {back}
        <FishViews species={d} />
        <h3>???</h3>
        <p>{d.grade} {grade(t, d.grade)} · {water(t, d.water)} · {kind(t, d)}</p>
        <p className="phone-hint">{t('fishDexHint', { hint: hint(d, zones, t, language) })}</p>
      </div>
    );
  }
  const when = new Date(d.firstCaughtAt);
  return (
    <div className="fishdex-detail">
      {back}
      <FishViews species={d} />
      <h3>{localizeItemName(d.name, d.code || code, language)} <span className="fishdex-grade" style={{ background: GRADE_COLOR[d.grade] }}>{d.grade} {grade(t, d.grade)}</span></h3>
      {d.sci && <p className="fishdex-sci"><i>{d.sci}</i></p>}
      {d.traits && <p>{d.traits}</p>}
      {d.toxic && <p className="phone-hint">{t('fishDexToxic')}</p>}
      <dl className="fishdex-facts">
        <dt>{t('fishDexHabitat')}</dt><dd>{(d.zones || []).map((z) => zones?.[z]?.name || z).join(' · ')} ({water(t, d.water)} · {kind(t, d)})</dd>
        <dt>{t('fishDexRecommended')}</dt><dd>{t('fishDexFrom', { access: access(t, d.minAccess) })}</dd>
        <dt>{t('fishDexSize')}</dt><dd>{d.cm?.[0]}~{d.cm?.[1]}cm</dd>
        <dt>{t('fishDexBasePrice')}</dt><dd>{t('phoneCoins', { amount: d.basePrice })}</dd>
        <dt>{t('fishDexFirstCatch')}</dt><dd>{formatDate(when, FULL_TIME)} · {zones?.[d.firstZone]?.name || d.firstZone || '-'} ({access(t, d.firstAccess) || access(t, 'SHORE')})</dd>
        <dt>{t('fishDexCaught')}</dt><dd>{t('fishDexCount', { count: d.count })}</dd>
        <dt>{t('fishDexMyBest')}</dt><dd>{d.bestCm}cm{d.bestSizeClass ? ` (${lbl(t, `fishDexSize_${d.bestSizeClass}`, SIZE_LABEL[d.bestSizeClass] || d.bestSizeClass)})` : ''}</dd>
        <dt>{t('fishDexServerBest')}</dt><dd>{d.serverBestCm ?? '-'}cm</dd>
        <dt>{t('fishDexSales')}</dt><dd>{t('fishDexCount', { count: d.sales?.sold ?? 0 })} · {t('phoneCoins', { amount: (d.sales?.earned ?? 0).toLocaleString() })}</dd>
        {d.bestByBait?.length > 0 && <><dt>{t('fishDexBestByBait')}</dt><dd>{d.bestByBait.map((b) => `${b.bait} ${b.bestCm}cm`).join(' · ')}</dd></>}
        {d.bestByAccess?.length > 0 && <><dt>{t('fishDexBestByAccess')}</dt><dd>{d.bestByAccess.map((b) => `${access(t, b.access) || b.access} ${b.bestCm}cm`).join(' · ')}</dd></>}
      </dl>
      {d.sources?.length > 0 && <p className="phone-hint">{t('fishDexSources', { sources: d.sources.join(' · ') })}</p>}
    </div>
  );
}
