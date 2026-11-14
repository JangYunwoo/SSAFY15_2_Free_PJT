// ============================================================
//  내 자동차 만들기 진입 화면 — "AI로 새 자동차 만들기" / "기존 자동차 꾸미기"
//  - 서버 설정(GET /vehicle-creation/options)으로 새 화면을 켜고 끈다. 못 받으면 예전 차고 화면으로
//  - AI 제작을 못 써도(worker 없음) 꾸미기 카드는 그대로 열린다
//  화면 없이 테스트하려고 상태 · 카드 계산을 컴포넌트 밖에 둔다
// ============================================================

import { normalizeV2 } from './generationModes.js';

export const MODE = { AI: 'ai', CUSTOMIZE: 'customize' };
// 카드를 누르면 여는 차고 탭
export const MODE_TAB = { [MODE.AI]: 'draw', [MODE.CUSTOMIZE]: 'custom' };

const LOADING = Object.freeze({ status: 'loading', account: null, flowEnabled: null, ai: null });

/** 서버 응답 → 화면이 쓰는 값. 모양이 이상하면 꺼진 것으로 본다 (예전 화면이 안전한 쪽) */
export function normalizeOptions(raw) {
  const ai = raw?.ai ?? {};
  const cost = Number(ai.costCoins);
  const secs = Number(ai.estimatedSeconds);
  return {
    flowEnabled: raw?.flowEnabled === true,
    ai: {
      available: ai.available === true,
      costCoins: Number.isFinite(cost) && cost >= 0 ? cost : null,
      estimatedSeconds: Number.isFinite(secs) && secs > 0 ? secs : null,
      // AI 자동차 2단계 베타 (게임 디자인 · 실사). 구버전 응답이면 꺼짐
      v2: normalizeV2(ai.v2),
      modeAvailability: Object.fromEntries(['LEGACY','GAME_DESIGN','REALISTIC_PHOTO'].map(mode=>[mode,ai.modeAvailability?.[mode]===true || (mode==='LEGACY' && !ai.modeAvailability && ai.available===true)])),
      unavailableReason: typeof ai.unavailableReason==='string' ? ai.unavailableReason : '지원하는 생성 서버가 준비되지 않았습니다.',
    },
  };
}

/**
 * 진입 화면 설정 저장소. 차고를 열 때마다 refresh 하고, 이전 값은 그동안 그대로 보여 준다.
 * 계정이 바뀌면 이전 계정 값을 지우고, 늦게 온 이전 응답은 버린다.
 */
export function createCreationOptions(load) {
  let state = LOADING;
  let seq = 0;
  const subs = new Set();
  const set = (next) => { state = next; subs.forEach((fn) => fn()); };
  return {
    get: () => state,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    async refresh(account) {
      const my = ++seq;
      if (state.account !== account) set({ ...LOADING, account });
      try {
        const opts = normalizeOptions(await load());
        if (my === seq) set({ status: 'ready', account, ...opts });
      } catch {
        // 설정을 못 받으면 예전 화면으로 (새 화면이 망가져도 차고는 열린다)
        if (my === seq) set({ status: 'failed', account, flowEnabled: false, ai: null });
      }
    },
  };
}

/** 새 진입 화면을 쓸지: 받는 중이면 아직 모름(null) */
export const flowOn = (opts) => (opts.status === 'loading' ? null : opts.status === 'ready' && opts.flowEnabled);

/**
 * 차고를 열 때 처음 보여 줄 탭.
 * 그리기 탭(G 키 · 기본값)으로 열 때만 진입 화면을 앞에 둔다. 폰 차고 · 성능 상점처럼 탭을 정해 열면 그대로
 */
export function entryTab(requested, opts, { phone = false, direct = false } = {}) {
  if (phone || direct || requested !== 'draw') return requested;
  return flowOn(opts) === false ? 'draw' : 'home';
}

export function formatDuration(seconds) {
  if (!seconds) return null;
  if (seconds < 60) return `약 ${Math.round(seconds)}초`;
  return `약 ${Math.round(seconds / 60)}분`;
}

/** AI 제작 카드: 비용 · 예상 시간 · 쓸 수 있는지 */
export function aiCard(opts, coins) {
  if (opts.status !== 'ready') return { state: 'loading', disabled: true, cost: null, time: null, short: false };
  const { available, costCoins, estimatedSeconds } = opts.ai;
  return {
    state: available ? 'ready' : 'offline',
    disabled: !available && !opts.ai.v2?.enabled,
    preparationOnly: !available && opts.ai.v2?.enabled===true,
    cost: costCoins,
    time: formatDuration(estimatedSeconds),
    // 냥이 모자라도 들어가서 그림은 준비할 수 있다. 접수할 때 서버가 다시 막는다
    short: available && costCoins != null && coins < costCoins,
  };
}

/** 기존 자동차 꾸미기 카드: 꾸밀 수 있는 기본 차가 없으면 받는 길로 안내 */
export function customizeCard(vehicles) {
  if (!vehicles) return { state: 'loading' };
  return { state: vehicles.some((v) => v.appearanceKind === 'PROCEDURAL') ? 'ready' : 'grant' };
}
