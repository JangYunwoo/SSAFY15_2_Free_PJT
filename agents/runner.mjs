#!/usr/bin/env node
// ============================================================
//  AI 에이전트 실행기 (설계 docs/designs/ai-agent-users.md)
//
//  화면 없는 브라우저다. 카드(cards/*.json)마다 유저와 같은 길로 접속한다.
//    로그인 (없으면 회원가입) → 외모 저장 → 섬 WebSocket 접속 → 상주
//  끊기면 다시 붙는다. 서버 입장에서는 보통 유저다.
//  2단계: 걷기(walk.mjs — 길 따라 돌아다니기) · 자리 비움 💤 · 친구 신청 수락 (성격 talk 따라 버릇이 다름)
//  3단계: 돈 벌기 (life.mjs — 한강 낚시 · 노량진에서 팔기 · farm.mjs — 농장섬 텃밭 · minigame.mjs — 명소 앞 미니게임 한 판)
//  5단계: 감정표현 (social.mjs — 가까이 온 사람에게 인사 · 손 흔들면 받아 주기 · 내 일에 반응)
//  이동 수단: 멀면 연습차(노란 경차) · 아주 멀면 지하철 (transport.mjs · walk.mjs)
//  출퇴근: 카드 commute { minute, backMinutes } — 매시 그 분에 나갔다가 backMinutes 분 뒤 다시 들어온다 (routine.mjs)
//  섬 프로토콜은 부하 테스트 봇(tools/perf/realtime.mjs) · 브라우저(frontend/src/game/net.js)와 같다.
//
//  실행:  node agents/runner.mjs
//  설정 (환경변수 또는 agents/.env — git 에 안 올라감):
//    AGENT_BASE      서버 주소 (기본 http://localhost:8080)
//    AGENT_PASSWORD  에이전트 계정 비밀번호 (필수, 8자 이상)
//    AGENT_ONLY      이 loginId 들만 (쉼표로 구분, 선택)
//    AGENT_SEA_FISHING_RESIDENTS  바다에서 상주 낚시할 인원 (기본 3, 0~6)
//    AGENT_SPEEDUP   시험용: 자리 비움 · 친구 수락 시간을 이 배수만큼 빨리 (운영에서는 쓰지 않음)
//    AGENT_WS_DEFLATE  섬 WebSocket 압축 요청 (기본 on · off 면 압축 안 함, core/ws-deflate.mjs · README)
// ============================================================
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards, lookOf, validateCards } from './card.mjs';
import { sameMove, snapshot } from './core/move-pose.mjs';
import { HELLO_SKIP } from './core/island-skip.mjs';
import { ISLAND_STATE_MS, ISLAND_WIRE_VERSION, StateTable } from './core/island-wire.mjs';
import { WalkGrid, Wanderer, idleHabits } from './walk.mjs';
import { Life } from './life.mjs';
import { Farm } from './farm.mjs';
import { Minigame } from './minigame.mjs';
import { Social } from './social.mjs';
import { Chat } from './chat.mjs';
import { Dialogues } from './dialogue.mjs';
import { Meetups, acceptChance } from './together.mjs';
import { SocialPlans } from './plans.mjs';
import { Population } from './population.mjs';
import { seaFishingDuty, seaFishingResidentCount, seaFishingResidentLogins } from './sea-fishing-residents.mjs';
import { fixedFishSpotFor } from './demo-fixed-fisher.mjs';
import { fishingMessage } from './skills/fishing.mjs';
import { Rides, isWalkingObstacle } from './ride.mjs';
import { ConversationInteractions } from './interaction.mjs';
import { StairsRelayResident } from './stairs-relay.mjs';
import { Questing } from './quest.mjs';
import { Goals } from './goals.mjs';
import { Showroom } from './showroom.mjs';
import { Routine } from './routine.mjs';
import { dutyFrom, homeWaitMs, leaveReason } from './duty.mjs';
import { clearAutomaticAway, continuousActivityAllowed, continuousActivityFor } from './continuous-activity.mjs';
import { applyRosterStops, loginForDuty, rosterPlan, singleFlight } from './runner-roster.mjs';
import { ActionTracker, StallDetector, dedupeControl, heartbeatOf, activityBeatKey } from './telemetry.mjs';
import { TramRider } from './tram.mjs';
import { Construction } from './construction.mjs';
import { BattleResident } from './battle.mjs';
import { LeaseClient } from './core/lease.mjs';
import { IdempotencyKeys, idempotentApi } from './core/idempotency.mjs';
import { walletGuardApi } from './core/wallet-guard.mjs';
import { Checkpoint, EventLog, LIFE_EVENT_TYPES, WorldModel } from './world.mjs';
import { PRIORITY, ResourceLocks } from './scheduler.mjs';
import { requiredActivityTask } from './required-activities.mjs';
import { MemoryClient, memoriesOfAction, memoryOfChat, memoryOfGoal } from './memory.mjs';
import { Planner } from './planner.mjs';
import { StoryOrchestrator } from './story-orchestrator.mjs';
import { Budget, NewsBoard, Relations, clubsOf } from './society.mjs';
import { Learner } from './learning.mjs';
import { supervise } from './supervisor.mjs';
import { Casino } from './casino.mjs';
import { ShopOccupancy, Shopping } from './shopping.mjs';
import { PLACES, releaseAllSpots } from './places.mjs';
import { CarMarket } from './carmarket.mjs';
import { Home } from './home.mjs';
import { aiCitizenFor } from './ai-citizen/active.mjs';
import { RateGate, RequestStats } from './core/rate-gate.mjs';
import { createHttp, loginOrSignup } from './core/http-client.mjs';
import { islandSocketConfig } from './core/ws-deflate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// 섬 WebSocket 압축 설정 (AGENT_WS_DEFLATE · core/ws-deflate.mjs). main 에서 .env 를 읽은 뒤 한 번 정한다
let islandSocket = null;
const islandSocketSettings = () => (islandSocket ??= islandSocketConfig());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEEPALIVE_MS = 2000; // 브라우저와 같음: 위치가 그대로면 2초마다 한 번
const STABLE_MS = 60_000; // 이만큼 붙어 있었으면 다시 붙기 대기를 처음부터
const TICK_MS = 100; // 걷는 동안 위치를 보내는 간격 (브라우저와 같음)
// AGENT_SPEEDUP: 시험용. 분 단위 버릇(자리 비움 · 친구 수락 · 친구 확인 간격)을 이만큼 빨리 (기본 1)
const SPEEDUP = Math.max(1, Number(process.env.AGENT_SPEEDUP) || 1);
const MIN = 60_000 / SPEEDUP;
const rand = (a, b) => a + (b - a) * Math.random();
const HTTP_TIMEOUT_MS = 30_000;
// 10단계 대규모 실행: 실행기 하나가 맡을 최대 인원 · 한 에이전트가 계속 죽으면 그 에이전트만 쉬게
const MAX_AGENTS = Math.max(1, Number(process.env.AGENT_MAX) || 150); // 운영 안전 상한. 필요하면 AGENT_MAX 로 더 낮출 수 있다.
const HEARTBEAT_MS = 60_000; // 평가기 상태 보고 (서버는 20초 안의 재전송을 버린다)
// 요청량 계측 로그: 이 횟수의 상태 보고(1분)마다 시민별 한 줄. 0 이면 끈다 (로컬 집계 · 서버 요청 없음)
const HTTP_STATS_BEATS = Math.max(0, Math.floor(Number(process.env.AGENT_HTTP_STATS_BEATS ?? 5)));
const SHOP_OCCUPANCY = new ShopOccupancy();
const HOME_SPOTS_FILE = join(HERE, 'data', 'homespots.json'); // 2026-11-07 집 지을 자리 (tools/bake-homespots.mjs)
const HOME_SPOTS = existsSync(HOME_SPOTS_FILE) ? JSON.parse(readFileSync(HOME_SPOTS_FILE, 'utf8')).spots ?? [] : []; // 2026-11-07 같은 실행기 에이전트끼리 가게 수용 인원을 나눠 쓴다

/** 이벤트 payload 는 숫자 · 짧은 글자만 (원문 · 긴 글은 넣지 않는다) */
function compactInfo(info) {
  const out = {};
  for (const [k, v] of Object.entries(info ?? {})) {
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' && v.length <= 40) out[k] = v;
  }
  return out;
}

function loadEnv() {
  const file = join(HERE, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const log = (who, msg) => console.log(`${new Date().toISOString().slice(11, 19)} [${who}] ${msg}`);

/** 쿠키 상자: 응답마다 Set-Cookie 를 받아 둔다 (세션 · CSRF) */
class Jar {
  #m = new Map();
  take(res) {
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';');
      const i = pair.indexOf('=');
      if (i > 0) this.#m.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }
  header() { return [...this.#m].map(([k, v]) => `${k}=${v}`).join('; '); }
  clear() { this.#m.clear(); }
}

class Agent {
  constructor(card, base, password, grid, config = {}, agentNames = [], dialogues = null, meetups = null, rides = null, news = null, seaFishingResident = false) {
    this.card = card; this.base = base; this.password = password;
    this.continuousActivity = continuousActivityFor(card, config);
    this.meetups = meetups;
    this.rides = rides;
    this.agentNames = new Set(agentNames);
    this.riding = false;
    this.rideDriver = null;
    this.who = card.nickname; this.jar = new Jar(); this.csrf = null;
    // 요청 제한(429) 대기는 시민마다 따로: 한 시민이 막혀도 다른 시민은 그대로 보낸다 (core/rate-gate.mjs)
    this.gate = new RateGate();
    this.httpStats = new RequestStats();
    this.send = createHttp({ base, gate: this.gate, stats: this.httpStats, timeoutMs: HTTP_TIMEOUT_MS,
      cookie: () => this.jar.header(), takeCookies: (res) => this.jar.take(res), csrf: () => this.csrf });
    this.ws = null; this.stopped = false; this.retiring = false;
    // 시연: 고정 낚시 주민(나현)은 그 자리에서 나타나 집에 가지 않고 그 자리에서만 낚시한다 (demo-fixed-fisher.mjs)
    this.fixedFishSpot = fixedFishSpotFor(card);
    if (this.fixedFishSpot) { card.spot = { x: this.fixedFishSpot.x, z: this.fixedFishSpot.z }; log(card.nickname, `시연 고정 낚시 주민으로 배치 (${card.spot.x}, ${card.spot.z})`); }
    this.wander = new Wanderer(grid, card);
    this.routine = new Routine({ minuteMs: MIN, commute: card.commute ? { minute: card.commute.minute, backMinutes: card.commute.backMinutes ?? 1 } : null, profile: card.profile ?? null });
    this.seaFishingResident = seaFishingResident;
    if (seaFishingResident || this.fixedFishSpot) this.routine.never = true;
    this.online = false;
    this.habits = idleHabits(card);
    this.away = false; this.awayUntil = 0;
    this.nextAwayAt = Date.now() + rand(this.habits.awayEveryMin, this.habits.awayEveryMin * 2) * MIN;
    this.accepts = new Map(); // 친구 신청한 사람 playerId → 수락할 시각
    this.dmSeen = new Map();
    this.operators = new Set(config.operators ?? []);
    // 돈 · 보상 요청의 멱등 키: 같은 일은 같은 키(opts.key), 결과를 모르고 끝난 같은 요청은 그 키를 다시 쓴다 (core/idempotency.mjs)
    this.idemKeys = new IdempotencyKeys();
    // 문제 A: AI 실험 중 규칙 지출은 실제 지출 요청 직전에 한 번 더 막는다 (대기열 · 큰 결정 · 차 거래 등 모든 경로). AI 할 일 · 이미 시작한 거래는 통과
    const api = walletGuardApi(idempotentApi((method, path, body, headers) => this.http(method, path, body, headers), this.idemKeys),
      { held: () => this.life?.shadow?.holdsWallet === true, keys: this.idemKeys, log: (m) => log(this.who, m),
        aiTask: () => (this.life?.task?.source === 'ai' ? this.life.task : null),
        aiSpendAllowed: () => this.life?.shadow?.aiSpendAllowed !== false }); // 무료 검증은 승인된 AI 할 일도 지출 금지
    // lease: 한 에이전트는 한 실행기만 움직인다. token 을 행동 기록 · 체크포인트에 실어 오래된 실행기를 막는다
    this.lease = new LeaseClient({ api: (method, path, body) => this.http(method, path, body), log: (m) => log(this.who, m) });
    this.leaseLost = false;
    // 평가기: 행동 수명 보고 (멱등 키) · 멈춤 감지
    this.tracker = new ActionTracker({ api: (method, path, body) => this.http(method, path, body), log: (m) => log(this.who, m),
      fencingToken: () => this.lease.fencingToken(),
      onAdvice: (a) => { if (a.attention) log(this.who, `주의: ${a.activity} 같은 원인(${a.failureClass}) ${a.streak}번 실패`); } });
    this.stall = new StallDetector();
    this.locks = new ResourceLocks(); // 생활 루프와 큰 결정 루프가 같은 지갑을 동시에 쓰지 않게
    this.lastControlAt = null;
    // 세계 상태 (2단계): 이벤트 기록 · 원장 사실로 기억 고치기 · 재시작 복원
    const plainApi = (method, path, body) => this.http(method, path, body);
    this.events = new EventLog({ api: plainApi, log: (m) => log(this.who, m) });
    this.world = new WorldModel({ api: plainApi, log: (m) => log(this.who, m) });
    this.checkpoint = new Checkpoint({ api: plainApi, log: (m) => log(this.who, m), fencingToken: () => this.lease.fencingToken() });
    this.memory = new MemoryClient({ api: plainApi, log: (m) => log(this.who, m) }); // 5단계: 사건 · 관계 · 대화 기억
    this.beats = 0;
    // 사회 · 경제 (8단계): 경제 한도 · 관계 기록 · 같은 실행기 에이전트끼리 소식
    this.budget = new Budget({ api: plainApi, log: (m) => log(this.who, m) });
    this.relations = new Relations({ api: plainApi, log: (m) => log(this.who, m) });
    this.plans = new SocialPlans({ api: plainApi, log: (m) => log(this.who, m) });
    this.news = news;
    this.learner = new Learner({ api: plainApi, log: (m) => log(this.who, m) }); // 9단계: 제한된 경험 학습
    this.farm = new Farm({ card, api, wander: this.wander, log: (m) => log(this.who, m), occupancy: SHOP_OCCUPANCY }); // 농장 빌딩 층 수용 인원도 같은 장부
    this.minigame = new Minigame({ card, api, wander: this.wander, log: (m) => log(this.who, m) });
    // 쓰기 요청이 막힌 동안 · lease 가 만료된 동안은 새 상태 변경 행동을 고르지 않는다 (막힌 요청으로 바로 실패 → 다시 고르기 반복 방지)
    this.life = new Life({ wander: this.wander, card, log: (m) => log(this.who, m), api, farm: this.farm, minigame: this.minigame,
      tracker: this.tracker, locks: this.locks, available: () => this.online && !this.leaseLost && !this.routine.atHome()
        && !this.riding && !this.interactions?.blockedInteraction && !this.stairs?.blocked && !this.gate.writeBlocked() && this.lease.usable() });
    if (seaFishingResident) this.life.residentFishingWater = 'sea';
    if (this.fixedFishSpot) { this.life.residentFishingWater = this.fixedFishSpot.water; this.life.fixedFishSpot = this.fixedFishSpot; }
    this.life.allows = (activity) => this.budget.allows(activity);
    this.life.plans = this.plans;
    this.interactions=new ConversationInteractions({api:plainApi,fencingToken:()=>this.lease.fencingToken(),
      active:()=>!this.stopped && this.online && !this.paused && (!this.riding || !!this.interactions?.activePlan) && !this.leaseLost && this.lease.usable(),
      send:message=>{if(this.ws?.readyState!==WebSocket.OPEN)return false;this.ws.send(JSON.stringify(message));return true;},
      prepareVehicle:state=>{
        const vehicle=state.vehicle;if(!vehicle?.vehicleId && !vehicle?.drawnId)return false;
        // These IDs came from the fenced server's current ownership/license check, never from model output.
        this.ownVehicleId=vehicle.vehicleId??null;this.ownDrawnId=vehicle.drawnId??null;this.drivingLicensed=true;
        if(this.ownVehicleId && this.ws?.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify({t:'vehicle',id:this.ownVehicleId}));
        return this.hasOwnCar();
      },
      log:m=>log(this.who,m)});
    this.life.interactions=this.interactions;
    this.stairs=new StairsRelayResident({api:plainApi,fencingToken:()=>this.lease.fencingToken(),
      active:()=>!this.stopped && this.online && this.onDuty!==false && !this.paused && !this.away && !this.riding && !this.leaseLost && this.lease.usable(),
      socket:(room,fence,path)=>{
        const endpoint=typeof path==='string' && /^\/ws\/[A-Za-z0-9_\-/]+$/.test(path) && !path.includes('//')?path:`/ws/stairs/${room}`;
        return new WebSocket(`${this.base.replace(/^http/,'ws')}${endpoint}?fencingToken=${fence}`,islandSocketSettings().init(this.jar.header()));
      },
      // 시연: 고정 낚시 주민(나현)은 63빌딩 이어달리기에서 2배 빠르게 오른다
      speed:this.fixedFishSpot?2:1,
      log:m=>log(this.who,m)});
    this.life.stairs=this.stairs;
    // 15단계: 사람 집단 패턴(보조 신호) · 내 차(산 차를 실제로 탄다)
    this.population = new Population({ api: (method, path, body) => this.http(method, path, body), log: (m) => log(this.who, m) });
    this.life.population = this.population;
    this.ownVehicleId = null;
    this.ownDrawnId = null; // 거래소에서 산 그린 차 (소환 선택은 서버 DB 기준 → 섬이 dv 로 모두에게 보여 줌. 따로 t:vehicle 을 보내지 않는다)
    this.vehicleUsedDay = null;
    this.beatStuck = null; // 마지막으로 보고한 막힘 이유 (바뀌면 바로 상태 보고)
    this.life.occupants = () => [...(this.social?.others?.values() ?? [])].filter((o) => o.pl === 'world' && isWalkingObstacle(o,this.social.me)).map((o) => ({ x: o.x, z: o.z, name: o.name, agent: this.agentNames.has(o.name) }));
    this.wander.bodies = this.life.occupants;
    // 이웃 목록용: occupants 중 r 미터 안만 같은 순서 · 같은 모양으로 (0.2초마다 전원 객체를 새로 만들지 않게)
    this.wander.bodiesNear = (x, z, r) => {
      const out = [];
      for (const o of this.social?.others?.values() ?? []) {
        if (o.pl === 'world' && isWalkingObstacle(o,this.social.me) && Math.hypot(o.x - x, o.z - z) < r) out.push({ x: o.x, z: o.z, name: o.name, agent: this.agentNames.has(o.name) });
      }
      return out;
    };
    this.wander.ownCar = () => this.hasOwnCar(); // 내 차가 있으면 거의 늘 차 (2026-11-16)
    // 시연: 주민끼리 · 사람과 겹쳐 서도 된다 (비켜 서기 · 길 양보로 자리를 뜨거나 멈칫하지 않게). 끄려면 AGENT_AVOID_BODIES=true
    this.wander.avoidBodies = process.env.AGENT_AVOID_BODIES === 'true';
    this.wander.canDrive = () => this.hasOwnCar(); // 산 차가 있을 때만 스스로 차를 탄다 (없으면 연습차 대신 걷기 · 지하철) // 몸끼리 비켜 가기 · 겹쳐 서지 않기 (walk.mjs blockStep · separate)
    // 지하철 진짜로 타기 (tram.mjs): 서버 열차에 tram.wait → tram.board → (열차 칸 자리로 같이 감) → tram.alight
    this.tram = new TramRider({ send: (m) => { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); } });
    this.life.tram = this.tram;
    // 건설 알바 (construction.mjs): 서버 협동 현장에서 혼자 한 교대 — coop.* 를 섬 소켓으로 주고받는다
    this.life.construction = new Construction({ api, log: (m) => log(this.who, m),
      send: (m) => { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); } });
    this.wander.carrier = () => this.tram.position();
    this.life.learner = this.learner;
    // 11단계: 카지노 참여 성향 · 다른 유저 화면에 보였다는 기록
    // 2026-11-07 생활 동선 4: 강원아일랜드 카지노까지 실제로 가고, 적극적 성향은 돈이 떨어지면 낚시 · 카트 판매로 모아서 돌아간다
    //  최소 생활 자금 · 일일 손실 한도 · 재방문 대기 · 순환 낚시 횟수는 config.json "casino"
    // AI 시민 (ai-citizen/active.mjs): AI_CITIZEN_MODE · AI_CITIZEN_PLAYER_ID(신일) 일 때만. 기본 OFF → null 이면 기존 동작 그대로.
    // SHADOW: 멱등 키 없는 읽기 + 판단 기록만 (AI 추천 실행 없음).
    // ACTIVE (4단계): AI_CITIZEN_ACTIVE_ENV=isolated-local + 이 PC 의 게임 서버(AGENT_BASE)일 때만, 낚시 한 번. 서버도 따로 허가해야 실행
    this.life.shadow = aiCitizenFor({ api: (method, path, body) => this.http(method, path, body), card, base, log: (m) => log(this.who, m),
      fencingToken: () => this.lease.fencingToken() });
    this.life.casino = new Casino({ card, api, log: (m) => log(this.who, m), coins: () => this.farm.coins, budget: this.budget,
      setCoins: (n) => { this.farm.coins = n; }, settings: config.casino, places: PLACES, useSpots: true });
    // 2026-11-07 생활 동선 1: 가구는 가구점 안에 들어가서 산다 (큰 결정 루프는 가구를 몰래 사지 않음)
    this.life.shopping = new Shopping({ card, api, wander: this.wander, occupancy: SHOP_OCCUPANCY, log: (m) => log(this.who, m), budget: this.budget,
      spendable: (coin) => this.planner ? this.planner.spendable(coin) : coin,
      peopleIn: (place) => [...(this.social?.others?.values() ?? [])].filter((o) => o.pl === place && !this.agentNames.has(o.name)).length,
      places: PLACES, useSpots: true });
    this.life.shopping.onLook = (item) => this.goals.onLook?.(null, item); // 가게 안에서 입으면 섬에 새 외모를 바로 알림
    this.minigame.places = PLACES; // 터미널 3: 게임장 인구밀도 (사람 몫 · 빈 게임장 우선)
    this.life.places = PLACES;     // 콘텐츠 인구 계획: 활동 고르기 배율 (모자란 활성 콘텐츠 쪽으로)
    this.life.battle = new BattleResident({ card, api, log: (m) => log(this.who, m) }); // 배틀로얄 상주 · 실력 성장 (작업지시 3번)
    // 실내 입장 직후 장소를 바로 섬 서버에 보내고(다음 틱을 기다리지 않음) 상태 보고도 바로 남긴다
    this.life.showroom = new Showroom({ api, card, budget: this.budget, hasCar: () => this.hasOwnCar(), onBought: (id) => {
      this.ownVehicleId = id; this.ownDrawnId = null; this.drivingLicensed = true;
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'vehicle', id }));
    } });
    this.life.onPlaceSync = () => this.syncPlace();
    this.life.isPassenger = () => this.riding;
    // 터미널 3: 사람이 만든 차를 거래소에서 사서 내 차로 탄다 (서버 AgentMarketGuard 정책 안에서)
    this.carMarket = new CarMarket({ card, api, log: (m) => log(this.who, m), coins: () => this.farm.coins, budget: this.budget,
      agentNames: this.agentNames, tracker: this.tracker, onEvent: (type, payload) => this.events.emit(type, { payload, place: this.wander.place }) });
    const shown = (how, key) => this.events.emit('visibility.shown', { payload: { how }, place: this.wander.place, correlationId: key ?? this.life.action?.key ?? null });
    this.life.onShown = shown;
    this.minigame.onShown = (how) => shown(how);
    this.farm.onShown = (how) => shown(how);
    this.minigame.learner = this.learner;
    this.lifeStarted = false;
    this.social = new Social({ card, agentNames, log: (m) => log(this.who, m),
      relationOf: (name) => this.relations.stageOf(name),
      record: (type, payload, participants) => this.events.emit(type, { payload, participants, place: this.wander?.place ?? null }),
      send: (msg) => { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); } });
    this.chat = new Chat({ card, agentNames, dialogues, plans: this.plans, api: (method, path, body) => this.http(method, path, body), log: (m) => log(this.who, m),
      demoMode: dialogues?.templateMode ?? false,
      limits: config.chat ?? {},
      // 관리자 설명 화면에는 원문 대신 침묵한 이유만 (LLM_UNAVAILABLE · TAKEN · BLOCKED …)
      report: (reason) => this.events.emit('chat.silent', { payload: { reason: String(reason).slice(0, 40) }, place: this.wander?.place ?? null }),
      onSpeechAct: (act, meta) => this.events.emit('speech.action', {
        payload: { action: act?.action ?? 'UNKNOWN', target: meta?.speaker ?? null }, place: this.wander?.place ?? null,
        correlationId: act?.correlationId ?? null,
      }),
      context: () => ({ activity: this.tracker?.current?.activity ?? 'idle', place: this.wander?.place ?? null }),
      // 2026-11-20 시연: 고정 낚시 주민(나현)은 스스로 채팅하지 않는다 (물어본 정해진 질문은 서버가 대신 답함)
      send: (msg) => { if (this.fixedFishSpot && msg?.t === 'chat') return; if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); } });
    dialogues?.register(this.who, {
      card,
      api: (method, path, body) => this.http(method, path, body),
      available: () => !this.fixedFishSpot && this.online && !this.stopped && !this.away && !this.paused && !this.leaseLost && this.lease.usable()
        && Date.now()>=(this.conversationCallUntil??0) && !this.interactions?.activePlan && !this.interactions?.blockedInteraction
        && this.ws?.readyState === WebSocket.OPEN && (dialogues?.templateMode
          ? this.wander.place==='world' && [...(this.social?.others?.values()??[])].some(p=>p.pl==='world' && !this.agentNames.has(p.name) && Math.hypot(p.x-this.wander.x,p.z-this.wander.z)<=60)
          : !this.life.busy && this.chat.onlyAgentsAround()),
      position: () => ({x:this.wander.x,z:this.wander.z,place:this.wander.place}),
      activity: () => this.tracker?.current?.activity ?? null,
      send: (text) => {
        if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'chat', text }));
        this.chat.sentToday++;
      },
      remember: (text) => this.chat.rememberOutgoing(text),
      recent: () => [...this.chat.recentReplies],
      compose: async (message, partner, meta = {}) => {
        if (message) {
          this.chat.rememberConversation(partner, `상대: ${message}`);
          this.events.emit('chat.peer.received', { payload: { counterpart: partner, turn: meta.turn ?? null }, participants: [partner],
            place: this.wander?.place ?? null, correlationId: meta.correlationId ?? null });
        }
        return this.chat.composePeer(message || `${partner}에게 가볍게 먼저 말을 건다`, partner);
      },
      claimOpener: () => this.chat.claimOpener(), // 에이전트끼리 대본도 먼저 말 걸기 상한(60분 1회 · 섬 전체 예산)을 따른다
      // 8단계: 에이전트끼리 한 대화는 양쪽 다 기억하고 관계(대화)로 남긴다
      afterTalk: (partner, script) => {
        this.memory.remember('conversation', { subject: 'chat.agent', content: `${partner}와 대화: ${script.map((l) => l.text).join(' / ')}`.slice(0, 280),
          counterpartName: partner, importance: 3 });
        this.relations.report(partner, 'chat');
      },
      hear: (memory) => this.memory.remember(...memory),
    });
    this.promiseMember = {
      card,
      plans: this.plans,
      // 시연 고정 낚시 주민은 다른 주민의 같이 놀기 약속을 받지 않는다 (자리를 뜨지 않게)
      available: () => !this.fixedFishSpot && this.online && !this.away && !this.life.busy && this.wander.place === 'world'
        && this.ws?.readyState === WebSocket.OPEN,
      randomSpot: () => grid.spots[Math.floor(Math.random() * grid.spots.length)]?.id,
      say: (text) => {
        if (this.fixedFishSpot) return;
        if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'chat', text }));
        this.chat.rememberOutgoing(text);
        this.chat.sentToday++;
      },
      invite: (plan) => this.life.forceTogether(plan),
      met: (others, game) => {
        for (const other of others) {
          this.relations.report(other, game ? 'compete' : 'together');
          this.learner.observe('partner.name', 0.6, { partnerName: other }); // 같이 논 상대를 조금 더 좋아하게
        }
      },
      decideInvite: async ({ hostName, option, chance, rulePick, available = true }) => {
        const response = await this.http('POST', '/api/v1/agent/decide', {
          candidates: [
            { id: 'accept_promise', about: `${hostName}의 ${option.label} 약속을 수락` },
            { id: 'decline_promise', about: `${hostName}의 ${option.label} 약속을 거절` },
          ],
          rulePick,
          ruleWhy: `사교성·활동 선호·현재 가능 상태를 반영한 수락 확률 ${Math.round(chance * 100)}%`,
          state: { activity: option.gameId ? 'minigame' : 'explore', place: option.spot, counterpart: hostName },
          persona: { summary: card.summary, speech: card.speech, risk: card.risk, saving: card.saving, likes: card.likes, wish: card.wish },
          importance: 'normal', reasonCode: 'PROMISE_INVITE', constraintsChecked: ['AGENT_AVAILABLE', 'PROMISE_CONFLICT'],
          scores: [
            { action: 'accept_promise', score: chance, allowed: available, rejectionCode: available ? null : 'AGENT_UNAVAILABLE' },
            { action: 'decline_promise', score: 1 - chance, allowed: true },
          ],
        }).catch(() => null);
        return { pick: response?.ok ? response.json?.pick : rulePick, decisionId: response?.json?.id ?? null };
      },
      finishDecision: (decisionId, result, outcome = 'success', failureCode = null) => decisionId
        ? this.http('POST', `/api/v1/agent/decisions/${decisionId}/result`, { result, outcome, failureCode }).catch(() => null)
        : null,
      promiseRelation: (other, outcome) => this.relations.report(other, 'promise', outcome),
      sayAction: (action, { target, activity, place, scheduledAt = null, correlationId = null, prompt }) => this.chat.sayAct(
        { action, target, activity, place, scheduledAt, correlationId }, target, prompt),
      observePromise: (type, { target = null, planId = null, result = null } = {}) => this.events.emit(`promise.${type}`, {
        payload: { target, result }, participants: target ? [target] : [], place: this.wander?.place ?? null, correlationId: planId,
      }),
    };
    meetups?.register(this.who, this.promiseMember);
    rides?.register(this.who, {
      driving: () => this.online && this.wander.driving && this.ws?.readyState === WebSocket.OPEN,
      free: () => this.online && !this.riding && !this.life.busy && !this.wander.path && this.wander.place === 'world',
      pos: () => ({ x: this.wander.x, z: this.wander.z }),
      residentId: (name) => [...this.chat.people].find(([, value]) => value === name)?.[0],
      // AI끼리 동승은 아는 사이(같이 논 기록)만 — 서버도 같은 기준이라 모르는 AI 차에는 헛요청을 보내지 않는다
      knows: (name) => this.relations.stageOf(name) !== 'stranger',
      ask: (to) => this.ws?.readyState === WebSocket.OPEN && this.ws.send(JSON.stringify({ t: 'ride.ask', to })),
    });
    // 목표 관리자 (6단계): 꿈 → 장기 · 중기 · 단기 목표, 서버가 원장으로 완료 판정
    this.planner = new Planner({ card, api: (method, path, body) => this.http(method, path, body), log: (m) => log(this.who, m) });
    this.goals = new Goals({ card, planner: this.planner, budget: this.budget, context: () => ({ act: this.world.facts?.story?.act ?? null, dailyIncome: this.learner.dailyIncomeEstimate() }), api,
      log: (m) => log(this.who, m), stopped: () => this.stopped, tracker: this.tracker, locks: this.locks });
    this.goals.shopsInPerson = true;
    this.goals.carsInPerson = true;
    this.goals.hold = () => this.life.shadow?.holdsWallet === true; // 5단계 AI 집 마련 실험 중 큰 결정 쉼
    // 2026-11-07 생활 동선 2: 집은 섬에 직접 세우고(배치형 단독주택) 그 집에 들어가 생활한다
    this.life.home = new Home({ card, api, wander: this.wander, spots: HOME_SPOTS, log: (m) => log(this.who, m), budget: this.budget, coins: () => this.farm.coins });
    this.goals.homesInPerson = true;
    this.goalsStarted = false;
    this.questing = new Questing({ card, life: this.life,
      api,
      log: (m) => log(this.who, m), stopped: () => this.stopped, tracker: this.tracker });
    this.questingStarted = false;
    // 메인스토리 실행기 (7단계): 서버가 원장 증거로 판정한 다음 목표를 스케줄러 줄에 넣고 실제 행동으로 진행
    this.statusNow = ''; // 머리 위 상태 (다시 접속하면 다시 알림)
    this.story = new StoryOrchestrator({ card, life: this.life, goals: this.goals, questing: this.questing,
      api,
      log: (m) => log(this.who, m), stopped: () => this.stopped });
    this.story.status = (code) => { // 운전면허 진행 배지 (작업지시 4번)
      this.statusNow = code || '';
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'status', s: this.statusNow }));
    };
    this.life.storyRunner = (task) => this.story.perform(task);
    this.life.worldVersion = () => this.world.version; // 행동 기록 공통 계약: 판단에 쓴 세계 상태 버전
    this.storyStarted = false;
    this.life.onEvent = (kind, info) => {
      this.social.event(kind, info); this.chat.event(kind, info);
      const type = LIFE_EVENT_TYPES[kind];
      if (type) this.events.emit(type, { payload: compactInfo(info), participants: info?.names ?? [], place: this.wander.place,
        correlationId: this.life.action?.key ?? null });
    };
    this.life.bias = (activity) => this.planner.activityBias(activity);
    // 옷을 사서 입으면 섬에 바로 새 외모를 알린다 (서버가 저장된 꾸미기로 다시 읽어 모두에게 보냄)
    this.goals.onLook = (key) => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'look', look: lookOf(this.card) }));
      this.events.emit('visibility.shown', { payload: { how: 'look' }, place: this.wander.place, correlationId: key });
    }; // 오늘 벌 목표가 있으면 돈 버는 일을 더 고름
    this.goals.onDone = (actionId, summary) => {
      this.social.event('goal', { actionId });
      const m = memoryOfGoal(actionId, summary);
      if (m) this.memory.remember(...m);
      const news = { buy_home: '집 샀어', buy_car: '새 차 뽑았어', decorate_home: '집에 가구 들였어', repay_loan: '대출 좀 갚았어' }[actionId];
      if (news) this.news?.post(this.who, news);
    };
    this.chat.onHeard = (speaker, text) => {
      if (this.agentNames.has(speaker)) return; // 에이전트끼리 대화는 8단계에서 양쪽 기억으로
      const m = memoryOfChat(speaker, text, this.card.nickname);
      if (m) this.memory.remember(...m);
    };
    this.life.onAction = (activity, action, result, ok) => {
      const names = (this.life.task?.args?.plan?.names ?? []).filter((n) => n !== this.who);
      for (const m of memoriesOfAction(activity, result, { names })) this.memory.remember(...m);
      if (ok && activity === 'minigame' && result?.newBest) this.news?.post(this.who, '미니게임 최고 기록 냈어');
      if (!ok && !result?.cancelled) this.social.event('failed'); // 14단계: 실패 직후에는 춤 · 만세 금지
      this.events.emit(ok ? 'action.done' : 'action.failed', {
        payload: { activity, failure: ok ? null : result?.failure ?? 'FAILED', coins: Number.isFinite(result?.coins) ? result.coins : null },
        place: this.wander.place, result: ok ? 'ok' : 'failed', correlationId: action?.key ?? null,
      });
    };
    this.life.onPromiseComplete = async ({ plan }) => {
      const others = (plan.names ?? []).filter((name) => name !== this.who);
      for (const other of others) this.promiseMember.promiseRelation(other, 'completed');
      this.promiseMember.observePromise('completed', { target: others.join('·'), planId: plan.planId, result: 'DONE' });
    };
    this.life.onPromiseFailure = async ({ plan, failure }) => {
      const others = (plan.names ?? []).filter((name) => name !== this.who);
      const outcome = failure === 'NO_SHOW' ? 'no_show' : 'failed';
      for (const other of others) this.promiseMember.promiseRelation(other, outcome);
      this.promiseMember.observePromise('failed', { target: others.join('·'), planId: plan.planId, result: failure });
      if (failure === 'TRAVEL_FAILED') {
        await this.promiseMember.sayAction('APOLOGIZE_PROMISE', {
          target: others.join('·'), activity: plan.gameId ? 'minigame' : 'explore', place: plan.spot,
          correlationId: plan.planId, prompt: `${others.join('·')}에게 이동 실패로 약속을 못 지킨 점을 짧게 사과한다`,
        });
      }
      if (failure !== 'NO_SHOW' || plan.hostName !== this.who || (plan.replanCount ?? 0) >= 1 || !others.length) return;
      const scheduledAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const made = await this.plans.propose({
        activity: plan.gameId ? 'minigame' : 'explore', place: plan.spot, game: plan.gameId ?? null,
        invitees: others, scheduledAt, expiresInMinutes: 30, replanCount: 1,
      });
      if (!made?.plan?.id) return;
      this.promiseMember.observePromise('replanned', { target: others.join('·'), planId: made.plan.id, result: 'PROPOSED' });
      await this.promiseMember.sayAction('REPLAN_PROMISE', {
        target: others.join('·'), activity: plan.gameId ? 'minigame' : 'explore', place: plan.spot, scheduledAt,
        correlationId: made.plan.id, prompt: `${others.join('·')}에게 10분 뒤 다시 만나자고 제안한다`,
      });
    };
  }

  /** 응답 { status, ok, json } (+ 429 면 retryAfterMs · retryAt · rateLimit, 보류면 held). 통신층은 스스로 다시 보내지 않는다 */
  http(method, path, body, extra = {}) {
    return this.send(method, path, body, extra);
  }

  async login() {
    this.jar.clear(); this.csrf = null;
    const { loginId, nickname } = this.card;
    // POST '/api/v1/auth/login' → 계정이 없을 때(401 · 404)만 회원가입. 429 · 5xx · 네트워크는 LoginError (가입 시도 없음)
    const r = await loginOrSignup((method, path, body) => this.http(method, path, body),
      { loginId, password: this.password, nickname, log: (m) => log(this.who, m) });
    // AI 시민 Shadow: 로그인한 계정이 강신일(AI_CITIZEN_PLAYER_ID)이 아니면 관찰자를 버린다 → 다른 시민은 Shadow 요청 0회
    if (this.life.shadow && !this.life.shadow.identify(r.json?.player?.id ?? null)) this.life.shadow = null;
    const c = await this.http('GET', '/api/v1/auth/csrf');
    if (c.json?.headerName && c.json?.token) this.csrf = c.json;
    // 재시작 · 다시 로그인: 지난 실행에서 못 돌려준 자리 예약을 모두 반납 (자리가 lease 만료까지 묶이지 않게)
    const released = await releaseAllSpots((method, path, body) => this.http(method, path, body));
    if (released) log(this.who, `지난 자리 예약 ${released}개 반납`);
    // 섬은 회원 꾸미기 값(player_customization)을 쓴다 (Island.authoritativeLook).
    // 유저가 처음 캐릭터를 만들 때와 같은 API. 이미 만들었으면 서버가 그대로 둔다
    const l = lookOf(this.card);
    const p = await this.http('PUT', '/api/v1/me/customization/profile',
      { type: l.type, gender: l.gender, skin: l.skin, hair: l.hair, shirt: l.shirt, pants: l.pants });
    if (!p.ok) log(this.who, `외모 저장 실패 ${p.status} (기본 외모로 들어감)`);
    log(this.who, '로그인');
  }

  async loggedIn() {
    if (!this.jar.header()) return false;
    const r = await this.http('GET', '/api/v1/me').catch(() => null);
    // 조회 제한(429)은 세션이 풀렸다는 뜻이 아니다: 다시 로그인하면 쓰기 요청만 더 늘어난다
    return !!r?.ok || r?.status === 429;
  }

  /** 섬에 한 번 붙어 있다가 끊기면 돌아온다. 돌려주는 값: 다시 붙기 전 기다릴 시간(ms, 서버가 정해 줬으면) */
  stay() {
    return new Promise((resolve) => {
      const url = this.base.replace(/^http/, 'ws') + '/ws/island';
      let timer = 0, waitHint = null;
      const socketSettings = islandSocketSettings();
      const wire = new StateTable(); // v2 바이너리 state 의 짧은 번호표 (접속마다 새로)
      const ws = new WebSocket(url, socketSettings.init(this.jar.header()));
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        this.online = true;
        const mismatch = socketSettings.checkOpened(ws.extensions);
        if (mismatch) log('실행기', mismatch);
        const w = this.wander;
        // skip: 실행기가 쓰지 않는 사건(낚시 단계 중계 · 먼 주민 대강 자리)은 서버가 보내지 않게 한다 (모르는 서버는 무시)
        // stateMs: 위치 state 를 0.2초마다 묶어 받는다 (core/island-wire.mjs ISLAND_STATE_MS)
        // v:2: 위치 state 를 브라우저처럼 바이너리(바뀐 칸만)로 받는다 — JSON 보다 작고 JSON.parse 가 없다 (옛 서버는 JSON 그대로)
        ws.send(JSON.stringify({ t: 'hello', v: ISLAND_WIRE_VERSION, stateMs: ISLAND_STATE_MS, name: this.card.nickname, look: lookOf(this.card), x: w.x, z: w.z, rental: (w.driving && (w.examRental || !this.hasOwnCar())) || undefined, skip: HELLO_SKIP }));
        if (this.away) ws.send(JSON.stringify({ t: 'away', on: true }));
        if (this.statusNow) ws.send(JSON.stringify({ t: 'status', s: this.statusNow })); // 운전면허 진행 배지 다시 알림
        this.tram.resync(); // 기다리던 · 타고 있던 열차를 서버에 다시 알림
        let sentDriving = !!w.driving;
        let last = null, lastAt = 0, prevDest = null, sentPhase = 'off', phaseAt = 0, sentRental = !!w.driving && (!!w.examRental || !this.hasOwnCar());
        timer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const now = Date.now();
          const called=now<(this.conversationCallUntil??0) || this.life.agenda.has('interaction');
          if (this.retiring && !this.life.busy && !called && !this.wander.path) {
            ws.send(JSON.stringify({ t: 'bye' })); ws.close(); return;
          }
          // 교대 퇴근 · 모두 퇴근: 하던 일(낚시 · 이동 …)을 끝내면 나간다. 모두 출근이면 어떤 자동 퇴장도 없다 (duty.mjs)
          const continuous = continuousActivityAllowed(this.continuousActivity, this.duty, this.paused);
          const leave = leaveReason({ duty: this.duty, busy: this.life.busy || called, walking: !!this.wander.path, routine: this.routine, continuous, now });
          if (leave === 'shift') {
            ws.send(JSON.stringify({ t: 'bye' })); ws.close(); return;
          }
          if (leave === 'home') {
            const until = this.routine.goHome(now);
            const mins = Math.round((until - now) / MIN);
            log(this.who, this.routine.why === 'commute' ? `퇴근 (${mins}분 뒤 출근)` : `집으로 감 (${mins}분 뒤 섬에 돌아옴)`);
            ws.send(JSON.stringify({ t: 'bye' })); ws.close(); return;
          }
          if (continuous || !this.life.busy) this.awayTick(ws, now); // 상시 활동은 기존 away도 해제, 다른 시민은 활동 중 자리 비움 안 함
          if(this.riding){
            const driver=this.social.others.get(this.rideDriver);
            if(driver){w.x=driver.x;w.z=driver.z;} // Official ride state follows its server-selected driver; no walking while seated.
            w.path=null;w.rest=Infinity;return;
          }
          const pose = this.away ? w.step(0) : w.step(TICK_MS / 1000);
          if (w.destination && w.destination !== prevDest) log(this.who, `${w.driving ? '운전' : '걷기'} → ${w.destination}`);
          prevDest = w.destination;
          // 지하철로 옮겨 갔으면 먼저 알린다 (브라우저와 같음: 서버 이동 판정이 한 번 재지 않음)
          if (w.pendingWarp) { ws.send(JSON.stringify({ t: 'warp', why: w.pendingWarp })); w.pendingWarp = null; }
          // 연습차 타기 · 내리기 (보는 쪽은 노란 경차로 그림)
          if (!!w.driving !== sentDriving) {
            sentDriving = !!w.driving;
            if (sentDriving && !w.examRental && this.hasOwnCar()) this.vehicleUsed();
          }
          const rentalOn = !!w.driving && (!!w.examRental || !this.hasOwnCar());
          if (rentalOn !== sentRental) {
            sentRental = rentalOn;
            ws.send(JSON.stringify({ t: 'rental', on: rentalOn }));
          }

          // 낚시 단계: 바뀌면 바로, 낚시 중이면 2초마다 다시 (브라우저 engine.js 와 같음)
          const phase = this.life.phase;
          if (phase !== sentPhase || (phase !== 'off' && now - phaseAt >= KEEPALIVE_MS)) {
            ws.send(JSON.stringify(fishingMessage(this.life))); sentPhase = phase; phaseAt = now;
          }
          this.social.tick({ ...pose, pl: pose.pl ?? w.place }, { busy: this.life.busy, away: this.away });
          this.chat.tick({ busy: this.life.busy, away: this.away, place: w.place });
          this.meetups?.tick(this.who).catch((error) => log(this.who, `같이놀기 오류: ${error.message}`));
          this.rides?.tick(this.who);
          if (w.place !== this.beatPlace) { this.beatPlace = w.place; this.placeBeat(); } // 장소가 바뀌면 상태 보고를 바로
          const activityKey=activityBeatKey({tracker:this.tracker,life:this.life,away:this.away});
          if(activityKey!==this.beatActivity){this.beatActivity=activityKey;this.placeBeat();}
          const stuckNow = w.stuck?.reason ?? null;
          if (stuckNow !== this.beatStuck) { // 막힘이 생기거나 풀리면 상태 보고를 바로 (서버도 20초 간격 예외)
            this.beatStuck = stuckNow;
            if (stuckNow) log(this.who, `막힘: ${stuckNow} → ${w.trip?.why ?? '?'}`);
            this.placeBeat();
          }
          // 브라우저 net.js 와 같음: 바뀌면 바로, 그대로면 2초마다 한 번 (비교는 값으로 · JSON 은 보낼 때만)
          const place = pose.pl ?? w.place;
          if (!w.externalDrive && sameMove(last, pose, place) && now - lastAt < KEEPALIVE_MS) return;
          ws.send(JSON.stringify({ t: 'move', ...pose, pl: place })); last = snapshot(pose, place); lastAt = now;
        }, TICK_MS);
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') { // v2 바이너리 state → JSON state 와 같은 모양으로 Social 에
          if (!(e.data instanceof ArrayBuffer)) return;
          const ps = wire.decode(e.data);
          if (ps.length) this.social.onMessage({ t: 'state', ps }, { x: this.wander.x, z: this.wander.z });
          return;
        }
        let m; try { m = JSON.parse(e.data); } catch { return; }
        wire.onMessage(m);
        this.social.onMessage(m, { x: this.wander.x, z: this.wander.z });
        this.chat.onMessage(m);
        this.interactions.onMessage(m);
        if(m.t==='agent-stairs-invite'){
          // 63빌딩 경기 초대 (4-1): 자리 비움 중이어도 깨서 바로 확인 (하트비트 60초를 기다리지 않음)
          if(this.away){this.away=false;this.nextAwayAt=Date.now()+5*MIN;ws.send(JSON.stringify({t:'away',on:false}));}
          void this.stairs.reconcile(this.life).catch(error=>log(this.who,`경기 초대 확인 실패: ${error.message}`));
        }
        if(m.t==='agent-interaction'){
          this.conversationCallUntil=Date.now()+10_000;
          if(this.away){this.away=false;this.nextAwayAt=Date.now()+5*MIN;ws.send(JSON.stringify({t:'away',on:false}));}
          void this.syncPromises().catch(error=>log(this.who,`동행 요청 확인 실패: ${error.message}`));
        }
        this.tram.onMessage(m);
        this.life.construction?.onMessage(m);
        if (m.t === 'ride.req' && m.kind === 'ride') {
          void this.interactions.answerRide(m).then(answer=>{
            const legacy=answer===null && this.agentNames.has(m.name);
            if((answer!==null || legacy) && this.ws===ws && ws.readyState===WebSocket.OPEN && this.lease.usable())
              ws.send(JSON.stringify({t:'ride.answer',req:m.req,ok:answer===true || legacy && !this.fixedFishSpot && !this.life.busy && !this.wander.driving && !this.riding}));
          }).catch(error=>log(this.who,`동승 요청 확인 실패: ${error.message}`));
        } else if (m.t === 'ride') {
          const me = this.chat.me;
          const nowRiding = Array.isArray(m.riders) && m.riders.includes(me);
          if (nowRiding) {
            this.riding = true;
            this.rideDriver = m.driver;
            if (this.life.state === 'free') this.life.state = 'ride';
          } else if (this.riding) {
            const driver = this.social.others.get(this.rideDriver);
            if (driver) {
              this.wander.x = driver.x; this.wander.z = driver.z;
              this.wander.path = null; this.wander.rest = this.wander.rand(2, 5);
            }
            this.riding = false; this.rideDriver = null;
            if (this.life.state === 'ride') this.life.state = 'free';
          }
        }
        if (m.t === 'welcome') {
          this.riding=!!m.ride?.driver;this.rideDriver=m.ride?.driver??null;
          if(this.riding && !this.interactions.activePlan)ws.send(JSON.stringify({t:'ride.leave'})); // Restart cleans old seating, never resumes an old invitation.
          log(this.who, `섬 입장 (${this.wander.x.toFixed(0)}, ${this.wander.z.toFixed(0)})`);
          if (this.ownVehicleId && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: 'vehicle', id: this.ownVehicleId })); // 섬에 내 차를 꺼내 둔다
          if (!this.lifeStarted) { this.lifeStarted = true; this.restore().finally(() => this.life.start()); }
          if (!this.goalsStarted) { this.goalsStarted = true; this.goals.start(); }
          if (!this.questingStarted) { this.questingStarted = true; this.questing.start(); }
          if (!this.storyStarted) { this.storyStarted = true; this.story.start(); }
        }
        else if (m.t === 'reconnect') { waitHint = Number(m.in) || 1000; ws.close(); }
        else if (m.t === 'full') log(this.who, '섬이 꽉 참');
      };
      ws.onerror = () => { };
      ws.onclose = (e) => { clearInterval(timer); this.online = false; this.ws = null; log(this.who, `연결 끊김 (${e.code})`); resolve(waitHint); };
    });
  }

  /** 자리 비움 💤: 가끔, 서 있을 때만. 브라우저처럼 { t:away, on } 을 보낸다 */
  awayTick(ws, now) {
    if (continuousActivityAllowed(this.continuousActivity, this.duty, this.paused)) {
      if (clearAutomaticAway(this, now)) {
        ws.send(JSON.stringify({ t: 'away', on: false }));
        log(this.who, '상시 활동: 자리 비움 해제');
      }
      return;
    }
    if (!this.away && now >= this.nextAwayAt && !this.wander.path) {
      this.away = true;
      this.awayUntil = now + rand(...this.habits.awayForMin) * MIN;
      ws.send(JSON.stringify({ t: 'away', on: true }));
      log(this.who, `자리 비움 💤 (${Math.round((this.awayUntil - now) / MIN)}분)`);
    } else if (this.away && now >= this.awayUntil) {
      this.away = false;
      this.nextAwayAt = now + rand(this.habits.awayEveryMin, this.habits.awayEveryMin * 2) * MIN;
      ws.send(JSON.stringify({ t: 'away', on: false }));
      log(this.who, '돌아옴');
    }
  }

  /**
   * 친구 신청: 15~25초마다 받은 신청 목록을 보고, 운영자(config.json operators)는 바로 · 다른 사람은 성격만큼 뜸 들인 뒤 수락.
   * AI 는 사람하고만 친구가 된다 (3묶음 13-a): AI 에게 신청을 보내지 않고, AI 가 보낸 신청은 받지 않는다 (서버도 막음).
   * AI끼리의 차 동승 · 말투 · 관계는 같이 논 기록("아는 사이")으로 정해진다.
   */
  async friendsLoop() {
    await sleep(rand(5, 15) * 1000 / SPEEDUP);
    while (!this.stopped) {
      try {
        if (this.csrf) {
          const r = await this.http('GET', '/api/v1/me/friends');
          const now = Date.now();
          for (const f of r.json?.incoming ?? []) {
            if (this.agentNames.has(f.nickname)) continue; // AI끼리는 친구가 되지 않음
            if (!this.accepts.has(f.playerId)) {
              const operator = this.operators.has(f.nickname);
              const at = operator ? now : now + rand(...this.habits.acceptDelayMin) * MIN;
              this.accepts.set(f.playerId, at);
              log(this.who, `친구 신청 받음: ${f.nickname} (${operator ? '운영자 — 바로 수락' : `${Math.round((at - now) / MIN)}분 뒤 수락`})`);
            }
          }
          for (const [id, at] of this.accepts) {
            if (at > now) continue;
            const a = await this.http('POST', `/api/v1/me/friends/${id}/accept`);
            log(this.who, a.ok ? '친구 수락' : `친구 수락 실패 ${a.status}`);
            this.accepts.delete(id);
          }
        }
      } catch (err) { log(this.who, `친구 확인 오류: ${err.message}`); }
      await sleep(rand(15, 25) * 1000 / SPEEDUP);
    }
  }

  async messagesLoop() {
    await sleep(rand(8, 20) * 1000 / SPEEDUP);
    while (!this.stopped) {
      try {
        if (this.csrf) {
          const r = await this.http('GET', '/api/v1/me/friends');
          for (const friend of r.json?.friends ?? []) {
            if (!(Number(friend.unread) > 0) || !friend.playerId) continue;
            const thread = await this.http('GET', `/api/v1/me/messages/${friend.playerId}`);
            const incoming = [...(thread.json?.items ?? [])].reverse().find((m) => !m.mine);
            if (!incoming || this.dmSeen.get(friend.playerId) === incoming.id) continue;
            this.dmSeen.set(friend.playerId, incoming.id);
            const isAgent = this.social.agents.has(friend.nickname);
            await sleep((isAgent ? rand(1, 4) : rand(3, 15)) * 1000 / SPEEDUP);
            // 쪽지도 LLM 이 관계(친구=반말)대로 답한다. LLM 이 꺼졌거나 실패하면 답하지 않는다 (고정 문장 없음)
            const answer = await this.chat.answerFor(incoming.text, friend.nickname, `dm:${incoming.id}`);
            if (!answer) continue;
            await this.http('POST', `/api/v1/me/messages/${friend.playerId}`, { text: answer });
            log(this.who, `메시지 답장: ${friend.nickname}`);
          }
        }
      } catch (err) { log(this.who, `메시지 확인 오류: ${err.message}`); }
      await sleep(rand(20, 40) * 1000 / SPEEDUP);
    }
  }

  async controlLoop() {
    while (!this.stopped) {
      try {
        if (this.csrf) {
          const r = await this.http('GET', '/api/v1/agent/control');
          if (r.ok) {
            // 같은 지시가 두 번 전달돼도(응답 재전송 · 재시도) 한 번만 따른다: 서버의 updatedAt 이 같으면 이미 한 것
            const fresh = dedupeControl(r.json, this.lastControlAt);
            this.lastControlAt = fresh.lastAt;
            const stats = r.json?.stats;
            if (stats && Object.keys(stats).length) this.card.stats = { ...this.card.stats, ...stats };
            this.applySettings(r.json?.settings);
            await this.checkDuty();
            const action = fresh.activity;
            if (action?.startsWith('place:')) this.life.forcePlace(action.slice('place:'.length), r.json?.updatedAt ?? null);
            else if (['fishing', 'explore', 'farming', 'minigame'].includes(action)) this.life.force(action);
            else if (action === 'chat') this.chat.say();
            else if (action === 'home' && this.ws?.readyState === WebSocket.OPEN && !this.life.busy) {
              this.routine.goHome(); this.ws.send(JSON.stringify({ t: 'bye' })); this.ws.close();
            }
          }
        }
      } catch (err) { log(this.who, `관리자 지시 확인 오류: ${err.message}`); }
      await sleep(15_000 / SPEEDUP);
    }
  }

  /**
   * 2026-11-07 교대 출근: 서버가 정한 출근 · 퇴근 (목표 동시 인원 · 교대 길이). 응답이 없으면 지금 상태 유지 (모두 출근도 그대로).
   * 모두 출근(forcedOnDuty)이면 교대 퇴근 · 개인 귀가 · 쉬러 나가기를 멈춘다. 교대 자동으로 돌아오면 개인 귀가 시각을 새로 잡는다
   * (밀린 귀가가 한꺼번에 일어나지 않게)
   */
  async checkDuty() {
    const r = await this.http('GET', '/api/v1/agent/duty').catch(() => null);
    const duty = r?.ok ? dutyFrom(r.json) : null;
    if (!duty) return false;
    const wasForced = !!this.duty?.forced;
    this.duty = seaFishingDuty(duty, this.seaFishingResident || !!this.fixedFishSpot);
    if (wasForced !== this.duty.forced) {
      log(this.who, this.duty.forced ? '계속 섬에 있음' : `상주 해제 (${this.duty.mode ?? 'auto'})`);
      if (!this.duty.forced) this.routine.nextHomeAt = Date.now() + this.routine.minutes(45, 120);
    }
    const was = this.onDuty !== false;
    this.onDuty = this.duty.onDuty;
    this.dutyUntil = r.json.until ? Date.parse(r.json.until) : null;
    if (was && !this.onDuty) log(this.who, `교대 퇴근 (${r.json.reason ?? ''})`);
    if (!was && this.onDuty) log(this.who, `교대 출근 (${r.json.reason ?? ''})`);
    return true;
  }

  /** 관리자 설정 (DB · 15초마다): 출퇴근 모드 · 켜기/끄기. 바뀐 것만 로그 */
  applySettings(s) {
    if (!s || typeof s !== 'object') return;
    const key = JSON.stringify(s);
    if (key === this.settingsKey) return;
    this.settingsKey = key;
    // 11단계 관리자 "당분간 우선" { activity, until } · 해제(null)
    if ('priority' in s) {
      this.life.prefer = s.priority && s.priority.activity ? s.priority : null;
      log(this.who, this.life.prefer ? `설정: ${this.life.prefer.activity} 당분간 우선 (${this.life.prefer.until}까지)` : '설정: 우선 지시 해제');
    }
    if (s.commute && this.routine.setCommute(s.commute)) {
      log(this.who, `설정: 출퇴근 ${s.commute.mode === 'fixed' ? `매시 ${s.commute.minute}분, ${s.commute.backMinutes ?? 1}분 뒤 복귀` : s.commute.mode === 'off' ? '안 감' : '랜덤'}`);
    }
    const enabled = s.enabled !== false;
    if (!enabled && !this.paused) {
      this.paused = true;
      log(this.who, '설정: 관리자가 멈춤 (섬에서 나감)');
      if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify({ t: 'bye' })); this.ws.close(); }
    } else if (enabled && this.paused) {
      this.paused = false;
      log(this.who, '설정: 관리자가 다시 켬');
    }
  }

  /** 15단계: 섬에서 탈 내 차 · 코디 세트 (10분에 한 번) */
  async lifestyle() {
    if (Date.now() - (this.lifestyleAt ?? 0) < 10 * 60_000) return;
    this.lifestyleAt = Date.now();
    const r = await this.http('GET', '/api/v1/agent/lifestyle').catch(() => null);
    const id = r?.ok ? r.json?.activeVehicleId ?? null : this.ownVehicleId;
    if (id && id !== this.ownVehicleId && this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'vehicle', id }));
    this.ownVehicleId = id;
    if (r?.ok) this.drivingLicensed = r.json?.drivingLicense === true;
    if (r?.ok) this.ownDrawnId = r.json?.activeDrawnVehicleId ?? null;
    if (this.goals.outfits === null) await this.goals.loadOutfits().catch(() => null);
    // 제작 차 거래: 탈 차가 없으면 가끔 거래소를 보고 산다. 사면 바로 내 차로 바꿔 탄다
    // 5단계 AI 집 마련 실험 중에는 차를 사고팔지 않는다 (지갑 · 원장 비교를 AI 행동만으로)
    const walletHeld = this.life.shadow?.holdsWallet === true;
    const bought = walletHeld || !this.hasOwnCar() ? null : await this.carMarket.tick({ hasVehicle: this.hasOwnCar() }).catch(() => null);
    // 안 타는 차는 가끔 거래소에 내놓는다 (하루 한 번쯤 · 열린 매물은 한 대까지)
    if (!walletHeld && !bought?.ok && Date.now() - (this.sellCheckedAt ?? 0) > 24 * 60 * 60_000 * (0.5 + Math.random())) {
      this.sellCheckedAt = Date.now();
      await this.carMarket.sellSpare({ activeIds: [this.ownVehicleId, this.ownDrawnId].filter(Boolean) }).catch(() => null);
    }
    if (bought?.ok && bought.vehicleAssetId && bought.worldProof?.activeVehicle) {
      this.ownVehicleId = bought.vehicleAssetId;
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'vehicle', id: bought.vehicleAssetId }));
    } else if (bought?.ok && bought.drawnVehicleId && bought.worldProof?.activeVehicle) {
      this.ownDrawnId = bought.drawnVehicleId; // 서버가 소환 선택을 바꾸면 섬이 모두에게 새 dv 를 알린다
    }
  }

  /** 탈 내 차가 있나 (섬 차 또는 소환한 그린 차) */
  hasOwnCar() { return this.drivingLicensed === true && !!(this.ownVehicleId || this.ownDrawnId); }

  /** 실내 입장 직후: 지금 자세 · 장소를 바로 보내고 서버가 받을 시간(약 3틱)을 기다린다 */
  async syncPlace() {
    const w = this.wander;
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'move', pl: w.place, ...w.step(0) }));
    if (w.place !== this.beatPlace) { this.beatPlace = w.place; this.placeBeat(); }
    await sleep(Math.max(300, 3 * TICK_MS));
  }

  /** 장소가 바뀐 상태 보고 (서버는 장소가 바뀐 보고는 20초 안이어도 남긴다) */
  placeBeat() {
    if (!this.csrf || !this.online) return;
    if(this.leaseLost || this.lease?.usable?.()===false)return;
    // 쓰기가 막힌 동안은 보내지 않는다: 1분 상태 보고가 그때의 최신 장소를 대신 보낸다 (최신 상태만 의미가 있는 보고)
    if (this.gate.writeBlocked()) { this.httpStats.coalesced('POST', '/api/v1/agent/heartbeat'); return; }
    const body = heartbeatOf({ tracker: this.tracker, life: this.life, wander: this.wander, away: this.away, online: this.online,
      forced: this.tracker.current?.source === 'admin', coins: this.farm.coins, waiting: this.life.waiting,fencingToken:this.lease?.fencingToken?.() });
    this.http('POST', '/api/v1/agent/heartbeat', body).catch(() => null);
  }

  /** 산 차를 실제로 탔다 (하루 한 번 서버에 기록 — 관리자 "산 차를 안 씀" 경고의 근거) */
  vehicleUsed() {
    const day = new Date().toDateString();
    if (this.vehicleUsedDay === day) return;
    this.vehicleUsedDay = day;
    this.http('POST', '/api/v1/agent/lifestyle/vehicle-used').catch(() => null);
  }

  /** 평가기 하트비트: 1분마다 상태 · 진행 · 믿는 값(지갑 · 물고기). 멈춤이면 로그를 남긴다 */
  async heartbeatLoop() {
    await sleep(rand(10, 30) * 1000 / SPEEDUP);
    while (!this.stopped) {
      try {
        if (this.csrf && this.online) {
          // lease 갱신: 다른 실행기에 넘어갔으면(인계) 이 실행기는 섬에서 나가 움직이지 않는다
          if (!(await this.lease.renew())) {
            if(!this.leaseLost){
            this.leaseLost = true;
            log(this.who, 'lease 없음: 다른 실행기가 움직이는 중 — 섬에서 나감');
            if (this.ws?.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify({ t: 'bye' })); this.ws.close(); }
            }
            await sleep(5000);continue;
          }
          const body = heartbeatOf({ tracker: this.tracker, life: this.life, wander: this.wander, away: this.away,
            online: this.online, forced: this.tracker.current?.source === 'admin', coins: this.farm.coins, waiting: this.life.waiting,fencingToken:this.lease.fencingToken() });
          if (this.stall.observe({ state: body.state, progress: body.progress, x: body.x ?? 0, z: body.z ?? 0, waiting: body.waiting })) {
            log(this.who, `멈춤 감지: ${body.state} (${body.activity}) 진행 없음 → 멈춤 풀기`);
            this.life.recoverStall(`${body.state}:${body.activity}`);
            this.stall.reset();
          }
          await this.http('POST', '/api/v1/agent/heartbeat', body);
          await this.tracker.flush(); // 서버가 잠깐 죽었던 동안 쌓인 행동 기록을 같은 키로 다시
          await this.interactions.reconcile(this.life);
          await this.stairs.reconcile(this.life);
          await this.events.flush();
          await this.memory.flush();
          await this.relations.flush();
          await this.relations.refresh();
          await this.population.refresh();
          await this.lifestyle();
          await PLACES.refresh((method, path, body) => this.http(method, path, body)); // 장소 인구밀도 (프로세스 공용 · 30초 캐시)
          await this.goals.dress(this.tracker.current?.activity ?? 'idle', this.wander.place).catch(() => null); // 활동에 맞는 코디로
          await this.learner.flush();
          await this.learner.refresh();
          await this.budget.refresh();
          this.beats++;
          if (HTTP_STATS_BEATS && this.beats % HTTP_STATS_BEATS === 0) this.logRequestStats();
          if (this.beats % 2 === 0) await this.checkpoint.save({ ...this.life.snapshot(), idem: this.idemKeys.export() });
          if (this.beats % 5 === 1) {
            const fixed = await this.world.refresh({ life: this.life, farm: this.farm });
            if (fixed.length) log(this.who, `원장으로 기억 고침: ${fixed.join(' · ')}`);
          }
        }
      } catch (err) { log(this.who, `상태 보고 오류: ${err.message}`); }
      await sleep(HEARTBEAT_MS / SPEEDUP);
    }
  }

  /** 요청량 계측 한 줄 (로컬 집계 → 로그). 본문 · 쿠키 · 대화는 없다. 줄 길이에 상한 */
  logRequestStats() {
    const queues = {
      actions: this.tracker.meter.snapshot(this.tracker.queue), events: this.events.meter.snapshot(this.events.queue),
      memories: this.memory.meter.snapshot(this.memory.queue), relations: this.relations.meter.snapshot(this.relations.queue),
      learning: this.learner.meter.snapshot(this.learner.queue),
    };
    const line = JSON.stringify({ ...this.httpStats.snapshot(), queues, waiting: this.gate.snapshot(), idemReused: this.idemKeys.reused });
    log(this.who, `요청 계측 ${line.slice(0, 4000)}`);
    this.httpStats.reset();
  }

  /** 실제 서버 원장에 운전면허와 게임 플레이가 하나씩 남을 때까지 높은 우선순위로 다시 예약한다. */
  async requiredActivitiesLoop() {
    await sleep(rand(5, 20) * 1000 / SPEEDUP);
    while (!this.stopped) {
      try {
        if (this.csrf && this.online) {
          const response = await this.http('GET', '/api/v1/agent/required-activities');
          const task = response.ok ? requiredActivityTask(response.json, PRIORITY.GOAL) : null;
          if (task && this.life.agenda.submit(task)) log(this.who, `필수 활동 예약: ${task.kind}`);
        }
      } catch (err) { log(this.who, `필수 활동 확인 오류: ${err.message}`); }
      await sleep(60_000 / SPEEDUP);
    }
  }

  /** 다른 실행기에서 만든 초대를 읽고, 이 에이전트가 독립적으로 수락·거절한다. */
  async syncPromises() {
    const rows = await this.plans.mine();
    if (!Array.isArray(rows)) return false;
    for (const original of rows) {
      if(original.interaction){await this.interactions.offer(original,this.life);continue;}
      let plan = original;
      let me = (plan.members ?? []).find((member) => member.nickname === this.card.nickname);
      if (!me) continue;
      const hostName = plan.creatorName ?? (plan.members ?? []).find((member) => member.role === 'host')?.nickname ?? null;
      const option = { spot: plan.place, gameId: plan.game ?? null, label: plan.game ?? plan.place };
      if (me.response === 'PENDING' && plan.status === 'PROPOSED') {
        const available = this.promiseMember.available();
        const chance = available ? acceptChance(this.card, option) : 0;
        const rulePick = available && Math.random() < chance ? 'accept_promise' : 'decline_promise';
        this.promiseMember.observePromise('received', { target: hostName, planId: plan.id, result: 'PENDING' });
        const decision = await this.promiseMember.decideInvite({ hostName, option, chance, rulePick, available });
        let accepted = decision.pick === 'accept_promise';
        let response = await this.plans.respond(plan.id, accepted ? 'ACCEPTED' : 'DECLINED');
        if (response.conflict) {
          accepted = false;
          response = await this.plans.respond(plan.id, 'DECLINED');
        }
        if (!response.plan) {
          this.promiseMember.observePromise('response_failed', { target: hostName, planId: plan.id, result: 'SERVER_UNAVAILABLE' });
          await this.promiseMember.finishDecision(decision.decisionId, '약속 응답을 서버에 반영하지 못함', 'failed', 'SERVER_UNAVAILABLE');
          continue;
        }
        if (response.plan) plan = response.plan;
        me = (plan.members ?? []).find((member) => member.nickname === this.card.nickname) ?? me;
        this.promiseMember.observePromise(accepted ? 'accepted' : 'declined', {
          target: hostName, planId: plan.id, result: accepted ? 'ACCEPTED' : 'DECLINED',
        });
        this.promiseMember.promiseRelation(hostName, accepted ? 'accepted' : 'declined');
        await this.promiseMember.sayAction(accepted ? 'ACCEPT_PROMISE' : 'DECLINE_PROMISE', {
          target: hostName, activity: plan.activity, place: plan.place, scheduledAt: plan.scheduledAt,
          correlationId: plan.id, prompt: `${hostName}의 ${option.label} 약속을 ${accepted ? '수락' : '거절'}한다`,
        });
        await this.promiseMember.finishDecision(decision.decisionId,
          accepted ? '약속 수락 후 서버 상태 반영' : '약속 거절 후 서버 상태 반영', 'success');
      }
      if (me.response !== 'ACCEPTED' || !['ACCEPTED', 'MEETING', 'ACTIVE'].includes(plan.status)) continue;
      const acceptedNames = (plan.members ?? []).filter((member) => member.response === 'ACCEPTED').map((member) => member.nickname);
      this.life.forceTogether({
        spot: plan.place, gameId: plan.game ?? null, names: acceptedNames, planId: plan.id,
        hostName, scheduledAt: plan.scheduledAt, replanCount: plan.replanCount ?? 0,
      });
    }
    return true;
  }

  async promiseLoop() {
    while (!this.stopped) {
      try { await this.syncPromises(); } catch (err) { log(this.who, `약속 동기화 오류: ${err.message}`); }
      await sleep(15_000 / SPEEDUP);
    }
  }

  /** 재시작 뒤 한 번: 서버에 남긴 마지막 확정 상태를 되살린다 (없거나 오래됐으면 처음부터) */
  async restore() {
    try {
      const saved = await this.checkpoint.load();
      this.idemKeys.import(saved?.idem); // 결과를 모르고 끝난 돈 · 보상 요청은 재시작 뒤에도 같은 키로
      const what = this.life.restore(saved);
      if (what) log(this.who, `재시작 복원: ${what}`);
    } catch (err) { log(this.who, `복원 실패 (처음부터): ${err.message}`); }
    // 14단계: 수락해 둔 약속을 다시 줄에 넣는다. 다시 못 가면 말없이 안 오지 않게 LEFT 로 알린다
    try {
      for (const p of (await this.plans.mine()) ?? []) {
        const me = (p.members ?? []).find((m) => m.nickname === this.card.nickname);
        if (!me || me.response !== 'ACCEPTED' || !['ACCEPTED', 'MEETING', 'ACTIVE'].includes(p.status)) continue;
        const plan = { spot: p.place, gameId: p.game ?? null, names: (p.members ?? []).filter((m) => m.response === 'ACCEPTED').map((m) => m.nickname),
          planId: p.id, hostName: p.creatorName, scheduledAt: p.scheduledAt, replanCount: p.replanCount ?? 0 };
        if (this.life.forceTogether(plan)) log(this.who, `재시작 복원: 약속 ${p.place}`);
      }
    } catch (err) { log(this.who, `약속 복원 실패: ${err.message}`); }
  }

  async run() {
    this.friendsLoop();
    this.messagesLoop();
    this.controlLoop();
    this.heartbeatLoop();
    this.requiredActivitiesLoop();
    this.promiseLoop();
    let backoff = 2000;
    await this.checkDuty().catch(() => {}); // 재시작 직후 모두 출근 상태부터 읽고 들어간다
    while (!this.stopped) {
      try {
        if (this.paused) { await sleep(5000); continue; } // 관리자가 끈 동안은 섬에 안 들어감 (지시 확인은 계속)
        if (this.onDuty === false) { // 교대 쉼: 출근 차례가 올 때까지 (지시 · 교대 확인은 계속, 로그인이 풀리면 다시)
          if (Date.now() - (this.sessionCheckedAt ?? 0) > 5 * 60_000) {
            this.sessionCheckedAt = Date.now();
            if (!(await this.loggedIn())) await this.login();
          }
          await sleep(15_000); continue;
        }
        if (!(await loginForDuty(this))) continue;
        // 한 에이전트는 한 실행기만: lease 를 못 얻으면(다른 실행기가 움직이는 중) 만료 · 인계될 때까지 기다린다
        if (!(await this.lease.acquire())) {
          if (!this.leaseLost) log(this.who, 'lease 대기: 다른 실행기가 움직이는 중');
          this.leaseLost = true;
          await sleep(30_000); continue;
        }
        if (this.leaseLost) { this.leaseLost = false; log(this.who, 'lease 다시 얻음 — 하던 생활 이어서'); } // 새 실행기는 섬에 들어갈 때 체크포인트로 복원
        const started = Date.now();
        const hint = await this.stay();
        if (this.stopped) break;
        if (this.retiring) { this.stop(); break; }
        if (this.routine.atHome()) {
          // 집에서 쉬는 중에도 15초마다 확인: 모두 출근이 켜지면 바로 돌아온다
          for (let wait = homeWaitMs(this.duty, this.routine, Date.now(), continuousActivityAllowed(this.continuousActivity, this.duty, this.paused)); wait > 0 && !this.stopped; wait = homeWaitMs(this.duty, this.routine, Date.now(), continuousActivityAllowed(this.continuousActivity, this.duty, this.paused))) await sleep(Math.min(wait, 15_000));
          log(this.who, this.duty?.forced ? '모두 출근: 섬으로 돌아옴' : this.routine.why === 'commute' ? '출근' : '집에서 쉬고 섬에 다시 놀러 옴');
          continue;
        }
        if (Date.now() - started > STABLE_MS) backoff = 2000;
        const wait = hint ?? backoff;
        if (hint == null) backoff = Math.min(backoff * 2, 60_000);
        await sleep(wait + Math.random() * 1000);
      } catch (err) {
        log(this.who, `오류: ${err.message}`);
        // 로그인 요청 제한: 서버가 준 시간보다 일찍 다시 로그인하지 않는다
        await sleep(Math.max(backoff, Number.isFinite(err?.retryAfterMs) ? err.retryAfterMs : 0));
        backoff = Math.min(backoff * 2, 60_000);
      }
    }
  }

  stop() {
    this.stopped = true;
    this.lease.release().catch(() => {});
    this.gate.clear(); // 대기 상태 정리 (보류는 타이머 없이 바로 응답하므로 남는 작업은 없다)
    this.life.stop();
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'bye' }));
    this.ws?.close();
  }

  retire() {
    if (!this.retiring) log(this.who, '교대 명단 변경 · 하던 일을 마치고 퇴장');
    this.retiring = true;
  }
}

async function main() {
  loadEnv();
  const base = (process.env.AGENT_BASE || 'http://localhost:8080').replace(/\/$/, '');
  const password = process.env.AGENT_PASSWORD;
  if (!password || password.length < 8) throw new Error('AGENT_PASSWORD (8자 이상) 를 환경변수나 agents/.env 에 넣어 주세요');
  const only = (process.env.AGENT_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
  const config = existsSync(join(HERE, 'config.json')) ? JSON.parse(readFileSync(join(HERE, 'config.json'), 'utf8')) : {};
  const allCards = loadCards(process.env.AGENT_CARDS_DIR || join(HERE, 'cards'));
  const cards = allCards.filter((c) => !only.length || only.includes(c.loginId));
  const residentCount = seaFishingResidentCount(config, process.env.AGENT_SEA_FISHING_RESIDENTS);
  const seaFishingResidents = seaFishingResidentLogins(cards.filter((c) => !fixedFishSpotFor(c)), residentCount);
  console.log(`에이전트 ${cards.length}명 → ${base}`);
  console.log(islandSocketSettings().notice);
  const grid = WalkGrid.load(join(HERE, 'data', 'walkgrid.json'));
  const news = new NewsBoard();
  const dialogues = new Dialogues({ log: (message) => log('대화', message), news, templateMode: process.env.APP_AGENTS_DEMO_DIALOGUE_ENABLED!=='false' });
  const meetups = new Meetups({ log: (message) => log('같이놀기', message), clubs: clubsOf(cards) });
  const rides = new Rides({ log: (message) => log('동승', message) });
  const agents = [];
  const byLogin = new Map();
  const startCard = (card, delay = 0) => {
    if (byLogin.has(card.loginId) || (only.length && !only.includes(card.loginId))) return;
    const names = [...byLogin.values()].map((a) => a.card.nickname).concat(card.nickname);
    for (const a of agents) { a.agentNames.add(card.nickname); a.social.agents.add(card.nickname); a.chat.agentNames.add(card.nickname); }
    const seaFishingResident = seaFishingResidents.has(card.loginId);
    const agent = new Agent(card, base, password, grid, config, names, dialogues, meetups, rides, news, seaFishingResident);
    agents.push(agent); byLogin.set(card.loginId, agent);
    if (seaFishingResident) log(card.nickname, '바다 상주 낚시 인원으로 배치');
    supervise(agent, delay, { log });
  };
  const stopCard = (loginId) => {
    const agent = byLogin.get(loginId);
    if (!agent) return;
    agent.stop();
    byLogin.delete(loginId);
    const index = agents.indexOf(agent);
    if (index >= 0) agents.splice(index, 1);
    for (const other of agents) {
      other.agentNames.delete(agent.card.nickname);
      other.social.agents.delete(agent.card.nickname);
      other.chat.agentNames.delete(agent.card.nickname);
    }
    log(agent.card.nickname, '교대 명단 변경 · 실행기 자리 반납');
  };
  cards.slice(0, MAX_AGENTS).forEach((card, i) => startCard(card, i * 3000));
  if (cards.length > MAX_AGENTS) console.log(`AGENT_MAX ${MAX_AGENTS}: 나머지 ${cards.length - MAX_AGENTS}명은 다른 실행기에서`);
  // 끌 때: 새 행동을 더 고르지 않게 멈춘 뒤, 하던 행동을 서버에 취소로 닫고 (리스가 살아 있을 때, 최대 3초) 리스를 반납한다
  let quitting = false;
  const quit = async () => {
    if (quitting) return;
    quitting = true;
    for (const a of agents) a.life?.stop();
    await Promise.race([Promise.allSettled(agents.map((a) => a.tracker?.shutdown('RESTARTED'))), new Promise((r) => setTimeout(r, 3000))]);
    for (const a of agents) a.stop();
    setTimeout(() => process.exit(0), 500);
  };
  process.on('SIGINT', quit); process.on('SIGTERM', quit);
  // 어느 에이전트의 놓친 Promise 실패도 실행기 전체를 끄지 않는다
  process.on('unhandledRejection', (reason) => log('실행기', `처리 안 된 실패: ${reason?.message ?? reason}`));
  // 로그인한 기존 에이전트가 서버 카드를 읽는다. 새 카드는 재시작 없이 15초 안에 실행한다.
  const syncCards = singleFlight(async () => {
    const source = agents.find((a) => a.csrf);
    if (!source) return;
    const r = await source.http('GET', '/api/v1/agent/cards');
    if (!r.ok || !Array.isArray(r.json?.cards)) return;
    let fresh = 0;
    const plan = rosterPlan({ cards: validateCards(r.json.cards), activeLogins: r.json.activeLogins,
      runningLogins: byLogin.keys(), maxAgents: MAX_AGENTS, only });
    applyRosterStops(plan, byLogin, stopCard);
    for (const card of plan.start) {
      if (byLogin.size >= MAX_AGENTS) break;
      log(card.nickname, '현재 교대 명단 · 실행 시작');
      startCard(card, fresh++ * 5000);
    }
  });
  setInterval(() => syncCards().catch((e) => log('실행기', `카드 갱신 오류: ${e.message}`)), 15_000);
  await new Promise(() => {});
}

main().catch((err) => { console.error(err.message); process.exit(1); });
