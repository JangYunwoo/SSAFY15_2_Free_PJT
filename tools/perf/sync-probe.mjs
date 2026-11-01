// ============================================================
//  섬 동기화 확인 (1025 TODO 15번) — 두 사람(A · B)을 실제로 섬에 넣어 "A 가 움직인 것이 B 화면에 맞게 오는가" 를 잰다.
//
//  node tools/perf/sync-probe.mjs --base http://localhost:18080 [--proto v3|v2|v1] [--seconds 20] [--car-seconds 15] [--bot-prefix syn] [--out r.json]
//       [--scenario basic|ride|resume|seat-race|swap|netem (= ride,resume,seat-race,swap) · 쉼표로 여럿]
//       [--ws http://localhost:18081 (섬 소켓만 이 주소로 = netem-proxy.mjs)] [--raw <디렉터리> --label <이름>]
//       [--ride-seconds 40] [--cuts 5000,15000,25000] [--baseline-cv 0.05] [--proxy-stats http://localhost:18081/stats] [--no-fail]
//
//  basic (기본, 예전 그대로):
//  1) 위치: A 가 반지름 4m 원을 10Hz 로 걷고(브라우저 net.js 와 같은 보내기 규칙), B 가 받은 A 의 위치를 기록
//     → B 가 받은 빈도(Hz) · 지연(A 가 보낸 때 → B 가 받은 때, 같은 자세끼리 맞춤) p50 · p95 · 최대 ·
//       위치 오차(축마다, 양자화 v2 0.02m 칸 → 반 칸 0.01m 이하여야 함) · 방향 오차(256단계 → 0.7° 이하)
//  1b) 차 (실시간 동기화 S1, docs/designs/realtime-sync.md "재는 법"): A 가 반지름 40m 원을 25m/s 로 차(car.d=true)로 돌며
//     0.1초마다 보냄(보낸 시각 ts 포함) → B 가 받은 차 자리마다 "한 점 사이 속도" 의 변동계수(CV) 를
//     도착 시각으로 잰 것 vs 보낸 시각(ts) 타임라인으로 잰 것. ts 를 못 받으면(v2 · 옛 서버) ts 쪽은 null (기록만, 합격 기준 아님)
//  2) 자리 비움: A 가 away on → B 에 💤 가 2초 안에 · off 도
//  3) 다시 붙기: A 소켓이 끊김(1006 흉내 = 그냥 닫기) → 1초 뒤 resume:true 로 다시 → B 는 leave 를 못 봐야 하고, A 의 번호는 그대로
//  4) 나가기: A 가 bye → B 에 leave 가 2초 안에
//
//  동승 시나리오 (14번 T7, 문종빈/1031/14번작업-추가할일-진행중.md · 지표는 sync-metrics.mjs):
//   봇: A 운전 · B 동승 · C 구경 · R 심판(섬 소켓을 --ws 를 거치지 않고 서버에 바로 = 서버 쪽 진실) · D~G 좌석 경쟁
//   ride      A 가 반지름 40m 원을 25m/s · B 동승 · C 구경. B 의 rc(+tick) 와 C 의 state 를 60fps 로 보간해(remoteMotion.js 그대로)
//             순간이동 · 고무줄 · 속도 CV · 동승 지연 p95
//   resume    (A 세워 둠) B 소켓을 5 · 15 · 25초 끊었다가 resume:true 로 → 같은 번호 · 같은 좌석(≤20초) / 정리(>20초).
//             화면 흉내(RideView)는 frontend 와 같이 3초 넘게 못 붙으면 reset 으로 화면만 내림
//   seat-race (A 세워 둠) D~G 4명이 같은 운전자에게 동시에 요청 → A 자동 수락. busy 면 3.2초 뒤 다시 (최대 6번)
//   swap      (14번 T2) A 원 운전 · B 동승 → --swaps(3)번: B swap.ask(A 자동 수락) → --swap-seconds(10)초 → A swap.back → 10초.
//             운전대 넘어가는 시간 · 차 두 대 · 0대(A 차를 아무도 안 모는 state 프레임)
//   전 구간: 좌석 불일치(서버 vs 각 화면, 1초 넘게) · 중복 탑승 · 차 두 대 (심판이 본 ride · state)
//  basic 은 합격 못 하면 종료 코드 1. 동승 시나리오도 판정 실패면 1 (--no-fail 이면 0 · 기준값 측정용).
//  봇은 회원(가입 · 로그인 · 서로 친구). 운영에서 돌릴 때는 --bot-prefix 로 고정 아이디(정리 SQL 이 잡는 ec2 로 시작)
// ============================================================
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIND_RIDE_CAR, PROTO_V2, PROTO_V3, PROTO_V4, StateTable, nextSeq, decodeRideCar, encodeMove, wrapTs } from '../../frontend/src/game/netWire.js';
import {
  LOST_NOTICE_MS, RideView, TELEPORT_CAR, circleLags, countRubberBands, countTeleports, duplicateBoarding, judge, percentile,
  reconnectSummary, replayRider, replayTick, seatMismatches, speedCv, twoCars, zeroCars,
} from './sync-metrics.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = args.base ?? 'http://localhost:18080';
const DIRECT_WS = BASE.replace(/^http/, 'ws') + '/ws/island';
const WS = args.ws && args.ws !== 'true' ? args.ws.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws/island' : DIRECT_WS;
const PROTO = args.proto ?? 'v3';
const V2 = PROTO === 'v2' || PROTO === 'v3' || PROTO === 'v4';
// v4 (14번 T4) = v3 + move 순번 q (브라우저 net.js 와 같음)
const HELLO_V = PROTO === 'v4' ? PROTO_V4 : PROTO === 'v3' ? PROTO_V3 : PROTO === 'v2' ? PROTO_V2 : undefined;
const CAR_SECONDS = Number(args['car-seconds'] ?? 15);
const SECONDS = Number(args.seconds ?? 20);
const RIDE_SECONDS = Number(args['ride-seconds'] ?? 40);
const SWAPS = Number(args.swaps ?? 3), SWAP_SECONDS = Number(args['swap-seconds'] ?? 10);
const CUTS = String(args.cuts ?? '5000,15000,25000').split(',').map(Number).filter((n) => n > 0);
const BASELINE_CV = args['baseline-cv'] && args['baseline-cv'] !== 'true' ? Number(args['baseline-cv']) : null;
const LABEL = args.label && args.label !== 'true' ? args.label : `${PROTO}`;
const SCENARIOS = (args.scenario ?? 'basic').split(',').flatMap((s) => (s === 'netem' ? ['ride', 'resume', 'seat-race', 'swap'] : [s]));
const PREFIX = args['bot-prefix'] && args['bot-prefix'] !== 'true' ? args['bot-prefix'] : `syn${Date.now().toString(36).slice(-4)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const pct = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null);
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };
const r3 = (v) => (v == null || !Number.isFinite(v) ? null : +v.toFixed(3));

async function member(tag) {
  const loginId = `${PREFIX}${tag}`.slice(0, 20), password = 'perf-password-1', nickname = `${PREFIX}${tag}`.slice(0, 8);
  const signIn = () => fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password }) });
  let res = await signIn();
  if (!res.ok) {
    await res.text();
    await fetch(BASE + '/api/v1/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password, nickname }) }).then((r) => r.text());
    res = await signIn();
  }
  const cookie = (res.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
  await res.text();
  if (!res.ok || !cookie) throw new Error(`${tag} 로그인 실패 ${res.status}`);
  return { cookie, name: nickname };
}

/** 쓰기 API (CSRF 토큰은 브라우저 api/v1.js 와 같이 /auth/csrf 에서) */
async function api(u, method, path, body) {
  if (!u.csrf) {
    const r = await fetch(BASE + '/api/v1/auth/csrf', { headers: { Cookie: u.cookie } });
    const more = (r.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]);
    if (more.length) u.cookie = [u.cookie, ...more].join('; ');
    const j = await r.json().catch(() => null);
    u.csrf = j?.headerName && j.token ? { [j.headerName]: j.token } : {};
  }
  const res = await fetch(BASE + path, { method, headers: { Cookie: u.cookie, 'Content-Type': 'application/json', ...u.csrf }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text };
}

/** 서로 친구 (동승은 친구만): 둘이 서로 신청하면 ACCEPTED. 이미 친구여도 괜찮음 */
async function befriend(u1, u2) {
  await api(u1, 'POST', '/api/v1/me/friends/requests', { nickname: u2.name });
  return api(u2, 'POST', '/api/v1/me/friends/requests', { nickname: u1.name });
}

/** 섬 접속 하나. 받은 것을 onMsg 로 넘긴다 (바이너리 state → {t:'state', ps}, 빠른 길 rc → {t:'rc', id, ts, x, z, h}) */
function open(u, { x, z, resume = false, onMsg, url = WS }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Cookie: u.cookie } });
    ws.binaryType = 'arraybuffer';
    const s = { ws, you: null, binary: false, ts: false, seq: false, q: 0, closed: false, table: new StateTable() };
    const timer = setTimeout(() => reject(new Error('welcome 이 5초 안에 안 옴')), 5000);
    // swap: 운전 바꾸기(ride.car · ride.own)를 아는 화면 (14번 T2 — 브라우저 net.js 와 같음)
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name: u.name, look: {}, x, z, v: HELLO_V, resume: resume || undefined, swap: true }));
    ws.onmessage = (e) => {
      const at = now();
      if (typeof e.data !== 'string') {
        if (new Uint8Array(e.data, 0, Math.min(1, e.data.byteLength))[0] === KIND_RIDE_CAR) {
          const rc = decodeRideCar(e.data, s.table);
          if (rc) onMsg?.({ t: 'rc', ...rc }, at, s);
          return;
        }
        onMsg?.({ t: 'state', ps: s.table.decode(e.data) }, at, s);
        return;
      }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        s.you = m.you; s.binary = m.v === PROTO_V2 || m.v === PROTO_V3 || m.v === PROTO_V4; s.ts = m.v === PROTO_V3 || m.v === PROTO_V4; s.seq = m.v === PROTO_V4;
        for (const p of m.players ?? []) s.table.learn(p);
        clearTimeout(timer); resolve(s);
      } else if (m.t === 'join') s.table.learn(m.p);
      else if (m.t === 'leave') s.table.forget(m.id);
      else if (m.t === 'pl') s.table.places(m.ps);
      onMsg?.(m, at, s);
    };
    ws.onclose = () => { s.closed = true; };
    ws.onerror = () => { };
  });
}

function sendMove(s, p, state) {
  // 브라우저 net.js 규칙: 바이너리면 장소가 그대로일 때 9B (차 14B, v3 는 +ts 2B), 처음 한 번은 JSON (장소 실음). JSON 은 늘 ts
  if (s.closed || s.ws.readyState !== WebSocket.OPEN) return;
  const m = { car: null, ...p, ts: wrapTs(now()), q: (s.q = nextSeq(s.q)) };
  if (s.binary && state.sentPl) s.ws.send(encodeMove(m, s.ts, s.seq));
  else { s.ws.send(JSON.stringify({ t: 'move', ...m, pl: 'world' })); state.sentPl = true; }
}

const result = { base: BASE, ws: WS, proto: PROTO, scenarios: SCENARIOS, seconds: SECONDS, checks: {} };
const fail = [];
const check = (name, ok, detail) => { result.checks[name] = { ok, ...detail }; if (!ok) fail.push(name); };
const csv = (rows) => rows.map((r) => r.map((v) => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? v : +v.toFixed(4)) : `"${String(v).replace(/"/g, '""')}"`)).join(',')).join('\n') + '\n';
function raw(name, header, rows) {
  if (!args.raw || args.raw === 'true') return;
  mkdirSync(args.raw, { recursive: true });
  writeFileSync(join(args.raw, `${LABEL}-${name}.csv`), csv([header, ...rows]));
}

// ==================== basic (예전 확인 그대로) ====================
async function basic() {
  const [ua, ub] = await Promise.all([member('a'), member('b')]);
  const CX = 30, CZ = 30, R = 4;
  const seenB = { joins: [], leaves: [], aways: [], samples: [] };
  let aId = null;
  const b = await open(ub, {
    x: CX + 6, z: CZ,
    onMsg: (m, at) => {
      if (m.t === 'join') seenB.joins.push({ id: m.p?.id, q: !!m.q, at });
      else if (m.t === 'leave') seenB.leaves.push({ id: m.id, at });
      else if (m.t === 'away') seenB.aways.push({ id: m.id, on: !!m.on, at });
      else if (m.t === 'state') {
        for (const p of m.ps ?? []) {
          if (p.id !== aId) continue;
          seenB.samples.push({ at, x: p.x, z: p.z, yaw: p.yaw, aw: !!p.aw, car: p.car ?? null, ts: p.ts });
        }
      }
    },
  });
  let a = await open(ua, { x: CX + R, z: CZ });
  aId = a.you;
  await sleep(500);

  // ---------- 1) 위치 ----------
  const sent = [];
  const st = { sentPl: false };
  let step = 0;
  const t0 = now();
  const walkUntil = t0 + SECONDS * 1000;
  await new Promise((resolve) => {
    const iv = setInterval(() => {
      if (now() >= walkUntil) { clearInterval(iv); resolve(); return; }
      step++;
      const th = step / 20;
      const p = { x: +(CX + R * Math.cos(th)).toFixed(2), y: 0, z: +(CZ + R * Math.sin(th)).toFixed(2), yaw: +((th + Math.PI / 2) % (Math.PI * 2)).toFixed(3), a: 'walk' };
      sent.push({ at: now(), ...p });
      sendMove(a, p, st);
    }, 100);
  });
  await sleep(800);
  const walkSamples = seenB.samples.filter((s) => s.at > t0 + 1000 && s.at <= walkUntil + 500);
  const lags = [], posErr = [], yawErr = [];
  for (const r of walkSamples) {
    // 받은 자세와 가장 가까운(위치) 보낸 자세 · 받기 전 2초 안에서
    let best = null, bd = Infinity;
    for (const s of sent) {
      if (s.at > r.at || s.at < r.at - 2000) continue;
      const d = Math.hypot(s.x - r.x, s.z - r.z);
      if (d < bd || (d === bd && best && s.at > best.at)) { bd = d; best = s; }
    }
    if (!best) continue;
    lags.push(r.at - best.at);
    posErr.push(Math.max(Math.abs(best.x - r.x), Math.abs(best.z - r.z))); // 축마다 (양자화는 x · z 따로)
    yawErr.push(angDiff(best.yaw, r.yaw));
  }
  const hz = walkSamples.length / ((walkUntil - (t0 + 1000)) / 1000);
  // v2: 0.02m 칸 → 축마다 반 칸 0.01m · 방향 256단계 → 반 칸 0.7°. v1: JSON 이 소수 둘째 자리까지 → 0 m · 방향 0.005 rad
  const POS_TOL = V2 ? 0.0101 : 0.0001, YAW_TOL = V2 ? Math.PI / 256 + 1e-3 : 0.0051;
  check('위치', walkSamples.length > SECONDS * 5 && Math.max(...posErr) <= POS_TOL && Math.max(...yawErr) <= YAW_TOL && pct(lags, 0.95) < 500, {
    received: walkSamples.length, hz: +hz.toFixed(2),
    lagMs: { p50: +pct(lags, 0.5)?.toFixed(1), p95: +pct(lags, 0.95)?.toFixed(1), max: +Math.max(...lags).toFixed(1) },
    posErrM: { max: +Math.max(...posErr).toFixed(4), tolerance: POS_TOL },
    yawErrDeg: { max: +(Math.max(...yawErr) * 180 / Math.PI).toFixed(2), tolerance: +(YAW_TOL * 180 / Math.PI).toFixed(2) },
  });

  // ---------- 1b) 차: 한 점 사이 속도 흔들림 (도착 시각 vs 보낸 시각) ----------
  {
    const CR = 40, SPEED = 25, W = SPEED / CR; // rad/s
    const carT0 = now(), carUntil = carT0 + CAR_SECONDS * 1000;
    const from = seenB.samples.length;
    await new Promise((resolve) => {
      const iv = setInterval(() => {
        const tNow = now();
        if (tNow >= carUntil) { clearInterval(iv); resolve(); return; }
        const th = (tNow - carT0) / 1000 * W;
        const x = +(CX + CR * Math.cos(th)).toFixed(2), z = +(CZ + CR * Math.sin(th)).toFixed(2), h = +((th + Math.PI / 2) % (Math.PI * 2)).toFixed(3);
        sendMove(a, { x, y: 0, z, yaw: h, a: 'sit', car: { x, z, h, d: true } }, st);
      }, 100);
    });
    await sleep(500);
    const got = seenB.samples.slice(from).filter((s) => s.car && s.at > carT0 + 1000);
    const cvOf = (xs) => { if (xs.length < 3) return null; const m = xs.reduce((p, q) => p + q, 0) / xs.length; return Math.sqrt(xs.reduce((p, q) => p + (q - m) ** 2, 0) / xs.length) / m; };
    const byArrival = [], byTs = [];
    for (let i = 1; i < got.length; i++) {
      const d = Math.hypot(got[i].car.x - got[i - 1].car.x, got[i].car.z - got[i - 1].car.z);
      const dtA = got[i].at - got[i - 1].at;
      if (dtA > 0) byArrival.push(d / dtA * 1000);
      if (Number.isInteger(got[i].ts) && Number.isInteger(got[i - 1].ts)) {
        const dtS = (got[i].ts - got[i - 1].ts + 65536) % 65536; // u16 감김
        if (dtS > 0) byTs.push(d / dtS * 1000);
      }
    }
    const cvA = cvOf(byArrival), cvT = cvOf(byTs);
    const r3 = (v) => (v == null ? null : +v.toFixed(3));
    check('차 속도 흔들림', got.length > CAR_SECONDS * 5, {
      received: got.length, tsReceived: byTs.length + (byTs.length ? 1 : 0), speedMps: SPEED, radiusM: CR,
      cvByArrival: r3(cvA), cvByTs: r3(cvT),
      meanSpeedByTs: byTs.length ? +(byTs.reduce((p, q) => p + q, 0) / byTs.length).toFixed(2) : null,
    });
  }

  // ---------- 2) 자리 비움 ----------
  const awayAt = now();
  a.ws.send(JSON.stringify({ t: 'away', on: true }));
  await sleep(2000);
  const awayOn = seenB.aways.find((x) => x.id === aId && x.on && x.at > awayAt) ?? seenB.samples.find((x) => x.aw && x.at > awayAt);
  const backAt = now();
  a.ws.send(JSON.stringify({ t: 'away', on: false }));
  await sleep(2000);
  const awayOff = seenB.aways.find((x) => x.id === aId && !x.on && x.at > backAt);
  check('자리 비움', !!awayOn && !!awayOff, { onMs: awayOn ? +(awayOn.at - awayAt).toFixed(0) : null, offMs: awayOff ? +(awayOff.at - backAt).toFixed(0) : null });

  // ---------- 3) 다시 붙기 (resume) ----------
  const cutAt = now();
  a.ws.close(); // 브라우저 탭이 잠깐 끊긴 것처럼 bye 없이
  await sleep(1000);
  a = await open(ua, { x: CX + R, z: CZ, resume: true });
  await sleep(2500);
  const leaveAfterCut = seenB.leaves.filter((x) => x.id === aId && x.at > cutAt);
  const loudJoin = seenB.joins.filter((x) => x.id === aId && x.at > cutAt && !x.q);
  check('다시 붙기', a.you === aId && leaveAfterCut.length === 0 && loudJoin.length === 0, {
    sameId: a.you === aId, leaveSeen: leaveAfterCut.length, loudJoinSeen: loudJoin.length,
  });

  // ---------- 4) 나가기 ----------
  const byeAt = now();
  a.ws.send(JSON.stringify({ t: 'bye' }));
  await sleep(2000);
  const left = seenB.leaves.find((x) => x.id === aId && x.at > byeAt);
  check('나가기', !!left, { leaveMs: left ? +(left.at - byeAt).toFixed(0) : null });

  try { a.ws.close(); } catch { }
  try { b.ws.close(); } catch { }
}

// ==================== 동승 시나리오 (14번 T7) ====================
async function rideFamily(list) {
  const CX = 30, CZ = 30, CR = 40, SPEED = 25, W = SPEED / CR / 1000; // rad/ms
  const P0 = { x: CX + CR, z: CZ, h: Math.PI / 2 };
  const RACE = ['d', 'e', 'f', 'g'];
  const users = Object.fromEntries(await Promise.all(['a', 'b', 'c', 'r', ...RACE].map(async (t) => [t, await member(t)])));
  for (const t of ['b', ...RACE]) {
    const r = await befriend(users.a, users[t]);
    if (r.status >= 400 && r.status !== 409) console.error(`친구 맺기 ${t}: ${r.status} ${r.body.slice(0, 120)}`);
  }

  // ---- 심판 R: --ws 를 거치지 않고 서버에 바로. 서버가 보낸 ride · state 를 그대로 = 서버 쪽 진실 ----
  const refRide = new RideView(null);               // 차들 (중복 탑승)
  const refOf = new Map();                          // 주민 id → 서버 쪽 RideView
  const rideSnaps = [], residentSnaps = [];
  const truth = (id) => { if (!refOf.has(id)) refOf.set(id, new RideView(id)); return refOf.get(id); };
  const driverOf = (id) => { for (const c of refRide.cars()) if (c.riders.includes(id)) return c.driver; return null; };
  const ownerOf = new Map();                        // 운전자 id → 그 차 주인 (ride.owner, 14번 T2 — 운전을 넘겨받으면 주인)
  const ref = await open(users.r, {
    x: CX, z: CZ - 3, url: DIRECT_WS,
    onMsg: (m, at, s) => {
      if (m.t === 'ride') {
        refRide.receive(m, at);
        ownerOf.set(m.driver, m.owner ?? m.driver);
        for (const v of refOf.values()) v.receive(m, at);
        rideSnaps.push({ t: at, cars: refRide.cars().map((c) => ({ ...c, seats: m.driver === c.driver ? m.seats : undefined })) });
      } else if (m.t === 'state') {
        // 차 주인 기준 (운전을 넘겨받은 사람도 주인 차) → 한 차를 둘이 몰면 차 두 대, 아무도 안 몰면 0대
        const residents = [...s.table.bySid.values()].map((p) => ({ id: p.id, driving: !!(p.car && p.car.d), carOwner: ownerOf.get(p.id) ?? driverOf(p.id) ?? p.id }));
        residentSnaps.push({ t: at, residents });
      }
    },
  });
  sendMove(ref, { x: CX, y: 0, z: CZ - 3, yaw: 0, a: 'idle' }, {});

  // ---- 봇 하나: 접속 · 다시 접속 · 화면 동승 상태(RideView) ----
  const bots = {};
  async function connect(tag, { x, z, resume = false, onMsg }) {
    const bot = bots[tag] ?? (bots[tag] = { tag, u: users[tag], id: null, view: null, denied: [], onMsg });
    bot.st = { sentPl: false };
    bot.s = await open(bot.u, {
      x, z, resume,
      onMsg: (m, at, s) => {
        if (m.t === 'ride') bot.view?.receive(m, at);
        else if (m.t === 'welcome') bot.view?.welcome(m, at); // 14번 T3: 다시 붙으면 welcome.ride 로 화면 동승을 맞춤
        else if (m.t === 'ride.denied') bot.denied.push({ at, reason: m.reason });
        else if (m.t === 'ride.car') { bot.view?.receive(m, at); bot.carAt = at; if (!m.park) drive.tag = tag; } // 14번 T2: 운전대가 이 봇에게 → 이 봇이 차를 몬다 (화면 동승 표시도 지움)
        else if (m.t === 'ride.own') bot.ownAt = at;
        bot.onMsg?.(m, at, s);
      },
    });
    if (!bot.id) { bot.id = bot.s.you; bot.view = new RideView(bot.id); truth(bot.id); }
    sendMove(bot.s, { x, y: 0, z, yaw: 0, a: 'idle' }, bot.st);
    return bot;
  }

  // ---- A 운전: 0.1초마다. park = P0 에 세워 둠(운전 중) · circle = 반지름 40m 원 25m/s ----
  const drive = { mode: 'park', t0: 0, tag: 'a' }; // tag: 지금 차를 모는 봇 (운전 바꾸기면 B)
  const carNow = () => {
    if (drive.mode === 'park') return { ...P0 };
    const th = (now() - drive.t0) * W;
    return { x: CX + CR * Math.cos(th), z: CZ + CR * Math.sin(th), h: (th + Math.PI / 2) % (Math.PI * 2) };
  };
  const A = await connect('a', {
    x: P0.x, z: P0.z,
    onMsg: (m) => { if (m.t === 'ride.req') setTimeout(() => A.s.ws.readyState === WebSocket.OPEN && A.s.ws.send(JSON.stringify({ t: 'ride.answer', req: m.req, ok: true })), 30); },
  });
  const driveIv = setInterval(() => {
    const c = carNow();
    const x = +c.x.toFixed(2), z = +c.z.toFixed(2), h = +c.h.toFixed(3);
    const d = bots[drive.tag] ?? A;
    sendMove(d.s, { x, y: 0, z, yaw: h, a: 'sit', car: { x, z, h, d: true } }, d.st);
  }, 100);

  // ---- B 동승 · C 구경 ----
  const rec = { rc: [], bState: [], cState: [] };
  const B = await connect('b', {
    x: P0.x + 1, z: P0.z,
    onMsg: (m, at) => {
      if (m.t === 'rc' && m.id === A.id) rec.rc.push({ at, m: { ts: m.ts, x: m.x, z: m.z, h: m.h } });
      else if (m.t === 'state') for (const p of m.ps ?? []) if (p.id === A.id) rec.bState.push({ at, p });
    },
  });
  await connect('c', {
    x: CX + 2, z: CZ,
    onMsg: (m, at) => { if (m.t === 'state') for (const p of m.ps ?? []) if (p.id === A.id) rec.cState.push({ at, p }); },
  });
  await sleep(1000);
  const runFrom = now();

  /** 차 옆에 서서 ride.ask → 탈 때까지. busy · 응답 없음이면 3.2초 뒤 다시 */
  async function board(bot, tries = 6) {
    let asks = 0;
    const reasons = [];
    for (let k = 0; k < tries; k++) {
      const c = carNow();
      sendMove(bot.s, { x: +(c.x + 1).toFixed(2), y: 0, z: +c.z.toFixed(2), yaw: 0, a: 'idle' }, bot.st);
      await sleep(200);
      const askAt = now(), seen = bot.denied.length;
      bot.s.ws.send(JSON.stringify({ t: 'ride.ask', to: A.id }));
      asks++;
      while (now() - askAt < 3200 && bot.view.driver !== A.id && bot.denied.length === seen) await sleep(50);
      if (bot.view.driver === A.id) return { ok: true, asks, reasons, ms: Math.round(now() - askAt) };
      reasons.push(bot.denied.length > seen ? bot.denied[bot.denied.length - 1].reason : 'no-answer');
      const wait = 3200 - (now() - askAt);
      if (wait > 0) await sleep(wait);
    }
    return { ok: false, asks, reasons };
  }
  /** 서버 · 화면 모두 내린 상태로 (다음 단계 준비 — 화면만 내린 경우 서버에 ride.leave) */
  async function unboard(bot) {
    if (truth(bot.id).driver || bot.view.driver) {
      bot.s.ws.send(JSON.stringify({ t: 'ride.leave' }));
      for (let i = 0; i < 40 && (truth(bot.id).driver || bot.view.driver); i++) await sleep(50);
      if (!truth(bot.id).driver) bot.view.set(now(), null); // 서버가 내렸다고 알렸는데 화면 메시지를 잃었으면
    }
  }
  async function ensureRiding(bot) {
    if (bot.view.driver === A.id && truth(bot.id).driver === A.id) return { ok: true, asks: 0 };
    await unboard(bot);
    return board(bot);
  }

  const metrics = {};

  // ---------- ride ----------
  if (list.includes('ride')) {
    const boarded = await ensureRiding(B);
    drive.t0 = now(); drive.mode = 'circle';
    const from = drive.t0 + 1500, to = drive.t0 + RIDE_SECONDS * 1000;
    await sleep(RIDE_SECONDS * 1000 + 600);
    const riderFrames = replayRider(rec.rc.filter((e) => e.at >= drive.t0), rec.bState.filter((e) => e.at >= drive.t0), { from, to });
    const watcherFrames = replayTick(rec.cState.filter((e) => e.at >= drive.t0), { from, to });
    const lagsR = circleLags(riderFrames, { cx: CX, cz: CZ, w: W, t0: drive.t0 });
    const lagsC = circleLags(watcherFrames, { cx: CX, cz: CZ, w: W, t0: drive.t0 });
    const tR = countTeleports(riderFrames, { threshold: TELEPORT_CAR }), tC = countTeleports(watcherFrames, { threshold: TELEPORT_CAR });
    const rbR = countRubberBands(riderFrames), rbC = countRubberBands(watcherFrames);
    metrics.rider = {
      frames: riderFrames.length, fastShare: r3(riderFrames.filter((f) => f.src === 'fast').length / Math.max(1, riderFrames.length)),
      rcReceived: rec.rc.filter((e) => e.at >= from && e.at <= to).length,
      teleports: tR.count, rubber: rbR.count, rubberPerMin: r3(rbR.perMin), cv: r3(speedCv(riderFrames, { teleport: TELEPORT_CAR })),
      lagP50: r3(percentile(lagsR, 0.5)), lagP95: r3(percentile(lagsR, 0.95)), boarded,
    };
    metrics.watcher = {
      frames: watcherFrames.length, stateReceived: rec.cState.filter((e) => e.at >= from && e.at <= to).length,
      teleports: tC.count, teleportsPerMin: r3(tC.perMin), rubber: rbC.count, rubberPerMin: r3(rbC.perMin),
      cv: r3(speedCv(watcherFrames, { teleport: TELEPORT_CAR })), lagP50: r3(percentile(lagsC, 0.5)), lagP95: r3(percentile(lagsC, 0.95)),
    };
    raw('ride-rider-frames', ['t_ms', 'x', 'z', 'src', 'lag_ms'], riderFrames.map((f, i) => [Math.round(f.t - drive.t0), f.x, f.z, f.src, lagsR[i]]));
    raw('ride-watcher-frames', ['t_ms', 'x', 'z', 'lag_ms'], watcherFrames.map((f, i) => [Math.round(f.t - drive.t0), f.x, f.z, lagsC[i]]));
    drive.mode = 'park';
    await sleep(1500);
  }

  // ---------- resume ----------
  if (list.includes('resume')) {
    const attempts = [];
    for (const cut of CUTS) {
      const pre = await ensureRiding(B);
      await sleep(500);
      const cutAt = now();
      B.s.ws.close(); // 탭이 잠깐 끊긴 것처럼 bye 없이
      await sleep(cut);
      if (cut > LOST_NOTICE_MS) B.view.lost(cutAt + LOST_NOTICE_MS); // net.js: 3초 넘게 못 붙으면 reset → 확인 대기 (T3 전에는 화면만 내림)
      const before = B.id;
      const c = carNow();
      await connect('b', { x: +(c.x + 1).toFixed(2), z: +c.z.toFixed(2), resume: true });
      await sleep(2500);
      attempts.push({ cutMs: cut, sameId: B.s.you === before, serverRiding: truth(B.id).driver === A.id, clientRiding: B.view.driver === A.id, preBoard: pre.ok });
    }
    const rs = reconnectSummary(attempts);
    metrics.reconnect = { ok: rs.ok, total: rs.total, rate: r3(rs.rate), rows: rs.rows };
    raw('resume', ['cut_ms', 'expect', 'same_id', 'server_riding', 'client_riding', 'ok'],
      rs.rows.map((r) => [r.cutMs, r.expect, r.sameId, r.serverRiding, r.clientRiding, r.ok]));
  }

  // ---------- seat-race ----------
  if (list.includes('seat-race')) {
    await unboard(B);
    const racers = [];
    for (const t of RACE) racers.push(await connect(t, { x: P0.x + 1.5, z: P0.z + 1 }));
    await sleep(800);
    const outcome = await Promise.all(racers.map((b) => board(b)));
    await sleep(1000);
    const serverRiders = refRide.cars().find((c) => c.driver === A.id)?.riders ?? [];
    metrics.seatRace = {
      boarded: outcome.filter((o) => o.ok).length, serverRiders: serverRiders.length,
      rows: racers.map((b, i) => ({ bot: b.tag, ok: outcome[i].ok, asks: outcome[i].asks, reasons: outcome[i].reasons.join('|'), server: truth(b.id).driver === A.id, client: b.view.driver === A.id })),
    };
    raw('seat-race', ['bot', 'boarded', 'asks', 'denials', 'server_riding', 'client_riding'],
      metrics.seatRace.rows.map((r) => [r.bot, r.ok, r.asks, r.reasons, r.server, r.client]));
    for (const b of racers) await unboard(b);
  }

  // ---------- swap (14번 T2): A 가 운전 · B 동승 → 10초마다 B 가 운전 바꿔 달라고(A 자동 수락) ↔ A 가 돌려받기 ----------
  if (list.includes('swap')) {
    const pre = await ensureRiding(B);
    drive.t0 = now(); drive.mode = 'circle';
    await sleep(1000);
    const from = now(), rows = [];
    const waitTag = async (tag, since) => { while (now() - since < 4000 && drive.tag !== tag) await sleep(20); return drive.tag === tag; };
    for (let k = 0; k < SWAPS; k++) {
      let t = now(), seen = B.denied.length;
      B.carAt = null; A.carAt = null;
      B.s.ws.send(JSON.stringify({ t: 'swap.ask' }));
      let ok = await waitTag('b', t);
      rows.push({ kind: 'swap', ok, ms: Math.round((B.carAt ?? now()) - t), denied: B.denied.slice(seen).map((d) => d.reason).join('|') });
      await sleep(SWAP_SECONDS * 1000);
      t = now(); seen = A.denied.length; A.carAt = null;
      A.s.ws.send(JSON.stringify({ t: 'swap.back' }));
      ok = await waitTag('a', t);
      rows.push({ kind: 'back', ok, ms: Math.round((A.carAt ?? now()) - t), denied: A.denied.slice(seen).map((d) => d.reason).join('|') });
      await sleep(SWAP_SECONDS * 1000);
    }
    const to = now();
    const window = residentSnaps.filter((s) => s.t >= from && s.t <= to);
    const okRows = rows.filter((r) => r.ok);
    metrics.swap = {
      handoffs: rows.length, ok: okRows.length, preBoard: pre.ok,
      handoffMsP50: r3(percentile(okRows.map((r) => r.ms), 0.5)), handoffMsMax: okRows.length ? Math.max(...okRows.map((r) => r.ms)) : null,
      frames: window.length, twoCars: twoCars(window).count, zeroCars: zeroCars(window, A.id).count, rows,
    };
    raw('swap', ['kind', 'ok', 'ms', 'denied'], rows.map((r) => [r.kind, r.ok, r.ms, r.denied]));
    drive.mode = 'park';
    await sleep(1500);
  }

  const runTo = now();
  // ---- 전 구간: 좌석 불일치 · 중복 탑승 · 차 두 대 ----
  const mism = Object.values(bots).filter((b) => b.tag !== 'a').map((b) => ({ bot: b.tag, ...seatMismatches(truth(b.id).line, b.view.line, { from: runFrom, to: runTo }) }));
  metrics.seatMismatch = mism.reduce((p, q) => p + q.count, 0);
  metrics.seatMismatchRows = mism;
  const dup = duplicateBoarding(rideSnaps);
  metrics.duplicate = dup.count; metrics.duplicateExamples = dup.examples;
  metrics.twoCars = twoCars(residentSnaps.filter((s) => s.t >= runFrom)).count;
  raw('seat-mismatch', ['bot', 'count', 'longest_ms', 'total_ms'], mism.map((m) => [m.bot, m.count, m.longestMs, m.totalMs]));
  // 좌석 계단 (서버 쪽 진실 vs 화면): 불일치가 어디서 났는지 보려고
  raw('seat-lines', ['bot', 'side', 't_ms', 'driver'], Object.values(bots).flatMap((b) => [['server', truth(b.id).line], ['client', b.view.line]]
    .flatMap(([side, line]) => line.filter((e) => e.t >= runFrom).map((e) => [b.tag, side, Math.round(e.t - runFrom), typeof e.v === 'string' ? e.v.slice(0, 8) : String(e.v)]))));

  clearInterval(driveIv);
  for (const b of Object.values(bots)) { try { b.s.ws.send(JSON.stringify({ t: 'bye' })); b.s.ws.close(); } catch { } }
  try { ref.ws.close(); } catch { }

  const j = judge(metrics, { baselineCv: BASELINE_CV });
  result.metrics = metrics;
  result.judge = j;
  raw('metrics', ['metric', 'value', 'criterion', 'ok'], j.rows.map((r) => [r.name, r.value, r.criterion, r.ok == null ? '' : r.ok]));
  if (args['proxy-stats'] && args['proxy-stats'] !== 'true') result.proxy = await fetch(args['proxy-stats']).then((r) => r.json()).catch(() => null);
  if (!j.pass) fail.push('동승 지표');
}

if (SCENARIOS.includes('basic')) await basic();
const rideList = SCENARIOS.filter((s) => s !== 'basic');
if (rideList.length) await rideFamily(rideList);
result.pass = fail.length === 0;
console.log(JSON.stringify(result, null, 2));
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2));
process.exit(result.pass || args['no-fail'] === 'true' ? 0 : 1);
