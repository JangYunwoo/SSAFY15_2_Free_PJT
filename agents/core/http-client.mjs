// ============================================================
//  실행기 공통 HTTP (runner.mjs Agent.http) · 로그인 흐름
//
//  createHttp   응답 계약은 예전과 같다: { status, ok, json }. 429 면 retryAfterMs · retryAt · rateLimit 을 덧붙인다.
//               보내기 전에 RateGate 를 보고, 막힌 바구니면 보내지 않고 보류 응답(held=true, status 429)을 돌려준다.
//               통신층은 스스로 다시 보내지 않는다 — 다시 보낼지는 기록 큐(같은 actionKey · eventId)와 기능(같은 멱등 키)이 정한다.
//  loginOrSignup 로그인 실패가 "계정 없음"(401 · 404)일 때만 회원가입. 429 · 5xx · 네트워크는 LoginError 로 올린다.
// ============================================================
import { heldResponse } from './rate-gate.mjs';

export function createHttp({ base, fetchImpl = (...a) => globalThis.fetch(...a), gate, stats, cookie = () => '', takeCookies = () => {},
  csrf = () => null, timeoutMs = 30_000 }) {
  return async function http(method, path, body, extra = {}) {
    const hold = gate?.check(method, path);
    if (hold) {
      stats?.held(method, path, hold.waitMs);
      return heldResponse(hold);
    }
    const headers = { Cookie: cookie(), ...extra };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = csrf();
    if (method !== 'GET' && token) headers[token.headerName] = token.token;
    stats?.sent(method, path);
    let res;
    try {
      res = await fetchImpl(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      stats?.error(method, path, err?.name === 'TimeoutError' ? 'timeout' : 'network');
      throw err;
    }
    takeCookies(res);
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* 본문이 JSON 이 아님 */ }
    stats?.response(method, path, res.status, json?.code ?? null);
    const out = { status: res.status, ok: res.ok, json };
    const limit = gate?.observe(method, path, { status: res.status, json, retryAfter: res.headers?.get?.('retry-after') ?? null });
    if (limit) {
      out.retryAfterMs = limit.waitMs;
      out.retryAt = limit.until;
      out.rateLimit = { bucket: limit.bucket, scope: limit.scope, serverWaitMs: limit.serverWaitMs, held: false };
    }
    return out;
  };
}

/** 로그인 실패 종류. kind: RATE_LIMITED · SERVER_ERROR · NETWORK · REJECTED · SIGNUP_FAILED */
export class LoginError extends Error {
  constructor(kind, message, { status = null, retryAfterMs = null, code = null } = {}) {
    super(message);
    Object.assign(this, { kind, status, retryAfterMs, code });
  }
}

function errorOf(step, res) {
  const code = typeof res?.json?.code === 'string' ? res.json.code.slice(0, 40) : null;
  if (res?.status === 429) return new LoginError('RATE_LIMITED', `${step} 요청 제한 ${res.held ? '(대기 중)' : '429'}`,
    { status: 429, retryAfterMs: Number.isFinite(res.retryAfterMs) ? res.retryAfterMs : null, code });
  if (res?.status >= 500) return new LoginError('SERVER_ERROR', `${step} 서버 오류 ${res.status}`, { status: res.status, code });
  return new LoginError(step === '회원가입' ? 'SIGNUP_FAILED' : 'REJECTED', `${step} 실패 ${res?.status} ${code ?? ''}`.trim(), { status: res?.status ?? null, code });
}

async function call(http, step, method, path, body) {
  try {
    return await http(method, path, body);
  } catch (err) {
    throw new LoginError('NETWORK', `${step} 네트워크 오류 ${err?.name ?? ''}`.trim());
  }
}

/** 계정이 없어서 실패한 것으로 볼 수 있나: 서버는 없는 아이디와 틀린 비밀번호를 모두 401 로 준다 (회원가입이 409 면 틀린 비밀번호) */
export function signupMayHelp(res) {
  return !!res && !res.held && (res.status === 401 || res.status === 404);
}

export async function loginOrSignup(http, { loginId, password, nickname, log = () => {} }) {
  let r = await call(http, '로그인', 'POST', '/api/v1/auth/login', { loginId, password });
  if (r.ok) return r;
  if (!signupMayHelp(r)) throw errorOf('로그인', r);
  const s = await call(http, '회원가입', 'POST', '/api/v1/auth/signup', { loginId, password, nickname });
  if (!s.ok) throw errorOf('회원가입', s);
  log('회원가입 완료');
  r = await call(http, '로그인', 'POST', '/api/v1/auth/login', { loginId, password });
  if (!r.ok) throw errorOf('로그인', r);
  return r;
}
