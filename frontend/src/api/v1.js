import { ApiError } from './client.js';
import { randomId } from '../lib/secureCrypto.js';
import { i18n } from '../i18n.js';

const BASE = `${import.meta.env?.VITE_API_BASE || ''}/api/v1`;
export class V1Error extends ApiError {
  constructor(status, code, message, details) { super(status, message); this.code = code; this.details = details; }
}
let expired = null, epoch = 0, csrf = null, csrfFlight = null, superseded = false, loggingOut = false, signedOut = false;
const activeReads = new Set();
export const onSessionExpired = (fn) => { expired = fn; return () => { if (expired === fn) expired = null; }; };
// 로그인 경계를 넘은 응답은 새 계정의 세션 상태를 덮어쓸 수 없다.
export function invalidateSession() { epoch++; csrf = null; csrfFlight = null; }
export const sessionVersion = () => epoch;
// 최신 main은 회원 정보를 브라우저 저장소에 두지 않는다. 탭 알림과 서버의 X-Player-ID 대조를 함께 사용한다.
const authChannel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('seoul-island-auth') : null;
if (authChannel) authChannel.onmessage = (event) => { if (!consoleHeaders) expireSession(event.data === 'login' ? 'duplicate' : 'expired'); };
// 관리자 콘솔은 게임과 다른 세션 쿠키를 쓴다 (백엔드 ConsoleSessionIdResolver). 콘솔 로그인 · 로그아웃은 게임 탭에 알리지 않는다
let consoleHeaders = null;
export function enableAdminConsoleSession() { consoleHeaders = { 'X-Seoulisland-Console': 'admin' }; }
export function expireSession(reason = 'expired') {
  if (reason === 'duplicate') superseded = true;
  invalidateSession(); expired?.(reason);
}
export const newKey = () => randomId(); // IP 로 접속한 http 에서도 됨 (secureCrypto)
const AUTH_PATHS = ['/auth/login', '/auth/signup', '/auth/logout', '/auth/csrf', '/auth/session', '/me'];
const needsCsrf = (method, path) => !['GET', 'HEAD'].includes(method)
  && /^\/(market(?:\/|$)|designs(?:\/|$)|casino(?:\/|$)|fishing(?:\/|$)|survival(?:\/|$)|soccer(?:\/|$)|duckboat(?:\/|$)|racing\/|games\/|reports(?:\?|$)|me\/account(?:\?|$)|me\/nickname(?:\?|$)|me\/onboarding(?:\/|$)|me\/main-story(?:\/|$)|me\/place-discoveries(?:\/|$)|me\/learning(?:\/|$)|me\/design-applications(?:\/|$)|admin\/|agent-conversations(?:\/|$)|property-visits(?:\/|$)|spaces\/[^/]+\/invitations(?:\/|$)|me\/properties\/[^/]+\/(?:build|home-placement)(?:\/|$)|me\/spaces\/[^/]+\/(?:wallpaper|floor|door|stairs|window)(?:\/|$)|home-sites\/purchase(?:\/|$)|home-sites\/[^/]+\/guestbook(?:\/|$))/.test(path);

// 서버 오류 코드 → 화면 안내 (서버 메시지보다 우선). SERVER_ROOMS_FULL: 서버(arena · racing) 합계 방 한도 (1번 추가할 일 1)
export const FRIENDLY = Object.freeze({ SERVER_ROOMS_FULL: '지금 방이 꽉 찼어요. 잠시 뒤 다시 시도해 주세요' });

export const FEATURE_DISABLED_EVENT = 'seoulisland:feature-disabled';
export function featureDisabledMessage(data) {
  return data?.details?.message || data?.message || '지금은 잠시 쓸 수 없는 기능이에요.';
}
function announceFeatureDisabled(data) {
  if (typeof CustomEvent === 'undefined') return;
  globalThis.dispatchEvent?.(new CustomEvent(FEATURE_DISABLED_EVENT, { detail: { code: data?.details?.code || null, message: featureDisabledMessage(data) } }));
}

async function request(method, path, body, key, timeout, token, options = {}) {
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeout);
  if (method === 'GET') activeReads.add(ctrl);
  try {
    const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers = { 'Accept-Language': i18n.get(), ...(body != null && !multipart ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}), ...consoleHeaders, ...options.headers };
    if (token) headers[token.headerName] = token.token;
    options.beforeSend?.();
    const res = await fetch(BASE + path, { method, headers, body: multipart ? body : body != null ? JSON.stringify(body) : undefined, credentials: 'include', signal: ctrl.signal, keepalive: options.keepalive === true });
    if (res.ok && options.responseType === 'blob') return await res.blob();
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; }
    catch { if (res.ok) throw new V1Error(0, 'INVALID_RESPONSE', '서버가 올바른 응답을 보내지 않았어요. 다시 연결해 주세요.'); }
    if (res.status === 503 && data?.code === 'MAINTENANCE') globalThis.dispatchEvent?.(new Event('seoulisland:maintenance'));
    // 운영자가 기능 스위치로 막음 (9번 2-d): 서버 안내문을 그대로 토스트로 (ServerStatus 가 받음). 오류 메시지도 같은 문구
    if (res.status === 503 && data?.code === 'FEATURE_DISABLED') announceFeatureDisabled(data);
    if (!res.ok) {
      const code = data?.code || (res.status >= 500 ? 'NETWORK' : 'ERROR');
      throw new V1Error(res.status, code, FRIENDLY[code] || data?.message || `서버 오류 (${res.status})`, data?.details);
    }
    return options.withHeaders ? { data, etag: res.headers.get('ETag') } : data;
  } catch (e) {
    if (e instanceof V1Error) throw e;
    throw new V1Error(0, 'NETWORK', '서버에 연결하지 못했어요. 잠시 뒤에 같은 동작을 다시 해 주세요.');
  } finally { clearTimeout(timer); activeReads.delete(ctrl); }
}

async function csrfToken(timeout) {
  if (csrf) return csrf;
  if (!csrfFlight) {
    const owner = epoch;
    const flight = request('GET', '/auth/csrf', null, null, timeout).then((value) => {
      if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
      if (!value?.headerName || !value.token) throw new V1Error(0, 'INVALID_CSRF', '요청 확인 정보를 받지 못했어요.');
      csrf = value; return value;
    }).finally(() => { if (csrfFlight === flight) csrfFlight = null; });
    csrfFlight = flight;
  }
  return csrfFlight;
}

export async function call(method, path, body, key, timeout = 5000, options = {}) {
  // 같은 계정의 새 탭이 입장한 뒤에는 공유 쿠키가 살아 있어도 이 탭에서 거래하거나 로그아웃하지 않는다.
  if (superseded && !['/auth/login', '/auth/signup', '/auth/password-reset'].includes(path))
    throw new V1Error(409, 'DUPLICATE_TAB', '다른 창에서 같은 계정으로 접속했어요. 다시 로그인해 주세요.');
  if (loggingOut) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
  // 화면 정리가 끝나기 전에 남은 effect가 실행돼도 종료된 세션으로 회원 API를 부르지 않는다.
  if (signedOut && (path === '/me' || path.startsWith('/me/')))
    throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
  const logout = path === '/auth/logout' || path === '/me/account';
  const wasSignedOut = signedOut;
  let logoutCompleted = false;
  if (logout) {
    // 서버 세션을 끝내기 전에 진행 중인 조회를 취소하고, 새 조회도 막는다.
    loggingOut = true;
    invalidateSession();
    for (const ctrl of activeReads) ctrl.abort();
  }
  const owner = epoch;
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const token = needsCsrf(method, path) ? await csrfToken(timeout) : null;
        if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
        const data = await request(method, path, body, key, timeout, token, options);
        if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
        if (['/auth/login', '/auth/logout', '/me/account'].includes(path)) {
          if (path === '/auth/login') { superseded = false; signedOut = false; }
          else { signedOut = true; logoutCompleted = true; }
          invalidateSession(); if (!consoleHeaders) authChannel?.postMessage(path === '/auth/login' ? 'login' : 'logout');
        }
        return data;
      } catch (e) {
        if (owner !== epoch) throw new V1Error(0, 'SESSION_CHANGED', '로그인 상태가 바뀌었어요.');
        if (logout && e.status === 401) { signedOut = true; logoutCompleted = true; }
        if (attempt === 0 && needsCsrf(method, path) && e.status === 403 && ['NOT_OWNER', 'CSRF_OR_ACCESS_DENIED'].includes(e.code)) { csrf = null; continue; }
        if (e.code === 'SESSION_CHANGED' || e.status === 401 && !AUTH_PATHS.includes(path)) expireSession();
        else if (e.code === 'ACCOUNT_BANNED' && !AUTH_PATHS.includes(path)) expireSession(); // 이용 정지: 서버가 세션을 끝냄
        throw e;
      }
    }
  } finally {
    if (logout) {
      loggingOut = false;
      if (!logoutCompleted) signedOut = wasSignedOut;
    }
  }
}
