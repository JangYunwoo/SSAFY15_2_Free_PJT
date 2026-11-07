// 물고기 도감 화면 계산 (React 없음 — 테스트용). 서버 응답: GET /api/v1/fishing/collection
//  species[] = { code, obtained, rank(비싼 순), grade, water, zones[], minAccess, shape, (획득 시) name, basePrice, count, bestCm, lastCaughtAt … }

export const GRADES = ['S+', 'S', 'A', 'B', 'C'];
export const GRADE_LABEL = { 'S+': '전설', S: '특급', A: '희귀', B: '고급', C: '일반' };
export const GRADE_COLOR = { 'S+': '#d99a00', S: '#b04ad1', A: '#2f7fd6', B: '#2a9d6a', C: '#7c8790' };
export const ACCESS_LABEL = { SHORE: '물가', COASTAL_BOAT: '연안 낚싯배', OFFSHORE_BOAT: '먼바다 낚싯배' };
export const SIZE_LABEL = { SMALL: '소형', NORMAL: '보통', LARGE: '대형', HUGE: '특대', RECORD: '기록급' };
export const WATER_LABEL = { SEA: '바다', FRESH: '민물' };
// 수산생물 구분 (서버 fish_species.kind) — 민물 · 바다(water)와 따로: 참게 · 징거미새우 · 가재는 민물 갑각류
export const KINDS = ['FISH', 'CRUSTACEAN', 'CEPHALOPOD'];
export const KIND_LABEL = { FISH: '물고기', CRUSTACEAN: '갑각류', CEPHALOPOD: '두족류' };
export const kindOf = (s) => (KIND_LABEL[s?.kind] ? s.kind : 'FISH');

export const SORTS = [
  { id: 'price', label: '비싼 순' },
  { id: 'rarity', label: '희귀도 순' },
  { id: 'name', label: '이름 순' },
  { id: 'recent', label: '최근 획득 순' },
];

/** 필터: grade · zone · water(SEA/FRESH) · kind(FISH/CRUSTACEAN/CEPHALOPOD) · owned('all' | 'yes' | 'no') — 빈 값은 전체 */
export function filterSpecies(list, { grade = '', zone = '', water = '', kind = '', owned = 'all' } = {}) {
  return (list || []).filter((s) => (!grade || s.grade === grade)
    && (!zone || (s.zones || []).includes(zone))
    && (!water || s.water === water)
    && (!kind || kindOf(s) === kind)
    && (owned === 'all' || (owned === 'yes' ? s.obtained : !s.obtained)));
}

const byRank = (a, b) => a.rank - b.rank;
const collator = typeof Intl !== 'undefined' ? new Intl.Collator('ko') : null;

/** 정렬. 미획득은 이름 · 시각이 없어 이름 순 · 최근 순에서 뒤로 (비싼 순 순위로) */
export function sortSpecies(list, mode = 'price') {
  const out = [...(list || [])];
  if (mode === 'rarity') return out.sort((a, b) => GRADES.indexOf(a.grade) - GRADES.indexOf(b.grade) || byRank(a, b));
  if (mode === 'name') {
    return out.sort((a, b) => (b.obtained - a.obtained)
      || (a.obtained && b.obtained ? (collator ? collator.compare(a.name, b.name) : a.name.localeCompare(b.name)) : byRank(a, b)));
  }
  if (mode === 'recent') {
    return out.sort((a, b) => (b.obtained - a.obtained)
      || (a.obtained && b.obtained ? Date.parse(b.lastCaughtAt) - Date.parse(a.lastCaughtAt) : 0) || byRank(a, b));
  }
  return out.sort(byRank);
}

/** 수집률 { obtained, total, pct } (소수점 없이 내림 — 100% 는 다 모았을 때만) */
export function rate(obtained, total) {
  const pct = total > 0 ? Math.floor((obtained / total) * 100) : 0;
  return { obtained, total, pct };
}

/** 미획득 카드 힌트: "남해 연안 · 연안 낚싯배" (물가 · 배마다 낚이는 어종이 다르다. 민물 배 어종은 한강 소형 보트) */
export function hintText(s, zones = {}) {
  const where = (s.zones || []).map((z) => zones[z]?.name || z).slice(0, 2).join(' · ');
  const how = s.water === 'FRESH' && s.minAccess === 'COASTAL_BOAT' ? '소형 보트' : ACCESS_LABEL[s.minAccess];
  return [where, how].filter(Boolean).join(' · ');
}

/** 카드 제목: 획득했으면 이름, 아니면 ??? */
export const cardTitle = (s) => (s.obtained ? s.name : '???');
