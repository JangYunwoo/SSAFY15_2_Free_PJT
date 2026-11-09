// 필드 낚시 입질 판정 (1101 #9) — three.js · DOM 없는 순수 모듈.
//  던진 찌가 물에 뜨면: 가짜 입질 1~3번(찌가 살짝 톡) → 진짜 입질(찌가 쑥 + 머리 위 "!") → 제한 시간 안에 연타.
//  진짜 입질 전에 누르거나 시간이 지나면 물고기가 달아난다. 어종 · 길이 · 보상은 서버가 정하고,
//  화면은 연타 결과 { presses, hookMs } 만 보낸다 (서버 FishingRules.hook 가 같은 표로 다시 검증).

/** 사람이 낼 수 있는 가장 빠른 연타 (서버 FishingRules.MAX_MASH_PER_SECOND 와 같음). 이보다 빠른 입력은 세지 않는다. */
export const MAX_MASH_PER_SECOND = 16;
const MIN_PRESS_GAP_MS = 1000 / MAX_MASH_PER_SECOND;

/** 등급별 연타 수 · 제한 시간 (서버 FishingRules.hook 와 같은 표). 어려운 물고기일수록 훨씬 많이 눌러야 한다 */
export const HOOK_BY_GRADE = {
  'S+': { presses: 22, windowMs: 3000 },
  S: { presses: 17, windowMs: 2800 },
  A: { presses: 12, windowMs: 2600 },
  B: { presses: 7, windowMs: 2400 },
  C: { presses: 4, windowMs: 2200 },
};

/** 가짜 입질 한 번의 길이 (초) */
export const NIBBLE_SECONDS = 0.35;

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** 이번 물고기의 연타 조건: 서버가 준 hook > 등급 표 > 난이도 (예전 물고기 · 손님 체험) */
export function hookChallenge(fish) {
  const h = fish?.hook;
  if (h && Number.isInteger(h.presses) && h.presses > 0 && Number.isFinite(h.windowMs) && h.windowMs > 0) {
    return { presses: h.presses, windowMs: h.windowMs };
  }
  if (fish?.grade && HOOK_BY_GRADE[fish.grade]) return { ...HOOK_BY_GRADE[fish.grade] };
  return { presses: 4 + Math.round(clamp01(fish?.difficulty ?? 0.2) * 5), windowMs: 2400 };
}

/**
 * 가짜 입질 시각들 (초, 오름차순): now+0.5 ~ 진짜 입질 0.7초 전 사이에 1~3번, 서로 겹치지 않게.
 * 자리가 모자라면 들어가는 만큼만 (0번일 수도 있음).
 */
export function planNibbles(now, biteAt, random = Math.random) {
  const start = now + 0.5;
  const end = biteAt - 0.7;
  if (!(end - start >= NIBBLE_SECONDS)) return [];
  const want = 1 + Math.min(2, Math.floor(random() * 3));
  const fits = Math.max(1, Math.floor((end - start) / (NIBBLE_SECONDS * 2)));
  const count = Math.min(want, fits);
  const slot = (end - start) / count;
  const out = [];
  for (let i = 0; i < count; i++) out.push(start + slot * i + random() * Math.max(0, slot - NIBBLE_SECONDS * 2));
  return out;
}

/** 찌가 물에 떨어진 순간 새 입질 판정을 만든다. 진짜 입질 시각은 armBite 로 (서버 응답 뒤) 정한다. */
export function createBite() {
  return { phase: 'wait', t: 0, biteAt: null, nibbles: [], nextNibble: 0, lastNibbleAt: -Infinity,
    challenge: null, presses: 0, hookMs: 0, lastPressMs: 0, reason: null };
}

/** 진짜 입질까지 남은 시간(초)과 연타 조건을 정한다. 가짜 입질도 이때 계획한다. */
export function armBite(run, biteInSeconds, challenge, random = Math.random) {
  if (run.phase !== 'wait') return run;
  run.biteAt = run.t + Math.max(0, biteInSeconds);
  run.challenge = challenge;
  run.nibbles = planNibbles(run.t, run.biteAt, random);
  run.nextNibble = 0;
  return run;
}

/**
 * 실시간 입질 (서버 FishingLiveBite): 입질 시각을 모른 채 기다린다. 가짜 입질 · 진짜 입질은 서버 신호로만 온다
 * (nibbleNow · biteNow). 이 동안 누르면 진짜 입질 전이므로 도망.
 */
export function armLive(run, challenge) {
  if (run.phase !== 'wait') return run;
  run.live = true;
  run.biteAt = null;
  run.challenge = challenge;
  run.nibbles = [];
  run.nextNibble = 0;
  return run;
}

/** 서버 신호: 가짜 입질 (찌가 살짝 톡) */
export function nibbleNow(run) {
  if (run?.phase === 'wait' && run.live) run.lastNibbleAt = run.t;
  return run;
}

/** 서버 신호: 진짜 입질 — 다음 tickBite 에서 'bite' */
export function biteNow(run) {
  if (run?.phase === 'wait' && run.live && run.biteAt == null) run.biteAt = run.t;
  return run;
}

/** 시간 흐름. 돌려주는 사건: 'nibble'(가짜 입질) · 'bite'(진짜 입질, "!") · 'escape'(시간 초과) · null */
export function tickBite(run, dt) {
  if (run.phase === 'wait') {
    run.t += dt;
    if (run.biteAt != null && run.t >= run.biteAt) {
      run.phase = 'hook';
      run.hookMs = 0;
      return 'bite';
    }
    if (run.nextNibble < run.nibbles.length && run.t >= run.nibbles[run.nextNibble]) {
      run.lastNibbleAt = run.nibbles[run.nextNibble];
      run.nextNibble++;
      return 'nibble';
    }
    return null;
  }
  if (run.phase === 'hook') {
    run.t += dt;
    run.hookMs += dt * 1000;
    if (run.hookMs > run.challenge.windowMs) {
      run.phase = 'escaped';
      run.reason = 'timeout';
      return 'escape';
    }
  }
  return null;
}

/**
 * 누르기 (E · Space · 클릭). 돌려주는 값:
 *  'early'(진짜 입질 전 → 도망) · 'press'(연타 1회) · 'hooked'(연타 다 채움) · null(무시: 너무 빠른 연타 · 끝난 판)
 */
export function pressBite(run) {
  if (run.phase === 'wait') {
    run.phase = 'escaped';
    run.reason = 'early';
    return 'early';
  }
  if (run.phase !== 'hook') return null;
  if (run.presses > 0 && run.hookMs - run.lastPressMs < MIN_PRESS_GAP_MS) return null;
  run.presses++;
  run.lastPressMs = run.hookMs;
  if (run.presses >= run.challenge.presses) {
    run.phase = 'landed';
    return 'hooked';
  }
  return 'press';
}

/** 서버에 보낼 연타 결과 ("!" 부터 마지막 연타까지 ms — 올림이라 서버 최소 시간 검사를 항상 통과) */
export const hookResult = (run) => ({ presses: run.presses, hookMs: Math.ceil(run.lastPressMs) });

/** 연타 HUD: 채운 비율 · 남은 시간 비율 */
export function hookProgress(run) {
  if (!run?.challenge) return { filled: 0, timeLeft: 1 };
  return {
    filled: clamp01(run.presses / run.challenge.presses),
    timeLeft: clamp01(1 - run.hookMs / run.challenge.windowMs),
  };
}

/** 찌 높이 오프셋 (물 높이 기준): 둥실 · 가짜 입질 톡 · 진짜 입질 쑥 */
export function bobberOffset(run, t) {
  if (!run) return 0;
  if (run.phase === 'hook') return -0.2 + Math.sin(t * 34) * 0.035;
  if (run.phase === 'landed') return -0.08;
  const since = run.t - run.lastNibbleAt;
  if (since >= 0 && since < NIBBLE_SECONDS) return -0.07 * Math.sin((since / NIBBLE_SECONDS) * Math.PI);
  return Math.sin(t * 3) * 0.03;
}
