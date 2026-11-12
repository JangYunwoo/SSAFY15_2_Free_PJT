// ============================================================
//  AI 시민 Planner 모델 연결 상태 (로컬 Qwen 연결 · 복구)
//  설계: docs/agents/ai-citizen-local-qwen-connection.md
//
//  운영자가 고른 모드(OFF · SHADOW · ACTIVE, shadow.mjs resolveShadowMode)와 모델 연결 상태는 따로다.
//  이 모듈은 연결 상태만 안다: AVAILABLE(사용 가능) · DISCONNECTED(연결 끊김) · RECOVERING(복구 확인 중).
//  모드를 읽거나 바꾸지 않는다 → Qwen 이 꺼져도 ACTIVE/SHADOW 설정은 그대로, 다시 켜져도 OFF 는 OFF.
//
//  - 호출마다 시간 제한 (deadlineMs) + 취소(AbortSignal). 늦게 온 답은 표(ticket) · 세대(epoch)가 맞지 않으면 버린다 (STALE_RESPONSE).
//  - 한 번에 하나만 (MODEL_BUSY) — 판단 요청이 쌓이지 않는다.
//  - 연결 실패(MODEL_UNAVAILABLE · MODEL_TIMEOUT · MODEL_AUTH)는 바로 끊김, 모델 오류(MODEL_ERROR)는 3번 연속이면 끊김.
//  - 끊긴 동안 chat 은 네트워크 없이 바로 MODEL_UNAVAILABLE (행동마다 긴 타임아웃을 되풀이하지 않음).
//  - 복구 확인(probe)은 기존 백오프(core/rate-gate.mjs limitBackoffMs, 서버 AgentAiGate 와 같은 60초 → 5분)로 제한된 간격에만.
//    probe 는 판단 경계(관찰자가 다음 판단을 시작할 때)에서만 부른다 → 진행 중 행동을 끊지 않는다.
//  - probe 성공 = RECOVERING. 다음 실제 판단이 성공해야 AVAILABLE (그 판단은 최신 스냅샷으로 새로 만든다).
//  - 로그는 상태가 바뀔 때만 한 줄. 끊긴 동안 건너뛴 판단은 숫자로만 세고 복구 때 한 번에 남긴다.
//  - 프롬프트 · 응답 원문 · 인증 정보는 기록하지 않는다.
// ============================================================
import { limitBackoffMs } from '../core/rate-gate.mjs';

export const LINK = Object.freeze({ AVAILABLE: 'AVAILABLE', DISCONNECTED: 'DISCONNECTED', RECOVERING: 'RECOVERING' });
/** 연결 실패로 보는 코드 (모델 판단 실패 · 게임 행동 실패와 다르다) */
export const CONNECTION_CODES = Object.freeze(['MODEL_UNAVAILABLE', 'MODEL_TIMEOUT', 'MODEL_AUTH', 'MODEL_CANCELLED']);
/** 링크가 직접 만드는 코드 (모델에 닿지 않았거나 답을 버림) */
export const LINK_CODES = Object.freeze([...CONNECTION_CODES, 'MODEL_BUSY', 'STALE_RESPONSE']);
export const PROBE_MIN_MS = 60_000;
export const PROBE_MAX_MS = 5 * 60_000;
export const MODEL_ERROR_TRIP = 3;

/** 링크가 던지는 오류: noRetry 면 askPlanner 가 같은 판단에서 다시 묻지 않는다 */
const codeError = (code, message = code) => Object.assign(new Error(message), { code, noRetry: LINK_CODES.includes(code) });

export class ModelLink {
  /**
   * @param {{ model?:string, chat:Function, probe?:Function }} client 모델 클라이언트 (local-model.mjs plannerClient · relayPlannerClient · 가짜)
   */
  constructor({ client, transport = 'direct', deadlineMs = 20_000, probeMinMs = PROBE_MIN_MS, probeMaxMs = PROBE_MAX_MS,
    now = () => Date.now(), random = Math.random, log = () => {}, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    if (!client?.chat) throw new Error('ModelLink 에는 chat 이 있는 클라이언트가 필요합니다');
    Object.assign(this, { client, transport, deadlineMs, probeMinMs, probeMaxMs, now, random, log, setTimer, clearTimer });
    this.state = LINK.AVAILABLE;
    this.since = now();
    this.downSince = null;
    this.lastDownMs = null;        // 직전 끊김이 이어진 시간 (복구 때)
    this.lastDownSince = null;     // 직전 끊김이 시작된 시각 (경험 활용: 끊긴 동안 끝난 행동 세기)
    this.failures = 0;             // 끊긴 뒤 probe 실패 포함 연속 실패 (백오프 단계)
    this.modelErrors = 0;          // 연속 모델 오류
    this.nextProbeAt = 0;
    this.lastCode = null;
    this.epoch = 0;                // 끊김 · 취소마다 +1 → 그 전에 나간 답은 낡은 것
    this.ticket = 0;
    this.inflight = null;          // { ticket, ctl }
    this.probing = null;
    this.skippedWhileDown = 0;     // 이번 끊김 동안 건너뛴 판단 (복구 때 기록 · 0 으로)
    this.resumePending = false;    // 복구 확인 뒤 아직 첫 판단 전
    this.stats = { calls: 0, ok: 0, failures: 0, skipped: 0, busy: 0, stale: 0, probes: 0, probeFailures: 0, recoveries: 0, disconnects: 0 };
  }

  get model() { return this.client.model ?? null; }

  /** 지금 모델을 불러도 되는가 (끊김이면 아니다 — probe 로만 확인) */
  ready() { return this.state !== LINK.DISCONNECTED; }

  /** 끊긴 상태에서 복구 확인을 해 볼 때가 됐는가 */
  probeDue() { return this.state === LINK.DISCONNECTED && !this.probing && this.now() >= this.nextProbeAt; }

  /** 판단을 건너뛴다 (끊김 중). 로그 없이 숫자만 */
  skip() { this.skippedWhileDown++; this.stats.skipped++; }

  setState(next, code = null) {
    if (this.state === next) return;
    const prev = this.state;
    this.state = next;
    this.since = this.now();
    if (next === LINK.DISCONNECTED) {
      this.downSince = this.now();
      this.stats.disconnects++;
      this.log(`AI 시민 모델 연결 끊김 (${code ?? '-'}) → 규칙 생활 계속 · ${Math.round((this.nextProbeAt - this.now()) / 1000)}초 뒤 복구 확인`);
    } else if (next === LINK.RECOVERING) {
      this.log(`AI 시민 모델 응답 확인 → 복구 확인 중 (다음 판단 경계에서 최신 상태로 재개, 끊긴 동안 건너뛴 판단 ${this.skippedWhileDown})`);
    } else if (next === LINK.AVAILABLE && prev !== LINK.AVAILABLE) {
      this.stats.recoveries++;
      this.log(`AI 시민 모델 연결 복구 (끊김 ${Math.round((this.lastDownMs ?? 0) / 1000)}초 · 건너뛴 판단 ${this.skippedWhileDown})`);
    }
  }

  /** 연결 실패 → 끊김 (이미 끊김이면 백오프만 늘림). 나가 있던 호출은 취소 · 낡은 것으로 */
  down(code) {
    this.lastCode = code;
    this.failures++;
    this.stats.failures++;
    this.nextProbeAt = this.now() + limitBackoffMs(this.failures, { baseMs: this.probeMinMs, maxMs: this.probeMaxMs, random: this.random });
    this.resumePending = false;
    if (this.state !== LINK.DISCONNECTED) {
      this.epoch++;
      this.setState(LINK.DISCONNECTED, code);
    }
  }

  /** 나가 있는 호출을 취소하고 그 답을 버린다 (모드 OFF · 계정 아님 등). 연결 상태는 바꾸지 않는다 */
  cancel(reason = 'MODEL_CANCELLED') {
    this.epoch++;
    if (this.inflight) { try { this.inflight.ctl.abort(codeError(reason)); } catch { /* 이미 끝남 */ } }
  }

  /**
   * 판단 경계에서만 부른다. 끊김이고 확인할 때가 됐으면 한 번 probe (짧은 시간 제한). 성공이면 RECOVERING.
   * @returns {Promise<boolean>} 지금 모델을 불러도 되는가
   */
  async check() {
    if (!this.probeDue()) return this.ready();
    this.stats.probes++;
    const run = (async () => {
      const ctl = new AbortController();
      const timer = this.setTimer(() => ctl.abort(codeError('MODEL_TIMEOUT')), Math.min(this.deadlineMs, 10_000));
      try {
        const ok = this.client.probe ? await this.client.probe({ signal: ctl.signal }) : true;
        if (!ok) throw codeError('MODEL_UNAVAILABLE');
        this.lastDownMs = this.downSince === null ? null : this.now() - this.downSince;
        this.lastDownSince = this.downSince;
        this.resumePending = true;
        this.setState(LINK.RECOVERING);
        return true;
      } catch (e) {
        this.stats.probeFailures++;
        this.down(e?.code && CONNECTION_CODES.includes(e.code) ? e.code : 'MODEL_UNAVAILABLE');
        return false;
      } finally { this.clearTimer(timer); }
    })();
    this.probing = run;
    try { return await run; } finally { this.probing = null; }
  }

  /**
   * 한 번 묻는다 (local-model.mjs askPlanner 가 부르는 클라이언트 모양 그대로). 끊김 · 동시 호출 · 늦은 답은 코드로 던진다.
   */
  async chat(messages, { schema = null } = {}) {
    if (this.state === LINK.DISCONNECTED) { throw codeError('MODEL_UNAVAILABLE', '모델 연결 끊김 (복구 확인 전)'); }
    if (this.inflight) { this.stats.busy++; throw codeError('MODEL_BUSY', '앞 판단이 아직 모델을 기다리는 중'); }
    const ticket = ++this.ticket;
    const epoch = this.epoch;
    const ctl = new AbortController();
    this.inflight = { ticket, ctl };
    this.stats.calls++;
    let timer = null;
    const deadline = new Promise((_, reject) => {
      timer = this.setTimer(() => { const e = codeError('MODEL_TIMEOUT', '모델 응답 시간 초과'); ctl.abort(e); reject(e); }, this.deadlineMs);
    });
    // 취소되면 (cancel) 기다리지 않고 바로 끝낸다
    const cancelled = new Promise((_, reject) => ctl.signal.addEventListener('abort', () => reject(ctl.signal.reason ?? codeError('MODEL_CANCELLED')), { once: true }));
    const call = Promise.resolve().then(() => this.client.chat(messages, { schema, signal: ctl.signal }));
    let settled = false;
    // 시간 초과 · 취소 뒤 늦게 도착한 답: 쓰지 않고 숫자만 센다 (처리되지 않은 거절도 남기지 않음)
    call.then(() => { if (settled) this.stats.stale++; }, () => {});
    let text;
    try {
      text = await Promise.race([call, deadline, cancelled]);
    } catch (e) {
      settled = true;
      const code = e?.code ?? 'MODEL_ERROR';
      if (epoch !== this.epoch) throw codeError('STALE_RESPONSE', '낡은 판단의 응답 (버림)'); // 취소된 판단 (늦게 온 답은 위에서 셈)
      if (CONNECTION_CODES.includes(code)) this.down(code);
      else if (code === 'MODEL_ERROR' && ++this.modelErrors >= MODEL_ERROR_TRIP) { this.modelErrors = 0; this.down('MODEL_ERROR'); }
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { code, noRetry: LINK_CODES.includes(code) || this.state === LINK.DISCONNECTED });
    } finally {
      this.clearTimer(timer);
      if (this.inflight?.ticket === ticket) this.inflight = null;
    }
    // 답이 왔어도 그 사이 끊김 · 취소 · 새 호출이 있었으면 버린다 (예전 판단의 답을 다시 쓰지 않음)
    if (epoch !== this.epoch || ticket !== this.ticket) { this.stats.stale++; throw codeError('STALE_RESPONSE', '낡은 판단의 응답 (버림)'); }
    this.stats.ok++;
    this.modelErrors = 0;
    this.failures = 0;
    if (this.state !== LINK.AVAILABLE) this.setState(LINK.AVAILABLE);
    return text;
  }

  /**
   * 판단 기록에 붙이는 연결 사실 (shadow 기록 link 칸). 복구 뒤 첫 판단이면 resumed=true 와 끊긴 시간 · 건너뛴 판단 수를 한 번만 넘기고 0 으로.
   */
  takeRecord(failureCode = null) {
    const resumed = this.resumePending && this.state === LINK.AVAILABLE;
    const out = { transport: String(this.transport).toUpperCase(), state: this.state, resumed, downMs: resumed ? this.lastDownMs : null,
      skippedWhileDown: resumed ? this.skippedWhileDown : null, failureCode: failureCode && LINK_CODES.includes(failureCode) ? failureCode : null,
      staleDiscarded: this.stats.stale };
    if (resumed) { this.resumePending = false; this.skippedWhileDown = 0; }
    return out;
  }

  snapshot() {
    return { transport: this.transport, state: this.state, since: this.since, lastCode: this.lastCode, nextProbeAt: this.state === LINK.DISCONNECTED ? this.nextProbeAt : null,
      skippedWhileDown: this.skippedWhileDown, ...this.stats };
  }
}
