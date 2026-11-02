// ============================================================
//  Spring Boot 백엔드 API (/api)
//  개발: vite가 /api → http://localhost:8080 으로 넘김
//  배포: VITE_API_BASE 에 백엔드 주소를 넣으면 그쪽으로 보냄
// ============================================================
const BASE = `${import.meta.env?.VITE_API_BASE || ''}/api`;

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function req(method, path, body, timeout = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) throw new ApiError(res.status, data?.message || `서버 오류 (${res.status})`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  // 이름으로 주민 등록 (이미 있는 이름이면 그 주민으로 이어서)
  login: (nickname, look) => req('POST', '/players', { nickname, look }),
  getPlayer: (id) => req('GET', `/players/${id}`),
  // 생김새·낚시 도감 저장
  update: (id, patch) => req('PATCH', `/players/${id}`, patch),
  // 미니게임 결과 → 최고 기록·냥 반영, 내 순위
  submitRecord: (id, { gameId, score, coins }) => req('POST', `/players/${id}/records`, { gameId, score, coins }),
  // 택시 요금 등 냥 쓰기
  spend: (id, amount, reason) => req('POST', `/players/${id}/spend`, { amount, reason }),
  // 도장 (남산타워 야경 등) — 처음 한 번만 보상
  stamp: (id, stampId) => req('POST', `/players/${id}/stamps/${stampId}`),
  ranking: (gameId, size = 10) => req('GET', `/rankings/${gameId}?size=${size}`),
  // 상점: 옷·가구 사고팔기, 옷 갈아입기·성형외과·미용실, 내 집 가구 배치
  buy: (id, itemId, count = 1) => req('POST', `/players/${id}/items/buy`, { itemId, count }),
  sell: (id, itemId, count = 1) => req('POST', `/players/${id}/items/sell`, { itemId, count }),
  look: (id, look, service) => req('POST', `/players/${id}/look`, { look, service }),
  house: (id, items) => req('PUT', `/players/${id}/house`, { items }),
  properties: (id) => req('GET', `/players/${id}/properties`),
  buyProperty: (id, propertyId) => req('POST', `/players/${id}/properties/${propertyId}/buy`),
  buyPropertyFurniture: (id, itemId) => req('POST', `/players/${id}/properties/furniture/${itemId}/buy`),
  savePropertyLayout: (id, propertyId, items) => req('PUT', `/players/${id}/properties/${propertyId}/layout`, { items }),
  // 지금 섬에 있는 인원 { online, max }
  island: () => req('GET', '/island', null, 3000),
};
