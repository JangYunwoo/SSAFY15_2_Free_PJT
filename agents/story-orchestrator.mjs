// ============================================================
//  메인스토리 실행기 StoryOrchestrator (로드맵 7단계, docs/designs/agent-story.md)
//
//  5분마다 GET /api/v1/me/main-story/agent-plan 을 읽는다. 서버가 원장 증거로 판정한 "아직 안 한 가장 앞 목표"를
//  스케줄러(4단계) 줄에 넣고, 목표 종류마다 실제 게임 행동을 한다. 완료 신고는 하지 않는다 —
//  행동 결과가 원장에 남으면 다음 조회에서 다음 목표가 나온다.
//
//  act → objective → task → current action 구조를 유지하고, 실행 상태는 서버(PUT /agent/story/execution)에 둬서
//  재시작 뒤 이어서 한다 (계획을 읽을 때 서버의 실패 횟수 · 다시 할 시각을 되살림). 실패는 원인별로 다시 할 시각을 정하고, 같은 목표 3번 실패면 대안 목표, 5번이면 건너뛰고 6시간 뒤 다시.
//  실행기가 못 하는 단계(차 그리기 · 레이싱 · 배틀로얄 …)는 서버가 passedObjectives 로 빼 주므로 다음 단계를 바로 한다.
//  NPC 대화는 대화 → 행동 → 결과 보고를 한 묶음(correlationId)으로 남기고, LLM 추론 원문은 남기지 않는다.
// ============================================================
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { failureCodeOf } from './telemetry.mjs';
import { PRIORITY } from './scheduler.mjs';

export const STORY_CHECK_MS = 5 * 60_000;
const STAGNANT_MS = 24 * 60 * 60_000;
export const PASS_RETRY_MS = 6 * 60 * 60_000; // 막혀서 건너뛴 단계를 다시 해 볼 때까지
const LICENSE_YARD = { x0: 27, x1: 55.5, z0: -129.5, z1: -89 };
const LICENSE_DRIVE_MS = 25_000; // 서버: 시작 뒤 15초 ~ 10분 사이에 합격 신고 → 코스 한 바퀴가 이보다 짧으면 차에 앉아 기다림
// 사람과 같은 장내기능시험 코스 (tools/bake-license-course.mjs): 출발선 → 일시정지 · 신호 → 종료선 (2026-11-13: 예전엔 모서리만 찍고 내렸다 탔다)
export const LICENSE_COURSE = JSON.parse(readFileSync(new URL('./data/license-course.json', import.meta.url), 'utf8')).points;

/** 실패 원인 → 다시 할 때까지 기다릴 시간 (분). null 이면 바로 다른 준비 행동 */
export const RETRY_MINUTES = Object.freeze({
  NPC_BUSY: 10, NPC_AI_UNAVAILABLE: 30, INSUFFICIENT_COIN: 60, MISSING_ITEM: 45, CONTENT_LOCKED: 120, TRAVEL_FAILED: 5,
  GAME_FAILED: 15, RATE_LIMITED: 2, EVIDENCE_NOT_CREATED: 5, UNSUPPORTED_OBJECTIVE: 360, NOT_DUE: 360, SERVER_ERROR: 5, NETWORK: 5,
});

/** API 실패 → 스토리 실패 분류 (로드맵 7-7) */
export function storyFailure(res, { npc = false } = {}) {
  if (!res) return 'NETWORK';
  const code = String(res.json?.code ?? '');
  if (res.status === 429) return 'RATE_LIMITED';
  if (npc && (res.status === 503 || code === 'NPC_UNAVAILABLE')) return 'NPC_AI_UNAVAILABLE';
  if (npc && (res.status === 409 || /BUSY|HELD|NO_PROMISE/.test(code))) return 'NPC_BUSY';
  const generic = failureCodeOf(res);
  return generic === 'NOT_AVAILABLE' ? 'CONTENT_LOCKED' : generic;
}

/** 첫인사 한 문장 (성격 말투). 실제 대화는 서버 NPC 가 이어 간다 */
export function openingLine(card, objective) {
  const polite = /존댓말/.test(card.speech ?? '');
  if (objective?.code === 'CONSULT_REALTOR') return polite ? '안녕하세요, 집 알아보려고 왔어요.' : '안녕하세요 집 좀 알아보려고요';
  if (objective?.kind === 'NPC_REQUEST') return polite ? '혹시 도와드릴 일 있을까요?' : '혹시 부탁할 거 있어요?';
  return polite ? '안녕하세요! 처음 뵙네요 ㅎㅎ' : '안녕하세요 처음 봬요';
}

export class StoryOrchestrator {
  constructor({ api, life, goals = null, questing = null, card, log = () => {}, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
    rng = Math.random, uuid = randomUUID, stopped = () => false }) {
    Object.assign(this, { api, life, goals, questing, card, log, now, sleep, rng, uuid, stopped });
    this.plan = null;
    this.failures = new Map();  // objective code → 연속 실패 수
    this.status = () => {};     // 머리 위 상태 (runner 가 섬에 { t:status } 로 보냄): 면허 연습 · 시험 · 불합격 · 재도전 · 합격
    this.licenseTries = 0;
    this.licenseStatusVersion = 0;
    this.retryAt = new Map();   // objective code → 다시 할 시각
    this.lastEvidenceAt = now();
    this.completedSeen = 0;
  }

  async start() {
    while (!this.stopped()) {
      await this.tick().catch((e) => this.log(`스토리 확인 실패: ${e.message}`));
      await this.sleep(STORY_CHECK_MS);
    }
  }

  /** 계획을 읽고, 할 목표를 스케줄러 줄에 넣는다. 진행 중이면 다시 계획하지 않는다 */
  async tick() {
    if (this.life.agenda.has('story_obj') || this.life.task?.kind === 'story_obj') return null;
    const r = await this.api('GET', '/api/v1/me/main-story/agent-plan').catch(() => null);
    if (!r?.ok) return null;
    const plan = r.json;
    this.plan = plan;
    this.restore(plan);
    const done = plan.completedObjectives?.length ?? 0;
    if (done > this.completedSeen) { this.completedSeen = done; this.lastEvidenceAt = this.now(); }
    if (plan.execution?.paused) { this.log('스토리: 관리자가 일시 정지함'); return null; }
    const objective = this.choose(plan);
    if (!objective) return null;
    // 스토리 성향이 낮아도 24시간 넘게 증거가 안 늘면 우선순위를 올린다
    const stagnant = this.now() - this.lastEvidenceAt > STAGNANT_MS;
    const want = Math.max(0.25, (Number(this.card.stats?.story) || 50) / 100);
    if (!stagnant && this.rng() > want) return null;
    const queued = this.life.agenda.submit({ kind: 'story_obj', priority: stagnant ? PRIORITY.PROMISE : PRIORITY.GOAL,
      args: { objective, act: plan.act }, source: 'story', interruptible: false, maxAttempts: 1, timeoutMs: 45 * 60_000,
      key: `story:${objective.code}:${Math.floor(this.now() / STORY_CHECK_MS)}`, why: `${plan.act} ${objective.title}` });
    return queued ? objective.code : null;
  }

  /**
   * 재시작 뒤 이어 하기: 서버에 저장된 실패 횟수 · 다시 할 시각(plan.execution)을 메모리로 되살린다.
   * WAITING · BLOCKED 일 때만, 메모리 값이 더 크면 그대로 둔다. 계획에서 사라진(지나간) 목표의 기록은 지운다.
   */
  restore(plan) {
    const now = this.now();
    const exec = plan?.execution;
    const codes = new Set([plan?.objective, ...(plan?.alternatives ?? [])].filter(Boolean).map((o) => o.code));
    if (exec?.objectiveCode) codes.add(exec.objectiveCode);
    for (const code of new Set([...this.failures.keys(), ...this.retryAt.keys()])) {
      if (codes.has(code) || (this.retryAt.get(code) ?? 0) > now) continue;
      this.failures.delete(code);
      this.retryAt.delete(code);
    }
    if (!exec?.objectiveCode || !['WAITING', 'BLOCKED'].includes(exec.status)) return;
    const code = String(exec.objectiveCode);
    const attempts = Number.isInteger(exec.attempts) && exec.attempts >= 0 ? exec.attempts : 0;
    if (attempts > (this.failures.get(code) ?? 0)) this.failures.set(code, attempts);
    const retry = typeof exec.nextRetryAt === 'string' || typeof exec.nextRetryAt === 'number' ? new Date(exec.nextRetryAt).getTime() : NaN;
    if (Number.isFinite(retry) && retry > now && retry > (this.retryAt.get(code) ?? 0)) this.retryAt.set(code, retry);
  }

  /** 다시 할 시각이 안 된 목표는 건너뛰고, 3번 연속 실패한 목표는 대안이 있으면 대안, 5번 실패(막힘)는 6시간 동안 패스 */
  choose(plan) {
    const now = this.now();
    const list = [plan.objective, ...(plan.alternatives ?? [])].filter(Boolean);
    const ready = list.filter((o) => (this.retryAt.get(o.code) ?? 0) <= now && !(o.retryAfterSeconds > 0));
    const fresh = ready.find((o) => (this.failures.get(o.code) ?? 0) < 3);
    return fresh ?? ready.find((o) => (this.failures.get(o.code) ?? 0) < 5) ?? ready[0] ?? null;
  }

  // ---------- 실행 ----------

  /** 스케줄러가 부른다 (life.perform → story_obj) */
  async perform(task) {
    const { objective, act } = task.args;
    const correlationId = this.uuid();
    const events = [];
    const note = (eventType, result, extra = {}) => events.push({ correlationId, act, objectiveCode: objective.code, eventType, result,
      npcCode: extra.npc ?? objective.npcCode ?? null, detail: extra.detail ?? {} });
    await this.saveExecution(act, objective, 'RUNNING');
    let result;
    try {
      result = await this.run(objective, note);
    } catch (error) {
      result = { ok: false, failure: 'EXCEPTION', summary: `${objective.title}: ${error.message}`.slice(0, 200) };
    }
    note('result', result.ok === false ? 'failed' : 'ok', { detail: { failure: result.failure ?? null } });
    await this.api('POST', '/api/v1/agent/story/events', { events }).catch(() => null);
    await this.afterRun(act, objective, result);
    return result;
  }

  async run(objective, note) {
    switch (objective.kind) {
      case 'VISIT_PLACE': return this.visit(objective, note);
      case 'NPC_CHAT': return this.npcChat(objective, objective.npcCode, note);
      case 'NPC_REQUEST': return this.npcRequest(objective, note);
      case 'MINIGAME': return this.minigame(objective, note);
      case 'EARN_INCOME': return this.earn(objective, note);
      case 'DRIVING_LICENSE': return this.license(objective, note);
      case 'BUY_HOME': return this.bigDecision(objective.code === 'BUY_FIRST_HOME' ? ['mortgage_home', 'buy_home'] : ['buy_home'], note);
      case 'REPAY_LOAN': return this.bigDecision(['repay_loan'], note);
      case 'DECORATE_HOME': return this.bigDecision(['decorate_home'], note);
      case 'BUSINESS': return this.business(objective, note);
      case 'BATTLE_ROYALE': return this.life.battle ? this.life.battle.session(this.life) : { ok: false, failure: 'UNSUPPORTED_OBJECTIVE', summary: '배틀 상주 실행기 없음' }; // 실제 정상 경기 (사람이 와야 열림)
      case 'ACTIVE_DAYS': return { ok: false, failure: 'NOT_DUE', summary: '활동일은 매일 섬에서 지내면 쌓인다' };
      default: return { ok: false, failure: 'UNSUPPORTED_OBJECTIVE', summary: `${objective.kind} 은 아직 실행기가 못 함` };
    }
  }

  async travel(target, why) {
    if (!target) return false;
    return this.life.travelAndWait({ x: target.x, z: target.z }, why);
  }

  async visit(objective, note) {
    if (!(await this.travel(objective.target, `story:${objective.code}`))) { note('travel', 'failed'); return { ok: false, failure: 'TRAVEL_FAILED', summary: `${objective.place} 이동 실패` }; }
    note('travel', 'ok', { detail: { place: objective.place } });
    const r = await this.api('POST', '/api/v1/me/place-discoveries/visit', { placeCode: objective.place }).catch(() => null);
    note('discover', r?.ok ? 'ok' : 'failed', { detail: { status: r?.status ?? null } });
    if (!r?.ok) return { ok: false, failure: r?.status === 404 ? 'UNSUPPORTED_OBJECTIVE' : storyFailure(r), summary: `${objective.place} 발견 실패` };
    return { summary: `${objective.title}: ${objective.place} 방문`, count: 1 };
  }

  /** 주민 찾기 → 대화 가능 확인 → 자리 잡기 → 한 문장 → 허용된 버튼만 */
  async npcChat(objective, npcCode, note, { message = null } = {}) {
    const code = npcCode ?? (await this.pickResident());
    if (!code) return { ok: false, failure: 'NPC_BUSY', summary: '대화할 주민을 찾지 못함' };
    const where = objective.npcCode ? objective.target : await this.residentSpot(code);
    if (where && !(await this.travel(where, `npc:${code}`))) { note('travel', 'failed', { npc: code }); return { ok: false, failure: 'TRAVEL_FAILED', summary: `${code}에게 가지 못함` }; }
    const mode = await this.api('GET', `/api/v1/npcs/${code}/mode`).catch(() => null);
    note('npc.mode', mode?.ok ? String(mode.json?.mode ?? 'ok').slice(0, 20) : 'failed', { npc: code });
    const hold = await this.api('POST', `/api/v1/npcs/${code}/hold`).catch(() => null);
    if (hold?.ok && hold.json?.held === false) { note('npc.hold', 'busy', { npc: code }); return { ok: false, failure: 'NPC_BUSY', summary: `${code} 지금 바쁨` }; }
    const chat = await this.api('POST', `/api/v1/npcs/${code}/chat`, { message: message ?? openingLine(this.card, objective), history: [] }).catch(() => null);
    if (!chat?.ok) {
      const failure = storyFailure(chat, { npc: true });
      note('npc.chat', failure.toLowerCase().slice(0, 20), { npc: code });
      return { ok: false, failure, summary: `${code} 대화 실패 (${chat?.status ?? 'network'})` };
    }
    note('npc.chat', 'ok', { npc: code, detail: { intent: chat.json?.intent ?? null, mode: chat.json?.mode ?? null, buttons: (chat.json?.buttons ?? []).map((b) => b?.action ?? b).slice(0, 6) } });
    return { summary: `${code}와 대화`, count: 1, npc: code, chat: chat.json };
  }

  /** 주민 부탁: 받기 → 종류대로 하기 (전하기 · 가기 · 가져다주기 · 같이 놀기) → 다시 찾아가 결과 받기 */
  async npcRequest(objective, note) {
    let open = objective.openRequest;
    if (!open) {
      const code = await this.pickResident();
      if (!code) return { ok: false, failure: 'NPC_BUSY', summary: '부탁할 주민이 없음' };
      const talk = await this.npcChat(objective, code, note);
      if (talk.ok === false) return talk;
      const asked = await this.api('POST', `/api/v1/npcs/${code}/request`).catch(() => null);
      note('npc.request', asked?.ok ? String(asked.json?.state ?? 'ok').slice(0, 20) : 'failed', { npc: code });
      if (!asked?.ok) return { ok: false, failure: storyFailure(asked, { npc: true }), summary: '부탁 받기 실패' };
      if (asked.json?.state === 'none') return { ok: false, failure: 'NPC_BUSY', summary: `${code}: 오늘은 부탁 없음` };
      if (asked.json?.state === 'done') return { summary: `${code} 부탁 끝`, count: 1 };
      return { ok: false, failure: 'EVIDENCE_NOT_CREATED', summary: `${code} 부탁 받음 — 다음에 하기` };
    }
    const giver = open.npcCode;
    if (open.state === 'open') {
      const did = await this.fulfil(open, objective, note);
      if (did.ok === false) return did;
    }
    const back = await this.npcChat({ ...objective, npcCode: giver, target: null }, giver, note, { message: /존댓말/.test(this.card.speech ?? '') ? '말씀하신 거 다 했어요!' : '부탁한 거 다 했어요' });
    if (back.ok === false) return back;
    const turnIn = await this.api('POST', `/api/v1/npcs/${giver}/request`).catch(() => null);
    note('npc.request', turnIn?.ok ? String(turnIn.json?.state ?? 'ok').slice(0, 20) : 'failed', { npc: giver });
    if (turnIn?.json?.state === 'done') return { summary: `${giver} 부탁 끝 (+${turnIn.json?.bells ?? 0})`, count: 1, coins: Number(turnIn.json?.bells) || 0 };
    return { ok: false, failure: 'EVIDENCE_NOT_CREATED', summary: `${giver} 부탁 아직 (${turnIn?.json?.state ?? '?'})` };
  }

  async fulfil(open, objective, note) {
    if (open.kind === 'tell') {
      const told = await this.npcChat({ ...objective, npcCode: open.goal, target: null }, open.goal, note,
        { message: /존댓말/.test(this.card.speech ?? '') ? `${open.npcCode}가 안부 전해 달래요` : `${open.npcCode}가 안부 전해 달래` });
      return told;
    }
    if (open.kind === 'go') {
      if (!(await this.travel(open.target, `request:${open.goal}`))) return { ok: false, failure: 'TRAVEL_FAILED', summary: `${open.goal} 이동 실패` };
      await this.api('POST', '/api/v1/me/place-discoveries/visit', { placeCode: open.goal }).catch(() => null);
      note('request.go', 'ok', { detail: { place: open.goal } });
      return { ok: true };
    }
    if (open.kind === 'play') {
      const played = await this.life.minigame?.session({ gameId: open.goal, travel: (t, why) => this.life.travelAndWait(t, why) });
      note('request.play', played?.ok === false ? 'failed' : 'ok', { detail: { game: open.goal } });
      return played?.ok === false ? { ok: false, failure: 'GAME_FAILED', summary: `${open.goal} 같이 놀기 실패` } : { ok: true };
    }
    // deliver: 농사로 얻는 작물 · 물건이 있어야 한다 → 없으면 준비(농사)부터
    return { ok: false, failure: 'MISSING_ITEM', summary: `${open.goal} 가 필요함` };
  }

  async minigame(objective, note) {
    const r = await this.life.minigame?.session({ gameId: objective.game ?? null, target: objective.target ?? null,
      travel: (t, why) => this.life.travelAndWait(t, why) });
    note('game', r?.ok === false ? 'failed' : 'ok', { detail: { game: objective.game ?? null } });
    if (!r) return { ok: false, failure: 'UNSUPPORTED_OBJECTIVE', summary: '미니게임 없음' };
    return r.ok === false ? { ...r, failure: r.failure === 'NOT_AVAILABLE' ? 'UNSUPPORTED_OBJECTIVE' : 'GAME_FAILED' } : r;
  }

  /** 수입 원장: 의뢰 급여(퀘스트) · 미니게임 · 물고기 판매 중 아직 없는 것부터 */
  async earn(objective, note) {
    if (objective.code === 'TRY_DELIVERY') {
      const q = await this.questing?.check().catch(() => null);
      note('quest', q ? 'ok' : 'none');
      return q ? { summary: '의뢰 받음', count: 1 } : { ok: false, failure: 'EVIDENCE_NOT_CREATED', summary: '받을 의뢰가 없음' };
    }
    const r = await this.minigame({ ...objective, game: null }, note);
    if (r.ok !== false) return r;
    return this.life.fish > 0 ? this.life.sell() : this.life.goFish();
  }

  /** 운전면허: 시험장 마당에서 연습차를 타고 시작 → 사람과 같은 코스를 한 바퀴 (15초 넘게) → 차에 앉은 채 합격 신고 */
  async license(objective, note) {
    const yard = { x: (LICENSE_YARD.x0 + LICENSE_YARD.x1) / 2, z: (LICENSE_YARD.z0 + LICENSE_YARD.z1) / 2 };
    if (!(await this.travel(yard, 'story:license'))) return { ok: false, failure: 'TRAVEL_FAILED', summary: '면허시험장 이동 실패' };
    const w = this.life.wander;
    w.driving = true; // 섬에 연습차 탐을 알린다 (runner 가 rental on 을 보냄)
    let passed = false;
    const statusVersion = ++this.licenseStatusVersion;
    // 작업지시 4번: 면허 진행이 월드에서 보인다 — 처음은 연습(교육) → 시험, 떨어진 뒤 다시 오면 재도전
    this.status(this.licenseTries > 0 ? 'license_retry' : 'license_training');
    this.licenseTries++;
    try {
      await this.sleep(2500);
      const start = await this.api('POST', '/api/v1/me/main-story/license/test').catch(() => null);
      note('license.start', start?.ok ? 'ok' : 'failed');
      if (!start?.ok || !start.json?.attemptId) return { ok: false, failure: storyFailure(start), summary: '면허 시험 시작 실패' };
      this.status('license_testing');
      const until = this.now() + LICENSE_DRIVE_MS;
      // 마당 가운데에서 출발선으로 → 코스 한 바퀴 (내리지 않고 · 일시정지 · 신호에서 섬) → 차에 앉은 채 합격 신고
      w.driveCourse(LICENSE_COURSE, 'license:course');
      const drove = await this.life.gridWalkAndWait('license:course');
      note('license.course', drove ? 'ok' : 'failed');
      if (!drove) return { ok: false, failure: 'TRAVEL_FAILED', summary: '면허 코스를 다 돌지 못함' };
      while (this.now() < until) await this.sleep(1000);
      w.driving = true; // 코스 끝에서도 운전석 그대로 (서버 채점: 직접 운전 중)
      await this.sleep(1500);
      for (let attempt = 0; attempt < 3; attempt++) {
        const pass = await this.api('POST', '/api/v1/me/main-story/license', { attemptId: start.json.attemptId }).catch(() => null);
        if (pass?.ok) { note('license.pass', 'ok'); passed = true; return { summary: '운전면허 합격', count: 1 }; }
        if (pass?.json?.details?.retry === 'island_position') { await this.sleep(5000); continue; }
        note('license.pass', 'failed', { detail: { status: pass?.status ?? null } });
        return { ok: false, failure: 'GAME_FAILED', summary: `면허 시험 불합격 (${pass?.json?.message ?? pass?.status})` };
      }
      return { ok: false, failure: 'EVIDENCE_NOT_CREATED', summary: '면허 채점 대기' };
    } finally {
      w.driving = false;
      // 합격·불합격 모두 60초 뒤 지움. 이전 시험 타이머가 재도전 상태를 지우지 않게 한다.
      this.status(passed ? 'license_done' : 'license_failed');
      setTimeout(() => { if (this.licenseStatusVersion === statusVersion) this.status(''); }, 60_000).unref?.();
    }
  }

  /** 집 사기 · 대출 · 상환 · 꾸미기: 큰 결정 루프(goals.mjs)의 행동을 그대로 쓴다 (지갑 잠금 · 기록 포함) */
  async bigDecision(ids, note) {
    if (!this.goals) return { ok: false, failure: 'UNSUPPORTED_OBJECTIVE', summary: '큰 결정 루프 없음' };
    const state = await this.goals.read();
    const action = this.goals.storyActions(state).find((a) => ids.includes(a.id));
    if (!action) {
      const failure = ids.includes('repay_loan') ? 'MISSING_ITEM' : 'INSUFFICIENT_COIN';
      note('decision', 'unavailable', { detail: { want: ids.join(',') } });
      return { ok: false, failure, summary: `${ids.join('/')} 할 수 없음 (${failure === 'MISSING_ITEM' ? '갚을 대출 없음' : '돈 부족'})` };
    }
    if (this.goals.locks && !this.goals.locks.acquire('wallet', 'story')) return { ok: false, failure: 'RATE_LIMITED', summary: '지갑 사용 중' };
    try {
      const r = await this.goals.runAction(action, null);
      note('decision', r?.result?.ok ? 'ok' : 'failed', { detail: { action: action.id } });
      return r?.result?.ok ? { summary: `${action.about} 성공`, count: 1 } : { ok: false, failure: storyFailure(r?.result), summary: `${action.about} 실패` };
    } finally {
      this.goals.locks?.release('wallet', 'story');
    }
  }

  /** 사업: 등록 (업종 · 자리 고르기) → 주마다 정산 */
  async business(objective, note) {
    const view = await this.api('GET', '/api/v1/me/business').catch(() => null);
    if (!view?.ok) return { ok: false, failure: storyFailure(view), summary: '사업 정보 읽기 실패' };
    const v = view.json ?? {};
    if (!v.business) {
      if (v.enabled === false) return { ok: false, failure: 'CONTENT_LOCKED', summary: '사업 등록이 꺼져 있음' };
      const coins = Number(v.coinBalance) || 0;
      const sector = (v.sectors ?? []).filter((s) => Number(s.registrationFee) <= coins * 0.5).sort((a, b) => Number(a.registrationFee) - Number(b.registrationFee))[0];
      const site = (v.sites ?? [])[0];
      if (!sector) return { ok: false, failure: 'INSUFFICIENT_COIN', summary: '사업 등록비 부족' };
      const r = await this.api('POST', '/api/v1/me/business/register', { sector: sector.code, siteId: site?.id ?? site?.siteId ?? null }, { idem: true }).catch(() => null);
      note('business.register', r?.ok ? 'ok' : 'failed', { detail: { sector: sector.code } });
      return r?.ok ? { summary: `${sector.label} 사업 등록`, count: 1 } : { ok: false, failure: storyFailure(r), summary: '사업 등록 실패' };
    }
    const r = await this.api('POST', '/api/v1/me/business/settle', undefined, { idem: true }).catch(() => null);
    note('business.settle', r?.ok ? 'ok' : 'failed');
    if (r?.ok) return { summary: '주간 정산', count: 1, coins: Number(r.json?.coinDelta) || 0 };
    return { ok: false, failure: r?.status === 409 || r?.status === 400 ? 'NOT_DUE' : storyFailure(r), summary: '정산할 때가 아님' };
  }

  // ---------- 주민 위치 ----------

  async pickResident() {
    const r = await this.api('GET', '/api/v1/npcs/notebook').catch(() => null);
    const residents = (r?.json?.residents ?? []).filter((x) => x?.code && x.state !== 'sleep');
    if (!residents.length) return null;
    // 아직 안 만난 주민부터, 같은 주민만 반복하지 않게
    const unmet = residents.filter((x) => !x.bond?.met);
    const pool = unmet.length ? unmet : residents;
    return pool[Math.floor(this.rng() * pool.length)].code;
  }

  async residentSpot(code) {
    const r = await this.api('GET', '/api/v1/npcs/notebook').catch(() => null);
    const at = (r?.json?.residents ?? []).find((x) => x.code === code)?.at;
    const spot = this.life.grid.spots.find((s) => s.id === at);
    return spot ? { x: spot.x, z: spot.z } : null;
  }

  // ---------- 실행 상태 · 실패 처리 ----------

  async saveExecution(act, objective, status, extra = {}) {
    await this.api('PUT', '/api/v1/agent/story/execution', {
      act, objectiveCode: objective.code, taskKind: objective.kind, status, attempts: this.failures.get(objective.code) ?? 0, ...extra,
    }).catch(() => null);
  }

  async afterRun(act, objective, result) {
    if (result.ok !== false && !result.failure) {
      this.failures.delete(objective.code);
      this.retryAt.delete(objective.code);
      await this.saveExecution(act, objective, 'PLANNED');
      return;
    }
    const n = (this.failures.get(objective.code) ?? 0) + 1;
    this.failures.set(objective.code, n);
    const minutes = RETRY_MINUTES[result.failure] ?? 15;
    const status = n >= 5 || result.failure === 'UNSUPPORTED_OBJECTIVE' ? 'BLOCKED' : 'WAITING';
    // 막힌 단계는 건너뛰고(패스) 뒤 단계를 계속한다. 6시간 뒤에 한 번 더 해 본다
    const retryAt = this.now() + (status === 'BLOCKED' ? PASS_RETRY_MS : minutes * 60_000 * (n >= 3 ? 2 : 1));
    this.retryAt.set(objective.code, retryAt);
    if (status === 'BLOCKED') this.log(`스토리: ${objective.title} ${n}번 실패 (${result.failure}) → 건너뛰고 다음 단계`);
    await this.saveExecution(act, objective, status, { blockerCode: result.failure, blockerDetail: { summary: String(result.summary ?? '').slice(0, 120) },
      nextRetryAt: new Date(retryAt).toISOString() });
    // 돈 부족 · 물건 부족이면 준비 행동(돈 벌기 · 농사)을 먼저 줄에 넣는다
    if (result.failure === 'INSUFFICIENT_COIN') this.life.agenda.submit({ kind: 'fishing', priority: PRIORITY.GOAL, source: 'story', why: '스토리 준비: 돈 벌기', key: `story-prep:coin:${Math.floor(this.now() / 3_600_000)}` });
    if (result.failure === 'MISSING_ITEM') this.life.agenda.submit({ kind: 'farming', priority: PRIORITY.GOAL, source: 'story', resources: ['body', 'wallet'], why: '스토리 준비: 작물 기르기', key: `story-prep:item:${Math.floor(this.now() / 3_600_000)}` });
  }
}
