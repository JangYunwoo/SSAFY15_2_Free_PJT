// node --test agents/test/minigame.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards } from '../card.mjs';
import { WalkGrid, Wanderer } from '../walk.mjs';
import { GAMES, Minigame, maxScore, skillOf } from '../minigame.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const cards = loadCards(join(ROOT, 'cards'));

/** 서버 흉내: 티켓 → 결과 (시간 상한 · 하루 한도) */
function server({ capAt = 700 } = {}) {
  const calls = []; let earned = 0, started = null, tickets = 0;
  const api = async (method, path, body, opts = {}) => {
    calls.push({ method, path, body, idem: !!opts.idem });
    const m = path.match(/\/api\/v1\/games\/([a-z]+)\/(start|results)/);
    if (!m) return { ok: false, status: 404, json: {} };
    if (m[2] === 'start') { started = clock.t; return { ok: true, status: 200, json: { ticketId: `t${++tickets}`, gameId: m[1], seed: 1 } }; }
    const g = GAMES.find((x) => x.id === m[1]), elapsed = (clock.t - started) / 1000;
    if (body.score > maxScore(g, elapsed)) return { ok: true, status: 200, json: { accepted: false, reason: 'score_rate', score: body.score } };
    const coins = Math.min(body.score, Math.max(0, capAt - earned)); earned += coins;
    return { ok: true, status: 200, json: { accepted: true, score: body.score, best: body.score, newBest: true, coins, capped: coins < body.score, coinBalance: 1000 + earned } };
  };
  return { api, calls };
}
const clock = { t: 0 };
const quick = { rng: () => 0.5, sleep: async (ms) => { clock.t += ms; }, now: () => clock.t };

test('점수 상한 식은 서버와 같고, 실력은 상한의 일부', () => {
  const g = GAMES.find((x) => x.id === 'karaoke');
  assert.equal(maxScore(g, 60), 20 + 25 * 60);
  const s = skillOf({ stats: { minigame: 50 } }, () => 0.5);
  assert.ok(s > 0.2 && s < 0.5);
  assert.ok(skillOf({ stats: { minigame: 100 } }, () => 0.5) > skillOf({ stats: { minigame: 0 } }, () => 0.5));
});

test('걷기 지도에 명소가 있는 게임만 후보에 들고, 모두 걸어갈 수 있다', () => {
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const mg = new Minigame({ card: cards[0], api: async () => ({ ok: false }), wander: w, ...quick });
  const list = mg.available();
  assert.ok(list.length >= 5, list.map((g) => g.id).join(','));
  for (const g of list) assert.ok(grid.spots.some((s) => s.id === g.spot), g.id);
  assert.match(mg.candidate().about, /미니게임/);
});

test('한 판: 명소까지 가서 티켓 → 사람 시간만큼 → 상한 안의 점수 → 냥', async () => {
  const s = server();
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const logs = [];
  const mg = new Minigame({ card: cards[0], api: s.api, wander: w, log: (m) => logs.push(m), ...quick });
  const travelled = [];
  const r = await mg.session({ travel: async (target, why) => { travelled.push(why); return true; } });
  assert.equal(travelled.length, 1);
  assert.ok(GAMES.some((g) => g.spot === travelled[0]));
  assert.deepEqual(s.calls.map((c) => c.path.split('/').at(-1)), ['start', 'results']);
  assert.ok(s.calls.every((c) => c.idem));
  assert.equal(r.count, 1);
  assert.ok(r.coins > 0, `냥 ${r.coins}`);
  assert.match(r.summary, /점으로 \d+냥/);
  assert.equal(mg.candidate() !== null, true, '한도 전엔 또 할 수 있음');
});

test('같이 놀 때 정한 게임을 그대로 한다', async () => {
  const s = server();
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const mg = new Minigame({ card: cards[0], api: s.api, wander: w, ...quick });
  const travelled = [];
  await mg.session({ gameId: 'karaoke', travel: async (target, why) => { travelled.push(why); return true; } });
  assert.deepEqual(travelled, ['karaoke']);
  assert.ok(s.calls[0].path.includes('/karaoke/start'));
});

test('하루 한도에 걸리면 한참 쉰다 · 방금 한 게임은 다시 안 고른다', async () => {
  const s = server({ capAt: 10 });
  const w = new Wanderer(grid, cards[0], { rng: () => 0.5 });
  const mg = new Minigame({ card: cards[0], api: s.api, wander: w, ...quick });
  const first = mg.pick();
  const r = await mg.session({ travel: async () => true });
  assert.ok(r.coins <= 10);
  assert.equal(mg.candidate(), null, '한도 뒤엔 후보에서 빠짐');
  assert.notEqual(mg.pick().id, mg.lastGame);
  assert.ok(first);
});
