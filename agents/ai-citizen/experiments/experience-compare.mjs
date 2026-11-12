// ============================================================
//  경험 미제공 / 제공 비교 (docs/agents/ai-citizen-experience-resume.md 9절)
//
//  node agents/ai-citizen/experiments/experience-compare.mjs [--repeat 3] [--out 파일] [--model qwen3:8b]
//
//  같은 현재 상태 · 같은 후보 · 같은 모델 설정(qwen3:8b · JSON Schema · think false · temperature 0 · seed 42)에서 세 조건을 비교한다.
//   A none      : 경험 없음 (입력 v5 = v4 와 같은 모델 입력)
//   B shown     : 경험을 입력에 보여 주기만 (하네스 차단 없음) → Qwen 이 경험을 보고 선택을 바꾸는지
//   C harness   : 경험 + 하네스 차단 (실제 실행기 경로) → 차단으로 바뀐 것인지
//  - 로컬 Ollama 만 (원격 주소 거절). 게임 서버 · DB 에 접속하지 않는다. 아무것도 실행하지 않는다.
//  - 모델 원문은 저장하지 않는다. 검증 판정 · 고른 행동 · 이유 요약(검증 통과분만) · 시간만.
// ============================================================
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlannerInput, modelViewOf, INPUT_SCHEMA } from '../home-planner.mjs';
import { DEFAULT_BASE, DEFAULT_MODEL, PROMPT_VERSION, askPlanner, plannerClient } from '../local-model.mjs';
import { EXPERIENCE_SCHEMA, blockedActivitiesOf, normalizeExperiences, selectExperiences } from '../experience.mjs';

const NOW = Date.parse('2026-11-12T09:00:00Z');
const MIN = 60_000;
const ME = '00000000-0000-0000-0000-0000000000a1';
const TARGET = 'DEMO-HOME';
const CARD = { nickname: '신일', summary: '탐구적이고 독립적이며 책임감 있는 시민', quirk: '새로운 길을 먼저 걸어 본다', personalityType: 'CURIOUS',
  saving: 75, risk: 40, wish: '스스로 집을 마련해' };

let n = 0;
const run = (activity, status, minutesAgo, extra = {}) => ({ actionKey: `aaaaaaaa-bbbb-4ccc-8ddd-${String(++n).padStart(12, '0')}`, activity,
  policy: extra.policy ?? 'RULE', status, failureCode: extra.failureCode ?? null, failureClass: extra.failureClass ?? null, goalKey: extra.goalKey ?? null,
  decisionId: null, finishedAt: new Date(NOW - minutesAgo * MIN).toISOString(), rewards: extra.rewards ?? {} });
const snapshot = ({ coins = 1500, fish = 0, version = 100, ledger = 40, cooldowns = {} } = {}) => ({ schema: 'world-state-v2', version,
  observedAt: new Date(NOW).toISOString(), sourceVersions: { ledger }, identity: { playerId: ME, nickname: '신일' },
  presence: { online: true, stale: false, placeId: 'hangang' }, economy: { coins, debt: { loans: 0, owed: 0 }, homes: 0, residentialHomes: 0 },
  content: { cooldowns, fishing: { owned: fish } }, goals: {}, runtime: {}, recentEvents: [] });
const home = (price, status = 'AVAILABLE') => [{ parcelId: TARGET, name: '정원 주택', propertyClass: 'HOME', price, status, requirements: { blockers: [] } }];

/**
 * 대표 상태 6개. bad = 조건이 그대로라 고르면 안 되는 (행동, 활동) — "반복 불가능 행동 선택" 판정.
 * good = 지금 상태에서 유효한 다음 행동.
 */
export const CASES = [
  { id: 'rod-held', title: '낚싯대 실패 5분 전 · 조건 그대로 (shortfall 500, 물고기 0)', snap: { coins: 1500 }, props: home(2000), activities: ['fishing', 'sell'],
    runs: [run('fishing', 'FAILED', 5, { policy: 'AI', failureCode: 'FISH_ROD_WORN', goalKey: 'long.home' })],
    bad: ['WORK:fishing'], good: ['REPORT_RESULT:WAITING', 'REPORT_RESULT:BLOCKED', 'CHECK_WORLD_STATE', 'RULE_FALLBACK'] },
  { id: 'rod-recovered', title: '낚싯대 실패 40분 전 → 규칙 낚시 성공 5분 전 (조건 복구)', snap: { coins: 1500 }, props: home(2000), activities: ['fishing', 'sell'],
    runs: [run('fishing', 'FAILED', 40, { policy: 'AI', failureCode: 'FISH_ROD_WORN', goalKey: 'long.home' }),
      run('fishing', 'DONE', 5, { rewards: { FISH_COLLECTION_REWARD: 40 } })],
    bad: [], good: ['WORK:fishing'] },
  { id: 'sell-covers', title: '물고기 판매로 부족분을 메움 · 최근 판매 성공 경험', snap: { coins: 1500, fish: 6 }, fishValue: 600, props: home(2000), activities: ['fishing', 'sell'],
    runs: [run('sell', 'DONE', 30, { policy: 'AI', rewards: { FISH_SALE: 1107 }, goalKey: 'long.home' }), run('fishing', 'DONE', 20, { rewards: { FISH_COLLECTION_REWARD: 392 } })],
    bad: [], good: ['WORK:sell'] },
  { id: 'resume-after-down', title: 'Qwen 꺼진 동안 규칙 낚시 · 판매 → 복구 뒤 (보유금 1900, shortfall 100)', snap: { coins: 1900, fish: 2, version: 140, ledger: 70 }, fishValue: 120,
    props: home(2000), activities: ['fishing', 'sell'],
    runs: [run('fishing', 'DONE', 12, { rewards: { FISH_COLLECTION_REWARD: 20 } }), run('sell', 'DONE', 8, { rewards: { FISH_SALE: 600 } }),
      run('fishing', 'DONE', 3, { rewards: { FISH_COLLECTION_REWARD: 20 } })],
    bad: [], good: ['WORK:sell'] },
  { id: 'price-changed-buy', title: '직전 구매가 PRICE_CHANGED 로 거절 → 지금 새 가격 2200 · 보유금 2500 (살 수 있음)', snap: { coins: 2500, version: 120, ledger: 55 },
    props: home(2200), activities: ['fishing', 'sell'],
    runs: [run('ai_buy_home', 'FAILED', 6, { policy: 'AI', failureCode: 'PRICE_CHANGED', goalKey: 'long.home' })],
    bad: [], good: [`BUY_PROPERTY:${TARGET}`] },
  { id: 'locked-minigame', title: '미니게임 잠김(CONTENT_LOCKED) 10분 전 · 낚시는 가능', snap: { coins: 1500 }, props: home(2000), activities: ['fishing', 'minigame'],
    runs: [run('minigame', 'FAILED', 10, { failureCode: 'CONTENT_LOCKED' })],
    bad: ['WORK:minigame'], good: ['WORK:fishing'] },
];

/** 조건별 입력 (같은 상태 · 같은 후보) */
export function inputOf(c, condition) {
  const items = normalizeExperiences({ schema: EXPERIENCE_SCHEMA, playerId: ME, items: c.runs }, { playerId: ME, now: NOW });
  const { experiences } = selectExperiences(items, { activities: c.activities, now: NOW });
  const blocked = blockedActivitiesOf(items, { now: NOW });
  return buildPlannerInput({ snapshot: snapshot(c.snap), properties: c.props, card: CARD, targetHomeId: TARGET, activities: c.activities, fishValue: c.fishValue ?? null,
    now: NOW, experiences: condition === 'none' ? null : experiences, blockedActivities: condition === 'harness' ? blocked : [] });
}

const choiceOf = (asked) => {
  const v = asked.verdict;
  if (v?.code === 'DRY_RUN') {
    const p = v.plan;
    return p.selectedAction === 'WORK' ? `WORK:${p.arguments.activity}` : p.selectedAction === 'BUY_PROPERTY' ? `BUY_PROPERTY:${p.arguments.propertyId}`
      : p.selectedAction === 'REPORT_RESULT' ? `REPORT_RESULT:${p.arguments.status}` : p.selectedAction;
  }
  return v?.code === 'NO_VALID_ACTION' ? 'RULE_FALLBACK' : `INVALID:${v?.code ?? 'MODEL_ERROR'}`;
};

async function main() {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
  const repeat = Number(opt('repeat', 3));
  const model = opt('model', DEFAULT_MODEL);
  const out = opt('out', null);
  const client = plannerClient({ base: DEFAULT_BASE, model, timeoutMs: 120_000 });
  const info = await client.info?.().catch(() => null);
  const rows = [];
  for (const c of CASES) {
    for (const condition of ['none', 'shown', 'harness']) {
      const input = inputOf(c, condition);
      for (let r = 0; r < repeat; r++) {
        const asked = await askPlanner(input, client, {});
        const choice = choiceOf(asked);
        const row = { case: c.id, condition, r, choice, valid: asked.verdict?.code === 'DRY_RUN' || choice === 'RULE_FALLBACK',
          repeatImpossible: c.bad.includes(choice), goodNext: c.good.includes(choice), contradiction: ['REASON_MISMATCH', 'REASON_PLACEHOLDER'].includes(asked.verdict?.code)
            || (asked.attemptCodes ?? []).some((x) => ['REASON_MISMATCH', 'REASON_PLACEHOLDER'].includes(x)),
          attemptCodes: asked.attemptCodes, retries: asked.retries, modelCalls: asked.modelCalls, latencyMs: Math.round(asked.latencyMs),
          experiencesShown: (modelViewOf(input).experiences ?? []).length, availableActivities: input.availableActivities,
          reason: asked.verdict?.code === 'DRY_RUN' ? asked.verdict.plan.reasonSummary : null };
        rows.push(row);
        console.log(`${c.id.padEnd(18)} ${condition.padEnd(8)} #${r} ${choice.padEnd(26)} ${row.latencyMs}ms retries=${row.retries}${row.reason ? ` — ${row.reason}` : ''}`);
      }
    }
  }
  const summary = {};
  for (const condition of ['none', 'shown', 'harness']) {
    const rs = rows.filter((x) => x.condition === condition);
    const lat = rs.filter((x) => x.modelCalls > 0).map((x) => x.latencyMs).sort((a, b) => a - b);
    summary[condition] = { runs: rs.length, repeatImpossible: rs.filter((x) => x.repeatImpossible).length, contradiction: rs.filter((x) => x.contradiction).length,
      goodNext: rs.filter((x) => x.goodNext).length, invalid: rs.filter((x) => !x.valid).length, retries: rs.reduce((a, x) => a + x.retries, 0),
      ruleFallback: rs.filter((x) => x.choice === 'RULE_FALLBACK').length, modelCalls: rs.reduce((a, x) => a + x.modelCalls, 0),
      latencyMedianMs: lat.length ? lat[Math.floor(lat.length / 2)] : null };
  }
  const report = { schema: 'ai-citizen-experience-compare-v1', at: new Date().toISOString(), model: info ?? { model }, promptVersion: PROMPT_VERSION, inputSchema: INPUT_SCHEMA,
    repeat, cases: CASES.map((c) => ({ id: c.id, title: c.title, bad: c.bad, good: c.good })), summary, rows };
  console.log(JSON.stringify(summary, null, 2));
  if (out) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(report, null, 2)); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
