// ============================================================
//  MVP 8 멀티플레이 게임방 API (벌레 잡기) — backend RoomController
//  점수·순위·보상을 보내는 API 는 없다. 시작·끝·판정은 서버가 정한다
// ============================================================
import { call } from './v1.js';

export const roomApi = {
  // GET /api/v1/rooms → { items: [{ roomId, name, status, playerCount, maxPlayers, hostNickname }] }
  list: () => call('GET', '/rooms'),
  // POST /api/v1/rooms { name?, maxPlayers? } → 201 방 상세
  create: (name, maxPlayers) => call('POST', '/rooms', { ...(name ? { name } : {}), ...(maxPlayers ? { maxPlayers } : {}) }),
  get: (roomId) => call('GET', `/rooms/${roomId}`),
  // GET /api/v1/me/room → 200 내가 들어가 있는 진행 중인 방 | 204 없음 (새로고침·재로그인 뒤 다시 들어가기)
  mine: () => call('GET', '/me/room'),
  join: (roomId) => call('POST', `/rooms/${roomId}/join`),
  leave: (roomId) => call('POST', `/rooms/${roomId}/leave`),
  ready: (roomId, ready) => call('POST', `/rooms/${roomId}/ready`, { ready }),
};
