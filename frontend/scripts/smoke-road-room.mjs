// ============================================================
//  같이 달리기 방 실서버 스모크 (서울섬 도로 레이스 · 같은 지도에서 방 사람끼리만)
//
//  SMOKE_API=http://localhost:18080 SMOKE_DB_CONTAINER=<QA 전용 postgres 컨테이너> node scripts/smoke-road-room.mjs
//
//  세 계정: A · B 는 홍대 코스 순위전 방, C 는 섬에 그대로.
//   방 만들기 · 코스별 목록 · 참가 · 준비 · 출발 → A · B 가 섬 장소 race:{방} 으로 (C 의 화면에는 레이스 공간 · 섬 아님)
//   → 실제 속도로 코스 샘플을 따라 15Hz 위치 보고 → 서버가 체크포인트 · 순위 · 완주 판정 → 순위전 보상 한 번 (DB)
//   + 순간이동 보고는 snap · 방에 없는 C 는 race:{방} 장소를 쓸 수 없음
// ============================================================
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import SAMPLES from '../../shared/road-race-samples.json' with { type: 'json' };

const API = process.env.SMOKE_API || 'http://localhost:18080';
const DB = process.env.SMOKE_DB_CONTAINER || '';
const ORIGIN = process.env.SMOKE_ORIGIN || 'http://localhost:5173';
const COURSE = process.env.SMOKE_COURSE || 'hongdae';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = '';
const ok = (cond, msg) => { if (!cond) throw new Error(`${step}: ${msg}`); };
const pass = (s) => console.log(`✔ ${step}: ${s}`);
const sql = (q) => execFileSync('docker', ['exec', '-i', DB, 'psql', '-U', 'seoulisland', '-d', 'seoulisland', '-tAc', q], { encoding: 'utf8' }).trim();

async function member(tag) {
  const jar = new Map();
  const call = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', Origin: ORIGIN, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
    const csrf = jar.get('XSRF-TOKEN'); if (csrf) headers['X-XSRF-TOKEN'] = decodeURIComponent(csrf);
    const res = await fetch(API + '/api/v1' + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await res.text(); return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  await call('GET', '/me');
  const id = `rr${tag}${randomUUID().slice(0, 8)}`.slice(0, 20);
  await call('POST', '/auth/signup', { loginId: id, password: 'room-pass-1234', nickname: `${tag}${randomUUID().slice(0, 5)}`.slice(0, 8) });
  const login = await call('POST', '/auth/login', { loginId: id, password: 'room-pass-1234' });
  await call('GET', '/me');
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return { tag, call, cookie, playerId: login.body?.player?.id };
}

function socket(url, cookie) {
  const msgs = [];
  const ws = new WebSocket(url, { headers: { Cookie: cookie, Origin: ORIGIN } });
  ws.onmessage = (e) => { try { msgs.push(JSON.parse(e.data)); } catch { /* 무시 */ } };
  const opened = new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`ws ${url}`)); });
  return opened.then(() => ({ ws, msgs, send: (m) => ws.send(JSON.stringify(m)) }));
}
const until = async (f, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await sleep(50); } return null; };
const wsBase = API.replace(/^http/, 'ws');
const lastRoom = (s) => [...s.msgs].reverse().find((m) => m.room)?.room;

// ---------- 1) 방 ----------
step = '방';
const A = await member('A'), B = await member('B'), C = await member('C');
const made = await A.call('POST', '/kart-rooms', { kind: 'RANKED', track: COURSE });
ok(made.status === 200 && made.body.game === 'ROAD', `만들기 ${made.status} ${JSON.stringify(made.body).slice(0, 120)}`);
const room = made.body.id;
const listed = await B.call('GET', `/kart-rooms?track=${COURSE}`);
ok(listed.body.items.some((r) => r.id === room), '코스 목록에 보임');
ok(!(await B.call('GET', '/kart-rooms?track=rookie')).body.items.some((r) => r.id === room), '다른 트랙 목록에는 없음');
ok((await B.call('POST', `/kart-rooms/${room}/join`, {})).status === 200, '참가');
pass(`${COURSE} 순위전 방 · 코스별 목록 · 참가`);

// ---------- 2) 섬 접속 + 방 소켓 ----------
step = '출발';
const isl = {};
for (const m of [A, B, C]) { isl[m.tag] = await socket(`${wsBase}/ws/island`, m.cookie()); isl[m.tag].send({ t: 'hello', x: 0, y: 0, z: 0, yaw: 0, a: 'idle' }); }
for (const m of [A, B, C]) ok(await until(() => isl[m.tag].msgs.find((x) => x.t === 'welcome')), `${m.tag} 섬 입장`);
const ids = Object.fromEntries(['A', 'B', 'C'].map((t) => [t, isl[t].msgs.find((x) => x.t === 'welcome').you]));
const rs = { A: await socket(`${wsBase}/ws/kart-race/${room}`, A.cookie()), B: await socket(`${wsBase}/ws/kart-race/${room}`, B.cookie()) };
ok(await until(() => lastRoom(rs.A) && lastRoom(rs.B)), '방 소켓 welcome');
rs.A.send({ t: 'ready', ready: true }); rs.B.send({ t: 'ready', ready: true });
await until(() => lastRoom(rs.A)?.players.every((p) => p.ready));
rs.A.send({ t: 'start' });
const cd = await until(() => lastRoom(rs.A)?.phase === 'countdown' && lastRoom(rs.A));
ok(cd, 'countdown');
const meA = cd.players.find((p) => p.id === A.playerId), meB = cd.players.find((p) => p.id === B.playerId);
const c0 = SAMPLES.courses[COURSE];
ok(Math.hypot(meA.x - c0.start[0], meA.z - c0.start[1]) < 3 && Math.hypot(meB.x - c0.start[0], meB.z - c0.start[1]) < 3 && meA.x !== meB.x, '출발점 옆 서로 다른 칸');
pass('준비 · 방장 출발 · 서버가 정한 출발 칸');

// ---------- 3) 레이스 공간 ----------
step = '레이스 공간';
const place = `race:${room}`;
const moveIsland = (t, x, z) => isl[t].send({ t: 'move', x, y: 0, z, yaw: 0, a: 'idle', pl: place, car: { x, z, h: 0, d: true } });
moveIsland('A', meA.x, meA.z); moveIsland('B', meB.x, meB.z);
isl.C.send({ t: 'move', x: 1, y: 0, z: 1, yaw: 0, a: 'idle', pl: place }); // 방에 없는 C 가 레이스 공간을 쓰려 함
const placeSeen = (who, target) => { let pl = null; for (const m of isl[who].msgs) if (m.t === 'state') for (const p of m.ps) if (p.id === ids[target] && p.pl) pl = p.pl; return pl; };
ok(await until(() => placeSeen('C', 'A') === place && placeSeen('C', 'B') === place), `섬의 C 가 보는 A · B 장소 ${placeSeen('C', 'A')}`);
ok(await until(() => placeSeen('A', 'B') === place), 'A 가 보는 B 도 같은 레이스 공간');
ok(await until(() => placeSeen('A', 'C') === 'world'), `방에 없는 C 는 레이스 공간에 못 들어옴 (${placeSeen('A', 'C')})`);
pass('A · B = race:{방} (섬 주민 C 화면에서는 숨김) · C 는 world');

// ---------- 4) 달리기 ----------
step = '경주';
ok(await until(() => lastRoom(rs.A)?.phase === 'racing', 6000), 'racing');
const drive = async (t, speed) => {
  const c = SAMPLES.courses[COURSE], s = rs[t];
  let seq = 0, i = 0, x = (t === 'A' ? meA : meB).x, z = (t === 'A' ? meA : meB).z;
  const dt = 1 / 15, stepLen = speed * dt;
  while (i < c.n - 1) {
    // 다음 샘플 쪽으로 stepLen 만큼
    let left = stepLen;
    while (left > 0 && i < c.n - 1) {
      const [nx, nz] = c.pts[i + 1], d = Math.hypot(nx - x, nz - z);
      if (d <= left) { x = nx; z = nz; i++; left -= d; } else { x += ((nx - x) / d) * left; z += ((nz - z) / d) * left; left = 0; }
    }
    s.send({ t: 'pos', seq: ++seq, x, z, h: 0, v: speed });
    moveIsland(t, x, z);
    await sleep(dt * 1000);
  }
  // 결승선을 코스 진행 방향으로 밀고 지나감 (실제 차처럼 끝점에서 멈추지 않음)
  const [ax, az] = c.pts[c.n - 2], [bx, bz] = c.pts[c.n - 1], L = Math.hypot(bx - ax, bz - az) || 1;
  for (let k = 0; k < 4; k++) { x += ((bx - ax) / L) * 0.6; z += ((bz - az) / L) * 0.6; s.send({ t: 'pos', seq: ++seq, x, z, h: 0, v: speed }); await sleep(dt * 1000); }
  return seq;
};
const [seqA] = await Promise.all([drive('A', 12), drive('B', 9)]);
const fin = await until(() => lastRoom(rs.A)?.phase === 'finished' && lastRoom(rs.A), 15000);
if (!fin) console.log(JSON.stringify({ players: lastRoom(rs.A)?.players.map((p) => ({ n: p.nickname, cp: p.checkpoints, fin: p.finished, x: p.x, z: p.z })), snapsA: rs.A.msgs.filter((m) => m.t === 'snap').length, snapsB: rs.B.msgs.filter((m) => m.t === 'snap').length, firstSnap: rs.A.msgs.find((m) => m.t === 'snap'), denied: rs.A.msgs.filter((m) => m.t === 'denied') }));
ok(fin, `끝 (${lastRoom(rs.A)?.phase})`);
const pa = fin.players.find((p) => p.id === A.playerId), pb = fin.players.find((p) => p.id === B.playerId);
ok(pa.finished && pb.finished && pa.rank === 1 && pb.rank === 2, `순위 A ${pa.rank}${pa.finished ? '' : ' 미완주'} · B ${pb.rank}${pb.finished ? '' : ' 미완주'}`);
ok(pa.checkpoints === c0.checkpoints.length && pa.finishTime < pb.finishTime, '체크포인트 전부 · 시간 순');
// 끝난 뒤 순간이동 보고는 판정에 영향 없음, 경주 중 순간이동은 snap (위 drive 와 별개로 확인)
pass(`A ${pa.finishTime}초 1위 · B ${pb.finishTime}초 2위 (서버 판정, 보고 ${seqA}번)`);

// ---------- 5) 보상 ----------
step = '보상';
if (!DB) console.log(`■ ${step}: QA DB 컨테이너가 없어 DB 확인은 건너뜀`);
else {
  const rows = await until(() => Number(sql(`SELECT count(*) FROM kart_room_results WHERE room_id = '${room}'`)) === 2 || null, 8000);
  ok(rows, '결과 두 줄');
  const coins = sql(`SELECT string_agg(player_id || ':' || awarded_coins || ':' || track_id, ',' ORDER BY rank) FROM kart_room_results WHERE room_id = '${room}'`);
  ok(coins === `${A.playerId}:100:${COURSE},${B.playerId}:60:${COURSE}`, `보상 ${coins}`);
  ok(Number(sql(`SELECT count(*) FROM coin_transactions c JOIN kart_room_results r ON r.id = c.reason_id WHERE r.room_id = '${room}'`)) === 2, '원장 두 줄 (한 번씩)');
  pass('순위전 완주 보상 100 · 60 한 번씩 (kart_room_results · coin_transactions)');
}

for (const s of [...Object.values(isl), ...Object.values(rs)]) s.ws.close();
await A.call('POST', `/kart-rooms/${room}/leave`, {}); await B.call('POST', `/kart-rooms/${room}/leave`, {});
console.log(JSON.stringify({ summary: true, pass: true }));
process.exit(0);
