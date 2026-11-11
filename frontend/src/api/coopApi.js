// ============================================================
//  협동 건설 퀘스트 API — backend coop/CoopController
//  판 안의 행동(이동 · 줍기 · 작업 지점 납품 · 조립)은 섬 WebSocket 의 coop.* 메시지로 보낸다 (net.js)
//  시작 · 끝 · 보상 금액은 서버가 정한다. 여기서는 참가 · 준비 · 나가기만
// ============================================================
import { call } from './v1.js';

export const coopApi = {
  // GET /coop/sites → { items: [{ siteId, name, x, z, zoneRadius, reach, bin, slots, progress, maxProgress, stage, session? }] } (손님도)
  sites: () => call('GET', '/coop/sites'),
  // GET /coop/me → 참여 중인 판 | null (204)
  me: () => call('GET', '/coop/me'),
  // POST /coop/sites/{siteId}/join → 판 · NOT_AT_SITE(409) · ROOM_FULL(409) · SESSION_NOT_JOINABLE(409) · ALREADY_IN_SESSION(409)
  join: (siteId, team=false) => call('POST', `/coop/sites/${encodeURIComponent(siteId)}/join`, {team,lab:team}),
  leave: () => call('POST', '/coop/leave'),
  ready: (ready) => call('POST', '/coop/ready', { ready }),
  shift: (minutes) => call('POST','/coop/shift',{minutes}),
};
