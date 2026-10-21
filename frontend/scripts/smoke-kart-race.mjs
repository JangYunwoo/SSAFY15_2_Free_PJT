// ============================================================
//  카트 레이스 상세 기록 실서버 스모크 (docs/kart-racing.md)
//
//  SMOKE_API=http://localhost:18080 node scripts/smoke-kart-race.mjs
//
//  브라우저 대신 node 에서 프런트의 실제 코드(kartRace 코어 · kartAI · kartRecord · kartRaceApi)로 떠 있는 백엔드를 부른다
//   새 회원 → headless 3바퀴 경기(AI 3대) → 상세 기록 저장 → 같은 raceId·key 재전송(replay) → 벨·원장 1번만
//   → 다른 body 로 같은 raceId(409) → DNF 저장(보상 0) → 알 수 없는 필드(400)
//  실패하면 원인을 찍고 exit 1
// ============================================================
import { randomUUID } from 'node:crypto';

const API = process.env.SMOKE_API || 'http://localhost:18080';
const realFetch = globalThis.fetch;
let jar = new Map();
globalThis.fetch = async (input, init = {}) => {
  const url = String(input), absolute = url.startsWith('/') ? API + url : url;
  const headers = new Headers(init.headers || {});
  if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
  const res = await realFetch(absolute, { ...init, headers, redirect: 'manual' });
  for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
  return res;
};

const { authApi } = await import('../src/api/authApi.js');
const { walletApi } = await import('../src/api/walletApi.js');
const { kartRaceApi } = await import('../src/api/kartRaceApi.js');
const { runRace, kartSummary } = await import('../src/game/minigames/kartRace.js');
const { createRoster, scriptedPlayer, decide } = await import('../src/game/minigames/kartAI.js');
const { startRecord, KartRecorder } = await import('../src/game/minigames/kartRecord.js');
const { raceReward } = await import('../src/game/minigames/kartConfig.js');
const { rng } = await import('../src/game/rng.js');

let step = 'start';
const ok = (cond, msg) => { if (!cond) throw new Error(`${step}: ${msg}`); };
const log = (s) => console.log(`✔ ${s}`);
const kartRewards = async () => (await walletApi.coinTransactions(null, 50)).items.filter((t) => t.reasonType === 'GAME_REWARD');

try {
  step = 'member';
  const id = `kart${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await authApi.signup({ loginId: id, password: 'smoke-pass-1234', nickname: `카트${randomUUID().slice(0, 4)}` });
  await authApi.login({ loginId: id, password: 'smoke-pass-1234' });
  const before = (await walletApi.wallet()).coinBalance;
  log(`회원 ${id} 잔액 ${before}`);

  step = 'race';
  const seed = 11, roster = createRoster({ difficulty: 'NORMAL', rng: rng(seed) });
  const { race } = runRace({ seed, controllers: [scriptedPlayer(rng(seed)), ...roster.map((ai) => (k, r) => decide(ai, k, r, r.karts[0]))] });
  const summary = kartSummary(race, race.karts[0]);
  ok(!summary.dnf && summary.checkpointCount === 24, `완주해야 함 ${JSON.stringify(summary)}`);
  log(`headless 경기 ${summary.finishRank}위 ${summary.finishTime}초 (베스트 랩 ${summary.bestLapTime})`);

  step = 'save';
  const recorder = new KartRecorder({ api: kartRaceApi, member: true });
  const rec = startRecord({ vehicleId: null, difficulty: 'NORMAL' });
  recorder.finalize(rec, summary, 'KEYBOARD');
  await rec.pending;
  ok(rec.state === 'saved', `저장 실패 ${JSON.stringify(rec.error)}`);
  const res = rec.response;
  ok(res.replay === false && res.raceId === rec.raceId, '첫 저장은 replay=false');
  ok(res.reward.awardedCoins === raceReward(rec.body), `서버 보상 ${res.reward.awardedCoins} ≠ 공식 ${raceReward(rec.body)}`);
  ok(res.reward.totalCoins === before + res.reward.awardedCoins, '잔액 증가');
  ok(res.records.newBestFinish && res.records.bestFinishTime === summary.finishTime, '첫 완주는 최고 기록');
  log(`저장 200 replay=false 보상 ${res.reward.awardedCoins}벨 → ${res.reward.totalCoins}`);

  step = 'replay';
  const again = await kartRaceApi.submit(rec.body, rec.key);
  ok(again.replay === true, 'replay=true');
  ok(JSON.stringify({ ...again, replay: false }) === JSON.stringify(res), '같은 canonical 응답');
  const sameRaceNewKey = await kartRaceApi.submit(rec.body, randomUUID());
  ok(sameRaceNewKey.replay === true && sameRaceNewKey.createdAt === res.createdAt, '같은 raceId 다른 key 도 replay');
  const wallet = (await walletApi.wallet()).coinBalance;
  ok(wallet === res.reward.totalCoins, `재전송 뒤 잔액 그대로 ${wallet}`);
  const ledger = (await kartRewards()).filter((t) => t.amount === res.reward.awardedCoins);
  ok(ledger.length === 1, `보상 원장 1줄 (${ledger.length})`);
  log('같은 경기 재전송 2번 → 같은 응답 · 잔액 그대로 · GAME_REWARD 원장 1줄');

  step = 'conflict';
  try { await kartRaceApi.submit({ ...rec.body, driftCount: rec.body.driftCount + 1 }, rec.key); ok(false, '409 여야 함'); }
  catch (e) { ok(e.status === 409 && e.code === 'IDEMPOTENCY_CONFLICT', `실제 ${e.status} ${e.code}`); }
  log('같은 raceId 다른 body → 409 IDEMPOTENCY_CONFLICT');

  step = 'dnf';
  const dnfRec = startRecord({ vehicleId: null, difficulty: 'EXPERT' });
  recorder.finalize(dnfRec, { ...summary, dnf: true, finishRank: null, finishTime: null, completedLaps: 1, checkpointCount: 12, bestLapTime: summary.bestLapTime }, 'KEYBOARD');
  await dnfRec.pending;
  ok(dnfRec.state === 'saved' && dnfRec.response.reward.awardedCoins === 0, `DNF 저장 ${JSON.stringify(dnfRec.error || dnfRec.response)}`);
  ok(dnfRec.response.records.bestFinishTime === summary.finishTime, 'DNF 는 최고 기록에 안 들어감');
  log('DNF 저장 200 · 보상 0 · 최고 기록 유지');

  step = 'invalid';
  try { await kartRaceApi.submit({ ...rec.body, raceId: randomUUID(), checkpointCount: 23 }, randomUUID()); ok(false, '400 여야 함'); }
  catch (e) { ok(e.status === 400 && e.code === 'INVALID_RACE_RESULT', `실제 ${e.status} ${e.code}`); }
  try { await kartRaceApi.submit({ ...rec.body, raceId: randomUUID(), coins: 9999 }, randomUUID()); ok(false, '400 여야 함'); }
  catch (e) { ok(e.status === 400, `client coins 거절 ${e.status} ${e.code}`); }
  log('모순(checkpoint 23)·client coins → 400');
  console.log('\nkart race smoke: PASS');
} catch (e) {
  console.error(`✖ ${e.message}`);
  process.exit(1);
}
