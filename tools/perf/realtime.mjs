// ============================================================
//  실시간 부하 시나리오 (서버 다듬기 S0 · 설계 docs/designs/server-scale-and-admin.md E-2)
//
//  loadtest.mjs --scenario A|C|D|E|F 로 부른다. 생성(차 만들기) 흐름은 돌리지 않는다.
//    A  섬 단독        N명 섬 접속, 0.1초마다 이동 (--moving 1 = 전원 이동, 0.5 = 절반)
//    C  섬 + 게임방    A + 축구 · 서바이벌 · 카트 방 (--rooms soccer:2,survival:2,kart:2). 방 인원(방당 2명)은 섬 인원과 별개
//    D  느린 클라이언트 A + 받기를 안 읽는 봇 --slow 명 (TCP 를 멈춰 둔다. 2초마다 keepalive 는 보냄)
//    F  백그라운드 흉내 봇 절반이 --silent 초 동안 아무것도 안 보냄 (받기는 계속). 서버가 끊으면 1초 뒤 다시 붙음
//    E  접속 폭주      --burst 초 안에 N명 가입 · 로그인 · 입장 API · 섬 입장 (S12). --base2 · --switch-at 이면 그 초에 첫 서버를 정상 종료하고
//                     {t:reconnect} 대로 둘째 서버에 resume 으로 다시 붙음 → tools/perf/run-switch.sh. 모든 시나리오에 API 응답시간(api) 기록
//
//  봇 위치 (--spread): grid = 예전(S0 · S1) 30m 네모 안에 모두 모임 (거리 거르기에는 최악 — 모두가 가까움)
//                     clusters = 섬 곳곳 모임 8곳 + 흩어진 사람 (서버 다듬기 S5, 아래 SPOTS · 결과 문서에 분포 기록)
//  프로토콜 (--proto, 서버 다듬기 S6): v1 = JSON (기본, 예전 판과 같음) · v2 = 바이너리 (hello v:2, state 바이너리 · move 9B)
//                                   mixed = 짝수 봇 v2 · 홀수 봇 v1 (한 섬에 섞임)
//  봇은 모두 회원(가입 · 로그인 세션)이다. 위치 전송 규칙은 브라우저 net.js 와 같다 (바뀌면 0.1초마다, 아니면 2초마다).
//
//  측정 (서버 actuator, 첫 봇의 로그인 세션으로 읽음 — S0 에서 넣은 지표):
//    tick.lag / tick.time p99 (게임별, Micrometer 최근 약 2분 창) · ws.sent.bytes(섬 송신 바이트, 초당으로 환산)
//    ws.server.closed{reason} · ws.send.limit · process.cpu.usage · heap · GC 뒤 살아 있는 데이터 · GC pause
//  측정 (봇 쪽): 받은 바이트 · 초당 state 수 (섬이 멈추면 줄어든다) · 서버가 끊은 소켓 · 본 leave / join 방송
//
//  로컬에서 잰 숫자는 로컬 숫자다. 부하 발생기와 서버가 같은 PC 에서 CPU 를 나눠 쓴다.
//
//  운영(EC2) 판 (1025 TODO 14번, docs/perf/EC2-부하테스트.md):
//    --base https://… 면 wss 로 붙는다 (느린 봇도 TLS).
//    --bot-prefix p  봇 아이디를 p + 역할 + 번호로 고정 (다시 돌리면 같은 계정 재사용 · 끝나고 한 번에 지우기). 먼저 로그인, 없을 때만 가입
//    --login-per-min n  분당 로그인할 봇 수 (운영은 IP 당 POST 60회/분 제한 — 가입 + 로그인이면 25, 재사용이면 50 이하)
//    --metrics-base url  서버 지표(actuator)를 읽을 주소. 운영은 밖에서 안 열려 있으니 SSH 터널(-L) 로 연 로컬 주소
//    --bot-name bot  섬 봇 닉네임을 bot1 · bot2 … 로 (게임방 · 느린 봇은 botg1 · bots1 …). 아이디는 --bot-prefix 그대로
//    --bot-from n    닉네임 번호 시작 (기본 1). PC 여러 대면 PC2 는 --bot-from 35 처럼 겹치지 않게
//    --id-from n     --bot-prefix 아이디 번호 시작 (기본 0). 10명씩 따로 띄울 때 묶음마다 겹치지 않게 (예: 0 · 10 · 20 …)
//    --stop-file f   이 파일이 생기면 그때 정상 종료 (결과는 그대로 남김). 단계 부하에서 묶음을 하나씩 내보낼 때
//    --live          5초마다 봇당 state/s 를 한 줄씩 출력 (끝나기 전에 끊김을 보려고)
//    --no-metrics    서버 지표를 안 읽음 (지표는 묶음 하나만 읽으면 됨)
//    --event         이벤트 장면 (docs/perf/EC2-이벤트부하-실험설계.md): 봇 --crowd(0.7) 은 광장(0,0 반지름 30m)에 모임 ·
//                    채팅 15~30초마다 ([부하테스트] 문구, --swear 0.15 는 욕설) · 이모트 10~20초마다 · 봇 10% 는 1~2분마다 가게에 20초 들어갔다 나옴
//    --battle n      배틀로얄 연습방 n 개 (실제 사용자 1명 + 서버 AI 7명인 A 시나리오). 끝나면 다시 엶
//    --battle-network n  방마다 고유 계정과 실제 WebSocket 8개를 쓰는 B 시나리오. --battle-visibility public|private
//    --guard         150명 실험(문종빈/1108/4) 중단 기준: 오류율 5%·API p95 5초 2구간 연속, CPU 95% 5분, DB pool timeout,
//                    서버 재시작 · 응답 없음 · heap 98% 면 그 자리에서 멈추고 summary.abort 에 이유 · 시각을 남김 (agent-society.mjs stopReason)
//    --api-every s   섬 봇마다 s초(±50%)마다 입장 API 4개(me · wallet · worlds · island)를 다시 불러 정상 구간에도 API 응답시간이 쌓이게 함
//  150명 실험 지표 (모든 시나리오): Hikari active · pending · timeout, 서버 uptime(재시작), heap 최대값,
//    E 는 burst.onlineAllMs (N명 모두 welcome 까지) · burst.recoveryMs (모두 들어온 뒤 pending 0 · CPU 80% 미만이 15초 이어질 때까지)
// ============================================================
import { connect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { randomBytes } from 'node:crypto';
import { writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { cpus } from 'node:os';
import { encodeMove } from '../../frontend/src/game/netWire.js';
import { stopReason } from './agent-society.mjs';
import { BATTLE_NETWORK_DEFAULT_CLIENTS_PER_ROOM, createBattleNetworkStats, expandBattleNetworkMix, parseBattleNetworkMix, runBattleNetworkRoom, validateBattleNetworkOptions } from './battle-network.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

export function seededRandom(seed) {
  let a = Number(seed) >>> 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export async function runRealtime(args) {
  const BASE = args.base ?? 'http://localhost:18080';
  const SCEN = String(args.scenario).toUpperCase();
  if (!['A', 'C', 'D', 'E', 'F'].includes(SCEN)) throw new Error(`--scenario 는 A|C|D|E|F (받은 값 ${SCEN})`);
  const USERS = Number(args.users ?? 25);
  const SEED = Number(args.seed ?? 20261109);
  const rng = seededRandom(SEED);
  const DURATION_S = Number(args.duration ?? 150);
  const WARMUP_S = Number(args.warmup ?? 15);
  const MOVING = Number(args.moving ?? 1);
  const SPREAD = String(args.spread ?? 'grid');
  if (!['grid', 'clusters'].includes(SPREAD)) throw new Error(`--spread 는 grid|clusters (받은 값 ${SPREAD})`);
  const PROTO = String(args.proto ?? 'v1');
  if (!['v1', 'v2', 'mixed'].includes(PROTO)) throw new Error(`--proto 는 v1|v2|mixed (받은 값 ${PROTO})`);
  const ROOMS = SCEN === 'C' ? parseRooms(args.rooms ?? 'soccer:2,survival:2,kart:2') : [];
  const SLOW = SCEN === 'D' ? Number(args.slow ?? 5) : 0;
  const SILENT_S = Number(args.silent ?? 60);
  const LABEL = args.label ?? `${SCEN}-${USERS}`;
  const OUT = args.out;
  const MD = args.md;
  const RUN = Date.now().toString(36).slice(-5);
  const WS_BASE = BASE.replace(/^http/, 'ws');
  const BOT_PREFIX = args['bot-prefix'] && args['bot-prefix'] !== 'true' ? String(args['bot-prefix']) : '';
  const BOT_NAME = args['bot-name'] && args['bot-name'] !== 'true' ? String(args['bot-name']) : '';
  const BOT_FROM = Number(args['bot-from'] ?? 1);
  const ID_FROM = Number(args['id-from'] ?? 0);
  const STOP_FILE = args['stop-file'] && args['stop-file'] !== 'true' ? String(args['stop-file']) : '';
  const LIVE = args.live === 'true';
  const NO_METRICS = args['no-metrics'] === 'true';
  const EVENT = args.event === 'true';
  const CROWD = Number(args.crowd ?? 0.7);
  const SWEAR = Number(args.swear ?? 0.15);
  const CHAT = args['no-chat'] !== 'true'; // --no-chat: 이벤트에서 채팅만 끔 (AI 필터 몫을 따로 보려고)
  const BATTLE = Number(args.battle ?? 0);
  const BATTLE_NETWORK_REQUESTED = Number(args['battle-network'] ?? 0);
  const BATTLE_VISIBILITY = String(args['battle-visibility'] ?? 'private');
  // Network battle shape: 2..8 real clients, solo or two teams, optional asymmetric team one.
  const BATTLE_PLAYERS_PER_ROOM = Number(args['battle-players-per-room'] ?? BATTLE_NETWORK_DEFAULT_CLIENTS_PER_ROOM);
  const BATTLE_GAME_MODE = String(args['battle-game-mode'] ?? 'solo');
  const BATTLE_TEAM_ONE = Number(args['battle-team-one'] ?? (BATTLE_GAME_MODE === 'team' ? Math.floor(BATTLE_PLAYERS_PER_ROOM / 2) : 0));
  const BATTLE_MIX = parseBattleNetworkMix(args['battle-network-mix']);
  if (BATTLE_MIX.length && BATTLE_NETWORK_REQUESTED) throw new Error('--battle-network and --battle-network-mix are mutually exclusive');
  const BATTLE_ROOM_SPECS = BATTLE_MIX.length ? expandBattleNetworkMix(BATTLE_MIX)
    : Array.from({ length: BATTLE_NETWORK_REQUESTED }, () => ({ players: BATTLE_PLAYERS_PER_ROOM, gameMode: BATTLE_GAME_MODE, teamOnePlayers: BATTLE_TEAM_ONE }));
  const BATTLE_NETWORK = BATTLE_ROOM_SPECS.length;
  const BATTLE_NETWORK_ACCOUNTS = BATTLE_ROOM_SPECS.reduce((sum, shape) => sum + shape.players, 0);
  validateBattleNetworkOptions(BATTLE_NETWORK, BATTLE_VISIBILITY, BATTLE_PLAYERS_PER_ROOM, BATTLE_GAME_MODE, BATTLE_TEAM_ONE);
  const LOGIN_PER_MIN = Number(args['login-per-min'] ?? 0);
  const GUARD = args.guard === 'true';
  const API_EVERY_S = Number(args['api-every'] ?? 0);
  const METRICS_BASE = args['metrics-base'] && args['metrics-base'] !== 'true' ? String(args['metrics-base']) : null;
  // E 접속 폭주 (S12): --burst 초 안에 고르게 로그인 · 입장. --base2 가 있으면 --switch-at 초에 첫 서버를 정상 종료(/actuator/shutdown)
  //   → 첫 서버가 보낸 {t:reconnect,in} 대로 in ms 뒤 base2(같은 DB · 같은 ISLAND_RESUME_SECRET) 로 resume:true 다시 붙음 (배포 전환 흉내)
  const BURST_S = Number(args.burst ?? 30);
  const BASE2 = args.base2 && args.base2 !== 'true' ? args.base2 : null;
  const SWITCH_AT_S = Number(args['switch-at'] ?? 90);
  let switched = false;
  const wsBase = () => (switched && BASE2 ? BASE2 : BASE).replace(/^http/, 'ws');
  const metricBase = () => (switched && BASE2 ? BASE2 : (METRICS_BASE ?? BASE));

  let stopAt = 0;
  const running = () => Date.now() < stopAt;
  let measureFrom = Infinity; // 정상 상태 구간 시작 (모두 들어오고 WARMUP 뒤)
  let silentUntil = 0;

  const c = {
    signupFail: 0, wsOpened: 0, wsFailed: 0, closedByServer: 0, closeCodes: {},
    bytes: 0, msgs: 0, stateMsgs: 0, rosterMsgs: 0, reconnects: 0,
    proto: { v1: { bots: 0, bytes: 0, binary: 0, welcomeV2: 0 }, v2: { bots: 0, bytes: 0, binary: 0, welcomeV2: 0 } },
    leaveSeen: 0, leaveIds: new Set(), joinSeen: 0, byeReasons: {},
    rooms: { created: 0, failed: 0, failures: {}, started: 0, finished: 0, bytes: 0, msgs: 0, denied: 0 },
    // 이벤트: 채팅 보낸 수 · 내 채팅이 돌아온 수 · 걸린 ms · 서버가 거절한 이유 · 이모트 · 장소 바꿈
    chat: { sent: 0, swear: 0, echoed: 0, censored: 0, ms: [], muted: {}, emotes: 0, places: 0 },
    battle: { created: 0, failed: 0, failures: {}, started: 0, finished: 0, msgs: 0, bytes: 0 },
    battleNetwork: Object.assign(createBattleNetworkStats(BATTLE_NETWORK, BATTLE_MIX.length ? 0 : BATTLE_PLAYERS_PER_ROOM, BATTLE_MIX.length ? 'mixed' : BATTLE_GAME_MODE, BATTLE_MIX.length ? 0 : BATTLE_TEAM_ONE), {
      accounts: BATTLE_NETWORK_ACCOUNTS,
      shapes: BATTLE_MIX.length ? BATTLE_MIX : undefined,
    }),
    slow: { opened: 0, closed: 0, failed: 0 },
    // E: 입장(로그인 시작 → welcome) · 다시 붙기(reconnect 받음 → 새 서버 welcome) ms, 알림 있는 join(q 없음) · 조용한 join(q:true)
    e: { enterMs: [], welcomed: new Set(), onlineAllAt: null, reconnectMsgs: 0, reconnectMs: [], movedWithoutMsg: 0, joinLoud: 0, joinQuiet: 0, leaveDuringSwitch: 0 },
  };
  // 정상 봇(조용하지 않고 느리지 않은)이 5초마다 받은 state 수 → 섬 업데이트 빈도
  const windows = [];
  let windowState = 0;
  // API 응답시간 (S12 · E-4 "API p95 1초 미만"): 이름별 ms 목록 · 실패 수
  const apiLat = {};
  async function timed(name, p) {
    const t0 = performance.now();
    const a = apiLat[name] ??= { ms: [], fail: 0 };
    try {
      const r = await p;
      a.ms.push(performance.now() - t0);
      if (!r || r.status === 0 || r.status >= 500) a.fail++;
      return r;
    } catch (e) { a.ms.push(performance.now() - t0); a.fail++; throw e; }
  }

  // ---------- 로그인 ----------
  async function login(i, prefix = 'r') {
    // --bot-prefix: 고정 아이디 (재사용 · 정리용). 없으면 판마다 새 아이디
    const loginId = (BOT_PREFIX ? `${BOT_PREFIX}${prefix}${ID_FROM + i}` : `${prefix}${RUN}${i}`).slice(0, 20);
    const password = 'perf-password-1';
    const nickname = BOT_NAME ? `${BOT_NAME}${prefix === 'r' ? '' : prefix}${BOT_FROM + i}`.slice(0, 8)
      : (BOT_PREFIX ? `${BOT_PREFIX}${prefix}${i}` : `${prefix}${i}`).slice(0, 8);
    const signIn = () => timed('POST /auth/login', fetch(BASE + '/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password }),
    }));
    let res = BOT_PREFIX ? await signIn().catch(() => null) : null;
    if (!res?.ok) {
      await res?.text().catch(() => { });
      await timed('POST /auth/signup', fetch(BASE + '/api/v1/auth/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password, nickname }),
      }).then(async (r) => { await r.text(); return r; })).catch(() => { });
      res = await signIn();
    }
    const cookie = (res.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
    await res.text();
    if (!res.ok || !cookie) { c.signupFail++; throw new Error(`login ${res.status}`); }
    return { cookie, name: nickname, i };
  }
  // 브라우저가 섬에 들어가기 전에 부르는 API (E)
  async function enterApis(u) {
    for (const path of ['/api/v1/me', '/api/v1/me/wallet', '/api/v1/worlds', '/api/island']) {
      await timed(`GET ${path.replace('/api/v1', '')}`, fetch(BASE + path, { headers: { Cookie: u.cookie } }).then(async (r) => { await r.text(); return r; })).catch(() => { });
    }
  }
  async function loginAll(n, prefix) {
    const out = [];
    for (let k = 0; k < n; k += 10) {
      // 운영 IP 당 요청 제한: 10명 묶음 사이를 벌린다 (--login-per-min)
      if (LOGIN_PER_MIN > 0 && k > 0) await sleep((10 / LOGIN_PER_MIN) * 60_000);
      const batch = await Promise.allSettled(Array.from({ length: Math.min(10, n - k) }, (_, j) => login(k + j, prefix)));
      for (const b of batch) if (b.status === 'fulfilled') out.push(b.value);
    }
    return out;
  }

  // ---------- 섬 봇 ----------
  function islandBot(u, { walker, silent, v2 }) {
    const pc = c.proto[v2 ? 'v2' : 'v1'];
    pc.bots++;
    const crowd = EVENT && (u.i * 0.6180339887) % 1 < CROWD; // 고르게 섞어 비율대로
    let [x, z] = crowd ? [Math.cos(u.i * 2.39996) * 30 * Math.sqrt(((u.i * 0.37) % 1)), Math.sin(u.i * 2.39996) * 30 * Math.sqrt(((u.i * 0.37) % 1))]
      : SPREAD === 'clusters' ? clusterSpot(u.i) : [(u.i % 10) * 3, Math.floor(u.i / 10) * 3];
    const shopper = EVENT && u.i % 10 === 3; // 10% 는 가게를 들락날락
    let place = 'world', placeUntil = 0, nextPlace = Date.now() + 60_000 + rng() * 60_000;
    let nextChat = Date.now() + 5_000 + rng() * 25_000, nextEmote = Date.now() + rng() * 20_000, chatAt = 0, chatSeq = 0;
    let step = 0;
    let you = null;
    const loop = () => new Promise((resolve) => {
      let ws, timer = 0, last = '', lastAt = 0, closing = false, binary = false, sentPl = null, moving = false;
      try { ws = new WebSocket(wsBase() + '/ws/island', { headers: { Cookie: u.cookie } }); } catch { c.wsFailed++; resolve(false); return; }
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => {
        c.wsOpened++;
        // E 는 브라우저 net.js 처럼 한 번 들어온 뒤엔 resume:true
        ws.send(JSON.stringify({ t: 'hello', name: u.name, look: {}, x, z, v: v2 ? 2 : undefined, resume: SCEN === 'E' && you ? true : undefined }));
        timer = setInterval(() => {
          if (!running()) { clearInterval(timer); closing = true; ws.close(); return; }
          if (silent && Date.now() < silentUntil) return; // 백그라운드 흉내: 타이머가 안 돎
          step++;
          if (walker) { x += Math.sin(step / 20) * 0.4; z += Math.cos(step / 20) * 0.4; }
          if (EVENT && you) eventTick();
          const msg = JSON.stringify({ t: 'move', x: +x.toFixed(2), y: 0, z: +z.toFixed(2), yaw: walker ? +(step / 20 % 6).toFixed(2) : 0, a: walker ? 'walk' : 'idle', pl: place });
          const now = Date.now();
          if (msg === last && now - lastAt < 2000) return;
          last = msg; lastAt = now;
          // 브라우저 net.js 와 같음: v2 면 장소가 그대로일 때 바이너리 9B, 장소가 바뀐 한 번은 JSON
          if (binary && sentPl === place) ws.send(encodeMove({ x, y: 0, z, yaw: walker ? step / 20 % 6 : 0, a: walker ? 'walk' : 'idle', car: null }));
          else { ws.send(msg); sentPl = place; }
        }, 100);
      };
      // 이벤트: 채팅 (내 채팅이 돌아올 때까지 다음은 안 보냄 — 서버도 한 줄씩만 확인) · 이모트 · 가게 들락날락
      const eventTick = () => {
        const now = Date.now();
        if (CHAT && !chatAt && now >= nextChat) {
          const swear = rng() < SWEAR;
          ws.send(JSON.stringify({ t: 'chat', text: `[부하테스트] ${swear ? '시발 ' : ''}${u.name} ${++chatSeq}` }));
          c.chat.sent++; if (swear) c.chat.swear++;
          chatAt = now; nextChat = now + 15_000 + rng() * 15_000;
        }
        if (chatAt && now - chatAt > 30_000) chatAt = 0; // 30초 넘게 안 오면 포기
        if (now >= nextEmote) {
          ws.send(JSON.stringify({ t: 'emote', e: ['wave', 'heart', 'laugh', 'wow'][Math.floor(rng() * 4)] }));
          c.chat.emotes++; nextEmote = now + 10_000 + rng() * 10_000;
        }
        if (shopper && place === 'world' && now >= nextPlace) { place = 'shop:cafe'; placeUntil = now + 20_000; c.chat.places++; }
        else if (place !== 'world' && now >= placeUntil) { place = 'world'; nextPlace = now + 60_000 + rng() * 60_000; c.chat.places++; }
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== 'string') { // 바이너리 v2 state
          const n = e.data.byteLength ?? 0;
          c.msgs++; c.bytes += n; pc.bytes += n; pc.binary++;
          c.stateMsgs++;
          if (!silent) windowState++;
          return;
        }
        const d = e.data;
        const n = Buffer.byteLength(d);
        c.msgs++; c.bytes += n; pc.bytes += n;
        if (d.startsWith('{"t":"state"')) {
          c.stateMsgs++;
          if (!silent) windowState++;
          return;
        }
        if (d.startsWith('{"t":"roster"')) { c.rosterMsgs++; return; }
        let m; try { m = JSON.parse(d); } catch { return; }
        if (m.t === 'chat') {
          if (m.id === you && chatAt) { c.chat.echoed++; c.chat.ms.push(Date.now() - chatAt); if (!String(m.text).startsWith('[부하테스트]')) c.chat.censored++; chatAt = 0; }
          return;
        }
        if (m.t === 'muted') { const k = String(m.message).slice(0, 30); c.chat.muted[k] = (c.chat.muted[k] ?? 0) + 1; chatAt = 0; return; }
        if (m.t === 'welcome') {
          you = m.you; binary = m.v === 2; sentPl = null; if (binary) pc.welcomeV2++;
          if (u.enterAt) { c.e.enterMs.push(Date.now() - u.enterAt); u.enterAt = 0; }
          if (SCEN === 'E' && !c.e.welcomed.has(u.i)) { c.e.welcomed.add(u.i); if (c.e.welcomed.size === USERS) c.e.onlineAllAt = Date.now(); }
          if (u.reconnAt) { c.e.reconnectMs.push(Date.now() - u.reconnAt); u.reconnAt = 0; }
        }
        else if (m.t === 'reconnect' && SCEN === 'E') { // 배포 전환: in ms 뒤 지금 소켓을 놓고 새 서버로
          c.e.reconnectMsgs++; u.reconnAt = Date.now();
          setTimeout(() => { moving = true; closing = true; clearInterval(timer); try { ws.close(); } catch { } }, Number(m.in) || 0);
        }
        else if (m.t === 'join' && SCEN === 'E' && Date.now() >= measureFrom && running()) { if (m.q) c.e.joinQuiet++; else c.e.joinLoud++; }
        else if (m.t === 'leave' && SCEN === 'E' && switched && running()) c.e.leaveDuringSwitch++;
        else if (m.t === 'leave' && !silent && Date.now() >= measureFrom && running()) { c.leaveSeen++; c.leaveIds.add(m.id); }
        else if (m.t === 'join' && !silent && Date.now() >= measureFrom && running()) c.joinSeen++;
        else if (m.t === 'bye') c.byeReasons[m.reason] = (c.byeReasons[m.reason] ?? 0) + 1;
      };
      ws.onerror = () => { };
      ws.onclose = (e) => {
        clearInterval(timer);
        if (moving && running()) { resolve('move'); return; }
        if (!closing && running()) {
          c.closedByServer++;
          c.closeCodes[e.code] = (c.closeCodes[e.code] ?? 0) + 1;
          if (switched) { c.e.movedWithoutMsg++; if (!u.reconnAt) u.reconnAt = Date.now(); }
          resolve(true); // 다시 붙기
        } else resolve(false);
      };
    });
    return (async () => {
      while (running()) {
        const again = await loop();
        if (!again) break;
        if (again === 'move') { c.reconnects++; continue; } // 배포 전환: 기다림 없이 (in ms 는 이미 기다림)
        await sleep(1000); // 브라우저 net.js backoff 첫 칸
        if (!running()) break;
        c.reconnects++;
      }
      return you;
    })();
  }

  // ---------- 느린 봇 (받기를 안 읽음) ----------
  function slowBot(u) {
    return new Promise((resolve) => {
      const url = new URL(WS_BASE + '/ws/island');
      const tls = url.protocol === 'wss:';
      const sock = tls ? tlsConnect({ port: Number(url.port || 443), host: url.hostname, servername: url.hostname })
        : connect(Number(url.port || 80), url.hostname);
      let upgraded = false, head = '', keep = 0;
      const frame = (text) => {
        const payload = Buffer.from(text);
        const mask = randomBytes(4);
        const len = payload.length;
        const hdr = len < 126 ? Buffer.from([0x81, 0x80 | len]) : Buffer.from([0x81, 0x80 | 126, len >> 8, len & 255]);
        const body = Buffer.alloc(len);
        for (let k = 0; k < len; k++) body[k] = payload[k] ^ mask[k % 4];
        return Buffer.concat([hdr, mask, body]);
      };
      sock.on(tls ? 'secureConnect' : 'connect', () => {
        sock.write(`GET ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n`
          + `Sec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\nCookie: ${u.cookie}\r\n\r\n`);
      });
      sock.on('data', (buf) => {
        if (upgraded) return;
        head += buf.toString('latin1');
        if (!head.includes('\r\n\r\n')) return;
        if (!head.startsWith('HTTP/1.1 101')) { c.slow.failed++; sock.destroy(); resolve(); return; }
        upgraded = true;
        c.slow.opened++;
        sock.write(frame(JSON.stringify({ t: 'hello', name: u.name, look: {}, x: 0, z: 0 })));
        sock.pause(); // 여기서부터 안 읽는다 → 커널 버퍼가 차면 서버 보내기가 막힌다
        keep = setInterval(() => {
          if (!running()) { clearInterval(keep); sock.destroy(); return; }
          sock.write(frame(JSON.stringify({ t: 'move', x: 0, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world' })));
        }, 2000);
      });
      sock.on('error', () => { });
      sock.on('close', () => { clearInterval(keep); if (running()) c.slow.closed++; resolve(); });
    });
  }

  // ---------- 게임방 봇 ----------
  const SURVIVAL_ART = (() => {
    const pixels = Array.from({ length: 64 * 40 * 4 }, (_, k) => (k % 4 === 3 && k < 400 ? 255 : 0));
    return { pixels, grip: { x: 0.2, y: 0.5 }, muzzle: { x: 0.8, y: 0.5 } };
  })();
  const GAMES = {
    soccer: {
      create: '/api/v1/soccer/rooms', join: (id) => `/api/v1/soccer/rooms/${id}/join`, leave: (id) => `/api/v1/soccer/rooms/${id}/leave`,
      body: { name: 'perf', capacity: 2 }, joinBody: {}, ws: (id) => `/ws/soccer/${id}`, hz: 20,
      input: (seq, t) => ({ t: 'input', x: Math.sin(t / 700), z: Math.cos(t / 900), sprint: false, seq }),
    },
    survival: {
      create: '/api/v1/survival/rooms', join: (id) => `/api/v1/survival/rooms/${id}/join`, leave: (id) => `/api/v1/survival/rooms/${id}/leave`,
      body: { name: 'perf', capacity: 2, art: SURVIVAL_ART }, joinBody: { art: SURVIVAL_ART }, ws: (id) => `/ws/survival/${id}`, hz: 20,
      input: (seq, t) => ({ t: 'input', x: Math.sin(t / 700), z: Math.cos(t / 900), yaw: (t / 500) % 6, pitch: 0, fire: true, dash: false, revive: true }),
    },
    kart: {
      create: '/api/v1/kart-rooms', join: (id) => `/api/v1/kart-rooms/${id}/join`, leave: (id) => `/api/v1/kart-rooms/${id}/leave`,
      body: { name: 'perf', kind: 'FRIENDLY', track: 'rookie', capacity: 2 }, joinBody: {}, ws: (id) => `/ws/kart-race/${id}`, hz: 10,
      // 위치가 코스 밖이면 서버가 되돌림 스냅을 보낸다 (그것도 부하의 일부). 진짜 주행은 흉내 내지 않는다
      input: (seq, t) => ({ t: 'pos', seq, x: Math.sin(t / 3000) * 5, z: Math.cos(t / 3000) * 5, h: 0, v: 5 }),
    },
  };

  // 게임방 API 는 CSRF 토큰이 필요하다 (브라우저 api/v1.js 와 같이 /auth/csrf 로 받음). 사용자마다 한 번
  const csrfByCookie = new Map();
  async function csrf(cookie) {
    if (!csrfByCookie.has(cookie)) {
      const r = await timed('GET /auth/csrf', fetch(BASE + '/api/v1/auth/csrf', { headers: { Cookie: cookie } })).then((x) => x.json()).catch(() => null);
      csrfByCookie.set(cookie, r?.headerName && r.token ? { [r.headerName]: r.token } : {});
    }
    return csrfByCookie.get(cookie);
  }
  async function api(method, path, cookie, body) {
    const token = method === 'GET' ? {} : await csrf(cookie);
    const name = `${method} ${path.replace(/\/api\/v1/, '').replace(/\/[0-9a-f-]{8,}|\/\d+/g, '/{id}')}`;
    const r = await timed(name, fetch(BASE + path, {
      method, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...token }, body: body === undefined ? undefined : JSON.stringify(body),
    }).then(async (x) => { x.body_ = await x.text(); return x; })).catch(() => null);
    if (!r) return { status: 0, json: null };
    const text = r.body_;
    let json = null; try { json = JSON.parse(text); } catch { }
    return { status: r.status, json };
  }

  function roomSocket(game, id, u, host) {
    const g = GAMES[game];
    return new Promise((resolve) => {
      const ws = new WebSocket(WS_BASE + g.ws(id), { headers: { Cookie: u.cookie } });
      let timer = 0, seq = 0, phase = 'waiting', startTimer = 0;
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: 'ready', ready: true }));
        if (host) startTimer = setInterval(() => { if (phase === 'waiting') ws.send(JSON.stringify({ t: 'start' })); }, 1000);
        timer = setInterval(() => {
          if (!running() || phase === 'finished') { clearInterval(timer); clearInterval(startTimer); ws.close(); return; }
          if (phase !== 'waiting') ws.send(JSON.stringify(g.input(++seq, Date.now())));
        }, 1000 / g.hz);
      };
      ws.onmessage = (e) => {
        const d = typeof e.data === 'string' ? e.data : '';
        c.rooms.msgs++; c.rooms.bytes += Buffer.byteLength(d);
        const m = /"phase":"([a-z]+)"/.exec(d);
        if (m && m[1] !== phase) {
          if (phase === 'waiting' && host) c.rooms.started++;
          phase = m[1];
          if (phase === 'finished' && host) c.rooms.finished++;
        }
        if (d.startsWith('{"t":"denied"')) c.rooms.denied++;
      };
      ws.onerror = () => { };
      ws.onclose = () => { clearInterval(timer); clearInterval(startTimer); resolve(); };
    });
  }

  async function roomPair(game, host, guest) {
    const g = GAMES[game];
    while (running()) {
      const made = await api('POST', g.create, host.cookie, g.body);
      const id = made.json?.id;
      if (!id) {
        c.rooms.failed++;
        const key = `${game}:${made.status}:${made.json?.code ?? made.json?.message ?? ''}`.slice(0, 80);
        c.rooms.failures[key] = (c.rooms.failures[key] ?? 0) + 1;
        await sleep(5000); continue;
      }
      const joined = await api('POST', g.join(id), guest.cookie, g.joinBody);
      if (joined.status !== 200) {
        c.rooms.failed++;
        const key = `${game}-join:${joined.status}:${joined.json?.code ?? joined.json?.message ?? ''}`.slice(0, 80);
        c.rooms.failures[key] = (c.rooms.failures[key] ?? 0) + 1;
        await api('POST', g.leave(id), host.cookie, {});
        await sleep(5000); continue;
      }
      c.rooms.created++;
      await Promise.all([roomSocket(game, id, host, true), roomSocket(game, id, guest, false)]);
      await api('POST', g.leave(id), guest.cookie, {});
      await api('POST', g.leave(id), host.cookie, {});
      await sleep(500);
    }
  }

  // ---------- 배틀로얄 연습방 (봇 한 명 + 서버 AI 봇 7명) ----------
  async function battleBot(u) {
    while (running()) {
      const made = await api('POST', '/api/v1/survival/battle/practice', u.cookie, { look: {}, difficulty: 'normal' });
      const id = made.json?.id;
      if (!id) {
        c.battle.failed++;
        const key = `${made.status}:${made.json?.code ?? ''}`.slice(0, 60);
        c.battle.failures[key] = (c.battle.failures[key] ?? 0) + 1;
        await sleep(5000); continue;
      }
      c.battle.created++;
      await new Promise((resolve) => {
        const ws = new WebSocket(WS_BASE + '/ws/battle/' + id, { headers: { Cookie: u.cookie } });
        let timer = 0, seq = 0, phase = 'waiting', started = false;
        ws.onopen = () => {
          ws.send(JSON.stringify({ t: 'start' }));
          timer = setInterval(() => {
            if (!running() || phase === 'finished') { clearInterval(timer); ws.close(); return; }
            if (phase === 'waiting' && seq % 20 === 0) ws.send(JSON.stringify({ t: 'start' }));
            const t = Date.now();
            ws.send(JSON.stringify({ t: 'input', seq: ++seq, x: Math.sin(t / 700), z: Math.cos(t / 900), yaw: (t / 500) % 6, pitch: 0, fire: true, sprint: false }));
          }, 50);
        };
        ws.onmessage = (e) => {
          const d = typeof e.data === 'string' ? e.data : '';
          c.battle.msgs++; c.battle.bytes += Buffer.byteLength(d);
          const m = /"phase":"([a-z]+)"/.exec(d);
          if (m && m[1] !== phase) {
            phase = m[1];
            if (!started && phase !== 'waiting') { started = true; c.battle.started++; }
            if (phase === 'finished') c.battle.finished++;
          }
        };
        ws.onerror = () => { };
        ws.onclose = () => { clearInterval(timer); resolve(); };
      });
      await api('POST', `/api/v1/survival/battle/rooms/${id}/leave`, u.cookie, {});
      await sleep(1000);
    }
  }

  // ---------- 서버 지표 ----------
  let adminCookie = '';
  async function metric(name, tags = {}) {
    const q = Object.entries(tags).map(([k, v]) => `tag=${encodeURIComponent(`${k}:${v}`)}`).join('&');
    const r = await fetch(`${metricBase()}/actuator/metrics/${name}${q ? '?' + q : ''}`, { headers: { Cookie: adminCookie } }).catch(() => null);
    // 운영은 /actuator 가 밖에 안 열려 있어 게임 HTML(200)이 온다 → --metrics-base 없이 돌리면 지표만 건너뜀
    if (!r || !r.ok || !String(r.headers.get('content-type')).includes('json')) { await r?.text().catch(() => { }); return null; }
    const j = await r.json();
    const out = { tags: j.availableTags ?? [] };
    for (const m of j.measurements ?? []) out[m.statistic] = m.value;
    return out;
  }
  const TICK_GAMES = ['island', 'soccer', 'survival', 'kart', 'duckboat', 'racing', 'coop', 'poker', 'roulette'];
  const watchGames = ['island', ...ROOMS.map((r) => r.game)];
  async function sample() {
    const s = { at: Date.now(), srv: switched ? 2 : 1, lagP99: {}, timeP99: {} };
    await Promise.all([
      ...watchGames.map(async (g) => {
        s.lagP99[g] = (await metric('tick.lag.percentile', { game: g, phi: '0.99' }))?.VALUE;
        s.timeP99[g] = (await metric('tick.time.percentile', { game: g, phi: '0.99' }))?.VALUE;
      }),
      metric('ws.sent.bytes', { game: 'island' }).then((m) => { s.sentBytes = m?.COUNT; }),
      metric('ws.sent.messages', { game: 'island' }).then((m) => { s.sentMsgs = m?.COUNT; }),
      metric('process.cpu.usage').then((m) => { s.cpu = m?.VALUE; }),
      metric('system.cpu.usage').then((m) => { s.sysCpu = m?.VALUE; }),
      metric('jvm.memory.used', { area: 'heap' }).then((m) => { s.heap = m?.VALUE; }),
      metric('jvm.gc.live.data.size').then((m) => { s.live = m?.VALUE; }),
      metric('ws.connections', { endpoint: 'island' }).then((m) => { s.wsOpen = m?.VALUE; }),
      metric('jvm.memory.max', { area: 'heap' }).then((m) => { s.heapMax = m?.VALUE; }),
      metric('process.uptime').then((m) => { s.uptime = m?.VALUE; }),
      metric('hikaricp.connections.active').then((m) => { s.hikariActive = m?.VALUE; }),
      metric('hikaricp.connections.pending').then((m) => { s.hikariPending = m?.VALUE; }),
      metric('hikaricp.connections.timeout').then((m) => { s.hikariTimeout = m?.COUNT; }),
      metric('hikaricp.connections.max').then((m) => { s.hikariMax = m?.VALUE; }),
    ]);
    s.unreachable = s.cpu == null && s.uptime == null;
    return s;
  }
  async function closedByReason() {
    const all = await metric('ws.server.closed', { game: 'island' });
    const reasons = all?.tags?.find((t) => t.tag === 'reason')?.values ?? [];
    const out = {};
    for (const r of reasons) out[r] = (await metric('ws.server.closed', { game: 'island', reason: r }))?.COUNT ?? 0;
    return out;
  }
  async function snapshotCounts() {
    return {
      closed: await closedByReason(),
      sendLimit: (await metric('ws.send.limit', { game: 'island' }))?.COUNT ?? 0,
      sendFailed: (await metric('ws.send.failed', { game: 'island' }))?.COUNT ?? 0,
      resumed: (await metric('island.resume', { game: 'island' }))?.COUNT ?? 0, // S1: 유예 안에 같은 번호로 다시 붙음
      gcPause: await metric('jvm.gc.pause'),
      hikariTimeout: (await metric('hikaricp.connections.timeout'))?.COUNT ?? 0,
    };
  }

  // ---------- 실행 ----------
  console.log(`[${LABEL}] scenario=${SCEN} base=${BASE} users=${USERS} duration=${DURATION_S}s moving=${MOVING} spread=${SPREAD} proto=${PROTO} rooms=${JSON.stringify(ROOMS)} slow=${SLOW} silent=${SCEN === 'F' ? SILENT_S : 0}s`);
  const islandUsers = SCEN === 'E' ? [] : await loginAll(USERS, 'r');
  if (SCEN === 'E') islandUsers.push(...await loginAll(1, 'm')); // 지표 읽기 · 종료 요청용 한 명 (봇 아님)
  const roomUsers = ROOMS.length ? await loginAll(ROOMS.reduce((n, r) => n + r.count * 2, 0), 'g') : [];
  const slowUsers = SLOW ? await loginAll(SLOW, 's') : [];
  const battleUsers = BATTLE ? await loginAll(BATTLE, 'b') : [];
  const battleNetworkUsers = BATTLE_NETWORK ? await loginAll(BATTLE_NETWORK_ACCOUNTS, 'n') : [];
  for (const user of battleNetworkUsers) user.visibility = BATTLE_VISIBILITY;
  adminCookie = islandUsers[0]?.cookie ?? battleNetworkUsers[0]?.cookie ?? battleUsers[0]?.cookie ?? '';
  if (!adminCookie) throw new Error('로그인한 봇이 없습니다 (가입 · 로그인 실패)');
  if (SCEN === 'E' && BASE2) switched = true; // 둘째 서버는 아직 놀고 있음 → 그쪽 누적값을 '전' 으로
  const before = await snapshotCounts();
  switched = false;

  const begin = Date.now();
  stopAt = begin + DURATION_S * 1000;
  if (battleNetworkUsers.length !== BATTLE_NETWORK_ACCOUNTS) {
    c.battleNetwork.invalidReason = `expected ${BATTLE_NETWORK_ACCOUNTS} accounts, logged in ${battleNetworkUsers.length}`;
    stopAt = Date.now();
  }
  const walkers = Math.round((SCEN === 'E' ? USERS : islandUsers.length) * MOVING);
  const metricsUser = SCEN === 'E' ? islandUsers.pop() : null;
  const bots = SCEN === 'E' ? Array.from({ length: USERS }, (_, k) => sleep(k * BURST_S * 1000 / USERS).then(async () => {
    const enterAt = Date.now();
    let u; try { u = await login(k, 'e'); } catch { return null; }
    u.enterAt = enterAt;
    islandUsers.push(u);
    await enterApis(u);
    return islandBot(u, { walker: k < walkers, silent: false, v2: PROTO === 'v2' || (PROTO === 'mixed' && k % 2 === 0) });
  })) : islandUsers.map((u, k) => {
    const silent = SCEN === 'F' && k % 2 === 1;
    const v2 = PROTO === 'v2' || (PROTO === 'mixed' && k % 2 === 0);
    return sleep(k * 20).then(() => islandBot(u, { walker: k < walkers, silent, v2 }));
  });
  const slow = slowUsers.map((u, k) => sleep(2000 + k * 50).then(() => slowBot(u)));
  let gi = 0;
  const pairs = [];
  for (const r of ROOMS) for (let k = 0; k < r.count; k++) { pairs.push(roomPair(r.game, roomUsers[gi], roomUsers[gi + 1])); gi += 2; }

  // 모두 들어온 뒤 WARMUP 초부터 정상 구간
  const joinBy = SCEN === 'E' ? begin + BURST_S * 1000 + 3000 : begin + islandUsers.length * 20 + 3000;
  measureFrom = Math.max(joinBy, begin + WARMUP_S * 1000);
  silentUntil = SCEN === 'F' ? measureFrom + SILENT_S * 1000 : 0;
  const normalBots = SCEN === 'F' ? islandUsers.length - Math.floor(islandUsers.length / 2) : SCEN === 'E' ? USERS : islandUsers.length;
  // 배포 전환 흉내: 첫 서버 정상 종료 → 섬이 모두에게 {t:reconnect}
  const switcher = SCEN === 'E' && BASE2 ? (async () => {
    await sleep(SWITCH_AT_S * 1000);
    if (!running()) return;
    const token = await csrf(metricsUser.cookie);
    const r = await fetch(BASE + '/actuator/shutdown', { method: 'POST', headers: { Cookie: metricsUser.cookie, 'Content-Type': 'application/json', ...token } })
      .catch((e) => ({ status: 0, text: async () => String(e) }));
    c.e.shutdown = { status: r.status, body: (await r.text()).slice(0, 200), atMs: Date.now() - begin };
    switched = true;
    console.log(`[${LABEL}] 첫 서버 종료 요청 ${r.status} (${c.e.shutdown.atMs}ms)`);
  })() : Promise.resolve();

  const samples = [];
  const guardHistory = [];
  const guardSeen = {};
  let sampling = true;
  const sampler = (async () => {
    let lastWindowAt = Date.now(), chatSeen = 0, battleSeen = 0;
    while (sampling) {
      await sleep(5000);
      if (!sampling) break;
      const now = Date.now();
      windows.push({ at: now, statePerBotPerSec: normalBots ? +(windowState / normalBots / ((now - lastWindowAt) / 1000)).toFixed(2) : null });
      windowState = 0; lastWindowAt = now;
      if (LIVE) {
        const ms = c.chat.ms.slice(chatSeen).sort((a, b) => a - b); chatSeen = c.chat.ms.length;
        const muted = Object.values(c.chat.muted).reduce((a, b) => a + b, 0);
        console.log(`[${LABEL}] live ${new Date(now).toTimeString().slice(0, 8)} state/s=${windows.at(-1).statePerBotPerSec} closed=${c.closedByServer}`
          + (EVENT ? ` chat=${c.chat.sent}/${c.chat.echoed} chatP95=${ms.length ? ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.95))] : '-'} muted=${muted}` : '')
          + (BATTLE ? ` battle=${c.battle.started}/${c.battle.finished} battleFail=${c.battle.failed} battleMsgs/s=${((c.battle.msgs - battleSeen) / BATTLE / 5).toFixed(1)}` : ''));
        battleSeen = c.battle.msgs;
      }
      if (STOP_FILE && existsSync(STOP_FILE) && running()) stopAt = Date.now(); // 정지 파일: 지금 정상 종료
      if (!NO_METRICS) samples.push(await sample());
      if (GUARD && !c.abort && running()) {
        // API 응답: 이번 5초 동안 새로 쌓인 것만 (구간 오류율 · p95)
        const win = { n: 0, fail: 0, ms: [] };
        for (const [k, v] of Object.entries(apiLat)) {
          const seen = guardSeen[k] ?? { n: 0, fail: 0 };
          win.ms.push(...v.ms.slice(seen.n)); win.fail += v.fail - seen.fail;
          guardSeen[k] = { n: v.ms.length, fail: v.fail };
        }
        win.n = win.ms.length;
        const last = samples.at(-1) ?? { at: now, unreachable: NO_METRICS ? false : true };
        guardHistory.push({ ...last, at: now, win: { n: win.n, fail: win.fail, p95: pct(win.ms, 0.95) } });
        const why = stopReason(guardHistory, { hikariTimeout: before.hikariTimeout });
        if (why) {
          c.abort = { reason: why, atMs: now - begin, at: new Date(now).toISOString() };
          console.log(`[${LABEL}] 중단 기준 ${why} (${c.abort.atMs}ms) — 부하를 멈추고 결과를 남깁니다`);
          stopAt = Date.now();
        }
      }
    }
  })();

  // 정상 구간 API 부하: 섬 봇마다 흩어진 시각에 입장 API 를 다시 부름 (--api-every)
  const apiPollers = API_EVERY_S > 0 ? Array.from({ length: SCEN === 'E' ? USERS : islandUsers.length }, (_, k) => (async () => {
    await sleep(rng() * API_EVERY_S * 1000);
    while (running()) {
      const u = SCEN === 'E' ? islandUsers.find((x) => x.i === k) : islandUsers[k];
      if (u && Date.now() >= measureFrom) await enterApis(u);
      await sleep(API_EVERY_S * 1000 * (0.5 + rng()));
    }
  })()) : [];
  const battles = battleUsers.map((u, k) => sleep(k * 300).then(() => battleBot(u)));
  let battleNetworkUserOffset = 0;
  const networkBattles = BATTLE_ROOM_SPECS.map((shape, roomIndex) => {
    const users = battleNetworkUsers.slice(battleNetworkUserOffset, battleNetworkUserOffset + shape.players);
    battleNetworkUserOffset += shape.players;
    return (async () => {
    while (running()) {
      await runBattleNetworkRoom({
        index: roomIndex, users, api, wsBase: WS_BASE, running,
        invalidate: (reason) => { c.battleNetwork.invalidReason ??= reason; stopAt = Date.now(); },
        stats: c.battleNetwork,
        gameMode: shape.gameMode,
        teamOnePlayers: shape.teamOnePlayers,
      });
      if (running()) await sleep(500);
    }
    })();
  });
  await Promise.all([...bots, ...slow, ...pairs, ...battles, ...networkBattles, ...apiPollers, switcher]);
  sampling = false;
  await sampler;
  const after = await snapshotCounts();
  const elapsed = (Date.now() - begin) / 1000;

  // 정상 구간 (measureFrom ~ 끝 직전) 표본만
  let steady = samples.filter((s) => s.at >= measureFrom && s.at <= stopAt);
  if (SCEN === 'E' && switched) steady = steady.filter((s) => s.srv === 2 && s.at >= begin + SWITCH_AT_S * 1000 + 10000); // 새 서버로 옮긴 뒤
  const first = steady[0], last = steady[steady.length - 1];
  const ms = (v) => (v == null ? null : +(v * 1000).toFixed(1));
  const max = (a) => (a.length ? Math.max(...a) : null);
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const vals = (f) => steady.map(f).filter((v) => v != null && Number.isFinite(v));
  const tick = {};
  for (const g of watchGames) {
    tick[g] = {
      lagP99EndMs: ms(last?.lagP99[g]), lagP99MaxMs: ms(max(vals((s) => s.lagP99[g]))),
      timeP99EndMs: ms(last?.timeP99[g]), timeP99MaxMs: ms(max(vals((s) => s.timeP99[g]))),
    };
  }
  const allTicks = {};
  for (const g of TICK_GAMES) {
    const lag = await metric('tick.lag', { game: g });
    const time = await metric('tick.time', { game: g });
    if (lag) allTicks[g] = { count: lag.COUNT, lagMaxMs: ms(lag.MAX), timeMeanMs: time?.COUNT ? +((time.TOTAL_TIME / time.COUNT) * 1000).toFixed(2) : null, timeMaxMs: ms(time?.MAX) };
  }
  const span = first && last && last.at > first.at ? (last.at - first.at) / 1000 : 0;
  const diff = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, (b[k] ?? 0) - (a[k] ?? 0)]).filter(([, v]) => v));
  const steadyWindows = windows.filter((w) => w.at >= measureFrom + 5000 && w.at <= stopAt);
  const summary = {
    label: LABEL, scenario: SCEN, seed: SEED, local: true, cpuCores: cpus().length, users: USERS, loggedIn: islandUsers.length, moving: MOVING, spread: SPREAD, proto: PROTO,
    event: EVENT ? { crowd: CROWD, swearRatio: SWEAR, ...c.chat, ms: undefined, msP50: pct(c.chat.ms, 0.5), msP95: pct(c.chat.ms, 0.95), msMax: c.chat.ms.length ? Math.max(...c.chat.ms) : null } : undefined,
    battle: BATTLE ? { rooms: BATTLE, ...c.battle } : undefined,
    battleNetwork: BATTLE_NETWORK ? {
      visibility: BATTLE_VISIBILITY,
      ...c.battleNetwork,
      connections: c.battleNetwork.accounts,
      stateHzPerConnection: c.battleNetwork.accounts && elapsed
        ? +(c.battleNetwork.stateMessages / c.battleNetwork.accounts / elapsed).toFixed(2) : 0,
      receivedKBPerConnectionPerSec: c.battleNetwork.accounts && elapsed
        ? +(c.battleNetwork.bytes / 1024 / c.battleNetwork.accounts / elapsed).toFixed(2) : 0,
    } : undefined,
    rooms: ROOMS, slow: SLOW, silentS: SCEN === 'F' ? SILENT_S : 0, durationS: DURATION_S, elapsedS: +elapsed.toFixed(1),
    steadyWindowS: +span.toFixed(1),
    tick, allTicks,
    server: {
      islandSentKBps: span && last.sentBytes != null ? +((last.sentBytes - first.sentBytes) / 1024 / span).toFixed(1) : null,
      islandSentMsgsPerSec: span && last.sentMsgs != null ? +((last.sentMsgs - first.sentMsgs) / span).toFixed(1) : null,
      cpuAvgPct: steady.length ? +(avg(vals((s) => s.cpu)) * 100).toFixed(1) : null,
      cpuMaxPct: steady.length ? +(max(vals((s) => s.cpu)) * 100).toFixed(1) : null,
      systemCpuAvgPct: steady.length ? +(avg(vals((s) => s.sysCpu)) * 100).toFixed(1) : null,
      heapMaxMB: steady.length ? +(max(vals((s) => s.heap)) / 1048576).toFixed(0) : null,
      liveDataAfterGcMB: last?.live != null ? +(last.live / 1048576).toFixed(0) : null,
      gcPauseCount: (after.gcPause?.COUNT ?? 0) - (before.gcPause?.COUNT ?? 0),
      gcPauseMaxMs: ms(after.gcPause?.MAX),
      wsOpenIslandMax: max(vals((s) => s.wsOpen)),
      serverClosed: diff(before.closed, after.closed),
      sendLimit: after.sendLimit - before.sendLimit,
      sendFailed: after.sendFailed - before.sendFailed,
      resumed: after.resumed - before.resumed,
      // 150명 실험 (1108/4): 폭주 구간까지 포함한 전체 표본 최대 · Hikari · 재시작
      cpuPeakAllPct: samples.length ? +(Math.max(0, ...samples.map((x) => x.cpu ?? 0)) * 100).toFixed(1) : null,
      heapPeakAllMB: samples.length ? +(Math.max(0, ...samples.map((x) => x.heap ?? 0)) / 1048576).toFixed(0) : null,
      heapLimitMB: samples.find((x) => x.heapMax > 0) ? +(samples.find((x) => x.heapMax > 0).heapMax / 1048576).toFixed(0) : null,
      hikari: {
        max: samples.find((x) => x.hikariMax != null)?.hikariMax ?? null,
        activeMax: samples.some((x) => x.hikariActive != null) ? Math.max(...samples.map((x) => x.hikariActive ?? 0)) : null,
        pendingMax: samples.some((x) => x.hikariPending != null) ? Math.max(...samples.map((x) => x.hikariPending ?? 0)) : null,
        timeouts: (after.hikariTimeout ?? 0) - (before.hikariTimeout ?? 0),
      },
      restarts: samples.reduce((n, x, i) => n + (i && x.uptime != null && samples[i - 1].uptime != null && x.uptime + 1 < samples[i - 1].uptime ? 1 : 0), 0),
      unreachableSamples: samples.filter((x) => x.unreachable).length,
    },
    abort: c.abort ?? null,
    clients: {
      wsOpened: c.wsOpened, wsFailed: c.wsFailed, signupFail: c.signupFail, closedByServer: c.closedByServer, closeCodes: c.closeCodes,
      reconnects: c.reconnects, byeReasons: c.byeReasons,
      recvKBPerClientPerSec: islandUsers.length ? +(c.bytes / 1024 / islandUsers.length / elapsed).toFixed(2) : 0,
      // 프로토콜별 (S6): 봇 수 · 봇 하나 받기 KB/s · 받은 바이너리 프레임 · welcome 에 v:2 가 온 수
      byProto: Object.fromEntries(Object.entries(c.proto).filter(([, p]) => p.bots).map(([k, p]) => [k, {
        bots: p.bots, recvKBPerClientPerSec: +(p.bytes / 1024 / p.bots / elapsed).toFixed(2), binaryFrames: p.binary, welcomeV2: p.welcomeV2,
      }])),
      statePerBotPerSecAvg: steadyWindows.length ? +avg(steadyWindows.map((w) => w.statePerBotPerSec)).toFixed(2) : null,
      statePerBotPerSecMin: steadyWindows.length ? Math.min(...steadyWindows.map((w) => w.statePerBotPerSec)) : null,
      rosterPerBotPerMin: islandUsers.length ? +(c.rosterMsgs / islandUsers.length / (elapsed / 60)).toFixed(2) : 0,
      leaveSeen: c.leaveSeen, leaveUniqueIds: c.leaveIds.size, joinSeenAfterStart: c.joinSeen,
      slow: c.slow, rooms: c.rooms,
    },
    api: apiSummary(apiLat),
    burst: SCEN === 'E' ? {
      burstS: BURST_S, base2: BASE2, switchAtS: BASE2 ? SWITCH_AT_S : null, shutdown: c.e.shutdown ?? null,
      entered: c.e.enterMs.length, enterMs: msStats(c.e.enterMs),
      onlineAllMs: c.e.onlineAllAt ? c.e.onlineAllAt - begin : null,
      recoveryMs: recoveryAfter(samples, c.e.onlineAllAt),
      // 폭주 ~ 종료 요청 전 첫 서버의 섬 tick · CPU (표본 최대)
      firstServer: (() => {
        const ss = samples.filter((x) => x.srv === 1);
        const lag = ss.map((x) => x.lagP99.island).filter((v) => v != null);
        const tt = ss.map((x) => x.timeP99.island).filter((v) => v != null);
        const cpu = ss.map((x) => x.cpu).filter((v) => v != null);
        return {
          lagP99MaxMs: lag.length ? +(Math.max(...lag) * 1000).toFixed(1) : null, timeP99MaxMs: tt.length ? +(Math.max(...tt) * 1000).toFixed(1) : null,
          cpuMaxPct: cpu.length ? +(Math.max(...cpu) * 100).toFixed(1) : null,
        };
      })(),
      reconnectMsgs: c.e.reconnectMsgs, reconnected: c.e.reconnectMs.length, reconnectMs: msStats(c.e.reconnectMs),
      movedWithoutMsg: c.e.movedWithoutMsg, joinLoud: c.e.joinLoud, joinQuiet: c.e.joinQuiet, leaveDuringSwitch: c.e.leaveDuringSwitch,
    } : undefined,
    windows, samples,
  };
  console.log(JSON.stringify({ ...summary, samples: `${samples.length}개 (파일에)`, windows: `${windows.length}개 (파일에)` }, null, 2));
  if (OUT) writeFileSync(OUT, JSON.stringify(summary, null, 2));
  const row = markdownRow(summary);
  console.log('\n' + MD_HEAD + '\n' + row);
  if (MD) appendFileSync(MD, row + '\n');
}

// 섬 곳곳의 모임 자리 (x, z, 반경 m, 비율). 서울 본섬 약 ±160 · 강원 섬 (255, −93) · 농장 섬 (255, 60) — 설계 B-2 좌표 조사.
// 모임끼리 거리: 가운데 ↔ 네 귀퉁이 약 140~150m(중간), 귀퉁이끼리 200m 넘음(멂), 두 섬은 본섬 가운데에서 250m 넘음.
export const SPOTS = [
  { name: '가운데 광장', x: 0, z: 0, r: 25, w: 0.22 },
  { name: '북서', x: -110, z: -95, r: 25, w: 0.12 },
  { name: '북동', x: 110, z: -100, r: 25, w: 0.10 },
  { name: '남서', x: -115, z: 100, r: 25, w: 0.12 },
  { name: '남동', x: 95, z: 110, r: 25, w: 0.12 },
  { name: '남쪽 강가', x: -20, z: 150, r: 20, w: 0.08 },
  { name: '강원 섬', x: 255, z: -93, r: 25, w: 0.08 },
  { name: '농장 섬', x: 255, z: 60, r: 20, w: 0.06 },
  { name: '흩어짐', x: 0, z: 0, r: 0, w: 0.10 }, // 본섬 아무 데나
];

/** i 번째 봇의 시작 자리 (같은 i 면 늘 같은 자리). 비율대로 차례로 나눠 담아 인원이 적어도 분포가 같다 */
export function clusterSpot(i) {
  let h = (i + 1) * 2654435761 >>> 0;
  const rnd = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  const pick = ((i * 0.6180339887) % 1); // 골고루 (저불일치 수열)
  let acc = 0, spot = SPOTS[SPOTS.length - 1];
  for (const s of SPOTS) { acc += s.w; if (pick < acc) { spot = s; break; } }
  if (spot.r === 0) return [+(rnd() * 300 - 150).toFixed(2), +(rnd() * 300 - 150).toFixed(2)];
  const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * spot.r;
  return [+(spot.x + Math.cos(a) * d).toFixed(2), +(spot.z + Math.sin(a) * d).toFixed(2)];
}

/** 모두 들어온 뒤 Hikari pending 0 · CPU 80% 미만이 표본 3개(15초) 이어진 첫 시각까지 ms. 못 돌아오면 null */
export function recoveryAfter(samples, from) {
  if (!from) return null;
  const after = samples.filter((x) => x.at >= from);
  for (let i = 0; i + 2 < after.length; i++) {
    const ok = (x) => (x.hikariPending ?? 0) === 0 && x.cpu != null && x.cpu < 0.8;
    if (ok(after[i]) && ok(after[i + 1]) && ok(after[i + 2])) return Math.max(0, after[i].at - from);
  }
  return null;
}

function msStats(a) {
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null);
  return { n: s.length, p50: q(0.5), p95: q(0.95), max: s.length ? s[s.length - 1] : null };
}

/** 이름별 응답시간 p50 · p95 · p99 · 최대 (ms) + 모두 합친 p95 */
export function apiSummary(lat) {
  const q = (a, p) => (a.length ? +a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(1) : null);
  const out = {}; const all = [];
  for (const [k, v] of Object.entries(lat)) {
    const a = [...v.ms].sort((x, y) => x - y); all.push(...a);
    out[k] = { n: a.length, fail: v.fail, p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: a.length ? +a[a.length - 1].toFixed(1) : null };
  }
  all.sort((x, y) => x - y);
  out['(전체)'] = { n: all.length, fail: Object.values(lat).reduce((n, v) => n + v.fail, 0), p50: q(all, 0.5), p95: q(all, 0.95), p99: q(all, 0.99), max: all.length ? +all[all.length - 1].toFixed(1) : null };
  return out;
}

function parseRooms(spec) {
  return String(spec).split(',').filter(Boolean).map((p) => {
    const [game, n] = p.split(':');
    return { game, count: Number(n ?? 1) };
  });
}

export const MD_HEAD = '| 판 | 시나리오 | 섬 인원 | 섬 tick 지연 p99 (ms) | 섬 tick 처리 p99 (ms) | 섬 송신 KB/s | 봇당 state/s (평균·최소) | 서버가 닫음 | 보내기 한도 넘음 | F: 본 leave · join | 게임방 tick 지연 p99 (ms) | CPU 평균·최대 % | heap 최대 · GC 뒤 MB |\n'
  + '|---|---|---:|---:|---:|---:|---|---|---:|---|---|---|---|';

function markdownRow(s) {
  const isl = s.tick.island ?? {};
  const closed = Object.entries(s.server.serverClosed).map(([k, v]) => `${k} ${v}`).join(' · ') || '0';
  const games = Object.entries(s.tick).filter(([g]) => g !== 'island').map(([g, t]) => `${g} ${t.lagP99MaxMs ?? '-'}`).join(' · ') || '-';
  const f = s.scenario === 'F' ? `${s.clients.leaveSeen} (${s.clients.leaveUniqueIds}명) · ${s.clients.joinSeenAfterStart}` : '-';
  const extra = s.slow ? ` +느린 ${s.slow}` : s.rooms.length ? ` +방 ${s.rooms.map((r) => `${r.game}${r.count}`).join('·')}` : '';
  return `| ${s.label} | ${s.scenario} | ${s.loggedIn}${extra} | ${isl.lagP99MaxMs ?? '-'} | ${isl.timeP99MaxMs ?? '-'} | ${s.server.islandSentKBps ?? '-'} | ${s.clients.statePerBotPerSecAvg ?? '-'} · ${s.clients.statePerBotPerSecMin ?? '-'} | ${closed} | ${s.server.sendLimit} | ${f} | ${games} | ${s.server.cpuAvgPct ?? '-'} · ${s.server.cpuMaxPct ?? '-'} | ${s.server.heapMaxMB ?? '-'} · ${s.server.liveDataAfterGcMB ?? '-'} |`;
}
