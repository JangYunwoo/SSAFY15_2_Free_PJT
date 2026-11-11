// ============================================================
//  결과를 모르는 돈 · 보상 요청의 멱등 키 재사용 (docs/agents/core-contract.md "중복 실행 방지")
//
//  구매 · 보상 · 베팅 요청이 타임아웃 · 네트워크 · 5xx 로 끝나면 서버가 처리했는지 알 수 없다.
//  같은 요청(method · path · body)을 다시 보낼 때 새 키를 만들면 서버가 두 번 처리할 수 있으므로,
//  결과를 모르는 요청의 키를 기억했다가 그대로 다시 쓴다. 서버는 같은 Idempotency-Key 에 처음 결과를 돌려준다.
//  확실한 응답(2xx · 4xx)을 받으면 잊는다. 체크포인트로 재시작 뒤에도 이어진다.
// ============================================================
import { createHash, randomUUID } from 'node:crypto';

const TTL_MS = 30 * 60_000;
const MAX = 200;

export function requestFingerprint(method, path, body) {
  return createHash('sha256').update(`${method} ${path} ${body === undefined ? '' : JSON.stringify(body)}`).digest('hex').slice(0, 32);
}

/** 결과를 모름: 응답 없음 · 타임아웃 · 429 · 5xx */
export function outcomeUnknown(res) {
  return !res || res.timeout || res.status === 429 || res.status >= 500;
}

export class IdempotencyKeys {
  constructor({ now = () => Date.now(), uuid = randomUUID, ttlMs = TTL_MS } = {}) {
    Object.assign(this, { now, uuid, ttlMs });
    this.pending = new Map(); // 지문 → { key, at }
    this.reused = 0; // 결과를 모르는 요청을 같은 키로 다시 보낸 횟수 (요청 계측)
  }

  /** 이 요청에 쓸 키: 결과를 모르는 같은 요청이 있으면 그 키, 아니면 explicit 또는 새 키 */
  keyFor(method, path, body, explicit = null) {
    this.prune();
    const fp = requestFingerprint(method, path, body);
    const hit = this.pending.get(fp);
    if (hit) { this.reused++; return { key: hit.key, fp, reused: true }; }
    return { key: explicit ?? this.uuid(), fp, reused: false };
  }

  /** 응답을 보고 기억하거나 잊는다 */
  settle(fp, key, res) {
    if (outcomeUnknown(res)) {
      this.pending.set(fp, { key, at: this.now() });
      if (this.pending.size > MAX) this.pending.delete(this.pending.keys().next().value);
    } else {
      this.pending.delete(fp);
    }
  }

  prune() {
    const now = this.now();
    for (const [fp, v] of this.pending) if (now - v.at > this.ttlMs) this.pending.delete(fp);
  }

  export() { this.prune(); return Object.fromEntries([...this.pending].map(([fp, v]) => [fp, v])); }

  import(saved = {}) {
    for (const [fp, v] of Object.entries(saved ?? {})) {
      if (typeof v?.key === 'string' && Number.isFinite(v?.at)) this.pending.set(fp, { key: v.key, at: v.at });
    }
    this.prune();
  }

  get size() { return this.pending.size; }
}

/**
 * http(method, path, body, headers) 를 감싸 idem 요청에 키를 붙인다.
 * opts.key 가 있으면(같은 일은 같은 키) 그것이 기본이지만, 결과를 모르는 같은 요청이 있으면 그 키를 다시 쓴다.
 */
export function idempotentApi(http, keys) {
  return async (method, path, body, opts) => {
    const extra = opts?.headers ?? {}; // If-Match 같은 호출자 머리글은 그대로 (1108: 차 구매 428)
    if (!opts?.idem) return http(method, path, body, { ...extra });
    const { key, fp } = keys.keyFor(method, path, body, opts.key ?? null);
    let res;
    try {
      res = await http(method, path, body, { ...extra, 'Idempotency-Key': key });
    } catch (err) {
      keys.settle(fp, key, null);
      throw err;
    }
    keys.settle(fp, key, res);
    return res;
  };
}
