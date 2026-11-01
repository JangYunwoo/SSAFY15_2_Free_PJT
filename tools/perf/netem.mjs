// ============================================================
//  지연 · 손실 · 순서 역전 · 중복 주입 규칙 (14번 T7). netem-proxy.mjs 가 쓰고, 테스트가 직접 확인한다.
//  서버 · 브라우저 코드는 안 바꾼다. OS tc netem 대신 WebSocket 프레임 단위로 (Windows 에서도 돈다).
//
//  같은 씨앗(seed) + 같은 방향 + 같은 접속 번호면 프레임 i 의 결정(버림 · 역전 · 중복 · 흔들림 값)이 늘 같다:
//  프레임마다 결과와 상관없이 난수를 정해진 개수(DRAWS)만 꺼낸다 → 앞 프레임 결과가 뒤 프레임 결정을 바꾸지 않음.
//  burst-drop 은 접속 시작부터 잰 시각 tMs 로 정한다 (예: 3000@20s = 20초째부터 3초 동안 전부 버림).
// ============================================================

/** 32비트 씨앗 → [0, 1) 난수 (mulberry32) */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 씨앗 + 이름들 → 32비트 씨앗 (FNV-1a). 접속 번호 · 방향마다 따로인 난수 줄 */
export function seedFor(seed, ...parts) {
  let h = 0x811c9dc5;
  for (const ch of [String(seed), ...parts.map(String)].join('|')) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** "3000@20s" · "3000@20000" · "500@5s,3000@20s" → [{ atMs, durMs }] */
export function parseBurst(spec) {
  if (spec == null || spec === '' || spec === 'none' || spec === 'true') return [];
  return String(spec).split(',').map((part) => {
    const m = /^\s*(\d+(?:\.\d+)?)(ms|s)?\s*@\s*(\d+(?:\.\d+)?)(ms|s)?\s*$/.exec(part);
    if (!m) throw new Error(`burst-drop 모양이 틀림: ${part} (예: 3000@20s)`);
    const ms = (v, unit) => Number(v) * (unit === 's' ? 1000 : 1);
    return { durMs: ms(m[1], m[2]), atMs: ms(m[3], m[4] ?? 'ms') };
  });
}

const num = (v, def, name, max = Infinity) => {
  if (v == null || v === 'true') return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new Error(`--${name} 값이 틀림: ${v}`);
  return n;
};

/**
 * CLI 옵션 → 방향 하나의 규칙. 공통 --delay 80 --jitter 40 --loss 0.02 --reorder 0.05 --dup 0.02 --burst-drop 3000@20s,
 * 방향만 바꾸려면 --up-delay (브라우저 → 서버) · --down-loss (서버 → 브라우저) 처럼 앞에 up- / down-
 */
export function parseDirection(args, dir) {
  const pick = (k) => args[`${dir}-${k}`] ?? args[k];
  return {
    delay: num(pick('delay'), 0, 'delay'),
    jitter: num(pick('jitter'), 0, 'jitter'),
    loss: num(pick('loss'), 0, 'loss', 1),
    reorder: num(pick('reorder'), 0, 'reorder', 1),
    dup: num(pick('dup'), 0, 'dup', 1),
    burst: parseBurst(pick('burst-drop')),
  };
}

export const NO_FAULTS = Object.freeze({ delay: 0, jitter: 0, loss: 0, reorder: 0, dup: 0, burst: [] });
const DRAWS = 5; // 손실 · 흔들림 · 역전 · 중복 · 중복 흔들림

/**
 * 방향 하나의 프레임 결정 (시간 계산 없음, 순수). 같은 (rule, seed, index, tMs) → 같은 결과.
 * keepFirst: 앞 프레임 몇 개는 버리지 않음 (hello · welcome 을 잃으면 접속 자체가 안 되므로, 기본 1)
 * → { index, drop: null|'loss'|'burst', delay, reorder, dupDelay: null|ms }
 */
export function createFaultSchedule(rule = NO_FAULTS, seed = 1, { keepFirst = 1 } = {}) {
  const rnd = mulberry32(seed);
  let index = 0;
  const stats = { frames: 0, loss: 0, burst: 0, reorder: 0, dup: 0 };
  return {
    stats,
    next(tMs = 0) {
      const i = index++;
      const r = Array.from({ length: DRAWS }, rnd);
      const keep = i < keepFirst;
      const inBurst = !keep && rule.burst.some((b) => tMs >= b.atMs && tMs < b.atMs + b.durMs);
      const lost = !keep && r[0] < rule.loss;
      const delay = Math.max(0, rule.delay + (r[1] * 2 - 1) * rule.jitter);
      const reorder = !keep && r[2] < rule.reorder;
      const dup = !keep && r[3] < rule.dup;
      const drop = inBurst ? 'burst' : lost ? 'loss' : null;
      stats.frames++;
      if (drop) stats[drop]++;
      else { if (reorder) stats.reorder++; if (dup) stats.dup++; }
      return {
        index: i, drop, delay,
        reorder: !drop && reorder,
        dupDelay: !drop && dup ? Math.max(0, rule.delay + (r[4] * 2 - 1) * rule.jitter) : null,
      };
    },
  };
}

/**
 * 결정 → 실제로 내보낼 시각들 (보낸 순서를 지키는 줄 하나). nowMs 는 프레임이 도착한 시각.
 * 보통 프레임은 앞 프레임보다 먼저 나가지 않게 max(now+delay, 마지막) — 흔들림만으로는 순서가 안 바뀐다.
 * 역전 프레임은 지연을 한 번 더(delay + jitter + 1ms) 받고 "마지막" 을 안 밀어서 뒤 프레임이 앞지른다.
 * 중복은 원래 것 뒤에 한 번 더. → { lane, plan(decision, nowMs) → [ms...] (빈 배열 = 버림) }
 */
export function createLane(rule = NO_FAULTS) {
  let last = 0;
  return {
    plan(d, nowMs) {
      if (d.drop) return [];
      let at;
      if (d.reorder) at = nowMs + d.delay + rule.delay + rule.jitter + 1;
      else { at = Math.max(nowMs + d.delay, last); last = at; }
      const out = [at];
      if (d.dupDelay != null) out.push(Math.max(at, nowMs + d.dupDelay) + 1);
      return out;
    },
  };
}

/** 테스트 · 미리 보기: 도착 시각 목록 → 프레임마다 결정 + 내보낼 시각 */
export function planFrames(rule, seed, times, opts) {
  const s = createFaultSchedule(rule, seed, opts);
  const lane = createLane(rule);
  return times.map((t) => { const d = s.next(t); return { ...d, at: t, sends: lane.plan(d, t) }; });
}

/** 내보낼 시각 순서대로 늘어놓은 프레임 번호 (중복은 두 번) — 역전 · 중복 확인용 */
export function deliveryOrder(planned) {
  return planned.flatMap((p) => p.sends.map((at) => ({ at, i: p.index })))
    .sort((a, b) => a.at - b.at || a.i - b.i).map((x) => x.i);
}
