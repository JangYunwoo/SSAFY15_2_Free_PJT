// ============================================================
//  에이전트 생활 (3단계: 돈 벌기). 걸음은 walk.mjs(Wanderer), 여기서는 "다음에 뭘 할지"와 콘텐츠 진행.
//
//  할 일 고르기: 가능한 후보와 규칙 선택을 서버에 보내 AI가 고른다. 실패하면 즉시 규칙으로 계속한다.
//  한 번 고른 3개 행동은 2~4시간 계획으로 메모리에 보관하고, 계획과 실제 결과는 서버 일기에 남긴다.
//    물고기가 sellAt 마리 이상 → 노량진 수산시장에 가서 팔기
//    아니면 낚시 / 명소 구경 (낚시를 좋아하면 낚시를 더 자주)
//  낚시: 유저와 같은 길. 물가에 서서 물을 보고 → 힘 모으기 · 던지기 · 기다리기 · 입질 · 릴 · 낚음
//    서버 API: POST /api/v1/fishing/casts → biteInMs 뒤 + 3초 넘어 POST /casts/{id}/claim (연타 결과는 안 보냄 — 서버 허용)
//    다른 화면에는 자세 'fish' + { t:fishing, phase } 로 던지기 · 릴 동작이 보인다 (브라우저 engine.js 와 같음)
//  팔기: 노량진 문 앞까지 걸어가 가게 안(pl 'shop:noryangjin')으로 들어가서 POST /catches/sell-all
//
//  api(method, path, body, { idem }) → { ok, status, json }   idem: Idempotency-Key 를 새로 붙임
// ============================================================

import { activityWeight, weightedPick } from './personality.mjs';
import { runAsAi } from './core/wallet-guard.mjs';
import { ARRIVE_M, FINAL_APPROACH_M } from './walk.mjs';
import { planTrip } from './transport.mjs';
import { contextMultiplier, repetitionMultiplier } from './routine.mjs';
import { failureCodeOf, LoopDetector } from './telemetry.mjs';
import { runSkill } from './skills/skill.mjs';
import { fishingSkill } from './skills/fishing.mjs';
import { questSkill } from './skills/quest.mjs';
import { Agenda, PRIORITY, ResourceLocks, TIMEOUT_MS } from './scheduler.mjs';
import { COMPANION_WAIT_S } from './interaction.mjs';
import { Interest } from './interest.mjs';
import { profileMultiplier } from './population.mjs';
import { goalTypeMultiplier } from './planner.mjs';
import { randomUUID } from 'node:crypto';

/** 서버 판단 기록이 받는 후보 수 (backend AgentMind.MAX_CANDIDATES) */
export const MAX_DECIDE_CANDIDATES = 6;
/** 지갑을 쓰는 생활 활동 — 5단계 집 마련 실험 중 규칙 폴백으로는 하지 않는다 (AI 구매 · 원장 비교와 섞이지 않게) */
export const WALLET_PICKS = Object.freeze(['farming', 'shopping', 'car_shop', 'home_buy', 'home_life', 'casino', 'casino_fund']);
/** AI 실험 중 지갑을 쓰는 규칙 할 일(대기열 포함)을 미루는 간격 · 최대 보류 시간 (넘으면 버림 — 풀린 뒤 계획이 최신 상태로 다시 정한다) */
export const WALLET_HOLD_RETRY_MS = 60_000;
export const WALLET_HOLD_MAX_MS = 30 * 60_000;
/** 63빌딩 경기 초대 한 번의 몸 작업 한도: 오는 길(서버 초대 대기 3분) + 경기 · 정리 6분 */
export const STAIRS_TASK_MS = 3 * 60_000 + 6 * 60_000;
/** 지갑을 쓰는 할 일인가: 자원에 wallet 이 있거나 지갑 활동 */
export const needsWallet = (task) => (task?.resources ?? []).includes('wallet') || WALLET_PICKS.includes(task?.kind);

const MIN_CAST_GAP_MS = 3200;  // 서버: 던지기 사이 3초 (FISH_CAST_COOLDOWN)
const MIN_REEL_MS = 3000;      // 서버: 입질 뒤 3초가 지나야 낚기 인정
const MIND_TIMEOUT_MS = 20_000;

export function lifeHabits(card) {
  const likes = new Set(card.likes || []);
  const saving = Math.max(0, Math.min(100, Number(card.saving) || 50));
  return {
    fishChance: likes.has('fishing') ? 0.65 : 0.4,                    // 할 일을 고를 때 낚시를 고를 확률
    castsPerSession: likes.has('fishing') ? [8, 16] : [4, 10],        // 한 번 앉으면 던지는 횟수
    sellAt: [4 + Math.round(saving / 20), 8 + Math.round(saving / 10)], // 이만큼 모이면 팔러 감 (저축형은 모았다가 한꺼번에)
    missChance: 0.1,                                                   // 입질을 놓침 (사람처럼)
  };
}

/** 활동 id → 장소 목록의 콘텐츠 활동 이름 (AgentPlaces.REGISTRY activities) */
const CONTENT_ACTIVITY = { minigame: 'minigame', casino: 'casino', farming: 'farming' };

/** 시연 고정 낚시 주민이 자리에서 이만큼(m) 넘게 떨어져 있으면 낚시 자리로 돌아간다 (먼저 걷고, 못 가면 옮겨 선다) */
export const FIXED_FISHER_SNAP_M = 3;
/** 시연(2026-11-20): 동행을 끝낸 나현이 걸어서 돌아가는 최대 시간. 길이 막히거나 이보다 오래 걸리면 그때만 자리로 옮겨 선다 */
export const FIXED_FISHER_WALK_MS = 5 * 60_000;

export class Life {
  constructor({ wander, card, api, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), available = () => true, farm = null, minigame = null, tracker = null, loops = null, locks = null }) {
    Object.assign(this, { wander, card, api, log, rng, sleep, now, available, farm, minigame, tracker });
    this.loops = loops ?? new LoopDetector({ now }); // 같은 이유로 3번 연달아 실패한 활동은 30분 쉰다
    this.action = null;
    this.worldVersion = () => null; // runner 가 세계 상태 버전을 넣는다 (행동 기록 공통 계약)
    this.grid = wander.grid;
    this.habits = lifeHabits(card);
    this.state = 'free';   // free · toFish · fishing · toMarket · market · farming · minigame
    this.phase = 'off';    // 낚시 단계 (다른 화면에 보낼 것)
    this.catchLook = null;
    this.waiting = null;   // 14단계: 서 있는 이유 (npc · friend · game_entry · spot · sightseeing · plan) → 하트비트
    this.occupants = () => []; // 주변 사람 · 에이전트 자리 [{x,z}] (runner 가 섬 소식으로 채움)
    this.heldSpot = null;  // 지금 예약해 둔 활동 자리 id
    this.plans = null;     // 14단계 서버 약속 (plans.mjs SocialPlans) — 없으면 예전처럼 실행기 안에서만 모인다
    this.fish = 0;         // 들고 있는 물고기 수
    this.sellAt = this.randInt(...this.habits.sellAt);
    this.stopped = false;
    this.lastCastAt = 0;
    this.plan = [];
    this.forcedNext = null;
    this.startJitterMs = 20_000; // 관리자 일괄 지시를 받은 에이전트들이 0~20초 사이에 따로 출발
    this.residentFishingWater = null; // 지정된 물 종류에서 실제 낚시·판매를 반복하는 상주 인원
    this.fixedFishSpot = null; // 시연: 이 자리에서만 낚시 (demo-fixed-fisher.mjs, 서버 자리 예약 안 함)
    this.shadow = null;    // AI 시민 Shadow 관찰자 (ai-citizen/shadow.mjs). 없으면 기존 동작 그대로
    // 스케줄러 (4단계): 관리자 지시 · 약속 · 퀘스트 · 멈춤 풀기를 우선순위 줄로 받는다
    this.agenda = new Agenda({ now, log });
    this.locks = locks ?? new ResourceLocks();
    this.interest = new Interest({ now }); // 7단계: 빠졌다가 질리는 관심 변화
    this.lastDone = {};   // 11단계 콘텐츠 참여: 활동 → 마지막으로 해낸 시각
    this.prefer = null;   // 11단계 관리자 "당분간 우선" { activity, until }
    this.casino = null;   // 11단계 카지노 (casino.mjs)
    this.shopping = null; // 2026-11-07 상점 안 쇼핑 (shopping.mjs)
    this.home = null;     // 2026-11-07 자기 집 사기 · 집에서 생활 (home.mjs)
    this.task = null;      // 지금 하는 일
    this.deadline = Infinity; // 지금 하는 일의 시간 제한 (넘으면 이동 · 기술이 멈춘다)
    this.recent = [];
    this.planUntil = 0;
    this.onEvent = () => {}; // (kind, info) → 감정표현 (social.mjs): caught · missed · sold · arrived
    this.onAction = () => {}; // (activity, action, result, ok) → 이벤트 기록 (world.mjs)
    wander.autopilot = false; // 걸음은 여기서 정한다
    wander.isIdle = () => this.state === 'free' && !wander.anim; // 할 일 없이 쉬는 중일 때만 차도에서 인도로 비켜 선다 (낚시 · 가게 앞 대기는 그대로)
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  randInt(a, b) { return Math.floor(this.rand(a, b + 1)); }
  get busy() { return this.state !== 'free'; }

  async start() {
    const r = await this.api('GET', '/api/v1/fishing/catches').catch(() => null);
    const list = Array.isArray(r?.json) ? r.json : r?.json?.items ?? r?.json?.catches ?? [];
    this.fish = list.length;
    await this.farm?.refresh(true).catch(() => null);
    // No body task may start until the old room presence has been read and officially cleared.
    let recoveryDelay=1000;
    while(!this.stopped && this.home){
      try{await this.home.recover();break;}
      catch{this.log('이전 집 퇴장을 확인한 뒤 생활 재개');await this.sleep(recoveryDelay);recoveryDelay=Math.min(30_000,recoveryDelay*2);}
    }
    if(this.stopped)return;
    await this.home?.refresh(true).catch(() => null);
    this.loop().catch((err) => this.log(`생활 오류: ${err.message}`));
  }

  stop() { this.stopped = true; }

  async loop() {
    while (!this.stopped) {
      // 불렸는데(대화 · 동행 요청이 줄에 있음) 쉬는 중이면 쉬기를 끝내고 바로 간다 (2026-11-14 진우 · 신일: 멈춘 산책이 남긴 끝없는 쉬기 때문에 몇 시간 안 옴)
      // 63빌딩 경기 초대(4-1)도 같은 규칙: 부르면 쉬기를 끝내고 바로 간다
      if (this.wander.rest > 0 && !this.wander.path && this.available() && this.agenda.ready().some((t) => t.kind === 'interaction' || t.args?.stairsRoom)) this.wander.rest = 0;
      // 걷는 중이거나 아직 쉬는 중이면 기다림
      if (!this.available() || this.wander.path || this.wander.rest > 0) { this.noteCallBlocked(); await this.sleep(500); continue; }
      await this.farm?.refresh().catch(() => null); // 5분에 한 번 텃밭 · 지갑
      await this.shopping?.refresh().catch(() => null); // 10분에 한 번 가게 상품 · 집 가구
      await this.home?.refresh().catch(() => null);     // 10분에 한 번 내 집 · 섬 위 집 목록
      await this.showroom?.refresh().catch(() => null);
      await this.next();
    }
  }

  persona() {
    const { summary, speech, risk, saving, likes, wish } = this.card;
    return { summary, speech, risk, saving, likes, wish };
  }

  /** 지금 가능한 후보 전부 (경제 한도 · 반복 실패 쉼으로 거르기 전) */
  rawCandidates() {
    const out = [];
    const car = this.showroom?.candidate();
    if (car) out.push(car);
    if (this.fish >= this.sellAt && this.grid.markets.length) out.push({ id: 'sell', about: `물고기 ${this.fish}마리를 노량진에서 팔기` });
    if (this.grid.fishSpots.length) out.push({ id: 'fishing', about: `한강에서 낚시하기 (현재 ${this.fish}마리)` });
    const farming = this.farm?.candidate();
    if (farming) out.push(farming);
    const game = this.minigame?.candidate();
    if (game) out.push(game);
    // 2026-11-07 생활 동선 4: 강원아일랜드에서 카지노 자금 순환 중이면 그 일만 (본섬 일은 순환이 끝난 뒤)
    if (this.casino?.fund && this.casino.isOnGangwon?.(this.wander)) {
      const fund = this.casino.candidate();
      if (fund) return [fund];
    }
    const casino = this.casino?.candidate();
    if (casino) out.push(casino);
    const shopping = this.shopping?.candidate();
    if (shopping) out.push({ id: shopping.id, about: shopping.about });
    const home = this.home?.candidate();
    if (home) out.push(home);
    const build = this.construction?.candidate();
    if (build) out.push(build);
    const battle = this.battle?.candidate(); // 배틀로얄 상주 (작업지시 3번)
    if (battle) out.push(battle);
    out.push({ id: 'explore', about: '명소나 집 주변을 산책하고 구경하기' });
    return out;
  }

  /** 후보가 빠진 이유 코드 (빠지지 않으면 null). 서버 AgentDecisionExplanations.EXCLUDE_REASONS 와 같은 코드 */
  excludedReason(id) {
    if (id === 'explore') return null;
    if (this.loops.blocked(id)) return 'loop_blocked'; // 같은 이유로 3번 연달아 실패 → 30분 쉼
    if (!(this.allows?.(id) ?? true)) return 'economy_limit'; // 8단계 오늘 · 이번 주 벌 만큼 벌었음
    return null;
  }

  candidates() {
    // 8단계 경제 한도: 오늘 · 이번 주 벌 만큼 벌었으면 돈 버는 일은 쉬고 다른 생활을 한다
    return this.rawCandidates().filter((c) => !this.excludedReason(c.id));
  }

  /** 후보 하나의 점수와 곱한 값들 (rulePick 이 쓰는 그대로). 판단 설명에도 같은 값을 보낸다 */
  scoreOf(id, candidate = null) {
    const hour = new Date(this.now()).getHours();
    const factors = {
      personality: activityWeight(this.card, id),
      like: id === 'fishing' && this.card.likes?.includes('fishing') ? 1.35 : 1,
      bias: this.bias?.(id) ?? 1,
      interest: this.interest.multiplier(id),
      learned: this.learner?.activityMultiplier(id) ?? 1,
      participation: this.participation(id),
      context: contextMultiplier(id, hour),
      repetition: repetitionMultiplier(id, this.recent),
      // 15단계: 사람 집단 패턴(보조 신호, 0.75~1.3배) · 개인 프로필(선호 · 거의 안 함 · 반복 허용)
      population: this.population?.multiplier(id, this.recent.at(-1)) ?? 1,
      profile: profileMultiplier(this.card.profile, id, this.recent),
      goalType: goalTypeMultiplier(this.card, id), // 2026-11-07 목표 종류 (돈벌이 · 게임 중독 · 도감 …)
      // 콘텐츠 인구 계획 (작업지시 1번): 활성 콘텐츠에 에이전트가 모자라면 그 활동을 더, 모두 쉬면 덜
      content: CONTENT_ACTIVITY[id] ? (this.places?.activityWeight(CONTENT_ACTIVITY[id]) ?? 1) : 1,
      // 후보가 직접 단 무게 (농사: 다 자란 작물 · 물 줄 칸이면 더). 판단 설명 리팩터링 때 빠졌던 것을 되살림
      weight: Number(candidate?.weight) > 0 ? Number(candidate.weight) : 1,
    };
    const score = Object.values(factors).reduce((a, b) => a * (Number(b) || 0), 1);
    return { score, factors };
  }

  /**
   * 판단 설명 (2026-11-07): 목표 · 성격 · 후보별 점수 · 빠진 후보와 이유. 실제 선택에 쓴 숫자 · 코드만 — 문장 · 대화 · 프롬프트는 없다.
   * rule 은 고른 방법: must_sell(팔 만큼 모임) · weighted(점수 비율로 뽑기)
   */
  /**
   * 판단 기록으로 보낼 후보: 서버는 1~MAX_DECIDE_CANDIDATES 개만 받는다 (AgentMind.MAX_CANDIDATES).
   * 규칙 선택은 꼭 넣고 나머지는 점수 순. 넘치면 전에는 400 INVALID_REQUEST 로 판단 기록이 빠졌다 (4단계 격리 실행에서 관찰).
   */
  forDecide(candidates, rulePick) {
    if (candidates.length <= MAX_DECIDE_CANDIDATES) return candidates;
    const pick = candidates.find((c) => c.id === rulePick);
    const rest = candidates.filter((c) => c.id !== rulePick).map((c) => ({ c, s: this.scoreOf(c.id, c).score }))
      .sort((a, b) => b.s - a.s || a.c.id.localeCompare(b.c.id)).map((x) => x.c);
    return [...(pick ? [pick] : []), ...rest].slice(0, MAX_DECIDE_CANDIDATES);
  }

  explain(candidates, rule = 'weighted') {
    const round = (v) => Math.round(Number(v) * 1000) / 1000;
    const scored = candidates.filter((c) => c.id !== 'sell' || rule !== 'must_sell').map((c) => ({ id: c.id, ...this.scoreOf(c.id, c) }));
    const total = scored.reduce((a, c) => a + Math.max(0, c.score), 0);
    return {
      rule,
      goal: { types: [...(this.card.goalTypes || [])].slice(0, 3), wish: this.card.wish ?? null },
      personality: { type: this.card.personalityType ?? null, stats: this.card.stats ?? null, risk: this.card.risk ?? null, saving: this.card.saving ?? null },
      scores: scored.map((c) => ({ id: c.id, score: round(c.score), share: total > 0 ? round(Math.max(0, c.score) / total) : 0,
        factors: Object.fromEntries(Object.entries(c.factors).map(([k, v]) => [k, round(v)])) })),
      excluded: this.rawCandidates().map((c) => ({ id: c.id, reason: this.excludedReason(c.id) })).filter((x) => x.reason),
    };
  }

  rulePick(candidates) {
    if (candidates.some((c) => c.id === 'sell')) return 'sell';
    return weightedPick(candidates, (candidate) => this.scoreOf(candidate.id, candidate).score, this.rng)?.id ?? 'explore';
  }

  async mind(path, body) {
    let timer;
    try {
      return await Promise.race([
        this.api('POST', path, body),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), MIND_TIMEOUT_MS); }),
      ]);
    } finally { clearTimeout(timer); }
  }

  async makePlan() {
    const made = [];
    for (let slot = 0; slot < 3; slot++) {
      const candidates = this.candidates();
      const rulePick = this.rulePick(candidates);
      const score = activityWeight(this.card, rulePick);
      const ruleWhy = rulePick === 'sell' ? '팔 만큼 물고기가 모였다' : `${rulePick} 성향 ${score}/100을 반영했다`;
      const sent = this.forDecide(candidates, rulePick);
      const r = await this.mind('/api/v1/agent/decide', {
        candidates: plain(sent), rulePick, ruleWhy,
        explain: this.explain(sent, rulePick === 'sell' ? 'must_sell' : 'weighted'),
        state: { fish: this.fish, sellAt: this.sellAt, planSlot: slot + 1 },
        persona: this.persona(), importance: 'normal', // 2~4시간 계획: AI 가 자리 있으면
      }).catch(() => null);
      const pick = r?.ok && candidates.some((c) => c.id === r.json?.pick) ? r.json.pick : rulePick;
      made.push({ pick, decisionId: r?.ok ? r.json?.id : null, why: r?.json?.why ?? ruleWhy, by: r?.json?.by ?? 'rule' });
    }
    this.plan = made;
    this.planUntil = this.now() + this.rand(2, 4) * 60 * 60_000;
    const summary = made.map((x) => x.pick).join(' → ');
    await this.api('POST', '/api/v1/agent/journal', { kind: 'plan', activity: 'daily_plan', count: made.length, summary: `${summary} (${made.map((x) => x.by).join('/')})` }).catch(() => null);
    this.log(`계획: ${summary}`);
  }

  async choose() {
    if (this.forcedNext && this.candidates().some((c) => c.id === this.forcedNext)) {
      const pick = this.forcedNext; this.forcedNext = null; this.remember(pick);
      return { pick, decisionId: null, why: '관리자 테스트 지시', by: 'admin' };
    }
    // 팔 만큼 모였으면 계획(2~4시간짜리)을 기다리지 않고 바로 판다 — 계획이 "낚시 → 산책 → 낚시" 면 물고기만 쌓이던 문제
    const candidates = this.candidates();
    if (candidates.some((c) => c.id === 'sell')) {
      this.remember('sell');
      const why = '팔 만큼 물고기가 모였다';
      const sent = this.forDecide(candidates, 'sell');
      const r = await this.mind('/api/v1/agent/decide', { candidates: plain(sent), rulePick: 'sell', ruleWhy: why,
        explain: this.explain(sent, 'must_sell'),
        state: { fish: this.fish, sellAt: this.sellAt, mustSell: true }, persona: this.persona(), importance: 'low' }).catch(() => null); // 기록만, AI 안 부름
      return { pick: 'sell', decisionId: r?.ok ? r.json?.id : null, why, by: 'rule' }; // 관리자 화면에 남기되 선택은 규칙
    }
    // 면허 · 돈이 있는데 내 차가 없으면 계획을 기다리지 않고 자동차 매장부터 (2026-11-16: 에이전트가 차를 사서 타고 다니게)
    // 매장 차가 다 팔렸거나 돈이 모자라면 후보가 없어 그대로 걸어 다닌다 (showroom.mjs candidate)
    if (candidates.some((c) => c.id === 'car_shop')) {
      this.remember('car_shop');
      return { pick: 'car_shop', decisionId: null, why: '면허와 돈이 있고 내 차가 없어 매장부터', by: 'rule' };
    }
    if (this.residentFishingWater && candidates.some((c) => c.id === 'fishing')) {
      this.remember('fishing');
      return { pick: 'fishing', decisionId: null, why: `${this.residentFishingWater === 'sea' ? '바다' : '한강'} 상주 낚시 인원`, by: 'rule' };
    }
    if (!this.plan.length || this.now() >= this.planUntil) await this.makePlan();
    while (this.plan.length) {
      const item = this.plan.shift();
      if (this.candidates().some((c) => c.id === item.pick)) { this.remember(item.pick); return item; }
      if (item.decisionId) await this.api('POST', `/api/v1/agent/decisions/${item.decisionId}/result`, { result: '조건이 바뀌어 건너뜀', outcome: 'skipped' }).catch(() => null);
    }
    const pick = this.rulePick(this.candidates()); this.remember(pick);
    return { pick, decisionId: null, why: '계획 후보가 없어 규칙 사용', by: 'rule' };
  }

  /** 재시작 복원용 마지막 확정 상태 (world.mjs Checkpoint). AI 이유 문장은 넣지 않는다 */
  snapshot() {
    return {
      savedAt: this.now(),
      state: this.state,
      plan: this.plan.map(({ pick, decisionId, by }) => ({ pick, decisionId: decisionId ?? null, by: by ?? 'rule' })),
      planUntil: Number.isFinite(this.planUntil) ? this.planUntil : 0,
      recent: [...this.recent],
      sellAt: this.sellAt,
      blocked: this.loops.export(),
      action: this.action ? { key: this.action.key, activity: this.action.activity, source: this.action.source } : null,
      agenda: this.agenda.snapshot(),
      interest: this.interest.export(),
      lastDone: this.lastDone,
      casino: this.casino?.export?.() ?? null, // 카지노 손실 · 재방문 대기 · 자금 순환 (재시작 뒤 이어서)
    };
  }

  /** 재시작 뒤: 계획 · 최근 활동 · 쉬는 활동을 되살리고, 하다 만 행동은 취소로 닫는다. 돌려주는 값: 되살린 것 설명 */
  restore(saved) {
    if (!saved || typeof saved !== 'object') return null;
    const ids = new Set(['sell', 'fishing', 'farming', 'minigame', 'explore', 'shopping', 'car_shop', 'home_buy', 'home_life', 'casino', 'casino_fund', 'battle']);
    if (Array.isArray(saved.plan) && Number(saved.planUntil) > this.now()) {
      this.plan = saved.plan.filter((item) => ids.has(item?.pick)).map((item) => ({ pick: item.pick, decisionId: item.decisionId ?? null, why: '재시작 전 계획', by: item.by ?? 'rule' }));
      this.planUntil = Number(saved.planUntil);
    }
    if (Array.isArray(saved.recent)) this.recent = saved.recent.filter((x) => typeof x === 'string').slice(-5);
    if (Number.isFinite(saved.sellAt) && saved.sellAt > 0) this.sellAt = saved.sellAt;
    this.loops.import(saved.blocked);
    this.agenda.restore(Array.isArray(saved.agenda)?saved.agenda.filter(t=>t?.kind!=='interaction' && !t?.args?.stairsRoom):saved.agenda);
    this.interest.import(saved.interest);
    if (saved.lastDone && typeof saved.lastDone === 'object') this.lastDone = { ...saved.lastDone };
    this.casino?.import?.(saved.casino);
    if (saved.action?.key) this.tracker?.abandon(saved.action, 'RESTARTED');
    return `계획 ${this.plan.length}개 · 줄 ${this.agenda.size}개 · 최근 ${this.recent.length}개${saved.action ? ` · 하다 만 ${saved.action.activity} 취소` : ''}`;
  }

  remember(activity) { this.recent.push(activity); if (this.recent.length > 5) this.recent.shift(); }
  force(activity) { if (['fishing', 'explore', 'farming', 'minigame'].includes(activity)) this.forcedNext = activity; }
  get forcedPlace() { return this.agenda.peek('place')?.args.placeId ?? null; }
  get forcedTogether() { return this.agenda.peek('together')?.args.plan ?? null; }
  get forcedQuest() { return this.agenda.peek('story')?.args.plan ?? null; }

  /** 관리자 장소 지시 (즉시 처리할 이벤트). key: 같은 지시가 두 번 와도 한 번 */
  forcePlace(placeId, key = null) {
    if (!this.grid.spots.some((spot) => spot.id === placeId)) return false;
    return this.agenda.submit({ kind: 'place', priority: PRIORITY.EVENT, args: { placeId }, source: 'admin',
      key: `place:${placeId}:${key ?? this.now()}` });
  }
  /**
   * A conversation invitation queues one body task; a fresh server start ACK is still required.
   * conversation (a call / follow): comes now. The current work stops at its next check unless the moment truly
   * cannot be cut (hardToStop), and resumes after the goodbye. Other modes still wait for promises and trains.
   * Why a call was not queued is kept in interactionRefusal (logged by the caller).
   */
  forceInteraction(planId,{conversation=false}={}) {
    this.interactionRefusal=null;
    const refuse=(why)=>{this.interactionRefusal=why;return false;};
    if(!conversation && (this.stairs?.running || this.agenda.peek('minigame')?.args?.stairsRoom))return refuse('stairs');
    if(this.task?.kind==='interaction')return refuse(this.task.args?.planId===planId?'already_running':'other_running');
    const queued=this.agenda.peek('interaction');
    if(queued && queued.args?.planId===planId)return refuse('already_queued');
    if(queued){
      // A newer call replaces one that never started (the user switched or called again); the server already closed the old plan.
      if(!conversation)return refuse('other_queued');
      this.agenda.queue.splice(this.agenda.queue.indexOf(queued),1);
      this.log(`동행 요청 교체: ${queued.args?.planId} → ${planId}`);
    }
    if(!conversation && (this.task?.kind==='together' || ['waiting','riding'].includes(this.wander.tripPhase)))return refuse('busy');
    const ok=this.agenda.submit({kind:'interaction',priority:PRIORITY.EVENT,source:'together',args:{planId,conversation},key:`interaction:${planId}`,
      interruptible:false,maxAttempts:1,timeoutMs:Infinity});
    if(!ok)return refuse('duplicate_key');
    if(!this.task && !this.wander.path)this.wander.rest=0;
    return true;
  }

  /** Moments that cannot be cut for a call: on the subway, inside a building or home, in a stairs game. The call waits for them only. */
  hardToStop() {
    const w=this.wander;
    return ['waiting','riding'].includes(w.tripPhase) || (w.place??'world')!=='world' || !!this.stairs?.running;
  }

  /**
   * A call (or a 63-building game invitation, 4-1) is queued and the current work can stop now:
   * it yields at its next check (its resume point is kept, and it continues after the call / game).
   */
  calledAway() {
    const t=this.task;
    if(!t || t.kind==='interaction' || t.args?.stairsRoom || this.hardToStop())return false;
    const now=this.now();
    return this.agenda.queue.some((q)=>(q.kind==='interaction' && q.args?.conversation || q.args?.stairsRoom) && q.notBefore<=now);
  }

  /** Movement checks: a more urgent task, or a call. */
  preemptNow() {
    return !!(this.task?.interruptible && this.agenda.shouldPreempt(this.task)) || this.calledAway();
  }

  /** A queued call that the body loop cannot start yet leaves a reason in the log (once per reason). */
  noteCallBlocked() {
    const call=this.agenda.peek('interaction');
    if(!call){this.callBlockedNote=null;return;}
    const why=!this.available()?'unavailable':this.wander.path?'walking':`resting(${this.wander.rest})`;
    const key=`${call.args?.planId}:${why}`;
    if(this.callBlockedNote===key)return;
    this.callBlockedNote=key;
    if(why!=='walking')this.log(`동행 요청 대기: ${why}`);
  }

  /**
   * 63빌딩 경기 초대 (4-1): 부르면 무조건 온다 (2묶음 호출과 같은 규칙). 동행 · 약속 · 끊기 어려운 일이어도 받고,
   * 하던 일은 다음 확인 때 멈췄다가 경기 뒤 이어서 한다. 바로 못 끊는 순간(지하철 · 건물 안)만 끝나기를 기다린다.
   * 나와의 동행은 서버가 먼저 끝낸다. 못 받는 이유는 stairsRefusal 에 남긴다 (실행기가 서버에 알림).
   */
  forceStairs(roomId,{point=null,expiresAt=null}={}) {
    this.stairsRefusal=null;
    const refuse=(why)=>{this.stairsRefusal=why;return false;};
    if(this.task?.args?.stairsRoom===roomId || this.agenda.queue.some(t=>t.args?.stairsRoom===roomId))return refuse('already_queued');
    if(this.stairs?.running)return refuse('OTHER_GAME');
    if(this.stairs?.blocked)return refuse('CLEANUP');
    // An older invitation that never started gives way to the new one.
    for(const old of this.agenda.queue.filter(t=>t.args?.stairsRoom))this.agenda.queue.splice(this.agenda.queue.indexOf(old),1);
    const queued=this.agenda.submit({kind:'minigame',priority:PRIORITY.EVENT,source:'together',args:{stairsRoom:roomId,point,expiresAt},
      key:`stairs:${roomId}:${expiresAt??this.now()}`,interruptible:false,maxAttempts:1,timeoutMs:STAIRS_TASK_MS});
    if(!queued)return refuse('duplicate_key');
    if(!this.task && !this.wander.path)this.wander.rest=0;
    return true;
  }

  /** 같이 놀기 약속. 바쁠 때나 이미 약속이 줄에 있으면 받지 않는다 */
  forceTogether(plan) {
    if (this.agenda.has('together') || this.busy || !plan?.spot || !this.grid.spots.some((spot) => spot.id === plan.spot)) return false;
    const scheduled = plan.scheduledAt ? Date.parse(plan.scheduledAt) : 0;
    const notBefore = Number.isFinite(scheduled) ? Math.max(0, scheduled - 5 * 60_000) : 0; // 이동 여유 5분
    return this.agenda.submit({ kind: 'together', priority: PRIORITY.PROMISE, args: { plan }, source: 'together',
      notBefore, key: plan.planId ? `together:${plan.planId}`
        : `together:${(plan.names ?? []).join(',')}:${plan.spot}:${plan.gameId ?? ''}:${Math.floor(this.now() / 60_000)}` });
  }

  /** 퀘스트 진행 (장기 목표). 같은 퀘스트 진행은 한 번만 줄 선다 */
  forceQuest(plan) {
    if (this.agenda.has('story') || !plan?.runId || !plan?.checkpoints?.length) return false;
    return this.agenda.submit({ kind: 'story', priority: PRIORITY.GOAL, args: { plan }, source: 'quest', key: `quest:${plan.runId}:${plan.checkpoints.length}` });
  }

  /** 멈춤 감지(하트비트)가 부르면 가장 급한 일로 '멈춤 풀기'를 넣는다 */
  recoverStall(reason = 'stall') {
    return this.agenda.submit({ kind: 'unstick', priority: PRIORITY.SAFETY, interruptible: false, args: { reason }, source: 'recovery',
      key: `unstick:${Math.floor(this.now() / (5 * 60_000))}` });
  }

  /** 지금 하는 일이 더 급한 일에게 자리를 내줘야 하는지 (기술 · 이동이 걸음마다 확인) */
  shouldYield() {
    if (this.stopped) return true;
    if (this.now() >= this.deadline) return true;
    return !!this.task && (this.agenda.shouldPreempt(this.task) || this.calledAway());
  }

  /** 행동 하나를 평가기에 남기며 끝까지 한다 (telemetry.mjs). 결과 { ok?, failure?, coins, summary } */
  async tracked(activity, source, run, { dedupeKey = null, decisionId = null, recoveredFrom = null, correlationId = null } = {}) {
    const action = this.tracker?.begin(activity, { source, dedupeKey, decisionId, recoveredFrom, correlationId, worldStateVersion: this.worldVersion?.() ?? null }) ?? null;
    this.action = action;
    const startedAt = this.now();
    let result;
    try {
      if (action) this.tracker.start(action);
      result = await run(action);
      if(this.task?.travelPreempted && !result?.cancelled)result={...result,ok:false,failure:null,cancelled:'PREEMPTED',count:0};
    } catch (error) {
      result = { ok: false, failure: 'EXCEPTION', summary: `${activity} 오류: ${error.message}`.slice(0, 200) };
    } finally {
      this.action = null;
    }
    const ok = !(result?.ok === false || result?.failure);
    if (action) this.tracker.settle(action, result);
    if (action && result && typeof result === 'object' && !result.actionKey) result.actionKey = action.key;
    if (!result?.cancelled) this.interest.record(activity, ok);
    if (ok && !result?.cancelled) this.lastDone[activity] = this.now();
    this.learner?.record(activity, ok, result, this.now() - startedAt); // 9단계: 성공률 · 시간 · 벌이
    this.onAction(activity, action, result, ok);
    if (this.loops.record(activity, ok, ok ? null : result?.failure ?? 'FAILED')) {
      this.log(`${activity}: 같은 이유(${result?.failure})로 연달아 실패 → 30분 동안 다른 일`);
    }
    return result;
  }

  /**
   * 콘텐츠 참여 (11단계): 오늘 안 한 콘텐츠 ×1.4, 7일 동안 안 한 콘텐츠 ×2, 최근 10개 중 7개 이상이 같은 활동이면 ×0.5.
   * 관리자 "당분간 우선"이면 ×3. 성향이 낮다고 구현된 콘텐츠를 영영 안 하는 일을 막는다.
   */
  participation(activity) {
    const now = this.now();
    const last = this.lastDone[activity];
    let m = 1;
    if (activity !== 'sell') {
      if (!last || now - last > 7 * 24 * 60 * 60_000) m *= 2;
      else if (now - last > 24 * 60 * 60_000) m *= 1.4;
    }
    const recent = this.recent.slice(-10);
    if (recent.length >= 7 && recent.filter((x) => x === activity).length >= 7) m *= 0.5;
    if (this.prefer?.activity === activity && now < Date.parse(this.prefer.until)) m *= 3;
    return m;
  }

  /** 다른 유저 화면에 보였다는 기록 (평가기 '했지만 안 보임' 경고용) */
  shown(how) { this.onShown?.(how, this.action?.key ?? null); }
  /** 실내에 들어간 직후: 섬 서버에 지금 장소를 바로 보내고 받아들일 시간을 준다 (카지노 · 가게 API 는 서버 장소로 판정) */
  async syncPlace() { await this.onPlaceSync?.(); }

  /**
   * 시연 고정 낚시 주민(나현): 동행(interaction) · 63빌딩 초대만 그대로 하고, 다른 할 일(스토리 · 산책 · 같이 놀기 등)은 버리고
   * 늘 정해진 자리에서 낚시한다. 자리에서 멀리 있으면(재시작 · 걸어서 못 돌아왔을 때) 그 자리로 옮겨 선다 (먼저 walkBackToFixedSpot 로 걷는다).
   */
  fixedFisherTask(task) {
    if (task && (task.kind === 'interaction' || task.args?.stairsRoom)) return task;
    if (task && task.kind !== 'fishing') this.log(`고정 낚시 주민: '${task.kind}' 할 일은 건너뜀`);
    // 동행이 끝나고 그 자리에 멈춰 섰던 시간(RELEASED_HOLD_S)이 지나면 여기로 온다 → 원래 낚시 자리로 돌아가 다시 낚시
    const w = this.wander, spot = this.fixedFishSpot;
    if (w.place === 'world' && Math.hypot(w.x - spot.x, w.z - spot.z) > FIXED_FISHER_SNAP_M) {
      w.teleport(spot, 'demo-fixed-fisher');
      this.log(`고정 낚시 주민: 낚시 자리(${spot.x}, ${spot.z})로 돌아가 섬`);
    }
    if (task?.kind === 'fishing') return task; // 끊겼던 낚시는 그 자리에서 이어서
    return { kind: 'fishing', correlationId: null, priority: PRIORITY.DAILY, args: {}, key: null, source: 'rule', attempts: 0, maxAttempts: 1,
      why: '시연 고정 낚시 주민', interruptible: true, resources: ['body'], timeoutMs: TIMEOUT_MS.fishing ?? 30 * 60_000, decisionId: null, active: false };
  }

  /** 진행 한 걸음 (하트비트 진행 카운터 · 멈춤 감지) */
  step() { if (this.action) this.tracker?.progress(this.action); }

  /**
   * 시연 고정 낚시 주민(나현): 동행이 끝나 낚시 자리에서 멀리 있으면 순간이동하지 않고 천천히(뛰지 않고) 걸어서 돌아간다.
   * 그사이 다시 불리면(동행 · 63빌딩 할 일이 줄에 들어옴) 바로 멈춘다. 길이 없거나 FIXED_FISHER_WALK_MS 를 넘기면
   * 그대로 두고 fixedFisherTask 가 자리로 옮겨 세운다.
   */
  async walkBackToFixedSpot() {
    const w = this.wander, spot = this.fixedFishSpot, why = 'demo-fixed-fisher-return';
    const called = () => (this.agenda?.queue ?? []).some((t) => t.kind === 'interaction' || t.args?.stairsRoom);
    if (!spot || w.place !== 'world' || Math.hypot(w.x - spot.x, w.z - spot.z) <= FIXED_FISHER_SNAP_M || called()) return false;
    if (!w.walkTo(spot, { why, run: false, drive: false, offGrid: true }) && !w.walkNear([spot.x, spot.z], FINAL_APPROACH_M, { why, drive: false })) return false;
    this.log(`고정 낚시 주민: 낚시 자리(${spot.x}, ${spot.z})로 걸어서 돌아감`);
    const deadline = this.now() + FIXED_FISHER_WALK_MS;
    while (!this.stopped && w.arrived !== why && this.now() < deadline && !called()) {
      if (!w.path && w.destination !== why) break;
      await this.sleep(300);
    }
    if (w.arrived !== why && w.destination === why) { w.path = null; w.destination = null; w.endTrip?.(); }
    return w.arrived === why;
  }

  /** 다음 할 일 하나를 고르고 끝까지 한다: 줄에 급한 일이 있으면 그것, 없으면 계획 · 규칙 선택 */
  async next() {
    if (this.fixedFishSpot) await this.walkBackToFixedSpot();
    let task = this.agenda.take();
    if (this.fixedFishSpot) task = this.fixedFisherTask(task);
    if (!task) {
      let choice = await this.choose();
      // AI 시민 3단계 Shadow Mode (ai-citizen/shadow.mjs): 관찰자는 규칙 선택을 그대로 돌려주고 AI 추천은 기록만 한다.
      // 관찰자가 없으면(OFF · 신일 아님) 이 줄은 아무것도 하지 않는다. correlationId 로 실제 행동 기록과 판단 기록을 잇는다
      // 4단계 ACTIVE (ai-citizen/active.mjs): 실행 권한이 남아 있을 때만 AI 판단을 기다리고, 조건이 다 맞으면 AI 할 일 하나(같은 실행 경로)
      const correlationId = this.shadow ? this.shadow.newCorrelationId() : null;
      if (this.shadow?.active) choice = await this.shadow.choose(choice, { correlationId });
      else if (this.shadow) choice = this.shadow.observe(choice, { correlationId });
      // 5단계 집 마련 실험 중: 규칙 쪽(폴백 포함)이 지갑을 쓰는 활동을 고르면 산책으로 (AI 가 고른 일은 그대로)
      // 운영 단계 실험 실행기: 규칙 쪽 물고기 판매도 쉰다 (이번 낚시 물고기를 규칙의 전체 판매가 팔지 않게)
      if (this.shadow?.holdsFish && choice.by !== 'ai' && choice.pick === 'sell') {
        this.log('할 일 sell: AI 운영 단계 실험 중이라 규칙 판매 대신 산책으로');
        choice = { pick: 'explore', by: 'rule', why: 'AI 운영 단계 실험 중 물고기 보류 (sell 대신)', decisionId: null };
      }
      if (this.shadow?.holdsWallet && choice.by !== 'ai' && WALLET_PICKS.includes(choice.pick)) {
        this.log(`할 일 ${choice.pick}: AI 집 마련 실험 중이라 지갑을 쓰지 않는 산책으로`);
        choice = { pick: 'explore', by: 'rule', why: `AI 집 마련 실험 중 지갑 보류 (${choice.pick} 대신)`, decisionId: null };
      }
      this.log(`할 일: ${choice.pick} (${choice.by}: ${choice.why})`);
      task = { kind: choice.pick, correlationId, priority: choice.pick === 'explore' ? PRIORITY.FREE : PRIORITY.DAILY, args: choice.args ?? {}, key: null,
        source: ['ai', 'admin'].includes(choice.by) ? choice.by : 'rule', attempts: 0, maxAttempts: 1,
        // AI 할 일은 끊지 않고 한 번 끝까지 (중간에 다시 이어 실행되며 두 번 세지지 않게)
        interruptible: !choice.active && ['fishing', 'explore'].includes(choice.pick), resources: [...WALLET_PICKS, 'ai_buy_home'].includes(choice.pick) ? ['body', 'wallet'] : ['body'],
        timeoutMs: choice.timeoutMs ?? TIMEOUT_MS[choice.pick] ?? 30 * 60_000, decisionId: choice.decisionId, active: choice.active === true };
    } else {
      this.log(`할 일(줄): ${task.kind}${task.why ? ` — ${task.why}` : ''}${task.attempts ? ` · ${task.attempts + 1}번째` : ''}`);
    }
    // 시작 분산 (작업지시 1번 "출근과 콘텐츠 시작 시점을 분산"): 관리자 일괄 지시 · 출근 직후처럼 여럿이 같은 순간에
    // 같은 일을 받으면 한꺼번에 길찾기 · 입장 · 구매가 몰린다 → 첫 시도만 0~START_JITTER_MS 사이 따로따로 늦게 출발
    if (task.source === 'admin' && !task.attempts && this.startJitterMs > 0) await this.sleep(this.rand(0, this.startJitterMs));
    await this.execute(task);
  }

  /** 일 하나 실행: 자원 잡기 → 시간 제한 → 기록 → 끝나면 다시/대체/포기를 스케줄러가 정한다 */
  async execute(task) {
    // 문제 A (운영 구매 검증에서 발견): 즉시 선택만 보던 지갑 보류를 대기열 할 일에도. AI 할 일은 보류하지 않는다
    if (this.shadow?.holdsWallet && task.source !== 'ai' && needsWallet(task)) {
      const since = task.heldSince ?? this.now();
      if (this.now() - since >= WALLET_HOLD_MAX_MS) {
        this.log(`할 일 ${task.kind}: AI 실험 중 지갑 보류가 ${Math.round((this.now() - since) / 60_000)}분 넘어 버림 (풀린 뒤 계획이 다시 정함)`);
        return;
      }
      this.agenda.requeue({ ...task, heldSince: since }, null, { notBefore: this.now() + WALLET_HOLD_RETRY_MS });
      this.log(`할 일 ${task.kind}: AI 실험 중이라 규칙 지출 보류 (${WALLET_HOLD_RETRY_MS / 1000}초 뒤 최신 상태로 다시)`);
      this.wander.rest = this.rand(3, 8);
      return;
    }
    const owner = `life:${task.kind}:${task.seq ?? 'choice'}`;
    if (!this.locks.acquireAll(task.resources ?? ['body'], owner)) {
      // 지갑을 큰 결정 루프가 쓰는 중: 30초 뒤에 (예전에는 requeue 가 notBefore 를 0 으로 덮어 쉬는 3~8초마다 다시 시도했다 — 한계 2)
      this.agenda.requeue(task, null, { notBefore: this.now() + 30_000 });
      this.wander.rest = this.rand(3, 8);
      return;
    }
    task.travelPreempted=false;
    this.task = task;
    this.deadline = this.now() + (task.timeoutMs ?? 30 * 60_000);
    const trialDeadline = task.source === 'ai' && task.active ? task.args?.activityTrialExpiresAt : null;
    if (Number.isFinite(trialDeadline)) this.deadline = Math.min(this.deadline, trialDeadline);
    const activity = task.kind === 'place' ? 'place' : task.kind;
    let result;
    try {
      const run = () => this.tracked(activity, task.source ?? 'rule', () => Number.isFinite(trialDeadline) && this.now() >= trialDeadline
        ? { ok: false, failure: 'PROD_RUN_EXPIRED', summary: '활동 검증 허가 만료 — 실행하지 않음', count: 0 }
        : this.perform(task),
        { decisionId: task.decisionId ?? null, recoveredFrom: task.recoveredFrom ?? null, correlationId: task.kind==='interaction'?task.args.planId:task.args?.stairsRoom ?? task.correlationId ?? null });
      // 승인된 AI 할 일 안의 요청은 지출 보류(core/wallet-guard.mjs)를 지나간다 (자기 지갑 잠금으로 AI 구매를 막지 않음)
      result = task.source === 'ai' ? await runAsAi({ decisionId: task.decisionId ?? null, task }, run) : await run();
    } finally {
      this.task = null;
      this.deadline = Infinity;
      this.locks.releaseAll(owner);
    }
    if (task.kind === 'interaction') await this.interactions?.afterInteraction?.(this);
    const preempted = task.kind!=='interaction' && !!result?.cancelled && !this.stopped;
    // ACTIVE: 새 스냅샷으로 전후를 비교해 판단 결과 글을 만들고 실행 권한을 끈다 (실패해도 결과는 그대로)
    if (task.active && !preempted && this.shadow?.settle) result = await this.shadow.settle(task, result).catch(() => result);
    const succeeded = !(result?.ok === false || result?.failure);
    // 멈춘 일(걷기 도중 walkTo 가 rest=Infinity 로 둔 채 path 만 지움)이 끝없는 쉬기를 남기면 생활 루프가 영영 멈춘다
    if (this.state === 'free' && !this.wander.path && this.wander.rest === Infinity) this.wander.rest = preempted ? 0 : this.rand(3, 8);
    if (preempted) {
      this.log(`${task.kind}: 더 급한 일 때문에 잠깐 멈춤 (나중에 이어서)`);
      const conversation=this.agenda.has('interaction') || !!this.agenda.peek('minigame')?.args?.stairsRoom;
      if (conversation || task.key || task.priority <= PRIORITY.GOAL || result.resume)
        this.agenda.requeue(conversation?{...task,priority:Math.min(task.priority,PRIORITY.PROMISE)}:task,result.resume ?? null);
    } else {
      const ok = !(result?.ok === false || result?.failure);
      const next = this.agenda.complete(task, ok, result?.failure ?? null, { actionKey: result?.actionKey ?? null });
      if (next !== 'done') this.log(`${task.kind} 실패(${result?.failure}) → ${({ retry: '잠시 뒤 다시', fallback: '다른 일로 대체', replan: '돈 마련으로 재계획', gave_up: '포기' })[next]}`);
    }
    const summary = result?.summary ?? `${task.kind} 끝`;
    await this.api('POST', '/api/v1/agent/journal', { kind: 'did', activity: journalActivity(task.kind), coins: result?.coins ?? null,
      count: result?.count ?? 1, summary }).catch(() => null);
    // 판단 설명의 결과: 성공 · 실패 · 멈춤(더 급한 일). 실패 코드는 정해진 코드만
    if (task.decisionId) await this.api('POST', `/api/v1/agent/decisions/${task.decisionId}/result`, { result: summary, ...(result?.facts ? { facts: result.facts } : {}),
      outcome: preempted ? 'skipped' : succeeded ? 'success' : 'failure', failureCode: succeeded ? null : String(result?.failure ?? 'FAILED').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 40) }).catch(() => null);
  }

  async perform(task) {
    // 강원아일랜드(걷기 지도 밖)에 남아 있는데 다른 일을 하게 되면 먼저 본섬으로 돌아온다
    if (!String(task.kind).startsWith('casino') && this.casino?.isOnGangwon?.(this.wander)) await this.casino.leaveGangwon(this);
    switch (task.kind) {
      case 'interaction': return this.interactions ? this.interactions.perform(this,task.args?.planId) : {ok:false,failure:'INTERACTION_UNAVAILABLE',count:0,summary:'동행 도구 없음'};
      case 'explore': return this.explore(task.args?.resume);
      case 'story': return this.goQuest(task.args.plan);
      case 'together': return this.goTogether(task.args.plan);
      case 'place': return this.goPlace(task.args.placeId);
      case 'unstick': return this.unstick(task.args.reason);
      case 'story_obj': return this.storyRunner ? this.storyRunner(task) : { ok: false, failure: 'UNSUPPORTED_OBJECTIVE', summary: '스토리 실행기 없음' };
      case 'sell': return this.sell(task.args ?? {});
      case 'fishing': return this.goFish(task.args.resume);
      case 'farming': return this.goFarm();
      case 'minigame': return task.args?.stairsRoom ? this.stairsGame(task) : this.goMinigame();
      case 'construction': return this.construction ? this.goConstruction() : this.explore();
      case 'casino': return this.casino ? this.casino.session(this) : this.explore();
      case 'casino_fund': return this.casino ? this.goCasinoFund() : this.explore();
      case 'shopping': return this.shopping ? this.goShopping() : this.explore();
      case 'car_shop': return this.showroom ? this.showroom.session(this) : this.explore();
      case 'home_buy': return this.home ? this.goHome('buy') : this.explore();
      case 'ai_buy_home': return this.aiBuyHome(task.args);
      case 'home_life': return this.home ? this.goHome('live') : this.explore();
      case 'battle': return this.battle ? this.battle.session(this) : this.explore();
      default: return this.explore();
    }
  }

  /** 63빌딩 이어달리기 한 판. 시연 고정 낚시 주민은 끝난 뒤 낚시 자리로 가지 않고 그 자리에서 다시 불러 주기를 기다린다 (동행이 이어지게) */
  async stairsGame(task) {
    const result = await this.stairs.perform(this, task.args.stairsRoom, task.args);
    if (this.fixedFishSpot) this.wander.rest = COMPANION_WAIT_S;
    return result;
  }

  /** 멈춤 풀기: 하던 자세 · 길을 버리고 가장 가까운 명소로 간다. 실패면 오류로 남긴다 (휴식으로 위장하지 않음) */
  async unstick(reason) {
    const w = this.wander;
    w.path = null; w.anim = null; this.phase = 'off';
    if (w.place !== 'world') w.place = 'world';
    const near = [...this.grid.spots].sort((a, b) => Math.hypot(a.x - w.x, a.z - w.z) - Math.hypot(b.x - w.x, b.z - w.z))[0];
    if (!near) return { ok: false, failure: 'NOT_AVAILABLE', summary: `멈춤 풀기 실패 (${reason}): 갈 곳 없음`, count: 0 };
    const ok = await this.travelAndWait(near, near.id);
    return ok ? { summary: `멈춤 풀기 (${reason}) → ${near.id}`, count: 1 }
      : { ok: false, failure: 'TRAVEL_FAILED', summary: `멈춤 풀기 실패 (${reason})`, count: 0 };
  }

  async goPlace(placeId) {
    const spot = this.grid.spots.find((item) => item.id === placeId);
    if (!spot) return { summary: `${placeId} 장소를 찾지 못함`, count: 0, ok: false, failure: 'INVALID_TARGET' };
    this.state = 'travel';
    try {
      const arrived = await this.travelAndWait(spot, placeId, { look: { x: spot.lx, z: spot.lz } });
      if (arrived) this.onEvent('arrived', { id: placeId });
      return arrived ? { summary: `${placeId} 도착`, count: 1 } : { summary: `${placeId} 이동 실패`, count: 0, ok: false, failure: 'TRAVEL_FAILED' };
    } finally {
      this.state = 'free';
      this.wander.rest = this.rand(3, 8);
    }
  }

  async goTogether(plan) {
    this.state = 'together';
    let outcome = null;
    let promiseFailure = null;
    let promiseCompleted = false;
    try {
      const names = (plan.names ?? []).filter((n) => n !== this.card.nickname);
      const spot = this.grid.spots.find((item) => item.id === plan.spot);
      if (!spot) { outcome = 'FAILED'; return { summary: `${plan.spot} 장소가 사라짐`, count: 0, ok: false, failure: 'INVALID_TARGET' }; }
      // 14단계: 서버 약속이 있으면 먼저 약속 장소에 가서 친구를 정해진 시간만 기다린다 (안 오면 포기)
      if (plan.planId && this.plans) {
        const arrived = await this.travelAndWait(spot, plan.spot, { look: { x: spot.lx, z: spot.lz } });
        if (!arrived) {
          outcome = 'FAILED';
          promiseFailure = 'TRAVEL_FAILED';
          return { summary: `${plan.spot} 이동 실패`, count: 0, ok: false, failure: 'TRAVEL_FAILED' };
        }
        const met = await this.plans.meet(plan.planId, { sleep: this.sleep, now: this.now, stopped: () => this.shouldYield(),
          onWait: (on) => { this.waiting = on ? 'friend' : null; } });
        if (met === 'NO_SHOW' || met === 'CANCELLED' || met === 'FAILED') {
          outcome = null; // 서버에 이미 남음
          promiseFailure = met === 'NO_SHOW' ? 'NO_SHOW' : met;
          return { summary: `${plan.spot} 에서 ${names.join('·') || '친구'} 기다렸지만 안 옴`, count: 0, ok: false, failure: 'NO_SHOW' };
        }
        if (met === 'STOPPED') { outcome = 'CANCELLED'; return { summary: `${plan.spot} 약속 중 멈춤`, count: 0, cancelled: 'PREEMPTED' }; }
      }
      this.onEvent('meetup', { names });
      if (plan.gameId) {
        const result = await this.minigame.session({
          gameId: plan.gameId,
          travel: (target, why) => this.travelAndWait(target, why),
        });
        outcome = result?.ok === false ? 'FAILED' : 'DONE';
        promiseCompleted = outcome === 'DONE';
        return { ...result, summary: `${(plan.names ?? []).join('·')}와 같이 ${result.summary}` };
      }
      if (!plan.planId || !this.plans) {
        const arrived = await this.travelAndWait(spot, plan.spot, { look: { x: spot.lx, z: spot.lz } });
        if (!arrived) return { summary: `${plan.spot} 이동 실패`, count: 0, ok: false, failure: 'TRAVEL_FAILED' };
      }
      this.waiting = 'sightseeing';
      try { await this.sleep(this.rand(15, 45) * 1000); } finally { this.waiting = null; }
      outcome = 'DONE';
      promiseCompleted = true;
      return { summary: `${(plan.names ?? []).join('·')}와 ${plan.spot} 구경`, count: 1 };
    } finally {
      if (plan.planId && this.plans && outcome) await this.plans.status(plan.planId, outcome).catch?.(() => null);
      if (promiseFailure) await this.onPromiseFailure?.({ plan, failure: promiseFailure });
      if (promiseCompleted) await this.onPromiseComplete?.({ plan });
      this.state = 'free';
      this.wander.rest = this.rand(3, 10);
    }
  }

  /** 공통 기술 실행 (skills/skill.mjs): 진행 · 재시도를 평가기에 남긴다 */
  runSkill(skill, startArgs = {}, world = this.worldView()) {
    const timeoutMs = Number.isFinite(this.deadline) ? Math.max(0, this.deadline - this.now()) : undefined;
    return runSkill(skill, this, { world, startArgs, timeoutMs, now: this.now, sleep: this.sleep, stopped: () => this.shouldYield(),
      onProgress: () => this.step(), onRetry: () => { if (this.action) this.tracker?.retry(this.action); } });
  }

  /** 기술 계약이 보는 상태 */
  worldView(extra = {}) {
    return { now: this.now(), place: this.wander.place, fish: this.fish, coins: this.farm?.coins ?? null,
      fishSpots: this.grid.fishSpots.length, castsPerSession: this.habits.castsPerSession, ...extra };
  }

  async goQuest(plan) {
    try { return await this.runSkill(questSkill, { plan }, this.worldView({ questPlan: plan })); }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 10); }
  }

  async explore(resume=null) {
    const started=resume?.target?this.wander.walkTo(resume.target,{why:resume.why??'explore'}):this.wander.startWalk();
    if (!started) { this.wander.rest = this.rand(3, 8); return { summary: '갈 수 있는 산책 목적지가 없어 잠시 쉼', count: 0, ok: false, failure: 'NOT_AVAILABLE' }; }
    const why = this.wander.destination;
    const target=this.wander.trip?{x:this.wander.trip.x,z:this.wander.trip.z}:null;
    while (!this.stopped && this.wander.path) {
      if (this.shouldYield()) { this.wander.path = null; return { summary: `${why ?? '주변'} 구경 중 멈춤`, count: 0, cancelled: 'PREEMPTED',...(target?{resume:{target,why}}:{}) }; }
      await this.sleep(500);
    }
    if (this.grid.spots.some((s) => s.id === why)) this.onEvent('arrived', { id: why });
    return { summary: `${why ?? '주변'} 구경`, count: 1 };
  }

  // ---------- 농사 (farm.mjs) ----------
  async goFarm() {
    this.state = 'farming';
    try { return await this.farm.session({ travel: (target, why) => this.travelAndWait(target, why) }); }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 12); }
  }

  // ---------- 카지노 자금 순환 (casino.mjs): 강원아일랜드 낚시 → 카트 판매 → 카지노 복귀 ----------
  async goCasinoFund() {
    this.state = 'casino_fund';
    try { return await this.casino.fundSession(this); }
    finally { this.phase = 'off'; this.wander.anim = null; this.state = 'free'; this.wander.rest = this.rand(3, 8); }
  }

  // ---------- 상점 안 쇼핑 (shopping.mjs) ----------
  async goShopping() {
    this.state = 'shopping';
    try {
      return await this.shopping.session({ travel: (target, why, opts) => this.travelAndWait(target, why, opts), spots: this.grid.spots,
        stop: () => this.shouldYield(), onShown: (how) => this.shown(how) });
    } finally { this.state = 'free'; this.wander.rest = this.rand(3, 10); }
  }

  // ---------- 자기 집 (home.mjs) ----------
  async goHome(what) {
    this.state = 'home';
    const opts = { travel: (target, why, o) => this.travelAndWait(target, why, o), stop: () => this.shouldYield(), onShown: (how) => this.shown(how) };
    try {
      const r = what === 'buy' ? await this.home.buy(opts) : await this.home.live(opts);
      if (what === 'buy' && r?.home) this.onEvent('home', { x: r.home.placement?.x, z: r.home.placement?.z });
      return r;
    } finally { this.state = 'free'; this.wander.rest = this.rand(3, 10); }
  }

  // ---------- 미니게임 (minigame.mjs) ----------
  /** 건설 알바 한 교대 (construction.mjs) */
  async goConstruction() {
    this.state = 'construction';
    try { return await this.construction.session(this); }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 12); }
  }

  async goMinigame() {
    this.state = 'minigame';
    try {
      return await this.minigame.session({ travel: (target, why) => this.travelAndWait(target, why),
        onProgress: () => this.step(), onRetry: () => { if (this.action) this.tracker?.retry(this.action); } });
    }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 12); }
  }

  // ---------- 낚시 ----------
  /**
   * 14단계: 서버에 활동 자리를 예약한다 (사람 · 에이전트와 최소 거리 밖, 이미 예약된 자리 제외).
   * 돌려주는 값: { reserved:true, spotId, x, z, faceX, faceZ } · { reserved:false, reason } (모두 참) · { offline:true } (서버 안 됨 → 예전 방식)
   */
  async reserveSpot(activity, { exclude = [], leaseSeconds = 900 } = {}) {
    const reservationActivity = activity === 'fishing' && this.residentFishingWater === 'sea' ? 'sea_fishing' : activity;
    const r = await this.api('POST', '/api/v1/agent/spots/reserve', {
      activity: reservationActivity, near: { x: this.wander.x, z: this.wander.z }, avoid: this.occupants().slice(0, 40).map(({ x, z }) => ({ x, z })), correlationId: randomUUID(), leaseSeconds, exclude,
    }).catch(() => null);
    if (!r?.ok || typeof r.json?.reserved !== 'boolean') return { offline: true }; // 옛 서버 · 꺼진 서버: 예전 방식
    if (r.json.reserved) this.heldSpot = r.json.spotId;
    return r.json;
  }

  releaseSpot() {
    const id = this.heldSpot;
    this.heldSpot = null;
    if (id) this.api('DELETE', `/api/v1/agent/spots/${encodeURIComponent(id)}`).catch(() => null);
  }

  /** 도착해 보니 누가 이미 그 자리에 있나 (예약 뒤 사람이 먼저 와 선 경우) */
  occupied(target, minDistance = 2) {
    return this.occupants().some((p) => Math.hypot(p.x - target.x, p.z - target.z) < minDistance);
  }

  pickFishSpot() {
    const { x, z } = this.wander;
    const matching = this.residentFishingWater
      ? this.grid.fishSpots.filter((spot) => spot.water === this.residentFishingWater)
      : this.grid.fishSpots;
    const near = [...matching].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 5);
    return near[Math.floor(this.rng() * near.length)];
  }

  /**
   * 걷기 지도 길로 가고, 목적지가 걷기 칸 밖이라 아직 떨어져 있으면 마지막을 곧장 간다 (FINAL_APPROACH_M 안).
   * opts.straightMax: 길 찾기 없이 이 거리 안을 곧장 (면허시험장 마당 안처럼 막힌 것 없는 곳)
   */
  async walkAndWait(target, why, opts = {}) {
    const { straightMax = null, ...walkOpts } = opts;
    if (straightMax != null) return this.straightAndWait(target, why, straightMax, walkOpts);
    if (!this.wander.walkTo(target, { why, ...walkOpts })) return this.straightAndWait(target, why, FINAL_APPROACH_M, walkOpts);
    const arrived = await this.gridWalkAndWait(why);
    if (!arrived) return false;
    if (Math.hypot(target.x - this.wander.x, target.z - this.wander.z) <= ARRIVE_M) return true;
    return this.straightAndWait(target, why, FINAL_APPROACH_M, walkOpts);
  }

  /** 곧장 걷기(차): 실내 · 너무 멀면 false. 끝나면 arrived = why */
  async straightAndWait(target, why, maxDistance, { drive = false } = {}) {
    const w = this.wander;
    if (!Number.isFinite(target?.x) || !Number.isFinite(target?.z)) return false;
    if (!w.walkNear([target.x, target.z], maxDistance, { why, drive: drive === true })) return false;
    return this.gridWalkAndWait(why);
  }

  async gridWalkAndWait(why) {
    const deadline = Math.min(this.now() + 30 * 60_000, this.deadline);
    while (!this.stopped && this.wander.arrived !== why && this.now() < deadline) {
      if(this.preemptNow()){
        this.task.travelPreempted=true;this.wander.path=null;this.wander.destination=null;this.wander.endTrip?.();return false;
      }
      await this.sleep(300);
      // 길이 사라지면(목적지 없어짐 · 막힘) 30분을 기다리지 않고 실패로 끝낸다
      if (!this.wander.path && this.wander.arrived !== why && this.wander.destination !== why) break;
    }
    return this.wander.arrived === why;
  }

  /** 걷기 · 연습차 · 지하철 중 골라서 간다 (transport.mjs). 지하철은 역까지 걷고 → 잠깐 기다리고 → 내릴 역으로 옮겨 가 → 마저 걷는다 */
  async travelAndWait(target, why, opts = {}) {
    const w = this.wander;
    const yielded=()=>{
      if(this.task?.travelPreempted)return true;
      if(this.preemptNow()){
        this.task.travelPreempted=true;w.path=null;w.destination=null;w.endTrip?.();return true;
      }
      return false;
    };
    const plan = planTrip(this.grid.stations, w, target, { rng: this.rng, habits: w.habits, canDrive: w.canDrive?.() !== false, ownCar: !!w.ownCar?.() });
    if (plan.mode === 'subway') {
      // 이동 관측: 역까지 → 타고 감 → 마지막 걸음 (heartbeat travelPhase 로 관리자에게 보임)
      try {
        w.tripPhase = 'to_station';
        const got = await this.walkAndWait(plan.from.exit, `station:${plan.from.id}`);
        if(yielded())return false;
        if (got && !this.stopped) {
          this.log(`지하철 ${plan.from.name} → ${plan.to.name}`);
          w.trip = { why, x: target.x, z: target.z, startedAt: w.clock };
          // 진짜 열차 (서버 IslandTram): 승강장에서 기다림 → 탐 → 열차와 같이 감 → 목적지 역에서 내림 → 출구
          const ride = this.tram?.track
            ? await this.tram.go({ from: plan.from.id, to: plan.to.id, sleep: (ms) => this.sleep(ms), stop: () => this.stopped,
              onPhase: (p) => { w.tripPhase = p === 'waiting' ? 'waiting' : p === 'riding' ? 'riding' : w.tripPhase; } })
            : { ok: false, reason: 'no_track' };
          if (ride.ok) {
            w.teleport(plan.to.exit, 'subway'); // 내린 칸 → 출구 (서버가 알린 순간이동 한 번으로 받음)
            this.onEvent('subway', { from: plan.from.id, to: plan.to.id, mode: 'train', waitedMs: ride.waitedMs, rideMs: ride.rideMs });
          } else {
            if(yielded())return false;
            // 열차가 안 옴 (옛 서버 · 끊김): 순간이동하지 않고 역에서부터 걸어간다 (2026-11-12). 기록에 남긴다 (관리자: 지하철 실패 이유)
            this.log(`지하철 열차 못 탐 (${ride.reason}) → 걸어서`);
            this.onEvent('subway', { from: plan.from.id, to: plan.to.id, mode: 'walk', reason: ride.reason });
            w.tripPhase = 'final';
            return await this.walkAndWait(target, why, { ...opts, drive: false });
          }
          if(yielded())return false;
          await this.sleep(this.rand(800, 1600));
        }
        w.tripPhase = 'final';
        if(yielded())return false;
        return await this.walkAndWait(target, why, { ...opts, drive: false });
      } finally { w.tripPhase = null; }
    }
    if (plan.mode === 'car') this.log(`${w.ownCar?.() ? '내 차' : '연습차'} 타고 → ${why}`);
    return this.walkAndWait(target, why, { ...opts, drive: plan.mode === 'car' });
  }

  async goFish(resume = null) {
    try { return await this.runSkill(fishingSkill, resume?.castsLeft ? { castsLeft: resume.castsLeft } : {}); }
    finally {
      this.phase = 'off'; this.wander.anim = null; this.state = 'free';
      // 시연 고정 낚시 주민(나현)은 한 번 낚시를 마칠 때마다 일반 생활 일정으로
      // 넘어가지 않는다. 다음 루프에서 같은 자리의 fishing 작업을 바로 다시 받아
      // 계속 낚시하는 모습으로 남는다. 동행·미니게임 이후의 별도 대기는 그대로 둔다.
      this.wander.rest = this.fixedFishSpot ? 0 : this.rand(3, 12);
    }
  }

  /** 이미 낚시 자리에 서 있을 때 한 자리 낚시 (skills/fishing.mjs) */
  async fishSession(spot) { return this.runSkill(fishingSkill, { spot }); }

  // ---------- AI 집 구매 (5단계 ACTIVE) ----------
  /**
   * 기존 필지 구매 API (goals.mjs buy_home 과 같은 길): POST /api/v1/property-parcels/{id}/purchase?expectedPrice=…
   * 서버가 결제 순간 가격 · 판매 상태 · 소유 · 보유 한도 · 잔액을 다시 보고, 판단 때 가격과 다르면 409 PRICE_CHANGED.
   * 멱등 키는 판단마다 고정(args.idemKey): 응답을 못 받으면 같은 키로 한 번만 다시 물어 서버의 처음 결과를 받는다 (새 키로 재구매 없음).
   */
  async aiBuyHome({ parcelId, expectedPrice, idemKey } = {}) {
    if (!parcelId || !Number.isFinite(Number(expectedPrice)) || !idemKey) return { ok: false, failure: 'INVALID_ARGUMENTS', summary: 'AI 집 구매 인자 없음', count: 0 };
    const path = `/api/v1/property-parcels/${encodeURIComponent(parcelId)}/purchase?expectedPrice=${Number(expectedPrice)}`;
    const ask = () => this.api('POST', path, undefined, { idem: true, key: idemKey }).catch((e) => ({ ok: false, status: 0, error: e }));
    let r = await ask();
    if (!r?.ok && (!r?.status || r.status >= 500)) { this.log('AI 집 구매: 응답 불명 → 같은 키로 결과 확인'); r = await ask(); }
    if (r?.ok) {
      const paid = Number(r.json?.price);
      this.log(`AI 집 구매: ${paid}냥 결제 (지갑 ${r.json?.coinBalance ?? '?'}냥)`);
      if (this.farm && Number.isFinite(Number(r.json?.coinBalance))) this.farm.coins = Number(r.json.coinBalance);
      return { summary: `집 ${paid}냥에 삼`, count: 1, coins: -paid, price: paid, propertyId: r.json?.propertyId ?? null };
    }
    this.log(`AI 집 구매 실패 ${r?.status ?? 'network'} ${r?.json?.code ?? ''}`);
    // failure 는 기존 분류(409 → CONFLICT 등) 그대로, 서버의 원래 코드(PRICE_CHANGED · PARCEL_SOLD …)는 apiCode 로 따로 (6단계 재계획 판단)
    return { ok: false, failure: failureCodeOf(r), apiCode: r?.json?.code ?? null, summary: `집 구매 실패: ${r?.json?.code ?? r?.status ?? 'network'}`, count: 0 };
  }

  // ---------- 팔기 ----------
  /**
   * 물고기 팔기. 기본은 기존대로 전체 판매(sell-all). fishIds 를 주면(AI 운영 판매 단계) 그 물고기만 한 마리씩 POST /catches/{id}/sell —
   * 멱등 키는 idemPrefix + 물고기 id 로 고정 (응답이 끊겨 다시 보내도 서버가 처음 결과를 돌려준다, 새 키로 다시 팔지 않음).
   */
  async sell({ fishIds = null, idemPrefix = null } = {}) {
    const m = this.grid.markets[0];
    this.state = 'toMarket';
    const ok = await this.travelAndWait(m, m.id, { look: { x: m.lx, z: m.lz } });
    if (!ok) { this.state = 'free'; this.wander.rest = this.rand(3, 8); return { summary: '시장 이동 실패', count: 0, ok: false, failure: 'TRAVEL_FAILED' }; }
    this.state = 'market';
    const w = this.wander;
    try {
      w.place = m.place;                       // 가게 안으로 (다른 화면에서는 사라짐)
      await this.sleep(this.rand(5000, 15000)); // 둘러보기
      if (Array.isArray(fishIds) && fishIds.length) return await this.sellEach(fishIds, idemPrefix);
      const r = await this.api('POST', '/api/v1/fishing/catches/sell-all', undefined, { idem: true });
      if (r.ok) {
        this.log(`팔기: ${r.json?.soldCount ?? '?'}마리 → +${r.json?.paidCoins ?? r.json?.totalPrice ?? '?'}냥 (지갑 ${r.json?.coinBalance ?? '?'}냥)`);
        this.fish = Number(r.json?.keptCount) || 0;
        if (this.farm && Number.isFinite(Number(r.json?.coinBalance))) this.farm.coins = Number(r.json.coinBalance); // 믿는 지갑도 바로 고친다
        this.sellAt = this.randInt(...this.habits.sellAt); // 다음에 팔 마릿수 (예전에는 return 뒤라 실행되지 않았다)
        this.onEvent('sold', { coins: r.json?.paidCoins });
        return { summary: `물고기 ${r.json?.soldCount ?? 0}마리를 팔아 ${r.json?.paidCoins ?? r.json?.totalPrice ?? 0}냥 벌음`, coins: Number(r.json?.paidCoins ?? r.json?.totalPrice) || 0, count: Number(r.json?.soldCount) || 0 };
      } else {
        this.log(`팔기 실패 ${r.status} ${r.json?.code ?? ''}`);
        if (r.json?.code === 'FISH_EMPTY') this.fish = 0;
        return { summary: `물고기 팔기 실패: ${r.json?.code ?? r.status}`, count: 0, ok: false, failure: failureCodeOf(r) };
      }
    } finally {
      w.place = 'world';
      this.state = 'free';
      w.rest = this.rand(3, 12);
    }
  }

  /**
   * 정해진 물고기만 한 마리씩 판다 (시장 안에서 sell 이 부른다). 하나라도 실패하면 거기서 멈추고 실패로 끝낸다 (나머지를 새 키로 다시 팔지 않음).
   * 결과: 판 마릿수 · 서버가 돌려준 판매 대금 합 · 판 물고기 id (serverProof). 이미 판 물고기는 같은 키라 서버가 처음 결과를 돌려준다.
   */
  async sellEach(fishIds, idemPrefix) {
    const sold = [];
    let paid = 0, balance = null;
    for (const id of fishIds) {
      const key = idemPrefix ? `${idemPrefix}-${id}`.slice(0, 120) : null;
      const r = await this.api('POST', `/api/v1/fishing/catches/${encodeURIComponent(id)}/sell`, undefined, { idem: true, ...(key ? { key } : {}) })
        .catch((e) => ({ ok: false, status: 0, error: e }));
      if (!r?.ok) {
        this.log(`팔기(한 마리) 실패 ${r?.status ?? 0} ${r?.json?.code ?? ''} — ${sold.length}마리 판 뒤 멈춤`);
        return { summary: `물고기 ${sold.length}마리 판 뒤 실패: ${r?.json?.code ?? r?.status ?? 'NETWORK'}`, count: sold.length, coins: paid, ok: false,
          failure: failureCodeOf(r), serverProof: { soldFishIds: sold } };
      }
      sold.push(String(id));
      paid += Number(r.json?.paidCoins ?? r.json?.salePrice) || 0;
      if (Number.isFinite(Number(r.json?.coinBalance))) balance = Number(r.json.coinBalance);
    }
    this.fish = Math.max(0, (this.fish ?? 0) - sold.length);
    if (this.farm && balance !== null) this.farm.coins = balance;
    this.onEvent('sold', { coins: paid });
    this.log(`팔기(정한 물고기): ${sold.length}마리 → +${paid}냥 (지갑 ${balance ?? '?'}냥)`);
    return { summary: `물고기 ${sold.length}마리를 팔아 ${paid}냥 벌음`, coins: paid, count: sold.length, serverProof: { soldFishIds: sold } };
  }
}

/** 일기 활동 이름 (예전 이름 유지: 퀘스트 = story, 장소 지시 = place) */
function journalActivity(kind) { return kind; }

/** 서버 AI 판단에 보내는 후보는 id · 설명만 (실행기 안 무게 등은 빼고) */
function plain(candidates) { return candidates.map(({ id, about }) => ({ id, about })); }
