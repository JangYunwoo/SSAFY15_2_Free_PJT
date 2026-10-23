// ============================================================
//  레이싱 리그 멀티 방 (5단계, 회원) — backend racing/league/RacingRoomController
//  GET  /racing/rooms?tier=  · GET /racing/rooms/me (204 = 없음)
//  POST /racing/rooms { kind: RANKED|FRIENDLY, name?, tier?, mapId?, laps?, capacity, aiFill?, carId, carKey, stats }
//  POST /racing/rooms/{id}/join { carId, carKey, stats } · POST /racing/rooms/join { code, … } · POST /racing/rooms/{id}/leave
//  진행은 WebSocket /ws/racing/{roomId} (racing/net/RoomClient.ts)
// ============================================================
import { call } from './v1.js';

export function racingSocketUrl(room, env = import.meta.env, loc = globalThis.location) {
  const base = env?.VITE_WS_BASE || env?.VITE_API_BASE || `${loc.protocol === 'https:' ? 'wss:' : 'ws:'}//${loc.host}`;
  return `${base.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/racing/${encodeURIComponent(room)}`;
}

export const racingRoomApi = {
  list: (tier) => call('GET', tier ? `/racing/rooms?tier=${encodeURIComponent(tier)}` : '/racing/rooms', null, null, 8000),
  mine: () => call('GET', '/racing/rooms/me', null, null, 8000),
  create: (body) => call('POST', '/racing/rooms', body, null, 8000),
  join: (id, car) => call('POST', `/racing/rooms/${encodeURIComponent(id)}/join`, car, null, 8000),
  joinByCode: (code, car) => call('POST', '/racing/rooms/join', { ...car, code }, null, 8000),
  leave: (id) => call('POST', `/racing/rooms/${encodeURIComponent(id)}/leave`, null, null, 8000),
};
