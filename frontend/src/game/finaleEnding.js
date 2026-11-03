import { storyApi } from '../api/storyApi.js';
import { mainStory } from './mainStory.js';

// 🎬 피날레 「서울에서 살아낸 나의 이야기」
//  - 화면은 약 5초 애니메이션(FinaleReel · finaleReel.js) → 기록 요약 카드. 건너뛰기 · 다시 보기 가능.
//  - 두 갈래로 열린다 (1101 #22):
//    · story  = 메인 스토리 6장 확인 직후 자동 · 6장을 끝낸 뒤 다시 보기. 서버 지금 기록(GET /finale/recap)을 쓴다.
//    · ending = 5막 본편 완료 확정(FinaleService) 뒤. 서버가 얼린 스냅샷을 쓰고 확인 상태(WATCHED · SKIPPED · FALLBACK)를 알린다.
//  - 기록이 없는 칸은 생략한다 (빈 값 · 가짜 기록을 보여 주지 않는다). AI 생성 없음.

export const FINALE_TITLE = '서울에서 살아낸 나의 이야기';
export const ENDING_CLOSING = '서울에서 부자가 되었고, 사업을 운영했으며, 파란만장하고 휘황찬란한 삶을 살았다.';

const n = (v) => Number(v || 0).toLocaleString();
const has = (v) => v !== undefined && v !== null && v !== '' && v !== 0 && v !== false;
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일` : null;
};
const join = (parts) => parts.filter(Boolean).join(' · ');

/**
 * 스냅샷 → 기록 요약 줄 목록 { id, title, caption, badge } (애니메이션 뒤 요약 카드 · 불러오기 실패 대체 화면).
 * 기록이 없는 줄은 빠진다.
 */
export function buildEndingScenes(snapshot = {}) {
  const s = snapshot || {};
  const name = s.nickname || '나';
  const scenes = [];
  const add = (id, title, caption, badge) => { if (caption) scenes.push({ id, title, caption, badge }); };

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
  add('montage', '서울섬의 모든 삶', montage && `${montage}.`, '🏁');
  add('business', '나만의 사업', s.businessName
    ? join([`「${s.businessName}」 운영`, has(s.businessSettlements) && `주간 정산 ${n(s.businessSettlements)}번`,
      has(s.businessNetProfit) && `누적 순이익 ${n(s.businessNetProfit)}냥`]) + '.' : null, '🏢');
  add('penthouse', '서울의 야경', s.premiumApartment ? '프리미엄 아파트 창가에서 서울 야경을 바라봤다.' : null, '🌃');
  const records = join([
    has(s.totalEarned) && `번 돈 ${n(s.totalEarned)}냥`, has(s.netWorth) && `순자산 ${n(s.netWorth)}냥`,
    has(s.racingLevel) && `레이싱 Lv ${s.racingLevel}`, has(s.bestLapSeconds) && `최고 랩 ${Number(s.bestLapSeconds).toFixed(3)}초`,
    has(s.activeDays) && `${n(s.activeDays)}일의 서울살이`, has(s.passportTotal) && `콘텐츠 스탬프 ${n(s.passportDone)}/${n(s.passportTotal)}`]);
  add('records', '나의 기록', records, '📜');
  scenes.push({ id: 'closing', title: FINALE_TITLE, caption: ENDING_CLOSING, badge: '✨' });
  return scenes;
}

/** 정적 요약 (애니메이션 뒤 · 불러오기 실패 대체 화면) */
export const endingSummary = (snapshot) => buildEndingScenes(snapshot);

/**
 * 피날레 창이 떠 있는 동안 Esc 를 창이 먼저 받는다 (window capture → 섬 엔진의 keydown 보다 먼저).
 * preventDefault 로 엔진(e.defaultPrevented 면 무시)이 "시작 화면으로 돌아갈까요?" 창을 열지 않게 하고, 다른 창으로도 퍼지지 않게 막는다.
 * @return 해제 함수
 */
export function bindFinaleEscape(target, onEscape) {
  if (!target?.addEventListener) return () => {};
  const onKey = (e) => {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation?.();
    if (!e.repeat) onEscape();
  };
  target.addEventListener('keydown', onKey, { capture: true });
  return () => target.removeEventListener('keydown', onKey, { capture: true });
}

const CLOSED = { open: false, ending: null, completed: false, loaded: false, mode: null, stats: null, playId: 0 };

/**
 * 엔딩 창 상태: { open, ending, completed, loaded, mode('story'|'ending'), stats(애니메이션 기록), playId }.
 * 6장 확인 · 폰 「엔딩」 앱 · 미션 카드 버튼이 같은 창을 연다. playId 가 바뀌면 처음부터 다시 튼다.
 */
class FinaleEndingStore {
  constructor() { this.state = { ...CLOSED }; this.listeners = new Set(); }
  get = () => this.state;
  subscribe = (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); };
  set(patch) { this.state = { ...this.state, ...patch }; this.listeners.forEach((fn) => fn()); }
  /** GET /finale 결과를 반영 */
  sync(view) { this.set({ completed: !!view?.completed, ending: view?.ending || null, loaded: true }); }
  /** 5막 본편 완료 엔딩: 얼린 스냅샷으로 튼다 */
  play(ending = this.state.ending) {
    if (ending) this.set({ open: true, ending, completed: true, mode: 'ending', stats: ending.snapshot || {}, playId: this.state.playId + 1 });
  }
  /** 6장 완료 피날레: 서버 지금 기록으로 튼다. 기록을 못 받아도 6장 완주만으로 튼다. */
  async playStory(api = storyApi) {
    let stats;
    try { stats = await api.finaleRecap(); } catch { stats = null; }
    this.set({ open: true, mode: 'story', stats: stats || { chaptersCleared: 6 }, playId: this.state.playId + 1 });
  }
  close() { this.set({ open: false }); }
  /** 다시 보기 (폰 · 미션 카드): 5막 본편 엔딩이 있으면 그것, 없으면 6장 피날레. 6장을 끝낸 주민에게만 보인다. */
  async replay(api = storyApi) {
    if (!this.state.loaded && !this.state.ending) {
      try { this.sync(await api.finale()); } catch { /* 본편 엔딩 여부를 못 받으면 6장 피날레로 */ }
    }
    if (this.state.ending) this.play();
    else await this.playStory(api);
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
  finaleEnding.set({ ...CLOSED });
});
