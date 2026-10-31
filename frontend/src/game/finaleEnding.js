import { storyApi } from '../api/storyApi.js';
import { mainStory } from './mainStory.js';

// 🎬 피날레 엔딩 「서울에서 살아낸 나의 이야기」 (2번작업 8단계)
//  - 서버가 본편 완료와 보상을 먼저 확정하고 개인 기록 스냅샷을 얼린다. 화면은 그 스냅샷만으로 장면 · 자막을 만든다.
//  - 기록이 없는 장면은 생략한다 (빈 값 · 가짜 기록을 보여 주지 않는다). AI 생성 없음 — 검수된 장면 + 실제 기록.
//  - 재생 · 건너뛰기 · 로딩 실패는 확인 상태만 서버에 알린다. 완료 · 보상은 이미 확정돼 있다.

export const FINALE_TITLE = '서울에서 살아낸 나의 이야기';
export const ENDING_MIN_MS = 60_000;
export const ENDING_MAX_MS = 90_000;
export const ENDING_CLOSING = '서울에서 부자가 되었고, 사업을 운영했으며, 파란만장하고 휘황찬란한 삶을 살았다.';

const n = (v) => Number(v || 0).toLocaleString();
const has = (v) => v !== undefined && v !== null && v !== '' && v !== 0 && v !== false;
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` : null;
};
const join = (parts) => parts.filter(Boolean).join(' · ');

/**
 * 스냅샷 → 장면 목록. 장면마다 { id, scene(그림 키), title, caption, badge, ms }.
 * 기록이 없는 선택 장면은 빠지고, 남은 장면 길이를 늘리거나 줄여 전체를 60~90초에 맞춘다.
 */
export function buildEndingScenes(snapshot = {}) {
  const s = snapshot || {};
  const name = s.nickname || '나';
  const scenes = [];
  const add = (id, title, caption, badge, weight = 1) => { if (caption) scenes.push({ id, scene: id, title, caption, badge, weight }); };

  add('arrival', '서울에 도착하다', `${when(s.arrivedAt) ? `${when(s.arrivedAt)}, ` : ''}${name}의 서울살이가 광화문에서 시작됐다.`, '🏙️');
  const firstMoney = join([
    has(s.deliveries) && `배달 ${n(s.deliveries)}번`, has(s.fishSold) && `물고기 ${n(s.fishSold)}번 판매`, has(s.cropsSold) && `작물 ${n(s.cropsSold)}번 판매`]);
  add('firstMoney', '내 힘으로 번 첫 돈', firstMoney && `${firstMoney}. 땀으로 번 냥이 쌓여 갔다.`, '💰');
  const homeCar = join([s.firstCar && `첫 차 「${s.firstCar}」`, has(s.vehicles) && `차 ${n(s.vehicles)}대`, has(s.homes) && `집 ${n(s.homes)}채`]);
  add('homeCar', '내 집과 내 차', homeCar && `${homeCar}. 서울에 내 자리가 생겼다.`, '🚗');
  const montage = join([
    has(s.racesFinished) && `레이스 ${n(s.racesFinished)}번 완주${has(s.bestRaceRank) ? ` (최고 ${s.bestRaceRank}위)` : ''}`,
    s.f1Driven && 'F1 트랙 질주',
    has(s.battleMatches) && `배틀로얄 ${n(s.battleMatches)}판${has(s.bestBattlePlacement) ? ` (최고 ${s.bestBattlePlacement}위)` : ''}`,
    has(s.duckboatMatches) && `오리배 · 축구 ${n(s.duckboatMatches)}판`,
    has(s.coopMatches) && `협동 ${n(s.coopMatches)}판`,
    s.casinoTried && '카지노 한 판의 두근거림']);
  add('montage', '서울섬의 모든 삶', montage && `${montage}.`, '🏁', 1.4);
  add('business', '나만의 사업', s.businessName
    ? join([`「${s.businessName}」 운영`, has(s.businessSettlements) && `주간 정산 ${n(s.businessSettlements)}번`,
      has(s.businessNetProfit) && `누적 순이익 ${n(s.businessNetProfit)}냥`]) + '.' : null, '🏢');
  add('penthouse', '서울의 야경', s.premiumApartment ? '프리미엄 아파트 창가에서 서울 야경을 바라봤다.' : null, '🌃');
  const records = join([
    has(s.totalEarned) && `번 돈 ${n(s.totalEarned)}냥`, has(s.netWorth) && `순자산 ${n(s.netWorth)}냥`,
    has(s.racingLevel) && `레이싱 Lv ${s.racingLevel}`, has(s.bestLapSeconds) && `최고 랩 ${Number(s.bestLapSeconds).toFixed(3)}초`,
    has(s.activeDays) && `${n(s.activeDays)}일의 서울살이`, has(s.passportTotal) && `콘텐츠 여권 ${n(s.passportDone)}/${n(s.passportTotal)}`]);
  add('records', '나의 기록', records, '📜', 1.4);
  scenes.push({ id: 'closing', scene: 'closing', title: FINALE_TITLE, caption: ENDING_CLOSING, badge: '✨', weight: 1.4 });

  const weights = scenes.reduce((sum, x) => sum + x.weight, 0);
  const total = Math.min(ENDING_MAX_MS, Math.max(ENDING_MIN_MS, scenes.length * 9_000));
  return scenes.map(({ weight, ...x }) => ({ ...x, ms: Math.round((total * weight) / weights) }));
}

export const endingDuration = (scenes) => scenes.reduce((sum, x) => sum + x.ms, 0);

/** 정적 요약 (영상 로딩 실패 · 접근성 대체 화면): 장면의 제목 · 자막을 그대로 쓴다. */
export const endingSummary = (snapshot) => buildEndingScenes(snapshot).map(({ id, title, caption, badge }) => ({ id, title, caption, badge }));

/** 엔딩 창 상태: { open, ending, completed, loaded }. 폰 다시 보기 · 미션 카드 완료 버튼이 같은 창을 연다. */
class FinaleEndingStore {
  constructor() { this.state = { open: false, ending: null, completed: false, loaded: false }; this.listeners = new Set(); }
  get = () => this.state;
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  set(patch) { this.state = { ...this.state, ...patch }; this.listeners.forEach((fn) => fn()); }
  /** GET /finale 결과를 반영 */
  sync(view) { this.set({ completed: !!view?.completed, ending: view?.ending || null, loaded: true }); }
  play(ending = this.state.ending) { if (ending) this.set({ open: true, ending, completed: true }); }
  close() { this.set({ open: false }); }
  /** 폰에서 다시 보기: 스냅샷이 없으면 서버에서 받아 온다. @return 열었는가 */
  async replay(api = storyApi) {
    if (!this.state.ending) this.sync(await api.finale());
    if (!this.state.ending) return false;
    this.play();
    return true;
  }
  /** 확인 상태 알림 (실패해도 완료에는 영향 없음 → 조용히 넘어간다) */
  async report(status, api = storyApi) {
    try { const ending = await api.finaleEnding(status); if (ending) this.set({ ending }); } catch { /* 완료 상태는 서버에 이미 있다 */ }
  }
}

export const finaleEnding = new FinaleEndingStore();

// 다른 계정으로 바뀌면 이전 계정의 엔딩 · 완료 표시를 지운다
let lastOwner = mainStory.owner;
mainStory.subscribe(() => {
  if (mainStory.owner === lastOwner) return;
  lastOwner = mainStory.owner;
  finaleEnding.set({ open: false, ending: null, completed: false, loaded: false });
});
