// ============================================================
//  내가 만든 것 보관함 API — 그림 초안 · 서바이벌 총 그림 · 카트 서킷
//  브라우저에는 저장하지 않고 서버 DB(player_creations)에 둠
//  kind: drawing(최근 20개) · blaster(1개) · kart-circuit(1개)
// ============================================================
import { call } from './v1.js';

const path = (kind, slot) => `/me/creations/${encodeURIComponent(kind)}${slot ? `/${encodeURIComponent(slot)}` : ''}`;

export const creationApi = {
  // GET → { items: [{ slot, name, data, updatedAt }], limit }  최근 고친 순
  list: (kind) => call('GET', path(kind)),
  // PUT { name, data } → { slot, name, data, updatedAt }  칸 통째로 교체 (그림은 PNG 라 오래 걸릴 수 있음)
  put: (kind, slot, name, data) => call('PUT', path(kind, slot), { name, data }, null, 20000),
  // DELETE → 204
  remove: (kind, slot) => call('DELETE', path(kind, slot)),
};
