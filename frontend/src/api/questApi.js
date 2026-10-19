// ============================================================
//  MVP 2 퀘스트·과일 수집 API — docs/erd-api-design.md 8장 계약
//  퀘스트 내용·과일 자리·보상은 모두 서버가 정함 (클라이언트는 보상 금액을 보내지 않음)
//  상태를 바꾸는 요청에는 Idempotency-Key 를 붙여서, 다시 보내도 한 번만 처리되게 함
//  로그인은 /api/v1/auth 세션 쿠키 (요청은 api/v1.js 공통 함수)
// ============================================================
import { call, newKey } from './v1.js';

export { newKey };
export const FRUIT_QUEST = 'FRUIT_DELIVERY_001';
export const FRUIT = 'FRUIT';

export const questApi = {
  // GET /api/v1/quests → { items: [{ code, title, objectiveConfig: { itemCode, targetCount }, rewardCoins }] }
  listQuests: () => call('GET', '/quests'),
  // GET /api/v1/me/quest-runs → { items: [{ id, questCode, status, currentCount, targetCount, rewardCoins }] }
  myQuestRuns: () => call('GET', '/me/quest-runs'),
  // POST /api/v1/quests/{questCode}/accept → 201 퀘스트 실행
  acceptQuest: (code, key) => call('POST', `/quests/${code}/accept`, null, key),
  // 과일 자리 목록 — 계약에 아직 없음. 백엔드와 정해야 함
  //  기대하는 모양: { items: [{ id, itemCode, position: { x, z }, respawnSeconds, availableAt }] } (availableAt: 내가 다시 주울 수 있는 시각 ms, 지금 되면 null)
  listSpawns: () => call('GET', '/collectibles'),
  // POST /api/v1/collectibles/{spawnId}/collect → { itemCode, inventoryQuantity, questRun: { id, status, currentCount, targetCount } }
  collect: (spawnId, questRunId, key) => call('POST', `/collectibles/${spawnId}/collect`, { questRunId }, key),
  // POST /api/v1/quest-runs/{runId}/claim → 201 { questRunStatus, consumedItems, grantedCoins, coinBalance }
  claim: (runId, key) => call('POST', `/quest-runs/${runId}/claim`, null, key),
  // GET /api/v1/me/inventory
  inventory: () => call('GET', '/me/inventory'),
};
