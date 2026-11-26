// 인증: 세션 쿠키(SEOULISLAND_SESSION, Spring Session JDBC). JWT 없음.
//   POST /api/v1/auth/signup {loginId, password, nickname}  → 201
//   POST /api/v1/auth/login  {loginId, password}            → 200 + Set-Cookie
// prod 프로필은 쿠키가 Secure 라 http 로는 쿠키 통이 안 실어 준다 → Cookie 헤더를 직접 붙인다.
import http from 'k6/http';
import { BASE_URL, SESSION_COOKIE, TEST_PASSWORD, loginIdOf } from './config.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export function signup(i) {
  const loginId = loginIdOf(i);
  return http.post(`${BASE_URL}/api/v1/auth/signup`,
    JSON.stringify({ loginId, password: TEST_PASSWORD, nickname: `k${String(i).padStart(4, '0')}` }),
    { headers: JSON_HEADERS, tags: { name: 'auth.signup' }, responseCallback: http.expectedStatuses(201, 409) });
}

/** 로그인해서 Cookie 헤더 값을 돌려준다. 실패하면 null */
export function login(i, tag = 'auth.login') {
  const res = http.post(`${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ loginId: loginIdOf(i), password: TEST_PASSWORD }),
    // 로그인마다 빈 쿠키 통을 쓴다: 앞 계정의 세션 쿠키가 실려 가면 서버가 그 세션을 새 계정으로 바꿔 앞 계정 쿠키가 죽는다
    { headers: JSON_HEADERS, tags: { name: tag }, jar: new http.CookieJar() });
  const c = res.cookies[SESSION_COOKIE];
  if (res.status !== 200 || !c || !c.length) return { res, cookie: null };
  return { res, cookie: `${SESSION_COOKIE}=${c[0].value}` };
}

/** setup() 에서: 1..n 번 테스트 계정으로 로그인한 Cookie 목록. 계정은 run/seed.sh 가 미리 만든다 */
export function loginAll(n) {
  const cookies = [];
  for (let i = 1; i <= n; i++) {
    const { res, cookie } = login(i, 'setup.login');
    if (!cookie) throw new Error(`테스트 계정 ${loginIdOf(i)} 로그인 실패 (${res.status}). run/seed.sh ${n} 을 먼저 돌려라`);
    cookies.push(cookie);
  }
  return cookies;
}

export const authed = (cookie, extra = {}) => ({ Cookie: cookie, ...extra });
export const jsonAuthed = (cookie, extra = {}) => ({ Cookie: cookie, 'Content-Type': 'application/json', ...extra });

/** CSRF 가 걸린 경로(/market · /fishing · /home-sites/purchase 등)용 토큰 */
export function csrf(cookie) {
  const res = http.get(`${BASE_URL}/api/v1/auth/csrf`, { headers: authed(cookie), tags: { name: 'auth.csrf' } });
  const j = res.json();
  return { [j.headerName]: j.token };
}
