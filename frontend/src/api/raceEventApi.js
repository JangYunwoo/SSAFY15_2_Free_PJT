// ============================================================
//  카트 대회 · 시즌 (19단계, 회원) — backend/docs/race-events.md
// ============================================================
import { call } from './v1.js';

export const raceEventApi = {
  cups: () => call('GET', '/race-cups', null, null, 8000),
  claim: (key) => call('POST', `/race-cups/${encodeURIComponent(key)}/claim`, null, null, 8000),
  season: () => call('GET', '/race-seasons/current', null, null, 8000),
  badges: () => call('GET', '/me/race-badges', null, null, 8000),
};
