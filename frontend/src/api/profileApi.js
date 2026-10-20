// ============================================================
//  회원 프로필 API — 생김새 · 최고 기록 · 도감 · 집 가구 · 화면 설정 · 마지막 위치
//  브라우저에는 저장하지 않고 서버 DB(player_profiles · players.last_position)에 둠
// ============================================================
import { call } from './v1.js';

const BASE = `${import.meta.env?.VITE_API_BASE || ''}/api/v1`;

export const profileApi = {
  // GET /api/v1/me/profile → { look, best, dex, house, settings, position: { x, z, ry } | null }
  get: () => call('GET', '/me/profile'),
  // PATCH /api/v1/me/profile → 보낸 칸만 통째로 바꿈, 바뀐 프로필 전체를 돌려줌
  patch: (fields) => call('PATCH', '/me/profile', fields),
  // 창을 닫을 때: 페이지가 사라져도 요청이 끝까지 가게 keepalive 로 보냄 (응답은 안 기다림)
  patchOnExit(fields) {
    try {
      fetch(`${BASE}/me/profile`, { method: 'PATCH', keepalive: true, credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
    } catch { /* 닫히는 중이라 실패해도 할 수 있는 게 없음 */ }
  },
};
