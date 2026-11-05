import { storyApi } from '../api/storyApi.js';
import { mainStory } from './mainStory.js';
import { i18n } from '../i18n.js';
import { englishContent } from '../i18n/content.js';
import { localizeBusinessName } from '../i18n/storyContent.js';

// 🎬 피날레 「서울에서 살아낸 나의 이야기」 (제목 · 요약 글은 finale* 번역 키)
//  - 화면은 약 5초 애니메이션(FinaleReel · finaleReel.js) → 기록 요약 카드. 건너뛰기 · 다시 보기 가능.
//  - 두 갈래로 열린다 (1101 #22):
//    · story  = 메인 스토리 6장 확인 직후 자동 · 6장을 끝낸 뒤 다시 보기. 서버 지금 기록(GET /finale/recap)을 쓴다.
//    · ending = 5막 본편 완료 확정(FinaleService) 뒤. 서버가 얼린 스냅샷을 쓰고 확인 상태(WATCHED · SKIPPED · FALLBACK)를 알린다.
//  - 기록이 없는 칸은 생략한다 (빈 값 · 가짜 기록을 보여 주지 않는다). AI 생성 없음.

const n = (v) => Number(v || 0).toLocaleString();
const has = (v) => v !== undefined && v !== null && v !== '' && v !== 0 && v !== false;
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? i18n.t('finaleDate', { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }) : null;
};
const join = (parts) => parts.filter(Boolean).join(' · ');
/** 셀 수 있는 기록 (영어는 단수 · 복수) — 글은 finale* 번역 키 */
const count = (key, value, values = {}) => i18n.tn(key, Number(value), { n: n(value), ...values });

/**
 * 스냅샷 → 기록 요약 줄 목록 { id, title, caption, badge } (애니메이션 뒤 요약 카드 · 불러오기 실패 대체 화면).
 * 기록이 없는 줄은 빠진다.
 */
export function buildEndingScenes(snapshot = {}) {
  const { t } = i18n;
  const language = i18n.get();
  const s = snapshot || {};
  const scenes = [];
  const add = (id, title, caption, badge) => { if (caption) scenes.push({ id, title, caption, badge }); };

  const arrived = when(s.arrivedAt) ? t('finaleArrivalWhen', { date: when(s.arrivedAt) }) : '';
  add('arrival', t('finaleArrivalTitle'), s.nickname ? t('finaleArrivalCaption', { when: arrived, name: s.nickname }) : t('finaleArrivalCaptionSelf', { when: arrived }), '🏙️');
  const firstMoney = join([
    has(s.deliveries) && count('finaleDeliveries', s.deliveries), has(s.fishSold) && count('finaleFishSold', s.fishSold), has(s.cropsSold) && count('finaleCropsSold', s.cropsSold)]);
  add('firstMoney', t('finaleFirstMoneyTitle'), firstMoney && t('finaleFirstMoneyCaption', { list: firstMoney }), '💰');
  const firstCar = s.firstCar && englishContent(s.firstCar, { language, fallback: '' });
  const homeCar = join([s.firstCar && (firstCar ? t('finaleFirstCar', { car: firstCar }) : t('finaleFirstCarPlain')),
    has(s.vehicles) && count('finaleVehicles', s.vehicles), has(s.homes) && count('finaleHomes', s.homes)]);
  add('homeCar', t('finaleHomeCarTitle'), homeCar && t('finaleHomeCarCaption', { list: homeCar }), '🚗');
  const montage = join([
    has(s.racesFinished) && count('finaleRaces', s.racesFinished, { best: has(s.bestRaceRank) ? t('finaleBestRank', { rank: s.bestRaceRank }) : '' }),
    s.f1Driven && t('finaleF1'),
    has(s.battleMatches) && count('finaleBattles', s.battleMatches, { best: has(s.bestBattlePlacement) ? t('finaleBestRank', { rank: s.bestBattlePlacement }) : '' }),
    has(s.duckboatMatches) && count('finaleDuckboat', s.duckboatMatches),
    has(s.coopMatches) && count('finaleCoop', s.coopMatches),
    s.casinoTried && t('finaleCasino')]);
  add('montage', t('finaleMontageTitle'), montage && `${montage}.`, '🏁');
  add('business', t('businessTitle'), s.businessName
    ? join([t('finaleBusinessRun', { name: localizeBusinessName(s.businessName, language) }), has(s.businessSettlements) && count('finaleBusinessSettlements', s.businessSettlements),
      has(s.businessNetProfit) && t('finaleBusinessProfit', { amount: n(s.businessNetProfit) })]) + '.' : null, '🏢');
  add('penthouse', t('finalePenthouseTitle'), s.premiumApartment ? t('finalePenthouseCaption') : null, '🌃');
  const records = join([
    has(s.totalEarned) && t('finaleTotalEarned', { amount: n(s.totalEarned) }), has(s.netWorth) && t('finaleNetWorth', { amount: n(s.netWorth) }),
    has(s.racingLevel) && t('finaleRacingLevel', { level: s.racingLevel }), has(s.bestLapSeconds) && t('finaleBestLap', { seconds: Number(s.bestLapSeconds).toFixed(3) }),
    has(s.activeDays) && count('finaleActiveDays', s.activeDays), has(s.passportTotal) && t('finalePassport', { done: n(s.passportDone), total: n(s.passportTotal) })]);
  add('records', t('finaleRecordsTitle'), records, '📜');
  scenes.push({ id: 'closing', title: t('finaleTitle'), caption: t('finaleEndingClosing'), badge: '✨' });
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
