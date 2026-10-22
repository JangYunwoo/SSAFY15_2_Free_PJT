// ============================================================
//  레이스 랭킹 · 카트 고스트 (17단계, 회원) — backend/docs/race-boards.md
//  보드: 카트 트랙×모드 · 도로 레이스 코스×규칙(STANDARD 일반 등급만 / OPEN) · scope all|friends|me · page/size
// ============================================================
import { call } from './v1.js';

const q = (o) => Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

export const raceBoardApi = {
  kart: ({ track, mode = 'TIME_ATTACK', scope = 'all', page = 0, size = 10 }) => call('GET', `/race-boards/kart?${q({ track, mode, scope, page, size })}`, null, null, 8000),
  road: ({ course, rule = 'STANDARD', scope = 'all', page = 0, size = 10 }) => call('GET', `/race-boards/road?${q({ course, rule, scope, page, size })}`, null, null, 8000),
  ghost: (track, from = 'me') => call('GET', `/kart-ghosts?${q({ track, from })}`, null, null, 8000),
  saveGhost: (raceId, body) => call('PUT', `/kart-races/${encodeURIComponent(raceId)}/ghost`, body, null, 15000),
};
