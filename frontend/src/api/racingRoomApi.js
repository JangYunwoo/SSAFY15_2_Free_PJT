// ============================================================
//  레이싱 리그 멀티 방 (5단계, 회원) — backend racing/league/RacingRoomController
//  GET  /racing/rooms?tier=  · GET /racing/rooms/me (204 = 없음)
//  POST /racing/rooms { kind: RANKED|FRIENDLY, name?, tier?, mapId?, laps?, capacity, aiFill?, carId, carKey, stats }
//  POST /racing/rooms/{id}/join { carId, carKey, stats } · POST /racing/rooms/join { code, … } · POST /racing/rooms/{id}/leave
//  진행은 WebSocket /ws/racing/{roomId} (racing/net/RoomClient.ts)
// ============================================================
import { call } from './v1.js';
import { roomSocketUrl } from '../net/RoomSocket.js';

export function racingSocketUrl(room, env = import.meta.env, loc = globalThis.location) {
  return roomSocketUrl('racing', room, env, loc);
}

export const racingRoomApi = {
  list: (tier) => call('GET', tier ? `/racing/rooms?tier=${encodeURIComponent(tier)}` : '/racing/rooms', null, null, 8000),
  mine: () => call('GET', '/racing/rooms/me', null, null, 8000),
  create: (body) => call('POST', '/racing/rooms', body, null, 8000),
  join: (id, car) => call('POST', `/racing/rooms/${encodeURIComponent(id)}/join`, car, null, 8000),
  joinByCode: (code, car) => call('POST', '/racing/rooms/join', { ...car, code }, null, 8000),
  leave: (id) => call('POST', `/racing/rooms/${encodeURIComponent(id)}/leave`, null, null, 8000),
  // 대기실 AI 주민 부르기 (방장): 후보 { items: [{ playerId, name, distance, state, reason, withMe }] } · 고른 주민 앉히기 → 방 보기
  agents: (id) => call('GET', `/racing/rooms/${encodeURIComponent(id)}/agents`, null, null, 8000),
  inviteAgents: (id, agents) => call('POST', `/racing/rooms/${encodeURIComponent(id)}/agents`, { agents }, null, 8000),
  // 같은 방 참가자의 그린 차 몸통 { id, revision, mesh, look } (레이스 화면에 그 사람 차를 그릴 때)
  drawn: (id, playerId) => call('GET', `/racing/rooms/${encodeURIComponent(id)}/drawn/${encodeURIComponent(playerId)}`, null, null, 8000),
  asset: (id, playerId) => call('GET', `/racing/rooms/${encodeURIComponent(id)}/asset/${encodeURIComponent(playerId)}`, null, null, 8000),
};
