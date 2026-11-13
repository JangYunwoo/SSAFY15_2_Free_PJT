// node --test agents/test/casino.test.mjs — 카지노 ↔ 강원아일랜드 낚시 자금 순환 (2026-11-07 생활 동선 4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Casino, CASINO_DEFAULTS, CASINO_ROOM, GANGWON, onGangwon } from '../casino.mjs';
import { FARM } from '../farm.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(ROOT, '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const gambler = { nickname: '도박시험', spot: { x: 35.5, z: 77.5 }, casino: 'often', goalTypes: ['GAMBLER'] };
const PLAY = 3 * 10 * 100; // often: 3판 × 칩 10 × 100냥

/**
 * 서버 흉내 (원장): 지갑 · 칩 · 들고 있는 물고기. 칩 · 슬롯은 카지노 안에서만, 생선 판매는 카트 4m 안(바깥)에서만.
 * spinPayout: 판마다 당첨 칩 (기본 0 = 다 잃음)
 */
function server(wander, { coins = 5000, spinPayout = () => 0, sellCode = null } = {}) {
  const st = { coins, chips: 0, fish: 0, sold: 0 };
  const calls = [];
  const api = async (method, path, body) => {
    calls.push({ method, path, body, place: wander.place, x: wander.x, z: wander.z });
    const ok = (json) => ({ ok: true, status: 200, json });
    if (path === '/api/v1/me') return ok({ player: { coinBalance: st.coins } });
    if (path.startsWith('/api/v1/casino/')) {
      if (wander.place !== 'shop:casino') return { ok: false, status: 403, json: { code: 'NOT_AT_CASINO' } };
      if (path === '/api/v1/casino/chips') return ok({ balance: st.chips });
      if (path === '/api/v1/casino/chips/exchange') {
        if (body.direction === 'BUY') {
          if (st.coins < body.quantity * 100) return { ok: false, status: 422, json: { code: 'INSUFFICIENT_COIN' } };
          st.coins -= body.quantity * 100; st.chips += body.quantity; return ok({});
        }
        st.chips -= body.quantity; st.coins += body.quantity * 100; return ok({});
      }
      if (path === '/api/v1/casino/slots/spins') {
        if (st.chips < 10) return { ok: false, status: 422, json: { code: 'INSUFFICIENT_CHIP' } };
        const payout = spinPayout(); st.chips += payout - 10; return ok({ payout });
      }
    }
    if (path === '/api/v1/fishing/catches/sell-all') {
      const near = wander.place === 'world' && Math.hypot(wander.x - GANGWON.cart.x, wander.z - GANGWON.cart.z) <= GANGWON.cart.sellRadius;
      if (!near) return { ok: false, status: 403, json: { code: 'FISH_NOT_AT_MARKET' } };
      if (sellCode) return { ok: false, status: 409, json: { code: sellCode } };
      if (!st.fish) return { ok: false, status: 409, json: { code: 'FISH_EMPTY' } };
      const paid = st.fish * 400; st.coins += paid; st.sold += st.fish;
      const r = ok({ soldCount: st.fish, paidCoins: paid, keptCount: 0, coinBalance: st.coins }); st.fish = 0; return r;
    }
    return { ok: false, status: 404, json: {} };
  };
  return { api, calls, st };
}

/** 생활(Life) 흉내: 걷기 · 이동 · 낚시(잡을 마릿수를 정해 둠) */
function setup(opts = {}, { who = gambler, travelOk = true, catches = [3, 3, 3, 3], settings = {} } = {}) {
  let t = Date.parse('2026-11-07T15:00:00+09:00');
  const wander = new Wanderer(grid, who, { rng: () => 0.5 });
  wander.autopilot = false;
  const srv = server(wander, opts);
  const places = [];
  const sleep = async (ms) => {
    for (let left = ms; left > 0; left -= 250) { t += Math.min(250, left); wander.step(Math.min(250, left) / 1000); places.push({ place: wander.place, x: wander.x, z: wander.z }); }
    await Promise.resolve();
  };
  const fishedAt = [];
  const life = {
    wander, fish: 0, shown: () => {},
    travelAndWait: async (target) => { if (!travelOk) return false; wander.x = target.x; wander.z = target.z; return true; },
    fishSession: async (spot) => {
      fishedAt.push({ x: wander.x, z: wander.z, place: wander.place, spot });
      const n = catches.shift() ?? 0;
      life.fish += n; srv.st.fish += n;
      await sleep(30_000);
      return n ? { summary: `낚시로 ${n}마리 잡음`, count: n } : { ok: false, failure: 'NO_FISH', summary: '못 잡음', count: 0 };
    },
  };
  let coins = srv.st.coins;
  const casino = new Casino({ card: who, api: srv.api, now: () => t, sleep, rng: () => 0.5, coins: () => coins, setCoins: (n) => { coins = n; }, settings });
  const sync = () => { coins = srv.st.coins; };
  return { casino, life, wander, srv, places, fishedAt, sync, now: () => t, advance: (ms) => { t += ms; } };
}

test('강원아일랜드 자리가 지도 · 서버 규칙과 같다 (낚시터는 바닷가 · 카트는 서버 판매 자리 · 길에 물 · 호수 · 건물 없음)', async () => {
  const cart = JSON.parse(readFileSync(join(REPO, 'shared', 'fishCart.json'), 'utf8'));
  assert.deepEqual([GANGWON.cart.x, GANGWON.cart.z, GANGWON.cart.sellRadius], [cart.x, cart.z, cart.sellRadius]);
  assert.ok(Math.hypot(GANGWON.sellAt.x - cart.x, GANGWON.sellAt.z - cart.z) < cart.sellRadius - 1, '판매 자리는 카트 반경 안');
  const { SeoulMap, T, GANGWON_ISLAND, GANGWON_PIER, onGangwonIsland } = await import(pathToFileURL(join(REPO, 'frontend', 'src', 'game', 'seoulMap.js')).href);
  const { seaFishingSpot } = await import(pathToFileURL(join(REPO, 'frontend', 'src', 'game', 'seaFishingShore.js')).href);
  const map = new SeoulMap();
  for (const s of GANGWON.fishSpots) {
    const f = seaFishingSpot(map, s.x, s.z);
    assert.ok(f && !f.blocked && f.water === 'sea', `낚시 자리 ${s.x},${s.z}`);
    assert.ok(Math.hypot(s.x - cart.x, s.z - cart.z) < 12, '판매 카트 바로 앞');
  }
  assert.deepEqual([GANGWON.casinoDoor.x, GANGWON.casinoDoor.z], [GANGWON_ISLAND.x, GANGWON_ISLAND.z + 6.5], '카지노 문 (CASINO_INTERACTION.ret)');
  assert.ok(Math.abs(GANGWON.landing.x - GANGWON_PIER.x) < 1 && GANGWON.landing.z < GANGWON_PIER.shore, '선착장 바로 안쪽 땅');
  const tile = (x, z) => map.tile[map.i(...map.t(x, z))];
  const lake = { x: GANGWON_ISLAND.x, z: GANGWON_ISLAND.z + 26, rx: 12, rz: 9 };
  const inLake = (x, z) => z <= lake.z && z >= lake.z - lake.rz && ((x - lake.x) / lake.rx) ** 2 + ((z - lake.z) / lake.rz) ** 2 <= 1;
  const inCasino = (x, z) => x > GANGWON_ISLAND.x - 10.2 && x < GANGWON_ISLAND.x + 10.2 && z > GANGWON_ISLAND.z - 9.5 && z < GANGWON_ISLAND.z + 3.17;
  const routes = [[GANGWON.landing, ...GANGWON.toShore, ...GANGWON.fishSpots], [GANGWON.fishSpots[0], GANGWON.sellAt], [GANGWON.fishSpots[1], GANGWON.sellAt],
    [GANGWON.sellAt, ...GANGWON.toCasino, GANGWON.casinoDoor], [GANGWON.landing, ...GANGWON.toShore, GANGWON.sellAt]];
  for (const pts of routes) for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25);
    for (let i = 0; i <= n; i++) {
      const x = a.x + (b.x - a.x) * i / n, z = a.z + (b.z - a.z) * i / n;
      assert.ok(tile(x, z) !== T.WATER && !inLake(x, z) && !inCasino(x, z) && onGangwonIsland(x, z), `길 ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
  for (const p of [GANGWON.landing, GANGWON.sellAt, GANGWON.casinoDoor, ...GANGWON.fishSpots]) assert.ok(onGangwon(p.x, p.z));
  assert.ok(!onGangwon(FARM.pier.x, FARM.pier.z));
});

test('카지노 방 좌표: 슬롯머신 앞 자리가 브라우저 casinoInterior.js 와 같다', () => {
  const src = readFileSync(join(REPO, 'frontend', 'src', 'game', 'casinoInterior.js'), 'utf8');
  assert.match(src, /CASINO_ROOM = Object\.freeze\(\{ halfX: 22, halfZ: 16 \}\)/);
  assert.match(src, /\{ x: -17\.2, z: -8\.5, turn: Math\.PI \/ 2, scale: SLOT_SCALE \}/);
  const scale = 1.15 * 1.5, useX = -17.2 + 0.72 * scale + 0.36;
  assert.deepEqual(CASINO_ROOM.slots.map((s) => [s.x, s.z]), [-1.1154, 0, 1.1154].map((lx) => [+useX.toFixed(1), +(-8.5 - lx * scale).toFixed(2)]));
  assert.equal(CASINO_ROOM.entry.z, 16 - 2.2);
});

test('카지노 정상 플레이: 강원아일랜드까지 가서 카지노 안 슬롯머신 앞에서 칩 · 슬롯, 실제 코인이 바뀐다', async () => {
  const a = setup({ coins: 9000, spinPayout: () => 15 });
  const r = await a.casino.session(a.life);
  assert.notEqual(r.ok, false, r.summary);
  assert.equal(r.count, 3);
  assert.equal(a.srv.st.coins, 9000 + 3 * 5 * 100, '이긴 만큼 실제 지갑이 늘어남');
  const spins = a.srv.calls.filter((c) => c.path.endsWith('/spins'));
  assert.ok(spins.every((c) => c.place === 'shop:casino'), '카지노 안에서');
  assert.ok(spins.every((c) => CASINO_ROOM.slots.some((s) => Math.hypot(s.x - c.x, s.z - c.z) < 0.3)), '슬롯머신 앞에서');
  assert.ok(a.places.some((p) => p.place === 'world' && onGangwon(p.x, p.z)), '강원아일랜드를 걸어감');
  assert.ok(Math.hypot(a.wander.x - FARM.pier.x, a.wander.z - FARM.pier.z) < 2, '끝나면 본섬 잠원 선착장');
});

test('자금 부족 감지: 적극적 성향은 돈이 모자라면 카지노 대신 자금 순환을 고르고, 다른 성향에는 강요하지 않음', () => {
  const a = setup({ coins: 1000 });
  a.sync();
  assert.equal(a.casino.candidate()?.id, 'casino_fund');
  const rich = setup({ coins: 9000 });
  assert.equal(rich.casino.candidate()?.id, 'casino');
  for (const tier of ['sometimes', 'rarely', 'never']) {
    const b = setup({ coins: 1000 }, { who: { ...gambler, casino: tier, goalTypes: [] } });
    assert.equal(b.casino.candidate(), null, `${tier}: 순환 안 함`);
  }
});

test('전체 순환: 카지노에서 돈을 잃음 → 강원 낚시터에서 낚시 → 앞 카트에서 판매 → 목표 금액 → 카지노 복귀 → 게임 재개', async () => {
  const a = setup({ coins: CASINO_DEFAULTS.minLivingCoins + PLAY + 500 }, { catches: [8, 8, 8] });
  const r1 = await a.casino.session(a.life);
  assert.equal(r1.count, 3);
  assert.ok(a.casino.fund, '돈이 떨어져 자금 순환 시작');
  assert.ok(onGangwon(a.wander.x, a.wander.z), '본섬으로 돌아가지 않고 섬에 남음');
  assert.equal(a.casino.candidate()?.id, 'casino_fund');
  let r, n = 0;
  do { r = await a.casino.fundSession(a.life); n++; } while (a.casino.fund && n < 5);
  assert.match(r.summary, /카지노 복귀/);
  assert.ok(a.fishedAt.length >= 1 && a.fishedAt.every((f) => f.place === 'world' && GANGWON.fishSpots.some((s) => Math.hypot(s.x - f.x, s.z - f.z) < 1)), '판매 카트 앞 바닷가에서 낚시');
  const sells = a.srv.calls.filter((c) => c.path === '/api/v1/fishing/catches/sell-all');
  assert.ok(sells.length >= 1 && sells.every((c) => Math.hypot(c.x - GANGWON.cart.x, c.z - GANGWON.cart.z) <= GANGWON.cart.sellRadius), '카트 앞에서 판매');
  const buys = a.srv.calls.filter((c) => c.path === '/api/v1/casino/chips/exchange' && c.body.direction === 'BUY');
  assert.equal(buys.length, 2, '처음 한 번 + 복귀해서 한 번');
  const lastSell = a.srv.calls.lastIndexOf(sells.at(-1)), secondBuy = a.srv.calls.indexOf(buys[1]);
  assert.ok(lastSell < secondBuy, '팔고 나서 카지노로 돌아가 다시');
  assert.ok(a.srv.st.sold >= 3);
});

test('복귀 금액: 조금 생겼다고 바로 카지노로 왕복하지 않는다 (생활비 + 슬롯 2번 + 이동비)', async () => {
  const a = setup({ coins: 1500 }, { catches: [1, 1, 1], settings: { travelCost: 200 } });
  a.sync();
  assert.equal(a.casino.resumeAt, 1500 + 2 * PLAY + 200);
  const r = await a.casino.fundSession(a.life); // 1마리(400냥) 팔아도 1900 < 목표
  assert.ok(!/카지노 복귀/.test(r.summary));
  assert.ok(!a.srv.calls.some((c) => c.path.startsWith('/api/v1/casino/')), '카지노에 안 감');
  assert.ok(a.casino.fund, '계속 모으는 중');
});

test('낚시 실패 · 판매할 물고기 없음: 두 번 연달아 빈손이면 순환을 포기하고 본섬으로 (무한 반복 없음)', async () => {
  const a = setup({ coins: 500 }, { catches: [0, 0, 0, 0] });
  a.sync();
  const r1 = await a.casino.fundSession(a.life);
  assert.equal(r1.ok, false);
  assert.ok(a.casino.fund, '한 번은 다시');
  const r2 = await a.casino.fundSession(a.life);
  assert.equal(r2.failure, 'NO_FISH');
  assert.equal(a.casino.fund, null, '포기');
  assert.ok(!a.srv.calls.some((c) => c.path === '/api/v1/fishing/catches/sell-all'), '팔 게 없으면 판매 요청도 안 보냄');
  assert.ok(Math.hypot(a.wander.x - FARM.pier.x, a.wander.z - FARM.pier.z) < 2, '본섬으로 돌아감');
  assert.equal(a.casino.candidate(), null, '한동안 카지노 · 순환 모두 쉼');
});

test('판매 실패(하루 판매 상한 등)도 시도 횟수 안에서 끝난다', async () => {
  const a = setup({ coins: 500, sellCode: 'FISH_DAILY_CAP' }, { catches: [2, 2, 2, 2] });
  a.sync();
  let n = 0;
  while (a.casino.fund !== null || n === 0) { await a.casino.fundSession(a.life); n++; if (n > 5) break; }
  assert.ok(n <= CASINO_DEFAULTS.fundTrips, `${n}번 안에 끝`);
  assert.equal(a.casino.fund, null);
});

test('이동 실패: 강원아일랜드에 못 가면 실패하고 쉼 (같은 이동을 바로 되풀이하지 않음)', async () => {
  const a = setup({ coins: 500 }, { travelOk: false });
  a.sync();
  const r = await a.casino.fundSession(a.life);
  assert.equal(r.failure, 'TRAVEL_FAILED');
  assert.equal(a.casino.candidate(), null, '20분 쉼');
  a.advance(21 * 60_000);
  assert.equal(a.casino.candidate()?.id, 'casino_fund', '쉼 뒤 다시 계획');
  const b = setup({ coins: 9000 }, { travelOk: false });
  const r2 = await b.casino.session(b.life);
  assert.equal(r2.failure, 'TRAVEL_FAILED');
  assert.ok(!b.srv.calls.some((c) => c.path.startsWith('/api/v1/casino/')));
});

test('일일 손실 한도: 하루 한도만큼 잃으면 그날은 카지노도 순환도 안 함', async () => {
  const a = setup({ coins: 50_000 }, { settings: { dailyLossLimit: PLAY * 2, revisitMinutes: 0 } });
  await a.casino.session(a.life); a.sync();
  assert.equal(a.casino.candidate()?.id, 'casino', '아직 한도 전');
  await a.casino.session(a.life); a.sync();
  assert.equal(a.casino.lostToday(), PLAY * 2);
  assert.equal(a.casino.candidate(), null, '한도에 닿음');
  a.casino.startFund();
  assert.equal(a.casino.candidate(), null, '순환도 멈춤');
  assert.equal(a.casino.fund, null);
  a.advance(24 * 60 * 60_000);
  assert.equal(a.casino.candidate()?.id, 'casino', '다음 날 다시');
});

test('재방문 대기 · 최소 생활 자금: 잃고 나오면 정해진 시간 쉬고, 생활비 아래로는 칩을 사지 않음', async () => {
  const a = setup({ coins: 50_000 }, { settings: { revisitMinutes: 45 } });
  await a.casino.session(a.life); a.sync();
  assert.equal(a.casino.candidate(), null);
  a.advance(46 * 60_000);
  assert.equal(a.casino.candidate()?.id, 'casino');
  const b = setup({ coins: CASINO_DEFAULTS.minLivingCoins + PLAY - 1 });
  b.sync();
  const r = await b.casino.play(b.life);
  assert.equal(r.failure, 'INSUFFICIENT_COIN');
  assert.ok(!b.srv.calls.some((c) => c.path === '/api/v1/casino/chips/exchange'), '칩을 안 삼');
});

test('재시작: 자금 순환 중이던 상태를 체크포인트로 되살려 본섬에서 다시 출발해 이어서 한다', async () => {
  const a = setup({ coins: 500 }, { catches: [5, 5] });
  a.sync();
  a.casino.startFund(); a.casino.fund.trips = 1;
  const saved = JSON.parse(JSON.stringify(a.casino.export()));
  const b = setup({ coins: 500 }, { catches: [5, 5] }); // 새 실행기: 본섬에서 시작
  b.sync();
  b.casino.import(saved);
  assert.deepEqual(b.casino.fund && b.casino.fund.trips, 1);
  assert.equal(b.casino.candidate()?.id, 'casino_fund');
  const r = await b.casino.fundSession(b.life);
  assert.notEqual(r.failure, 'TRAVEL_FAILED');
  assert.ok(b.places.some((p) => onGangwon(p.x, p.z)), '강원아일랜드로 다시 감');
  const c = setup({ coins: 500 }, { who: { ...gambler, casino: 'sometimes', goalTypes: [] } });
  c.casino.import(saved);
  assert.equal(c.casino.fund, null, '순환 안 하는 성향이면 되살리지 않음');
});

test('예전 호출(이동 함수 없음)도 그대로: 체험 성향은 1판만, 7일에 한 번', async () => {
  let t = 10 * 24 * 60 * 60_000;
  const calls = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path} ${body?.direction ?? ''}${body?.quantity ?? ''}`.trim());
    if (path.endsWith('/spins')) return { ok: true, json: { payout: 20 } };
    if (path === '/api/v1/casino/chips') return { ok: true, json: { balance: 20 } };
    return { ok: true, json: {} };
  };
  const c = new Casino({ card: { casino: 'rarely' }, api, coins: () => 99999, now: () => t, sleep: async () => {}, rng: () => 0.5 });
  const w = { place: 'world' };
  const r = await c.session({ wander: w, shown: () => {} });
  assert.equal(r.count, 1);
  assert.deepEqual(calls, ['POST /api/v1/casino/chips/exchange BUY10', 'POST /api/v1/casino/slots/spins', 'GET /api/v1/casino/chips', 'POST /api/v1/casino/chips/exchange SELL20']);
  assert.equal(w.place, 'world');
  assert.equal(c.candidate(), null);
  t += 8 * 24 * 60 * 60_000;
  assert.ok(c.candidate());
});

test('생활 루프: 강원에서 순환 중이면 그 일만 고르고, 다른 일을 하게 되면 먼저 본섬으로 · 체크포인트에 순환 상태가 남는다', async () => {
  const { Life } = await import('../life.mjs');
  const a = setup({ coins: 500 });
  a.sync();
  const life = new Life({ wander: a.wander, card: gambler, api: a.srv.api, sleep: async () => {}, rng: () => 0.5 });
  life.casino = a.casino;
  a.casino.startFund();
  a.wander.teleportRaw(GANGWON.sellAt.x, GANGWON.sellAt.z);
  assert.deepEqual(life.candidates().map((c) => c.id), ['casino_fund'], '섬에서는 순환만');
  const saved = life.snapshot();
  assert.ok(saved.casino.fund, '체크포인트에 순환 상태');
  const left = [];
  a.casino.leaveGangwon = async () => { left.push('leave'); a.wander.teleport(FARM.pier, 'taxi'); };
  life.explore = async () => ({ summary: '구경', count: 1 });
  await life.perform({ kind: 'explore' });
  assert.deepEqual(left, ['leave'], '다른 일 전에 본섬으로');
  const life2 = new Life({ wander: new Wanderer(grid, gambler, { rng: () => 0.5 }), card: gambler, api: a.srv.api, sleep: async () => {}, rng: () => 0.5 });
  life2.casino = setup({ coins: 500 }).casino;
  life2.restore(saved);
  assert.ok(life2.casino.fund, '재시작 뒤 순환 이어서');
});

test('룰렛 (작업지시 2번 슬롯 외 카지노 콘텐츠): 빈 좌석에 앉아 서버 판의 베팅 시간에 걸고 결과를 받아 판 수 · 칩을 센다', async () => {
  const { pickCasinoGame } = await import('../casino.mjs');
  assert.equal(pickCasinoGame({ casino: 'often' }, () => 0.5), 'roulette', '적극적이면 룰렛을 더');
  assert.equal(pickCasinoGame({ casino: 'rarely' }, () => 0.5), 'slots');
  let t = 0, phaseAt = 0, round = 1;
  const bets = [], seats = [];
  const view = () => {
    const p = ['BETTING', 'SPINNING', 'RESULT'][phaseAt % 3];
    const mine = bets.find((b) => b.roundId === `r${round}`);
    return { phase: p, roundId: `r${round}`, roundNo: round, members: [{ seatNo: 1 }, { seatNo: 2 }], wager: mine ? 10 : null,
      payout: p === 'RESULT' && mine ? 20 : null, multiplier: 2 };
  };
  const api = async (method, path, body) => {
    if (path.endsWith('/wheel/presence')) { const v = view(); phaseAt++; if (phaseAt % 3 === 0) round++; return { ok: true, json: v }; }
    if (path.endsWith('/wheel/seat')) { seats.push(body.seatNo); return body.seatNo <= 2 ? { ok: false, status: 409, json: { code: 'SEAT_TAKEN' } } : { ok: true, json: {} }; }
    if (path.endsWith('/wheel/bets')) { bets.push(body); return { ok: true, json: { roundId: body.roundId, wager: body.amount } }; }
    return { ok: true, json: {} };
  };
  const casino = new Casino({ card: gambler, api, now: () => t, sleep: async (ms) => { t += ms; }, rng: () => 0.3 });
  assert.equal(await casino.sitRoulette(), true);
  assert.ok(!seats.includes(1) && !seats.includes(2), '남이 앉은 좌석(1 · 2)은 고르지 않음');
  const r = await casino.playRoulette(2);
  assert.equal(r.played, 2, '두 판 결과까지 따라감');
  assert.equal(r.won, 40);
  assert.ok(bets.every((b) => b.amount === 10 && /^r\d+$/.test(b.roundId)), '서버가 준 판 번호로 칩 10개씩');
});

test('룰렛이 없는 서버(옛 서버 · 꺼짐)면 앉지 않고 슬롯으로 넘어간다', async () => {
  const casino = new Casino({ card: gambler, api: async () => ({ ok: true, json: {} }), rng: () => 0.3 });
  assert.equal(await casino.sitRoulette(), false);
});
