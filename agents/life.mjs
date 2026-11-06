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
import { planTrip } from './transport.mjs';
import { contextMultiplier, repetitionMultiplier } from './routine.mjs';
import { failureCodeOf, LoopDetector } from './telemetry.mjs';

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

export class Life {
  constructor({ wander, card, api, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now(), available = () => true, farm = null, minigame = null, tracker = null, loops = null }) {
    Object.assign(this, { wander, card, api, log, rng, sleep, now, available, farm, minigame, tracker });
    this.loops = loops ?? new LoopDetector({ now }); // 같은 이유로 3번 연달아 실패한 활동은 30분 쉰다
    this.action = null;
    this.grid = wander.grid;
    this.habits = lifeHabits(card);
    this.state = 'free';   // free · toFish · fishing · toMarket · market · farming · minigame
    this.phase = 'off';    // 낚시 단계 (다른 화면에 보낼 것)
    this.fish = 0;         // 들고 있는 물고기 수
    this.sellAt = this.randInt(...this.habits.sellAt);
    this.stopped = false;
    this.lastCastAt = 0;
    this.plan = [];
    this.forcedNext = null;
    this.forcedPlace = null;
    this.forcedTogether = null;
    this.forcedQuest = null;
    this.recent = [];
    this.planUntil = 0;
    this.onEvent = () => {}; // (kind, info) → 감정표현 (social.mjs): caught · missed · sold · arrived
    this.onAction = () => {}; // (activity, action, result, ok) → 이벤트 기록 (world.mjs)
    wander.autopilot = false; // 걸음은 여기서 정한다
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  randInt(a, b) { return Math.floor(this.rand(a, b + 1)); }
  get busy() { return this.state !== 'free'; }

  async start() {
    const r = await this.api('GET', '/api/v1/fishing/catches').catch(() => null);
    const list = Array.isArray(r?.json) ? r.json : r?.json?.items ?? r?.json?.catches ?? [];
    this.fish = list.length;
    await this.farm?.refresh(true).catch(() => null);
    this.loop().catch((err) => this.log(`생활 오류: ${err.message}`));
  }

  stop() { this.stopped = true; }

  async loop() {
    while (!this.stopped) {
      // 걷는 중이거나 아직 쉬는 중이면 기다림
      if (!this.available() || this.wander.path || this.wander.rest > 0) { await this.sleep(500); continue; }
      await this.farm?.refresh().catch(() => null); // 5분에 한 번 텃밭 · 지갑
      await this.next();
    }
  }

  persona() {
    const { summary, speech, risk, saving, likes, wish } = this.card;
    return { summary, speech, risk, saving, likes, wish };
  }

  candidates() {
    const out = [];
    if (this.fish >= this.sellAt && this.grid.markets.length) out.push({ id: 'sell', about: `물고기 ${this.fish}마리를 노량진에서 팔기` });
    if (this.grid.fishSpots.length) out.push({ id: 'fishing', about: `한강에서 낚시하기 (현재 ${this.fish}마리)` });
    const farming = this.farm?.candidate();
    if (farming) out.push(farming);
    const game = this.minigame?.candidate();
    if (game) out.push(game);
    out.push({ id: 'explore', about: '명소나 집 주변을 산책하고 구경하기' });
    return out.filter((c) => c.id === 'explore' || !this.loops.blocked(c.id));
  }

  rulePick(candidates) {
    if (candidates.some((c) => c.id === 'sell')) return 'sell';
    return weightedPick(candidates, (candidate) => {
      const likeBonus = candidate.id === 'fishing' && this.card.likes?.includes('fishing') ? 1.35 : 1;
      const hour = new Date(this.now()).getHours();
      return activityWeight(this.card, candidate.id) * likeBonus
        * contextMultiplier(candidate.id, hour) * repetitionMultiplier(candidate.id, this.recent);
    }, this.rng)?.id ?? 'explore';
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
      const r = await this.mind('/api/v1/agent/decide', {
        candidates, rulePick, ruleWhy,
        state: { fish: this.fish, sellAt: this.sellAt, planSlot: slot + 1 },
        persona: this.persona(),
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
      const r = await this.mind('/api/v1/agent/decide', { candidates, rulePick: 'sell', ruleWhy: why,
        state: { fish: this.fish, sellAt: this.sellAt, mustSell: true }, persona: this.persona() }).catch(() => null);
      return { pick: 'sell', decisionId: r?.ok ? r.json?.id : null, why, by: 'rule' }; // 관리자 화면에 남기되 선택은 규칙
    }
    if (!this.plan.length || this.now() >= this.planUntil) await this.makePlan();
    while (this.plan.length) {
      const item = this.plan.shift();
      if (this.candidates().some((c) => c.id === item.pick)) { this.remember(item.pick); return item; }
      if (item.decisionId) await this.api('POST', `/api/v1/agent/decisions/${item.decisionId}/result`, { result: '조건이 바뀌어 건너뜀' }).catch(() => null);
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
    };
  }

  /** 재시작 뒤: 계획 · 최근 활동 · 쉬는 활동을 되살리고, 하다 만 행동은 취소로 닫는다. 돌려주는 값: 되살린 것 설명 */
  restore(saved) {
    if (!saved || typeof saved !== 'object') return null;
    const ids = new Set(['sell', 'fishing', 'farming', 'minigame', 'explore']);
    if (Array.isArray(saved.plan) && Number(saved.planUntil) > this.now()) {
      this.plan = saved.plan.filter((item) => ids.has(item?.pick)).map((item) => ({ pick: item.pick, decisionId: item.decisionId ?? null, why: '재시작 전 계획', by: item.by ?? 'rule' }));
      this.planUntil = Number(saved.planUntil);
    }
    if (Array.isArray(saved.recent)) this.recent = saved.recent.filter((x) => typeof x === 'string').slice(-5);
    if (Number.isFinite(saved.sellAt) && saved.sellAt > 0) this.sellAt = saved.sellAt;
    this.loops.import(saved.blocked);
    if (saved.action?.key) this.tracker?.abandon(saved.action, 'RESTARTED');
    return `계획 ${this.plan.length}개 · 최근 ${this.recent.length}개${saved.action ? ` · 하다 만 ${saved.action.activity} 취소` : ''}`;
  }

  remember(activity) { this.recent.push(activity); if (this.recent.length > 5) this.recent.shift(); }
  force(activity) { if (['fishing', 'explore', 'farming', 'minigame'].includes(activity)) this.forcedNext = activity; }
  forcePlace(placeId) {
    if (this.grid.spots.some((spot) => spot.id === placeId)) this.forcedPlace = placeId;
  }
  forceTogether(plan) {
    if (this.forcedTogether || this.busy || !plan?.spot || !this.grid.spots.some((spot) => spot.id === plan.spot)) return false;
    this.forcedTogether = plan;
    return true;
  }
  forceQuest(plan) {
    if (this.forcedQuest || !plan?.runId || !plan?.checkpoints?.length) return false;
    this.forcedQuest = plan;
    return true;
  }

  /** 행동 하나를 평가기에 남기며 끝까지 한다 (telemetry.mjs). 결과 { ok?, failure?, coins, summary } */
  async tracked(activity, source, run, { dedupeKey = null } = {}) {
    const action = this.tracker?.begin(activity, { source, dedupeKey }) ?? null;
    this.action = action;
    let result;
    try {
      if (action) this.tracker.start(action);
      result = await run(action);
    } catch (error) {
      result = { ok: false, failure: 'EXCEPTION', summary: `${activity} 오류: ${error.message}`.slice(0, 200) };
    } finally {
      this.action = null;
    }
    const ok = !(result?.ok === false || result?.failure);
    if (action) this.tracker.settle(action, result);
    this.onAction(activity, action, result, ok);
    if (this.loops.record(activity, ok, ok ? null : result?.failure ?? 'FAILED')) {
      this.log(`${activity}: 같은 이유(${result?.failure})로 연달아 실패 → 30분 동안 다른 일`);
    }
    return result;
  }

  /** 진행 한 걸음 (하트비트 진행 카운터 · 멈춤 감지) */
  step() { if (this.action) this.tracker?.progress(this.action); }

  /** 다음 할 일 하나를 고르고 끝까지 한다 */
  async next() {
    if (this.forcedQuest) {
      const plan = this.forcedQuest;
      this.forcedQuest = null;
      const result = await this.tracked('story', 'quest', () => this.goQuest(plan));
      await this.api('POST', '/api/v1/agent/journal', {
        kind: 'did', activity: 'story', coins: result.coins ?? null, count: result.count ?? 1, summary: result.summary,
      }).catch(() => null);
      return;
    }
    if (this.forcedTogether) {
      const plan = this.forcedTogether;
      this.forcedTogether = null;
      const result = await this.tracked('together', 'together', () => this.goTogether(plan));
      await this.api('POST', '/api/v1/agent/journal', {
        kind: 'did', activity: 'together', coins: result.coins ?? null, count: result.count ?? 1, summary: result.summary,
      }).catch(() => null);
      return;
    }
    if (this.forcedPlace) {
      const placeId = this.forcedPlace;
      this.forcedPlace = null;
      const result = await this.tracked('place', 'admin', () => this.goPlace(placeId));
      await this.api('POST', '/api/v1/agent/journal', {
        kind: 'did', activity: 'place', count: result.count, summary: result.summary,
      }).catch(() => null);
      return;
    }
    const choice = await this.choose();
    this.log(`할 일: ${choice.pick} (${choice.by}: ${choice.why})`);
    const source = ['ai', 'admin'].includes(choice.by) ? choice.by : 'rule';
    const result = await this.tracked(choice.pick, source, () => {
      if (choice.pick === 'sell') return this.sell();
      if (choice.pick === 'fishing') return this.goFish();
      if (choice.pick === 'farming') return this.goFarm();
      if (choice.pick === 'minigame') return this.goMinigame();
      return this.explore();
    });
    const summary = result?.summary ?? `${choice.pick} 끝`;
    await this.api('POST', '/api/v1/agent/journal', { kind: 'did', activity: choice.pick, coins: result?.coins ?? null, count: result?.count ?? 1, summary }).catch(() => null);
    if (choice.decisionId) await this.api('POST', `/api/v1/agent/decisions/${choice.decisionId}/result`, { result: summary }).catch(() => null);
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
    try {
      this.onEvent('meetup', { names: plan.names ?? [] });
      if (plan.gameId) {
        const result = await this.minigame.session({
          gameId: plan.gameId,
          travel: (target, why) => this.travelAndWait(target, why),
        });
        return { ...result, summary: `${(plan.names ?? []).join('·')}와 같이 ${result.summary}` };
      }
      const spot = this.grid.spots.find((item) => item.id === plan.spot);
      if (!spot) return { summary: `${plan.spot} 장소가 사라짐`, count: 0, ok: false, failure: 'INVALID_TARGET' };
      const arrived = await this.travelAndWait(spot, plan.spot, { look: { x: spot.lx, z: spot.lz } });
      if (!arrived) return { summary: `${plan.spot} 이동 실패`, count: 0, ok: false, failure: 'TRAVEL_FAILED' };
      await this.sleep(this.rand(15, 45) * 1000);
      return { summary: `${(plan.names ?? []).join('·')}와 ${plan.spot} 구경`, count: 1 };
    } finally {
      this.state = 'free';
      this.wander.rest = this.rand(3, 10);
    }
  }

  async goQuest(plan) {
    this.state = 'story';
    let reached = 0, failure = null;
    try {
      for (const checkpoint of plan.checkpoints) {
        const target = checkpoint.position;
        if (!target) { failure = 'INVALID_TARGET'; break; }
        if (!(await this.travelAndWait(target, `quest:${checkpoint.code}`))) { failure = 'TRAVEL_FAILED'; break; }
        const result = await this.api('POST', `/api/v1/quest-runs/${plan.runId}/checkpoints/${encodeURIComponent(checkpoint.code)}`,
          { x: this.wander.x, z: this.wander.z }, { idem: true });
        if (!result?.ok) { failure = failureCodeOf(result); break; }
        reached++;
        this.step();
      }
      const detail = await this.api('GET', `/api/v1/me/quest-runs/${plan.runId}`).catch(() => null);
      let coins = 0;
      if (detail?.json?.status === 'READY_TO_CLAIM') {
        const claimed = await this.api('POST', `/api/v1/quest-runs/${plan.runId}/claim`, undefined, { idem: true });
        if (claimed?.ok) coins = Number(claimed.json?.grantedCoins) || 0;
      }
      const out = { summary: `${plan.title ?? plan.questCode} ${reached}/${plan.checkpoints.length}곳 진행${coins ? ` · ${coins}냥` : ''}`, count: reached, coins };
      return failure ? { ...out, ok: false, failure } : out;
    } finally {
      this.state = 'free';
      this.wander.rest = this.rand(3, 10);
    }
  }

  async explore() {
    if (!this.wander.startWalk()) { this.wander.rest = this.rand(3, 8); return { summary: '갈 수 있는 산책 목적지가 없어 잠시 쉼', count: 0, ok: false, failure: 'NOT_AVAILABLE' }; }
    const why = this.wander.destination;
    while (!this.stopped && this.wander.path) await this.sleep(500);
    if (this.grid.spots.some((s) => s.id === why)) this.onEvent('arrived', { id: why });
    return { summary: `${why ?? '주변'} 구경`, count: 1 };
  }

  // ---------- 농사 (farm.mjs) ----------
  async goFarm() {
    this.state = 'farming';
    try { return await this.farm.session({ travel: (target, why) => this.travelAndWait(target, why) }); }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 12); }
  }

  // ---------- 미니게임 (minigame.mjs) ----------
  async goMinigame() {
    this.state = 'minigame';
    try { return await this.minigame.session({ travel: (target, why) => this.travelAndWait(target, why) }); }
    finally { this.state = 'free'; this.wander.rest = this.rand(3, 12); }
  }

  // ---------- 낚시 ----------
  pickFishSpot() {
    const { x, z } = this.wander;
    const near = [...this.grid.fishSpots].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 5);
    return near[Math.floor(this.rng() * near.length)];
  }

  async walkAndWait(target, why, opts = {}) {
    if (!this.wander.walkTo(target, { why, ...opts })) return false;
    const deadline = this.now() + 30 * 60_000;
    while (!this.stopped && this.wander.arrived !== why && this.now() < deadline) {
      await this.sleep(300);
      // 길이 사라지면(목적지 없어짐 · 막힘) 30분을 기다리지 않고 실패로 끝낸다
      if (!this.wander.path && this.wander.arrived !== why && this.wander.destination !== why) break;
    }
    return this.wander.arrived === why;
  }

  /** 걷기 · 연습차 · 지하철 중 골라서 간다 (transport.mjs). 지하철은 역까지 걷고 → 잠깐 기다리고 → 내릴 역으로 옮겨 가 → 마저 걷는다 */
  async travelAndWait(target, why, opts = {}) {
    const w = this.wander;
    const plan = planTrip(this.grid.stations, w, target, { rng: this.rng, habits: w.habits });
    if (plan.mode === 'subway') {
      const got = await this.walkAndWait(plan.from.exit, `station:${plan.from.id}`);
      if (got && !this.stopped) {
        this.log(`지하철 ${plan.from.name} → ${plan.to.name}`);
        await this.sleep(this.rand(4000, 9000)); // 승강장에서 열차 기다림
        w.teleport(plan.to.exit, 'subway');
        this.onEvent('subway', { from: plan.from.id, to: plan.to.id });
        await this.sleep(this.rand(1500, 2500));
      }
      return this.walkAndWait(target, why, { ...opts, drive: false });
    }
    if (plan.mode === 'car') this.log(`연습차 타고 → ${why}`);
    return this.walkAndWait(target, why, { ...opts, drive: plan.mode === 'car' });
  }

  async goFish() {
    const spot = this.pickFishSpot();
    this.state = 'toFish';
    const ok = await this.travelAndWait(spot, 'fishing');
    if (!ok) { this.state = 'free'; this.wander.rest = this.rand(3, 8); return { summary: '낚시터 이동 실패', count: 0, ok: false, failure: 'TRAVEL_FAILED' }; }
    this.state = 'fishing';
    try { return await this.fishSession(spot); } finally {
      this.phase = 'off'; this.wander.anim = null; this.state = 'free';
      this.wander.rest = this.rand(3, 12);
    }
  }

  async fishSession(spot) {
    const w = this.wander;
    w.yaw = Math.atan2(spot.dx, spot.dz); // 물 쪽을 봄
    w.anim = 'fish';
    this.phase = 'ready';
    await this.sleep(this.rand(1500, 4000));
    const casts = this.randInt(...this.habits.castsPerSession);
    let caught = 0, earned = 0, failure = null;
    for (let k = 0; k < casts && !this.stopped; k++) {
      this.step();
      const gap = this.lastCastAt + MIN_CAST_GAP_MS - this.now();
      if (gap > 0) await this.sleep(gap);
      this.phase = 'charge'; await this.sleep(this.rand(700, 1600));
      this.phase = 'fly'; await this.sleep(this.rand(700, 1000));
      const d = this.rand(7, 18); // 찌가 떨어진 자리 (브라우저: (2.2 + 힘 × 4) × 3)
      const bob = { x: +(w.x + spot.dx * d).toFixed(2), z: +(w.z + spot.dz * d).toFixed(2) };
      this.phase = 'wait';
      const castAt = this.now();
      this.lastCastAt = castAt;
      const c = await this.api('POST', '/api/v1/fishing/casts', { x: bob.x, z: bob.z, water: spot.water }, { idem: true });
      if (!c.ok) {
        this.log(`낚시: 던지기 실패 ${c.status} ${c.json?.code ?? ''}`);
        if (c.status === 429) { this.phase = 'ready'; if (this.action) this.tracker?.retry(this.action); await this.sleep(3500); continue; }
        failure = failureCodeOf(c);
        break;
      }
      const biteAt = castAt + (Number(c.json?.biteInMs) || 5000);
      await this.sleep(Math.max(0, biteAt - this.now()));
      if (this.rng() < this.habits.missChance) { // 입질 놓침 → 찌 거둬들이기
        this.phase = 'bite'; await this.sleep(this.rand(600, 1200));
        this.phase = 'retrieve'; this.onEvent('missed'); await this.sleep(this.rand(1200, 2000));
        this.phase = 'ready'; await this.sleep(this.rand(1500, 4000));
        continue;
      }
      this.phase = 'bite'; await this.sleep(this.rand(400, 900));
      this.phase = 'reel';
      await this.sleep(Math.max(0, biteAt + MIN_REEL_MS + this.rand(400, 2500) - this.now()));
      this.phase = 'claim';
      const r = await this.api('POST', `/api/v1/fishing/casts/${c.json.castId}/claim`, undefined, { idem: true });
      if (r.ok) {
        this.fish++; caught++; earned += Number(r.json?.salePrice) || 0;
        this.log(`낚시: ${r.json?.name ?? '물고기'} ${r.json?.lengthCm ?? '?'}cm (${r.json?.salePrice ?? '?'}냥짜리)`);
        this.phase = 'caught'; this.onEvent('caught', { price: Number(r.json?.salePrice) || 0 });
        await this.sleep(this.rand(3000, 4500));
      } else {
        this.log(`낚시: 끌어올리기 실패 ${r.status} ${r.json?.code ?? ''}`);
        this.phase = 'retrieve'; await this.sleep(1500);
      }
      this.phase = 'ready'; await this.sleep(this.rand(1500, 5000));
    }
    this.log(`낚시 끝: ${caught}마리 (팔면 약 ${earned}냥) · 들고 있는 물고기 ${this.fish}마리`);
    const out = { summary: `낚시로 ${caught}마리 잡음`, count: caught };
    return failure && !caught ? { ...out, ok: false, failure } : out;
  }

  // ---------- 팔기 ----------
  async sell() {
    const m = this.grid.markets[0];
    this.state = 'toMarket';
    const ok = await this.travelAndWait(m, m.id, { look: { x: m.lx, z: m.lz } });
    if (!ok) { this.state = 'free'; this.wander.rest = this.rand(3, 8); return { summary: '시장 이동 실패', count: 0, ok: false, failure: 'TRAVEL_FAILED' }; }
    this.state = 'market';
    const w = this.wander;
    try {
      w.place = m.place;                       // 가게 안으로 (다른 화면에서는 사라짐)
      await this.sleep(this.rand(5000, 15000)); // 둘러보기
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
}
