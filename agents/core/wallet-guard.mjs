// ============================================================
//  AI 실험 중 규칙 지출 보류 — 실제 지출 직전 공통 검사 (docs/agents/ai-citizen-runtime-consistency.md 문제 A)
//
//  운영 신일 구매 검증에서 실험 중 지갑 보류(holdsWallet)가 "즉시 선택" 경로에만 걸려, 미리 대기열에 들어온
//  규칙 할 일(스토리 준비: 작물 기르기)이 씨앗을 사 160냥을 썼다. 지출은 생활 루프 · 대기열 · 큰 결정 루프 · 차 거래가
//  모두 같은 api(idempotentApi)로 보내므로, 그 바로 앞에서 지출 요청만 한 번 더 본다.
//
//  - 보류 중(held() true)이고, 지출 요청이고, AI 할 일 안의 호출이 아니면 → 네트워크 없이 423 WALLET_HELD.
//  - AI 할 일(Life.execute 가 aiScope 로 감싼 승인된 AI 실행) 안의 호출은 통과 — 자기 지갑 잠금으로 AI 구매를 막지 않는다.
//  - 결과를 모르는 같은 요청(멱등 키가 이미 있는 "이미 시작한 거래")은 통과 — 완료 · 멱등 결과 확인을 막지 않는다.
//  - 수입(판매 · 수확 · 보상) · 조회 · 정리(입장/퇴장 · 좌석 떠나기) 요청은 지출 목록에 없다.
//  - 이 계정(이 실행기 Agent)의 api 만 감싼다. 다른 시민 · 운영 전체 구매는 막지 않는다. 보류가 아니면 지금과 같다.
// ============================================================
import { AsyncLocalStorage } from 'node:async_hooks';
import { requestFingerprint } from './idempotency.mjs';

export const WALLET_HELD = 'WALLET_HELD';

/**
 * 돈을 쓰는(서버가 냥을 차감하거나 칩 · 빚으로 바꾸는) 실행기 요청. 서버 debit 위치를 보고 고른 목록 (2026-11-12 조사):
 * 농사 씨앗 · 텃밭 분양 · 카지노 칩 교환 · 베팅 · 슬롯 · 차 · 집 · 필지 · 가구 · 옷 · 상점 구매 · 집 짓기/넓히기 · 집 옮기기 · 대출 · 낚싯배 요금.
 * 끝이 /purchase · /purchases · /buy 인 쓰기 요청은 이름이 바뀌어도 지출로 본다 (모르면 막는 쪽).
 */
export const SPEND_RULES = Object.freeze([
  { method: 'POST', path: /^\/api\/v1\/me\/farm-shop\/seeds$/ },
  { method: 'POST', path: /^\/api\/v1\/me\/farm-lots$/ },
  { method: 'POST', path: /^\/api\/v1\/casino\/(chips\/exchange|bet|roulette\/wheel\/bets|slots\/spins)$/ },
  { method: 'POST', path: /^\/api\/v1\/home-sites(\/|$)/ },
  { method: 'PUT', path: /^\/api\/v1\/me\/properties\/[^/]+\/home-placement$/ },
  { method: 'POST', path: /^\/api\/v1\/loans(\/|$)/ },
  { method: 'POST', path: /^\/api\/v1\/fishing\/boat\/trips$/ },
  { method: 'POST', path: /^\/api\/v1\/shop\/(buy|purchases)$/ },
  { method: 'POST', path: /\/(purchase|purchases|buy)$/ },
]);

/** 이 요청이 지출인가 (쿼리 문자열은 보지 않는다) */
export function isSpend(method, path) {
  const m = String(method ?? '').toUpperCase();
  const p = String(path ?? '').split('?')[0];
  return SPEND_RULES.some((r) => r.method === m && r.path.test(p));
}

/**
 * 승인된 AI 할 일 실행 범위 (Life.execute 가 task.source === 'ai' 일 때만 연다).
 * 범위는 그 할 일(task 객체)에 묶인다: 할 일 안에서 시작된 비동기 작업이 할 일이 끝난 뒤에도 남아 지출을 보내면,
 * 그때 실행 중인 AI 할 일이 다르므로(aiTask() 와 다름) 규칙 지출로 막힌다 (한계 1 보강).
 */
export const aiScope = new AsyncLocalStorage();
export const inAiScope = (aiTask = null) => {
  const store = aiScope.getStore();
  if (store?.ai !== true) return false;
  return typeof aiTask === 'function' ? !!store.task && store.task === aiTask() : true;
};
export function runAsAi(info, fn) { return aiScope.run({ ai: true, ...info }, fn); }

/**
 * api(method, path, body, opts) 를 감싼다.
 * @param {object} p
 * @param {() => boolean} p.held   지금 규칙 지출을 보류하는가 (ActiveController.holdsWallet)
 * @param {{pending: Map}} [p.keys] 멱등 키 기억 (결과 모르는 같은 요청 = 이미 시작한 거래)
 * @param {(msg:string) => void} [p.log]
 * @param {(info:object) => void} [p.onHeld] 막은 요청 (계측)
 */
export function walletGuardApi(api, { held = () => false, keys = null, log = () => {}, onHeld = () => {}, aiTask = null,
  aiSpendAllowed = () => true } = {}) {
  return async (method, path, body, opts) => {
    // aiTask: 지금 실행 중인 AI 할 일 (실행기는 life.task). 주면 범위가 그 할 일과 같을 때만 AI 지출로 본다
    const ai = inAiScope(aiTask);
    const deniedAi = inAiScope() && !aiSpendAllowed();
    // A zero-spend AI task cannot acquire spending permission merely because its grant expired.
    if (!isSpend(method, path) || (!deniedAi && (!held() || ai))) return api(method, path, body, opts);
    const started = !!keys?.pending?.has(requestFingerprint(method, path, body));
    if (started) return api(method, path, body, opts); // 결과를 모르는 같은 요청: 같은 키로 결과 확인
    onHeld({ method, path: String(path).split('?')[0] });
    log(`지출 보류 (AI 실험 중 규칙 지출): ${method} ${String(path).split('?')[0]}`);
    return { ok: false, status: 423, json: { code: WALLET_HELD, message: 'AI 실험 중이라 규칙 지출을 보류합니다.' } };
  };
}
