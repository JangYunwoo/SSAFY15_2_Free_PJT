import { ApiError } from './client.js';

const BASE = `${import.meta.env?.VITE_API_BASE || ''}/api/v1`;
export class V1Error extends ApiError {
  constructor(status, code, message, details) { super(status, message); this.code = code; this.details = details; }
}
let expired = null, epoch = 0, csrf = null, csrfFlight = null;
export const onSessionExpired = (fn) => { expired = fn; return () => { if (expired === fn) expired = null; }; };
// 로그인 경계를 넘은 응답은 새 계정의 토큰이나 만료 상태를 덮어쓸 수 없다.
export function invalidateSession() { epoch++; csrf = null; csrfFlight = null; }
export function expireSession() { invalidateSession(); expired?.(); }
export const newKey = () => crypto.randomUUID();
const AUTH_PATHS = ['/auth/login', '/auth/signup', '/auth/logout', '/auth/csrf', '/me'];

async function request(method, path, body, key, token, timeout) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const headers = { ...(body != null ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) };
    if (token) headers[token.headerName] = token.token;
    const res = await fetch(BASE + path, { method, headers, body: body != null ? JSON.stringify(body) : undefined, credentials: 'include', signal: ctrl.signal });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* 프록시 오류 등 */ }
    if (!res.ok) throw new V1Error(res.status, data?.code || (res.status >= 500 ? 'NETWORK' : 'ERROR'), data?.message || `서버 오류 (${res.status})`, data?.details);
    return data;
  } catch (e) {
    if (e instanceof V1Error) throw e;
    throw new V1Error(0, 'NETWORK', '서버에 연결하지 못했어요. 잠시 뒤에 같은 동작을 다시 해 주세요.');
  } finally { clearTimeout(timer); }
}

async function token(timeout) {
  if (csrf) return csrf;
  if (!csrfFlight) {
    const owner = epoch;
    const flight = request('GET', '/auth/csrf', null, null, null, timeout).then((r) => {
      if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요. 다시 시도해 주세요.');
      csrf = r; return r;
    }).finally(() => { if (csrfFlight === flight) csrfFlight = null; });
    csrfFlight = flight;
  }
  return csrfFlight;
}

export async function call(method, path, body, key, timeout = 5000) {
  const owner = epoch, writing = !['GET', 'HEAD'].includes(method);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const t = writing ? await token(timeout) : null;
      if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
      const data = await request(method, path, body, key, t, timeout);
      if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
      if (['/auth/login', '/auth/logout'].includes(path)) invalidateSession();
      return data;
    } catch (e) {
      if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
      if (owner === epoch && writing && attempt === 0 && e.code === 'CSRF_OR_ACCESS_DENIED') { csrf = null; continue; }
      if (owner === epoch && e.status === 401 && !AUTH_PATHS.includes(path)) { expireSession(); }
      throw e;
    }
  }
}
