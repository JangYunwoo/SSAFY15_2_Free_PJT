// ============================================================
//  📱 폰 친구 · 1:1 메시지 API (회원만) — backend social/SocialController
//  행위자는 세션에서 정함. 여기서 보내는 건 상대(닉네임 · playerId)와 할 말뿐
// ============================================================
import { call, newKey } from './v1.js';

const id = (playerId) => encodeURIComponent(playerId);

export const socialApi = {
  // GET /me/friends → { friends: [{ playerId, nickname, online, unread, last: { text, at, mine } | null, bond, bestFriend, giftedToday(오늘 내가 꽃을 줬나), look | null }], incoming: [{ playerId, nickname, at }], outgoing: [...], limit }
  friends: () => call('GET', '/me/friends'),
  // POST /me/friends/requests { nickname } → 201 { status: 'PENDING' | 'ACCEPTED', friend: { playerId, nickname } }
  request: (nickname) => call('POST', '/me/friends/requests', { nickname }),
  accept: (playerId) => call('POST', `/me/friends/${id(playerId)}/accept`),
  // 거절 · 신청 취소 · 친구 끊기
  remove: (playerId) => call('DELETE', `/me/friends/${id(playerId)}`),
  // GET /me/messages/{id}?before= → { friend: { playerId, nickname, online }, items: [{ id, mine, text, at }], more }
  messages: (playerId, before) => call('GET', `/me/messages/${id(playerId)}${before ? `?before=${before}` : ''}`),
  send: (playerId, text) => call('POST', `/me/messages/${id(playerId)}`, { text }),
  // 🌸 꽃다발 하나 주기 → { friend, bond: { points, target, bestFriend, gained, becameBest }, bouquets }
  flower: (playerId, key = newKey()) => call('POST', `/me/friends/${id(playerId)}/flowers`, null, key),
};
