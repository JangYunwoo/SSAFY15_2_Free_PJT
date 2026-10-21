// ============================================================
//  🎙️ 근접 보이스 토큰 API — 로그인 쿠키로 호출 (손님은 401)
//  identity · 방 · 권한은 서버가 정하므로 본문을 보내지 않음
// ============================================================
import { call } from './v1.js';

export const voiceApi = {
  // POST /api/v1/me/voice/token → 201 { serverUrl, participantToken, expiresAt }
  //  꺼져 있으면 503 VOICE_DISABLED · 설정이 없으면 503 VOICE_NOT_CONFIGURED · 너무 잦으면 429 RATE_LIMITED
  token: () => call('POST', '/me/voice/token'),
};
