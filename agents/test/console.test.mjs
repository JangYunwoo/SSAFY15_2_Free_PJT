// 관리자 운영 화면과 연결된 실행기 동작 (로드맵 11단계): 보이게 하기 · 콘텐츠 참여 · 카지노 성향 · 당분간 우선
// node --test agents/test/console.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { Life } from '../life.mjs';
import { Minigame, GAMES } from '../minigame.mjs';
import { Casino, CASINO_TIERS } from '../casino.mjs';
import { Goals } from '../goals.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const card = { loginId: 'c', nickname: 'c', spot: { x: 6, z: 4 }, stats: { life: 50, story: 50, minigame: 50, social: 50, explore: 50 } };

test('미니게임 하는 동안은 브라우저처럼 mini:<게임> 장소에 있고(다른 화면 "🎮 하는 중"), 끝나면 밖으로 · 보였다는 기록', async () => {
  let t = 0;
  const places = [], shown = [];
  const w = new Wanderer(grid, card, { rng: () => 0.5 });
  const api = async (method, path) => {
    places.push(w.place);
    return path.endsWith('/start') ? { ok: true, json: { ticketId: 'T' } } : { ok: true, json: { accepted: true, coins: 50 } };
  };
  const mg = new Minigame({ card, api, wander: w, rng: () => 0.5, sleep: async (ms) => { t += ms; }, now: () => t });
  mg.onShown = (how) => shown.push(how);
  await mg.session({ gameId: GAMES[0].id, travel: async () => true });
  assert.equal(places.at(-1), `mini:${GAMES[0].id}`, '점수 낼 때는 게임 안');
  assert.equal(w.place, 'world');
  assert.deepEqual(shown, ['mini']);
});

test('콘텐츠 참여: 오늘 안 한 콘텐츠 ×1.4, 7일 동안 안 한 콘텐츠 ×2, 한 활동만 반복하면 ×0.5, 관리자 당분간 우선 ×3', () => {
  let t = 30 * 24 * 60 * 60_000;
  const life = new Life({ wander: new Wanderer(grid, card, { rng: () => 0.5 }), card, api: async () => ({}), now: () => t });
  assert.equal(life.participation('farming'), 2, '한 번도 안 함');
  life.lastDone.farming = t - 2 * 24 * 60 * 60_000;
  assert.equal(life.participation('farming'), 1.4);
  life.lastDone.fishing = t - 60_000;
  life.recent = ['fishing', 'fishing', 'fishing', 'fishing', 'fishing', 'fishing', 'fishing', 'explore'];
  assert.equal(life.participation('fishing'), 0.5);
  life.prefer = { activity: 'farming', until: new Date(t + 3_600_000).toISOString() };
  assert.equal(life.participation('farming'), 1.4 * 3);
  t += 2 * 3_600_000;
  assert.equal(life.participation('farming'), 1.4, '우선 시간이 지나면 끝');
});

test('카지노 성향: 절대 안 함 · 체험만(7일 1판) · 가끔(하루 1번 2판) · 적극적(하루 2번 3판), 돈이 넉넉하고 한도가 남을 때만', async () => {
  let t = 10 * 24 * 60 * 60_000;
  assert.equal(new Casino({ card: { casino: 'never' }, api: async () => ({}), coins: () => 99999, now: () => t }).candidate(), null);
  assert.equal(new Casino({ card: { casino: 'rarely' }, api: async () => ({}), coins: () => 1000, now: () => t }).candidate(), null, '돈이 모자람');
  assert.equal(new Casino({ card: { casino: 'often' }, api: async () => ({}), coins: () => 99999, now: () => t, budget: { canSpend: () => false } }).candidate(), null);
  const calls = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path} ${body?.direction ?? ''}${body?.quantity ?? ''}`.trim());
    if (path.endsWith('/spins')) return { ok: true, json: { payout: 20 } };
    if (path === '/api/v1/casino/chips') return { ok: true, json: { balance: 20 } };
    return { ok: true, json: {} };
  };
  const c = new Casino({ card: { casino: 'rarely' }, api, coins: () => 99999, now: () => t, sleep: async () => {}, rng: () => 0.9 }); // 0.9: 룰렛이 아니라 슬롯 (pickCasinoGame)
  assert.match(c.candidate().about, /1판/);
  const w = { place: 'world' };
  const r = await c.session({ wander: w, shown: () => {} });
  assert.equal(r.count, 1);
  assert.equal(r.coins, (20 - 10) * 100);
  assert.deepEqual(calls, ['POST /api/v1/casino/chips/exchange BUY10', 'POST /api/v1/casino/slots/spins', 'GET /api/v1/casino/chips', 'POST /api/v1/casino/chips/exchange SELL20']);
  assert.equal(w.place, 'world');
  assert.equal(c.candidate(), null, '체험은 7일에 한 번');
  t += 8 * 24 * 60 * 60_000;
  assert.ok(c.candidate());
  assert.equal(CASINO_TIERS.often.spins, 3);
});

test('옷을 사서 입으면 섬에 새 외모를 바로 알리도록 신호를 준다', async () => {
  const looks = [];
  const api = async (method, path) => {
    if (path === '/api/v1/customization/items') return { ok: true, json: [{ id: 'hat', slot: 'head', price: 100 }] };
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: 5000, models: [] } };
    if (path === '/api/v1/agent/decide') return { ok: true, json: { pick: 'buy_style' } };
    return { ok: true, json: {} };
  };
  const goals = new Goals({ card: { wish: '맛집', talk: 50 }, api });
  goals.onLook = (key) => looks.push(key);
  await goals.check();
  assert.equal(looks.length, 1);
});
