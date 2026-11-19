// ============================================================
//  MVP 2 회원·로그인 API — docs/erd-api-design.md 8.1
//  로그인하면 서버가 세션을 만들고 HttpOnly 쿠키를 줌 (프론트는 토큰을 따로 들고 있지 않음)
// ============================================================
import { call, invalidateSession } from './v1.js';

export const authApi = {
  withdraw: (body) => call('DELETE', '/me/account', body),
  // POST /api/v1/auth/signup → 201 { player: { id, nickname, coinBalance } }
  signup: ({ loginId, password, email }) => call('POST', '/auth/signup', { loginId, password, email }),
  // POST /api/v1/auth/password-reset → 200 { temporaryPassword }
  requestPasswordReset: ({ nickname, email }) => call('POST', '/auth/password-reset', { nickname, email }),
  // POST /api/v1/auth/login → 세션 쿠키 발급
  login: ({ loginId, password }) => call('POST', '/auth/login', { loginId, password }),
  // POST /api/v1/auth/logout → 204
  logout: async () => {
    try { return await call('POST', '/auth/logout'); }
    catch (e) {
      // 이미 만료된 세션도 명시적인 로그아웃을 마치고 손님 저장을 복원한다.
      if (e.status !== 401) throw e;
      invalidateSession();
    }
  },
  // GET /api/v1/me → 지금 로그인한 사용자와 플레이어 (로그인 안 했으면 401)
  me: () => call('GET', '/me'),
  // POST /api/v1/auth/keepalive → 204 · 오래 켜 둔 화면의 로그인 세션 · 쿠키 시간을 다시 늘림 (game/sessionKeepAlive.js)
  keepAlive: () => call('POST', '/auth/keepalive'),
  // GET /api/v1/auth/session → 로그인 상태 확인 (미로그인도 200)
  session: (expected = false) => call('GET', `/auth/session${expected ? '?expected=true' : ''}`),
  // OAuth 설정 전 배포에서는 기존 로컬 로그인 화면을 안전한 대체 경로로 쓴다.
  gitlabConfig: () => call('GET', '/auth/gitlab/config'),
  // PATCH /api/v1/me/nickname + Idempotency-Key → 10,000냥 차감 후 변경된 회원 정보 (같은 키 재전송은 한 번만 차감)
  renameNickname: (nickname, key) => call('PATCH', '/me/nickname', { nickname }, key),
  // GET /api/v1/me/onboarding/nickname-availability → 주민 만들기에서 닉네임 중복 확인
  checkNickname: (nickname) => call('GET', `/me/onboarding/nickname-availability?nickname=${encodeURIComponent(nickname)}`),
  // PATCH /api/v1/me/password → 204 (아이디 · 비밀번호 로그인 계정만, 지금 비밀번호 확인)
  changePassword: ({ currentPassword, newPassword }) => call('PATCH', '/me/password', { currentPassword, newPassword }),
};

// 입력 확인 (서버도 다시 확인함). 문제가 없으면 null
export const LIMITS = { loginId: [4, 20], password: [8, 64], nickname: [1, 8] };
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254;
const problem = (field, code, message, values = {}) => ({ field, code, message, values });
export function checkPasswordReset({ nickname, email }) {
  if (!nickname.trim() || nickname.length > LIMITS.nickname[1]) return problem('nickname', 'validationNickname', '닉네임은 1~8글자로 입력해 주세요', { max: LIMITS.nickname[1] });
  if (!isEmail(email.trim())) return problem('email', 'validationEmail', '이메일 주소를 확인해 주세요');
  return null;
}

export function checkSignup({ loginId, email, password, password2 }) {
  if (!/^[a-zA-Z0-9_]+$/.test(loginId) || loginId.length < LIMITS.loginId[0] || loginId.length > LIMITS.loginId[1]) return problem('loginId', 'validationLoginId', `아이디는 영문·숫자·_ ${LIMITS.loginId[0]}~${LIMITS.loginId[1]}자로 써 주세요`, { min: LIMITS.loginId[0], max: LIMITS.loginId[1] });
  if (!isEmail(email.trim())) return problem('email', 'validationEmail', '이메일 주소를 확인해 주세요');
  if (password.length < LIMITS.password[0] || password.length > LIMITS.password[1]) return problem('password', 'validationPasswordLength', `비밀번호는 ${LIMITS.password[0]}자 이상으로 써 주세요`, { min: LIMITS.password[0], max: LIMITS.password[1] });
  if (new TextEncoder().encode(password).length > 72) return problem('password', 'validationPasswordBytes', '비밀번호는 UTF-8 기준 72바이트까지 쓸 수 있어요 (한글은 보통 1글자당 3바이트).');
  if (password !== password2) return problem('password2', 'validationPasswordMismatch', '비밀번호가 서로 달라요');
  return null;
}

// 마이페이지 비밀번호 재설정 입력 확인. 문제가 없으면 null
export function checkPasswordChange({ currentPassword, newPassword, newPassword2 }) {
  if (!currentPassword) return '지금 비밀번호를 입력해 주세요';
  if (newPassword.length < LIMITS.password[0] || newPassword.length > LIMITS.password[1]) return `새 비밀번호는 ${LIMITS.password[0]}~${LIMITS.password[1]}자로 써 주세요`;
  if (new TextEncoder().encode(newPassword).length > 72) return '비밀번호는 UTF-8 기준 72바이트까지 쓸 수 있어요 (한글은 보통 1글자당 3바이트).';
  if (newPassword !== newPassword2) return '새 비밀번호가 서로 달라요';
  if (newPassword === currentPassword) return '지금과 다른 비밀번호로 써 주세요';
  return null;
}
