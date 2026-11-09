// ============================================================
//  MVP 2 퀘스트·과일 수집 API — docs/erd-api-design.md 8장 계약
//  퀘스트 내용·과일 자리·보상은 모두 서버가 정함 (클라이언트는 보상 금액을 보내지 않음)
//  상태를 바꾸는 요청에는 Idempotency-Key 를 붙여서, 다시 보내도 한 번만 처리되게 함
//  로그인은 /api/v1/auth 세션 쿠키 (요청은 api/v1.js 공통 함수)
// ============================================================
import { call, newKey } from './v1.js';
import { gaEvent, gaOnSuccess } from '../lib/ga.js';

export { newKey };
export const FRUIT_QUEST = 'FRUIT_DELIVERY_001';
export const FRUIT = 'FRUIT';

export const questApi = {
  dailyBonus: () => call('GET', '/me/daily-quest-bonus'),
  claimDailyBonus: (key) => call('POST', '/me/daily-quest-bonus/claim', null, key),
  // GET /api/v1/quests → [{ code, title, objectiveConfig: { itemCode, targetCount }, rewardCoins }]
  listQuests: () => call('GET', '/quests'),
  // GET /api/v1/me/quest-runs → [{ questRunId, questCode, status, currentCount, targetCount, rewardCoins }]
  myQuestRuns: () => call('GET', '/me/quest-runs'),
  // POST /api/v1/quests/{questCode}/accept → 201 퀘스트 실행
  acceptQuest: (code, key) => gaOnSuccess(call('POST', `/quests/${code}/accept`, null, key),
    () => gaEvent('quest_start', { quest_code: code }, `quest_start:${key || code}`)),
  // 과일 자리 목록 — 서버의 available 여부가 기준
  // [{ id, itemCode, position: { x, z }, respawnSeconds, available }]
  listSpawns: () => call('GET', '/collectibles'),
  // POST /api/v1/collectibles/{spawnId}/collect → { itemCode, inventoryQuantity, questRun: { id, status, currentCount, targetCount } }
  collect: (spawnId, questRunId, key) => call('POST', `/collectibles/${spawnId}/collect`, { questRunId }, key),
  // POST /api/v1/quest-runs/{runId}/checkpoints/{code} { x, z } → { checkpointCode, questRun }
  //  장소 찾아가기(VISIT) 도착 기록. 서버가 거리·밤 조건·중복을 다시 확인함
  arrive: (runId, code, pos, key) => call('POST', `/quest-runs/${runId}/checkpoints/${code}`, pos, key),
  // POST /api/v1/quest-runs/{runId}/claim → 201 { questRunStatus, consumedItems, grantedCoins, coinBalance }
  claim: (runId, key) => gaOnSuccess(call('POST', `/quest-runs/${runId}/claim`, null, key),
    () => gaEvent('quest_complete', {}, `quest_complete:${runId}`)),
  abandon: (runId, key) => call('POST', `/quest-runs/${encodeURIComponent(runId)}/abandon`, null, key),
  // GET /api/v1/me/inventory
  inventory: () => call('GET', '/me/inventory'),
};
