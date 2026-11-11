// ============================================================
//  요청 제한(429) 대기 · 요청량 계측 (2026-11-11 운영 부하 실험 후속)
//
//  서버 RateLimitFilter 는 로그인 사용자별로 쓰기(GET · HEAD 아닌 /api/v1) 60회/분, 조회 600회/분을 센다.
//  lease · heartbeat · 행동 기록 · 생활 행동이 모두 같은 쓰기 바구니를 쓴다. 한 기능이 몰아 보내면 나머지가 같이 막힌다.
//
//  RateGate     시민 한 명의 대기 상태. 429 를 받으면 그 종류에 맞는 바구니만 막는다.
//                 - 계정 공통 쓰기 제한(code RATE_LIMITED + details.maxRequests) → 그 시민의 쓰기 요청 전체
//                 - 계정 공통 조회 제한 → 그 시민의 조회 요청 전체
//                 - 그 밖의 429(낚시 쿨다운 · NPC 대화 간격 …) → 그 기능(메서드 + 정규화 경로)만
//               막힌 동안의 요청은 보내지 않고 바로 "보류" 응답을 돌려준다(타이머 · 대기열 없음).
//               서버가 준 대기시간(Retry-After 초 · HTTP 날짜, 본문 retryAfterSeconds · retryAt)보다 일찍 보내지 않는다.
//               값이 없거나 틀리면 제한된 지수 백오프 + jitter. 반복 429 가 끝나는 시각을 앞당기지 않는다.
//  RequestStats 시민별 · 메서드별 · 정규화 경로별 실제 전송 · 상태 · 오류 코드 · 서버 429 · 보류(클라이언트) 집계.
//               로컬 집계만 한다(서버에 계측 요청을 보내지 않음). 본문 · 쿠키 · 인증 머리글 · 대화 원문은 남기지 않는다.
//  QueueMeter   기록 큐(행동 · 이벤트 · 기억 · 관계 · 학습)의 길이 · 최고 대기시간 · 재전송 · 누락.
//  RetryClock   기록 큐가 429 뒤 언제 다시 보낼지. 새 기록이 생겼다고 앞당기지 않는다.
// ============================================================

const API_PREFIX = '/api/v1/';
const CODE = /^[A-Z][A-Z0-9_]{0,39}$/;
const MAX_WAIT_MS = 60 * 60_000; // 서버 값이 이보다 길면 이만큼만 (기능 쿨다운이 비정상적으로 길어도 시민이 영영 서지 않게)

/** 숫자 · 짧은 대문자 코드만 경로 조각으로 남긴다. 숫자 id · UUID · 긴 hex 는 :id */
export function normalizeRoute(path) {
  const clean = String(path ?? '').split(/[?#]/)[0];
  return clean.split('/').map((seg) => {
    if (!seg) return seg;
    if (/^\d+$/.test(seg)) return ':id';
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':id';
    if (/^[0-9a-f]{16,}$/i.test(seg)) return ':id';
    if (seg.length > 40) return ':long';
    return seg;
  }).join('/') || '/';
}

export function isRead(method) {
  const m = String(method ?? 'GET').toUpperCase();
  return m === 'GET' || m === 'HEAD';
}

/** 로그인 · 회원가입은 로그인 전 요청이라 서버가 IP 바구니로 센다 (로그인한 시민의 쓰기 바구니와 다르다) */
function isAnonymousAuth(path) {
  const p = String(path ?? '').split('?')[0];
  return p === '/api/v1/auth/login' || p === '/api/v1/auth/signup';
}

/**
 * Retry-After 머리글 → ms. 초(정수) 또는 HTTP 날짜. 없거나 틀리면 null.
 * 음수 · 소수 · 글자 섞인 값은 틀린 값이다 (RFC 9110 delta-seconds = 1*DIGIT).
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value == null) return null;
  const s = String(value).trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  if (!/[A-Za-z]/.test(s)) return null; // "-5" · "1.5" · "12:00" 같은 값
  const at = Date.parse(s);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, at - now);
}

/** 서버가 알려 준 대기시간(ms): 머리글 · 본문 retryAfterSeconds · 본문 retryAt 중 가장 긴 유효값. 없으면 null */
export function serverWaitMs({ retryAfter = null, json = null } = {}, now = Date.now()) {
  const values = [];
  const header = parseRetryAfter(retryAfter, now);
  if (header != null) values.push(header);
  const details = json?.details && typeof json.details === 'object' ? json.details : null;
  const seconds = Number(details?.retryAfterSeconds ?? json?.retryAfterSeconds);
  if ((details?.retryAfterSeconds ?? json?.retryAfterSeconds) != null && Number.isFinite(seconds) && seconds >= 0) values.push(seconds * 1000);
  const retryAt = details?.retryAt ?? json?.retryAt;
  if (typeof retryAt === 'string') {
    const at = Date.parse(retryAt);
    if (Number.isFinite(at)) values.push(Math.max(0, at - now));
  }
  return values.length ? Math.max(...values) : null;
}

/** 응답이 알려 준 다시 보낼 때까지의 ms (통신층이 붙인 값). 없으면 null — 기술 복구 대기에 쓴다 */
export function retryAfterMsOf(res) {
  const v = Number(res?.retryAfterMs);
  return Number.isFinite(v) && v >= 0 ? v : null;
}

/** 서버 값이 없을 때의 대기: base · 2^(n-1), 최대 maxMs, jitter 0.75~1.25 (그래도 maxMs 를 넘지 않음) */
export function limitBackoffMs(failures, { baseMs = 2000, maxMs = 60_000, random = Math.random } = {}) {
  const n = Math.max(1, Number(failures) || 1);
  const raw = Math.min(maxMs, baseMs * 2 ** Math.min(20, n - 1));
  return Math.min(maxMs, Math.round(raw * (0.75 + 0.5 * random())));
}

/** 계정 공통 제한(RateLimitFilter)의 429 인가. 기능 쿨다운도 code 를 RATE_LIMITED 로 쓰는 곳이 있어(NPC 대화) maxRequests 로 구분한다 */
export function isAccountLimit(json) {
  const max = json?.details?.maxRequests;
  return String(json?.code ?? '') === 'RATE_LIMITED' && max != null && max !== '' && Number.isFinite(Number(max));
}

export class RateGate {
  /**
   * marginMs: 서버 값에 더하는 여유. RateLimitFilter 는 남은 시간을 초 단위로 내려(Duration.toSeconds) 알려 주므로
   * 47.9초 남았을 때 "47" 이 온다. 그대로 47초 뒤 보내면 같은 창에서 다시 429 가 난다.
   */
  constructor({ now = () => Date.now(), random = Math.random, baseMs = 2000, maxMs = 60_000, maxWaitMs = MAX_WAIT_MS, maxFeatures = 64, marginMs = 1000 } = {}) {
    Object.assign(this, { now, random, baseMs, maxMs, maxWaitMs, maxFeatures, marginMs });
    this.blocks = new Map(); // 바구니 → { until, failures, scope, code }
  }

  /** 이 요청이 거치는 바구니들: 계정 바구니(/api/v1 만) + 기능 바구니 */
  bucketsFor(method, path) {
    const m = String(method ?? 'GET').toUpperCase();
    const out = [];
    if (String(path ?? '').startsWith(API_PREFIX)) {
      if (isAnonymousAuth(path)) out.push('anon:write');
      else out.push(isRead(m) ? 'account:read' : 'account:write');
    }
    out.push(`feature:${m} ${normalizeRoute(path)}`);
    return out;
  }

  /** 보내기 전: 막혀 있으면 { bucket, until, waitMs, scope }, 아니면 null. 끝난 막힘은 여기서 치운다 */
  check(method, path) {
    const now = this.now();
    let hold = null;
    for (const bucket of this.bucketsFor(method, path)) {
      const b = this.blocks.get(bucket);
      if (!b) continue;
      if (b.until <= now) continue; // 시간은 지났다 — failures 는 다음 성공에서 0 으로
      if (!hold || b.until > hold.until) hold = { bucket, until: b.until, waitMs: b.until - now, scope: b.scope };
    }
    return hold;
  }

  /** 받은 응답을 본다. 429 면 맞는 바구니를 막고 { bucket, until, waitMs, serverWaitMs, scope } 를 돌려준다 */
  observe(method, path, { status, json = null, retryAfter = null } = {}) {
    const all = this.bucketsFor(method, path);
    const feature = all[all.length - 1];
    const account = all.length > 1 ? all[0] : null;
    if (status !== 429) {
      if (status >= 200 && status < 500) {
        // 서버가 받아 줬다: 그 바구니의 연속 실패를 잊는다 (막힌 시각은 그대로 — 앞당기지 않는다)
        for (const bucket of [account, feature]) {
          const b = bucket && this.blocks.get(bucket);
          if (b && b.until <= this.now()) this.blocks.delete(bucket);
          else if (b) b.failures = 0;
        }
      }
      return null;
    }
    const scoped = !!account && isAccountLimit(json);
    const bucket = scoped ? account : feature;
    const scope = scoped ? account.replace(':', '_') : 'feature';
    const now = this.now();
    const prev = this.blocks.get(bucket);
    const failures = (prev?.failures ?? 0) + 1;
    const fromServer = serverWaitMs({ retryAfter, json }, now);
    const wait = Math.min(this.maxWaitMs, fromServer != null ? fromServer + this.marginMs
      : limitBackoffMs(failures, { baseMs: this.baseMs, maxMs: this.maxMs, random: this.random }));
    const until = Math.max(prev?.until ?? 0, now + wait); // 반복 429 가 끝나는 시각을 앞당기지 않는다
    const code = CODE.test(String(json?.code ?? '')) ? json.code : null;
    this.blocks.set(bucket, { until, failures, scope, code });
    this.trim(now);
    return { bucket, scope, until, waitMs: until - now, serverWaitMs: fromServer, code };
  }

  /** 이 시민의 쓰기가 지금 막혀 있나 (새 상태 변경 행동을 시작하지 않는 데 쓴다) */
  writeBlocked() {
    const b = this.blocks.get('account:write');
    return !!b && b.until > this.now();
  }

  /** 기능 바구니가 너무 많아지면 끝난 것부터, 그래도 많으면 가장 빨리 끝나는 것부터 버린다 (무제한 상태 금지) */
  trim(now = this.now()) {
    const features = [...this.blocks].filter(([k]) => k.startsWith('feature:'));
    if (features.length <= this.maxFeatures) return;
    for (const [k, b] of features) if (b.until <= now) this.blocks.delete(k);
    const left = [...this.blocks].filter(([k]) => k.startsWith('feature:')).sort((a, b) => a[1].until - b[1].until);
    while (left.length > this.maxFeatures) this.blocks.delete(left.shift()[0]);
  }

  /** 종료 · 다시 로그인: 남은 대기 상태를 비운다 (타이머가 없어서 치울 작업은 이것뿐) */
  clear() { this.blocks.clear(); }

  snapshot() {
    const now = this.now();
    return Object.fromEntries([...this.blocks].filter(([, b]) => b.until > now).map(([k, b]) => [k, { waitMs: b.until - now, failures: b.failures, code: b.code }]));
  }
}

/** 통신층이 보내지 않고 돌려주는 보류 응답. 서버 429 와 같은 모양(호출자 처리 그대로)이지만 held=true 로 구분한다 */
export function heldResponse(hold) {
  const retryAfterSeconds = Math.max(1, Math.ceil(hold.waitMs / 1000));
  return {
    status: 429, ok: false, held: true,
    json: { code: 'RATE_LIMITED', message: 'client held', details: { retryAfterSeconds, held: true } },
    retryAfterMs: hold.waitMs, retryAt: hold.until, rateLimit: { bucket: hold.bucket, scope: hold.scope, held: true },
  };
}

function bump(map, key, n = 1) { map[key] = (map[key] ?? 0) + n; }

export class RequestStats {
  constructor({ now = () => Date.now(), maxRoutes = 80 } = {}) {
    Object.assign(this, { now, maxRoutes });
    this.reset();
  }

  reset() {
    this.routes = new Map();
    this.since = this.now();
  }

  row(method, path) {
    const route = `${String(method ?? 'GET').toUpperCase()} ${normalizeRoute(path)}`;
    let r = this.routes.get(route);
    if (!r) {
      const key = this.routes.size >= this.maxRoutes ? 'OTHER' : route; // 경로 종류가 많아도 집계 크기에 상한
      r = this.routes.get(key);
      if (!r) {
        r = { sent: 0, status: {}, codes: {}, rateLimited: 0, held: 0, heldWaitMsMax: 0, heldWaitMsTotal: 0, errors: {}, coalesced: 0 };
        this.routes.set(key, r);
      }
    }
    return r;
  }

  sent(method, path) { this.row(method, path).sent++; }

  /** 실제 서버 응답만. 429 는 서버가 돌려준 것만 rateLimited 에 센다 */
  response(method, path, status, code = null) {
    const r = this.row(method, path);
    bump(r.status, String(status));
    if (status === 429) r.rateLimited++;
    if (status >= 400 && CODE.test(String(code ?? ''))) bump(r.codes, code);
  }

  error(method, path, kind) { bump(this.row(method, path).errors, kind === 'timeout' ? 'timeout' : 'network'); }

  /** 클라이언트가 보류한 요청 (서버에 가지 않음 — 서버 429 로 세지 않는다) */
  held(method, path, waitMs) {
    const r = this.row(method, path);
    r.held++;
    const w = Math.max(0, Math.round(Number(waitMs) || 0));
    r.heldWaitMsTotal += w;
    r.heldWaitMsMax = Math.max(r.heldWaitMsMax, w);
  }

  /** 최신 상태로 합쳐 보내지 않은 요청 (예: 장소 상태 보고 → 다음 1분 상태 보고가 대신) */
  coalesced(method, path) { this.row(method, path).coalesced++; }

  /** 상위 limit 개 경로 + 합계. 로그 한 줄 크기에 상한을 둔다 */
  snapshot({ limit = 12 } = {}) {
    const rows = [...this.routes].map(([route, r]) => ({ route, ...r }));
    const totals = rows.reduce((t, r) => {
      t.sent += r.sent; t.rateLimited += r.rateLimited; t.held += r.held; t.coalesced += r.coalesced;
      t.errors += Object.values(r.errors).reduce((s, x) => s + x, 0);
      return t;
    }, { sent: 0, rateLimited: 0, held: 0, coalesced: 0, errors: 0 });
    rows.sort((a, b) => (b.sent + b.held) - (a.sent + a.held));
    return { windowMs: this.now() - this.since, totals, routes: rows.slice(0, limit) };
  }
}

/** 기록 큐 계측: 들어온 시각을 항목 객체에 붙이지 않고(서버로 가는 본문을 바꾸지 않음) WeakMap 에 둔다 */
export class QueueMeter {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.at = new WeakMap();
    this.tried = new WeakSet();
    this.retries = 0;
    this.dropped = 0;
    this.maxWaitMs = 0;
  }

  enqueued(item) { if (item && typeof item === 'object') this.at.set(item, this.now()); }
  sent(items) {
    const now = this.now();
    for (const item of items) {
      const at = this.at.get(item);
      if (at != null) this.maxWaitMs = Math.max(this.maxWaitMs, now - at);
    }
  }
  /** 보내기 직전: 전에 보내 본 항목이 들어 있으면 재전송 한 번 (같은 actionKey · eventId 로 다시) */
  attempt(items) {
    let again = false;
    for (const item of items) {
      if (!item || typeof item !== 'object') continue;
      if (this.tried.has(item)) again = true; else this.tried.add(item);
    }
    if (again) this.retries++;
  }
  drop(n = 1) { this.dropped += n; }

  snapshot(queue = []) {
    const now = this.now();
    const head = queue[0] && this.at.get(queue[0]);
    return { length: queue.length, oldestWaitMs: head != null ? now - head : 0, maxWaitMs: this.maxWaitMs, retries: this.retries, dropped: this.dropped };
  }
}

/**
 * 기록 큐가 다음에 보낼 수 있는 시각. 429 를 받으면 응답의 대기시간(없으면 제한된 백오프)까지 보내지 않는다.
 * 새 기록이 들어와도 앞당기지 않는다. 네트워크 · 5xx 는 예전처럼 다음 flush 에서 바로 다시 (서버가 돌아오면 같은 키로).
 */
export class RetryClock {
  constructor({ now = () => Date.now(), random = Math.random, baseMs = 2000, maxMs = 60_000 } = {}) {
    Object.assign(this, { now, random, baseMs, maxMs });
    this.until = 0;
    this.failures = 0;
  }

  ready() { return this.now() >= this.until; }

  waitMs() { return Math.max(0, this.until - this.now()); }

  limited(res) {
    this.failures++;
    const wait = retryAfterMsOf(res) ?? serverWaitMs({ json: res?.json }, this.now())
      ?? limitBackoffMs(this.failures, { baseMs: this.baseMs, maxMs: this.maxMs, random: this.random });
    this.until = Math.max(this.until, this.now() + wait);
  }

  ok() { this.failures = 0; }
}
