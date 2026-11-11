// ============================================================
//  실행기 lease 와 fencing token (docs/agents/core-contract.md "lease")
//
//  LeaseClient   acquire() 로 lease 를 얻고 하트비트마다 renew(). 다른 실행기가 쥐고 있으면(409 LEASE_HELD) held=false.
//                token 은 행동 보고 · 체크포인트 저장에 실어 보낸다. 인계된 뒤의 오래된 실행기 기록은 서버가 409 STALE_LEASE 로 막는다.
//                서버가 lease API 를 모르면(404 · 405 — 옛 서버) 막지 않고 lease 없이 계속한다 (점진 배포).
//                네트워크 · 5xx 는 막지 않는다: 멈추는 것은 다른 실행기가 쥐고 있다는 확실한 답(409)뿐이다 (서버 장애로 50명이 모두 서지 않게).
// ============================================================
import { hostname } from 'node:os';

export function defaultHolder(pid = process.pid) {
  return `${hostname().replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 60)}:${pid}`.slice(0, 80);
}

export class LeaseClient {
  constructor({ api, holder = defaultHolder(), ttlSeconds = 180, log = () => {}, now = () => Date.now() } = {}) {
    Object.assign(this, { api, holder, ttlSeconds, log, now });
    this.token = null;
    this.expiresAt = 0;
    this.held = false;
    this.unsupported = false;
    this.heldBy = null;
  }

  /** 얻기 · 갱신. true = 이 실행기가 움직여도 됨 */
  async acquire() {
    if (this.unsupported) return true;
    const r = await this.api('POST', '/api/v1/agent/lease', { holder: this.holder, ttlSeconds: this.ttlSeconds }).catch(() => null);
    if (!r) return this.degraded(); // 네트워크: 계속 (서버가 돌아오면 갱신)
    if (r.status === 404 || r.status === 405) { this.unsupported = true; this.held = true; return true; }
    if (r.ok) {
      const lost = this.token != null && Number(r.json?.token) !== this.token;
      this.token = Number(r.json?.token) || null;
      this.expiresAt = Date.parse(r.json?.expiresAt) || this.now() + this.ttlSeconds * 1000;
      this.held = true;
      this.heldBy = null;
      if (r.json?.takenOver) this.log(`lease 인계 받음 (token ${this.token})`);
      if (lost) this.log(`lease token 바뀜 → ${this.token}`);
      return true;
    }
    if (r.status === 429) { // 요청 제한: 막힌 것이 아니라 못 물어본 것. 기존 만료시각까지는 그대로 (usable() 이 만료 뒤 새 행동을 막는다)
      if (!this.usable()) this.log(`lease 갱신 요청 제한 · 만료됨 (다시 ${Math.ceil((Number(r.retryAfterMs) || 0) / 1000)}초 뒤)`);
      return this.degraded();
    }
    if (r.status === 409) {
      if (this.held) this.log('lease 를 다른 실행기에 넘김 — 이 에이전트 움직임 멈춤');
      this.held = false;
      this.heldBy = r.json?.code ?? 'LEASE_HELD';
      return false;
    }
    return this.degraded(); // 5xx 등
  }

  /** 서버에 물을 수 없을 때: 409 로 밀려난 상태가 아니면 계속 움직인다 (token 은 마지막 값 — 서버가 오래된 기록을 막는다) */
  degraded() {
    if (this.heldBy && !this.held) return false;
    return true;
  }

  renew() { return this.acquire(); }

  /**
   * 새 상태 변경 행동을 시작해도 되나: 받은 lease 의 만료시각이 지났으면 false (갱신이 요청 제한 · 서버 오류로 막힌 동안).
   * 아직 lease 를 받은 적이 없거나(옛 서버 · 첫 얻기 전) 옛 서버면 막지 않는다. 서버 검증(fencing token)은 그대로다.
   */
  usable() {
    if (this.unsupported || !this.expiresAt) return true;
    if (this.heldBy && !this.held) return false;
    return this.now() < this.expiresAt;
  }

  async release() {
    if (this.unsupported || this.token == null) return;
    await this.api('POST', '/api/v1/agent/lease/release', { holder: this.holder, token: this.token }).catch(() => null);
    this.held = false;
  }

  /** 보고에 실을 token (lease 없이 도는 옛 서버면 null) */
  fencingToken() { return this.unsupported ? null : this.token; }
}
