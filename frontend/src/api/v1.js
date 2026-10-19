// ============================================================
//  MVP 2 이후 API (/api/v1) 공통 요청 — docs/erd-api-design.md 9장 공통 규칙
//  - 로그인은 서버 세션 + HttpOnly 쿠키라서 모든 요청에 credentials: 'include'
//  - 오류 형식 { code, message, details } → V1Error (status 0 = 서버에 연결하지 못함)
//  - 상태를 바꾸는 요청은 Idempotency-Key 를 붙일 수 있음 (newKey)
//  - 로그인·가입·내 정보 확인 말고 다른 요청이 401 이면 onSessionExpired 로 알림 (로그인이 풀림)
// ============================================================
import { ApiError } from './client.js';

const BASE = `${import.meta.env.VITE_API_BASE || ''}/api/v1`;

export class V1Error extends ApiError {
  constructor(status, code, message, details) { super(status, message); this.code = code; this.details = details; }
}

// 로그인 풀림 알림 받을 곳 (App 이 정함). 로그인·가입 실패, 시작 화면의 /me 확인에서 나오는 401 은 원래 있을 수 있어서 빼고 알림
let expired = null;
export const onSessionExpired = (fn) => { expired = fn; };
const AUTH_PATHS = ['/auth/login', '/auth/signup', '/auth/logout', '/me'];

export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export async function call(method, path, body, key, timeout = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) };
    res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'include', signal: ctrl.signal });
  } catch {
    throw new V1Error(0, 'NETWORK', '서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.');
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* JSON 아님 */ }
  if (!res.ok && !data && res.status >= 500) throw new V1Error(res.status, 'NETWORK', '서버에 연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'); // 개발 프록시: 백엔드가 꺼져 있음
  if (res.status === 401 && !AUTH_PATHS.includes(path)) expired?.();
  if (!res.ok) throw new V1Error(res.status, data?.code || 'ERROR', data?.message || `서버 오류 (${res.status})`, data?.details);
  return data;
}
