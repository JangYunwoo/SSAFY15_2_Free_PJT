// ============================================================
//  섬 동기화 확인 (1025 TODO 15번) — 두 사람(A · B)을 실제로 섬에 넣어 "A 가 움직인 것이 B 화면에 맞게 오는가" 를 잰다.
//
//  node tools/perf/sync-probe.mjs --base http://localhost:18080 [--proto v3|v2|v1] [--seconds 20] [--car-seconds 15] [--bot-prefix syn] [--out r.json]
//
//  1) 위치: A 가 반지름 4m 원을 10Hz 로 걷고(브라우저 net.js 와 같은 보내기 규칙), B 가 받은 A 의 위치를 기록
//     → B 가 받은 빈도(Hz) · 지연(A 가 보낸 때 → B 가 받은 때, 같은 자세끼리 맞춤) p50 · p95 · 최대 ·
//       위치 오차(축마다, 양자화 v2 0.02m 칸 → 반 칸 0.01m 이하여야 함) · 방향 오차(256단계 → 0.7° 이하)
//  1b) 차 (실시간 동기화 S1, docs/designs/realtime-sync.md "재는 법"): A 가 반지름 40m 원을 25m/s 로 차(car.d=true)로 돌며
//     0.1초마다 보냄(보낸 시각 ts 포함) → B 가 받은 차 자리마다 "한 점 사이 속도" 의 변동계수(CV) 를
//     도착 시각으로 잰 것 vs 보낸 시각(ts) 타임라인으로 잰 것. ts 를 못 받으면(v2 · 옛 서버) ts 쪽은 null (기록만, 합격 기준 아님)
//  2) 자리 비움: A 가 away on → B 에 💤 가 2초 안에 · off 도
//  3) 다시 붙기: A 소켓이 끊김(1006 흉내 = 그냥 닫기) → 1초 뒤 resume:true 로 다시 → B 는 leave 를 못 봐야 하고, A 의 번호는 그대로
//  4) 나가기: A 가 bye → B 에 leave 가 2초 안에
//  합격 못 하면 종료 코드 1. 봇은 회원(가입 · 로그인). 운영에서 돌릴 때는 --bot-prefix 로 고정 아이디(정리 SQL 이 잡는 ec2 로 시작)
// ============================================================
import { writeFileSync } from 'node:fs';
import { PROTO_V2, PROTO_V3, StateTable, encodeMove, wrapTs } from '../../frontend/src/game/netWire.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
  return acc;
}, []));
const BASE = args.base ?? 'http://localhost:18080';
const WS = BASE.replace(/^http/, 'ws') + '/ws/island';
const PROTO = args.proto ?? 'v3';
const V2 = PROTO === 'v2' || PROTO === 'v3';
const HELLO_V = PROTO === 'v3' ? PROTO_V3 : PROTO === 'v2' ? PROTO_V2 : undefined;
const CAR_SECONDS = Number(args['car-seconds'] ?? 15);
const SECONDS = Number(args.seconds ?? 20);
const PREFIX = args['bot-prefix'] && args['bot-prefix'] !== 'true' ? args['bot-prefix'] : `syn${Date.now().toString(36).slice(-4)}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const pct = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null);
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return Math.abs(d); };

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

/** 섬 접속 하나. 받은 것을 handlers 로 넘긴다 */
function open(u, { x, z, resume = false, onMsg }) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS, { headers: { Cookie: u.cookie } });
    ws.binaryType = 'arraybuffer';
    const s = { ws, you: null, binary: false, ts: false, closed: false, table: new StateTable() };
    const timer = setTimeout(() => reject(new Error('welcome 이 5초 안에 안 옴')), 5000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', name: u.name, look: {}, x, z, v: HELLO_V, resume: resume || undefined }));
    ws.onmessage = (e) => {
      const at = now();
      if (typeof e.data !== 'string') { onMsg?.({ t: 'state', ps: s.table.decode(e.data) }, at); return; }
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'welcome') {
        s.you = m.you; s.binary = m.v === PROTO_V2 || m.v === PROTO_V3; s.ts = m.v === PROTO_V3;
        for (const p of m.players ?? []) s.table.learn(p);
        clearTimeout(timer); resolve(s);
      } else if (m.t === 'join') s.table.learn(m.p);
      else if (m.t === 'leave') s.table.forget(m.id);
      else if (m.t === 'pl') s.table.places(m.ps);
      onMsg?.(m, at);
    };
    ws.onclose = () => { s.closed = true; };
    ws.onerror = () => { };
  });
}

function sendMove(s, p, state) {
  // 브라우저 net.js 규칙: 바이너리면 장소가 그대로일 때 9B (차 14B, v3 는 +ts 2B), 처음 한 번은 JSON (장소 실음). JSON 은 늘 ts
  const m = { car: null, ...p, ts: wrapTs(now()) };
  if (s.binary && state.sentPl) s.ws.send(encodeMove(m, s.ts));
  else { s.ws.send(JSON.stringify({ t: 'move', ...m, pl: 'world' })); state.sentPl = true; }
}

const result = { base: BASE, proto: PROTO, seconds: SECONDS, checks: {} };
const fail = [];
const check = (name, ok, detail) => { result.checks[name] = { ok, ...detail }; if (!ok) fail.push(name); };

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
result.pass = fail.length === 0;
console.log(JSON.stringify(result, null, 2));
if (args.out) writeFileSync(args.out, JSON.stringify(result, null, 2));
process.exit(result.pass ? 0 : 1);
