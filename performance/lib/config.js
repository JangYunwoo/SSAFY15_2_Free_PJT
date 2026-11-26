// 공통 설정. 값은 모두 환경 변수(-e 또는 run/k6.sh)에서 온다 — 주소 · 비밀번호를 코드에 적지 않는다.
const env = __ENV;

export const BASE_URL = (env.BASE_URL || 'http://localhost:18080').replace(/\/+$/, '');
export const WS_URL = (env.WS_URL || BASE_URL.replace(/^http/, 'ws')).replace(/\/+$/, '');
export const TEST_ENV = env.TEST_ENV || 'local';
export const USER_PREFIX = env.TEST_USER_PREFIX || 'k6u';
export const TEST_PASSWORD = env.TEST_PASSWORD || '';
// 섬 WebSocket 은 허용 Origin 만 받는다 (application.yml app.cors.allowed-origins 기본값)
export const WS_ORIGIN = env.WS_ORIGIN || 'http://localhost:5173';
export const SESSION_COOKIE = 'SEOULISLAND_SESSION';

// 운영 · 스테이징 주소로는 절대 쏘지 않는다. 로컬이 아닌 곳은 PERF_ALLOW_REMOTE=yes 를 직접 줘야만 한다.
const host = BASE_URL.replace(/^https?:\/\//, '').split(/[:/]/)[0];
const LOCAL = ['localhost', '127.0.0.1'];
const FORBIDDEN = ['k15b206.p.ssafy.io', 'jngbnmn.com', 'www.jngbnmn.com', '161.33.196.255'];
if (FORBIDDEN.includes(host)) {
  throw new Error(`운영 · 스테이징 서버(${host})에는 부하를 걸지 않는다`);
}
if (!LOCAL.includes(host) && env.PERF_ALLOW_REMOTE !== 'yes') {
  throw new Error(`BASE_URL(${host})이 로컬이 아니다. 별도 테스트 서버라면 PERF_ALLOW_REMOTE=yes 를 직접 줘라`);
}
if (!TEST_PASSWORD) {
  throw new Error('TEST_PASSWORD 가 없다. performance/run/k6.sh 로 실행하거나 -e TEST_PASSWORD=... 를 줘라');
}

export function intEnv(name, fallback) {
  const v = parseInt(env[name], 10);
  return Number.isFinite(v) ? v : fallback;
}
export function numEnv(name, fallback) {
  const v = parseFloat(env[name]);
  return Number.isFinite(v) ? v : fallback;
}
export const loginIdOf = (i) => `${USER_PREFIX}${String(i).padStart(4, '0')}`;
