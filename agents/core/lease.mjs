// ============================================================
//  실행기 lease 와 fencing token (docs/agents/core-contract.md "lease")
//
//  LeaseClient   acquire() 로 lease 를 얻고 하트비트마다 renew(). 다른 실행기가 쥐고 있으면(409 LEASE_HELD) held=false.
//                token 은 행동 보고 · 체크포인트 저장에 실어 보낸다. 인계된 뒤의 오래된 실행기 기록은 서버가 409 STALE_LEASE 로 막는다.
//                서버가 lease API 를 모르면(404 · 405 — 옛 서버) 막지 않고 lease 없이 계속한다 (점진 배포).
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
    if (!r) return this.held && this.now() < this.expiresAt; // 네트워크: 아직 만료 전이면 계속 (서버가 돌아오면 갱신)
    if (r.status === 404 || r.status === 405) { this.unsupported = true; this.held = true; return true; }
    if (r.ok) {
      const lost = this.token != null && Number(r.json?.token) !== this.token;
      this.token = Number(r.json?.token) || null;
      this.expiresAt = Date.parse(r.json?.expiresAt) || this.now() + this.ttlSeconds * 1000;
      this.held = true;
      if (r.json?.takenOver) this.log(`lease 인계 받음 (token ${this.token})`);
      if (lost) this.log(`lease token 바뀜 → ${this.token}`);
      return true;
    }
    if (r.status === 409) {
      if (this.held) this.log('lease 를 다른 실행기에 넘김 — 이 에이전트 움직임 멈춤');
      this.held = false;
      this.heldBy = r.json?.code ?? 'LEASE_HELD';
      return false;
    }
    return this.held && this.now() < this.expiresAt;
  }

  renew() { return this.acquire(); }

  async release() {
    if (this.unsupported || this.token == null) return;
    await this.api('POST', '/api/v1/agent/lease/release', { holder: this.holder, token: this.token }).catch(() => null);
    this.held = false;
  }

  /** 보고에 실을 token (lease 없이 도는 옛 서버면 null) */
  fencingToken() { return this.unsupported ? null : this.token; }
}
