// ============================================================
//  세 시민 동시 판단 시험 도구 (시험 전용 · 실행기 기능 코드 아님)
//  docs/agents/ai-citizen-three-citizens-operations.md 7-4절
//
//  - GatedPlanScheduler: 실제 PlanScheduler 그대로 (기본값 · 예산 · 만료 · FIFO) + 시험용 문(gate).
//    문이 닫혀 있는 동안에는 차례를 주지 않고 줄만 세운다 → 세 시민 요청이 모두 줄에 선 뒤 한꺼번에 연다.
//    시간 운 · 긴 sleep 없이 "같은 시점의 세 요청"을 재현한다. 줄에 선 순서 · 차례 · 반납 · 만료를 시각과 함께 남긴다.
//  - tracedApi: 시민 세션 http 를 감싸 요청마다 시작 · 끝 · 상태 · 코드를 남긴다 (스냅샷이면 그때 읽은 잔액 · 계정).
//    본문 · 응답 원문 · 쿠키는 남기지 않는다.
// ============================================================
import { PlanScheduler } from '../plan-scheduler.mjs';

export class GatedPlanScheduler extends PlanScheduler {
  constructor(config = {}, opts = {}) {
    super(config, opts);
    this.held = false;
    this.trace = [];            // { citizen, event: enqueue|grant|release|drop|reject, at, code? }
    this.onGrant = null;        // (grant) => void — 시험 훅 (예: 기다리는 시민 상태 바꾸기)
  }

  hold() { this.held = true; }
  open() { this.held = false; this.pump(); }
  pump() { if (!this.held) super.pump(); }

  acquire(citizen) {
    const key = String(citizen ?? '');
    const at = this.now();
    this.trace.push({ citizen: key, event: 'enqueue', at });
    return super.acquire(citizen).then((r) => {
      if (!r.ok) {
        this.trace.push({ citizen: key, event: r.code.startsWith('BUDGET') || r.code === 'SCHEDULER_CLOSED' ? 'reject' : 'drop', at: this.now(), code: r.code });
        return r;
      }
      const grant = { citizen: key, event: 'grant', at: at + r.waitedMs, waitedMs: r.waitedMs, waitingAfter: this.waiting.map((w) => w.citizen) };
      this.trace.push(grant);
      try { this.onGrant?.(grant); } catch { /* 훅 실패는 차례에 영향 없음 */ }
      const release = r.release;
      return { ...r, release: () => { this.trace.push({ citizen: key, event: 'release', at: this.now() }); release(); } };
    });
  }

  /** 줄에 n 명이 설 때까지 (문 닫힌 동안). 시간 안에 못 서면 false */
  async waitQueued(n, timeoutMs = 20_000, tick = 5) {
    const end = Date.now() + timeoutMs;
    while (this.waiting.length < n) {
      if (Date.now() > end) return false;
      await new Promise((r) => setTimeout(r, tick));
    }
    return true;
  }

  /** 모든 시민의 최소 간격 · 예산이 풀릴 때까지 남은 시간 (ms, 0 이면 바로) */
  budgetWaitMs(citizens) {
    let need = 0;
    for (const c of citizens) {
      const last = this.lastGrant.get(String(c));
      if (last != null) need = Math.max(need, last + this.minIntervalMs - this.now());
    }
    return Math.max(0, need);
  }
}

const SNAPSHOT = '/api/v1/agent/world-snapshot';

/** 시민 세션 api 를 감싸 요청 기록을 events 에 남긴다 (원문 없음) */
export function tracedApi(api, { events, now = () => Date.now() }) {
  return async (method, path, body) => {
    const p = String(path).split('?')[0];
    const ev = { method, path: p, start: now() };
    events.push(ev);
    try {
      const r = await api(method, path, body);
      Object.assign(ev, { end: now(), status: r?.status ?? null, code: r?.json?.code ?? null });
      if (p === SNAPSHOT && r?.ok) {
        ev.coins = r.json?.economy?.coins ?? null;
        ev.playerId = r.json?.identity?.playerId ?? null;
        ev.residentialHomes = r.json?.economy?.residentialHomes ?? null;
      }
      return r;
    } catch (e) {
      Object.assign(ev, { end: now(), status: null, code: 'NETWORK' });
      throw e;
    }
  };
}

/** 라운드마다 요청 순서를 돌린다 (특정 시민이 늘 첫 번째가 되지 않게) */
export function rotate(list, k) {
  const n = list.length;
  if (!n) return [];
  const s = ((k % n) + n) % n;
  return [...list.slice(s), ...list.slice(0, s)];
}

/** 한 시민의 한 판단 요약 (스케줄러 trace · api events · 기록) */
export function decisionSummaryOf({ citizen, requestAt, trace, events, out }) {
  const mine = trace.filter((t) => t.citizen === citizen && t.at >= requestAt);
  const enq = mine.find((t) => t.event === 'enqueue');
  const grant = mine.find((t) => t.event === 'grant');
  const release = mine.find((t) => t.event === 'release');
  const drop = mine.find((t) => t.event === 'drop' || t.event === 'reject');
  const ev = events.filter((e) => e.start >= requestAt && (!release || e.start <= release.at));
  const snap = ev.find((e) => e.path === SNAPSHOT);
  const model = ev.filter((e) => e.method === 'POST' && e.path === '/api/v1/agent/ai-citizen/planner-model');
  const modelMs = model.reduce((s, e) => s + ((e.end ?? e.start) - e.start), 0);
  const rec = out?.record ?? null;
  const outcome = drop ? drop.code
    : !rec ? 'NO_DECISION'
    : rec.ai.valid ? 'VALID'
    : rec.ai.code ?? 'FALLBACK';
  return {
    citizen,
    requestAt,
    enqueuedAt: enq?.at ?? null,
    grantedAt: grant?.at ?? null,
    snapshotAt: snap?.start ?? null,
    snapshotCoins: snap?.coins ?? null,
    snapshotPlayerId: snap?.playerId ?? null,
    model: model.map((e) => ({ start: e.start, end: e.end ?? null, ms: (e.end ?? e.start) - e.start, status: e.status, code: e.code })),
    releasedAt: release?.at ?? null,
    queueWaitMs: grant ? grant.waitedMs : drop ? drop.at - (enq?.at ?? requestAt) : null,
    modelMs: model.length ? modelMs : null,
    totalMs: (release?.at ?? drop?.at ?? null) != null ? (release?.at ?? drop.at) - requestAt : null,
    outcome,
    retries: rec?.ai?.retries ?? null,
    modelCalls: rec?.ai?.modelCalls ?? null,
    correlationId: rec?.correlationId ?? null,
    decisionId: out?.decisionId ?? null,
    ai: rec?.ai?.action ?? null,
    coins: rec?.coins ?? null,
    shortfall: rec?.shortfall ?? null,
    target: rec?.home?.target?.propertyId ?? null,
    experienceKeys: rec?.experience?.actionKeys ?? null,
  };
}
