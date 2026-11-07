// ============================================================
//  💌 주민 편지 퀘스트 · 편지 시계 (새 퀘스트)
//  - 몽실 사장 인트로가 끝나면 시작 (start) · 처음이면 바로 첫 편지 3통 (서버가 한꺼번에 보냄)
//  - 열린 편지가 있는 동안 8초마다 끝났는지 확인 (서버가 증거를 보고 끝내면 보상 냥 · 퀘스트 완료 팝업)
//  - 열린 편지를 다 끝내면 바로 주지 않고 쉬는 시간(서버 LetterService.REST_SECONDS, 5분) 뒤에 · 남아 있으면 막혔을 때(STUCK_SECONDS, 20분)만 하나 더.
//    시계는 서버가 쥔다: 목록 응답의 nextInSeconds 를 화면이 줄여 가다가 0 이 되면 다음 편지를 부른다 (새로고침해도 그대로)
//  - 다음 편지 종류는 서버가 고름 (직전과 다른 종류 먼저) · 편지는 폰 메일(NPC_LETTER)로 오고 ❗ 가 번쩍
// ============================================================

/** 편지 목록이 알려 준 남은 시간이 0 이어도 보낼 편지가 없을 때(예: 돈이 모자란 편지만 남음) 다시 부르기까지 쉬는 시간 (초) */
export const RETRY_SECONDS = 60;
/** 열린 편지가 끝났는지 서버에 묻는 간격 (초) */
export const CHECK_SECONDS = 8;

/** 이번 박자에 다음 편지를 부를까 (wait = 서버가 알려 준 남은 초 · null = 더 못 받음) */
export function letterDue({ open, max, remaining, wait }) {
  if (remaining <= 0 || open >= max) return false;
  return Number.isFinite(wait) && wait <= 0;
}

/** 새로 끝난 편지 (전에는 열려 있었고 지금은 done) */
export function newlyDone(before = [], after = []) {
  const open = new Set(before.filter((l) => !l.done).map((l) => l.code));
  return after.filter((l) => l.done && open.has(l.code));
}

export function createLetterQuest({ api, onDone = () => {}, onCoins = () => {} } = {}) {
  let state = { letters: [], open: 0, max: 3, remaining: 1, wait: null };
  const listeners = new Set();
  let started = false, busy = false, check = 0, hold = 0;
  const emit = () => { for (const fn of listeners) fn(state); };
  const set = (next) => {
    const done = newlyDone(state.letters, next.letters || []);
    state = {
      letters: next.letters || [], open: next.open ?? 0, max: next.max ?? 3, remaining: next.remaining ?? 0,
      wait: Number.isFinite(next.nextInSeconds) ? next.nextInSeconds : null,
    };
    if (Number.isFinite(next.coinBalance)) onCoins(next.coinBalance); // 편지 보상을 받은 뒤 잔액
    emit();
    for (const letter of done) onDone(letter);
  };
  return {
    get: () => state,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get started() { return started; },
    start() {
      if (started) return;
      started = true; check = 0; hold = 0;
      // 처음이면(받은 편지가 하나도 없음) 바로 첫 편지들을 부름 · '!' 가 곧바로 번쩍
      void this.refresh().then(() => { if (!state.letters.length && state.remaining > 0) return this.send(); });
    },
    stop() { started = false; },
    async refresh() {
      if (!started || busy) return state;
      try { set(await api.list()); } catch { /* 다음 박자에 다시 */ }
      return state;
    },
    // 프레임마다: dt 초 (moving 은 예전 '걸은 시간' 규칙의 흔적 · 이제 시간만 셈)
    tick(dt) {
      if (!started || busy) return;
      check += dt;
      if (hold > 0) hold -= dt;
      if (state.wait != null && state.wait > 0) state = { ...state, wait: Math.max(0, state.wait - dt) };
      if (state.open > 0 && check >= CHECK_SECONDS) { check = 0; void this.refresh(); return; }
      if (hold > 0 || !letterDue(state)) return;
      void this.send();
    },
    // 남산타워 전망대에서 내려옴 → 서버가 저녁 6~9시 · 입구 근처인지 보고 야경 편지를 끝냄 (끝나면 onDone 팝업) → { seen, reason? }
    async nightView() {
      try { const r = await api.nightView(); if (r) set(r); return r; } catch { return null; }
    },
    // 순환열차에서 내림 → 서버가 순환열차 편지를 끝냄 (끝나면 onDone 팝업) → { ridden }
    async subwayRide(from, to) {
      try { const r = await api.subwayRide(from, to); if (r) set(r); return r; } catch { return null; }
    },
    // 다음 편지 (처음이면 서버가 첫 편지들을 한꺼번에)
    send() {
      if (busy) return Promise.resolve(state);
      busy = true;
      return Promise.resolve(api.next()).then((r) => { if (r) set(r); }).catch(() => {}).finally(() => {
        busy = false; hold = RETRY_SECONDS; // 보낼 게 없어서 응답이 그대로여도 매 프레임 부르지 않음
      });
    },
  };
}

/** 서울섬에 내리자마자(튜토리얼 끝) 복덕방 몽실 사장이 다가와 거는 말 (새 퀘스트 1차 · 집 마련 목표) */
export function mongsilIntroLines(name) {
  const who = String(name || '').trim() || '새 주민';
  return [
    `어머 너가 ${who}이구나~ 서울섬에 온 걸 환영해!`,
    '가만 보자... 집을 구하고 싶다는 애가 한 푼도 안 들고 오면 어떡하니? 서울에서 집 구하는 게 쉬운 일이 아닌데',
    '그래도 걱정 마. 낚시하고 농사를 지으면 금방 집을 구할 수 있을 거야.',
    '너만의 집을 마련할 준비가 되면 동글서울 부동산으로 와',
    '그럼 행운을 빌어.',
  ];
}

/** 한 번만 보여 주는 것들 (prefs · 회원은 서버 프로필 설정에 동기화) */
export const QUEST_INTRO_KEY = 'quest.intro';
/** ❗ 로 이미 펼쳐 본 편지 code 목록 */
export const QUEST_SEEN_KEY = 'quest.seen';

/** ❗ 에 쌓인 것: 도착한 전단지 + 아직 안 끝낸 편지 (먼저 온 순서) */
export function questItems(letters = []) {
  return letters.filter((l) => !l.done);
}

/** 아직 ❗ 로 펼쳐 보지 않은 것 (번쩍이는 이유) */
export function unseenItems(items = [], seen = []) {
  const s = new Set(seen);
  return items.filter((it) => !s.has(it.code));
}

/** ❗ 를 눌렀을 때 펼칠 것: 안 본 것 중 가장 먼저 온 것, 없으면 가장 최근 것, 그것도 없으면 null */
export function itemToOpen(items = [], seen = []) {
  return unseenItems(items, seen)[0] || items.at(-1) || null;
}

/** 편지 [길 안내]: 'license' 는 면허 시험장 안내, 그 밖에는 guideMainStoryJob 종류 */
export function runLetterAction(engine, action) {
  if (!action) return;
  if (action === 'license') return void engine?.licenseTest?.();
  // 'farming' (보리 · 농장섬) · 'namsan' (냥시장 · 남산타워) · 'garage_draw' … 는 engine 의 길 안내 종류
  return void engine?.guideMainStoryJob?.(action);
}
