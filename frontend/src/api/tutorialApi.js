// ============================================================
//  신규 가입자 첫 튜토리얼 진행 API (회원만) — backend tutorial/TutorialController
//  서버가 정본: 새로고침 · 끊김이면 저장된 단계의 처음부터 다시 보여 줌
// ============================================================
import { call } from './v1.js';

export const tutorialApi = {
  // GET /me/tutorial → { status: ACTIVE|COMPLETED|SKIPPED, step: ARRIVAL|TALK|TOUR|DONE, active, completedAt }
  get: () => call('GET', '/me/tutorial'),
  // PUT /me/tutorial/step { step: TALK|TOUR } (앞으로만)
  step: (step) => call('PUT', '/me/tutorial/step', { step }),
  // POST /me/tutorial/finish { skipped }
  finish: (skipped) => call('POST', '/me/tutorial/finish', { skipped: !!skipped }),
  // 로컬 확인용 (local 프로필 서버에만 있음): 신규 가입자처럼 처음부터
  devReset: () => call('POST', '/dev/tutorial/reset'),
};
