// 다중 에이전트 사회와 경제 (로드맵 8단계)
// node --test agents/test/society.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Budget, NewsBoard, Relations, clubsOf } from '../society.mjs';
import { Dialogues } from '../dialogue.mjs';
import { Meetups } from '../together.mjs';
import { Goals } from '../goals.mjs';

test('경제 한도: 오늘 벌 만큼 벌었으면 돈 버는 일은 쉬고, 모르면(서버 실패) 막지 않는다', async () => {
  const b = new Budget({ api: async () => ({ ok: true, json: { earnLeftToday: 0, spendLeftToday: 500, bigPurchasesLeft: 0 } }) });
  assert.equal(b.allows('fishing'), true, '읽기 전엔 막지 않음');
  await b.refresh();
  assert.equal(b.allows('fishing'), false);
  assert.equal(b.allows('sell'), false);
  assert.equal(b.allows('explore'), true);
  assert.equal(b.canSpend(400), true);
  assert.equal(b.canSpend(600), false);
  assert.equal(b.canBigPurchase(), false);
});

test('큰 결정 루프는 경제 한도를 넘는 구매를 하지 않는다', async () => {
  const bought = [];
  const api = async (method, path) => {
    if (path === '/api/v1/vehicle-models') return { ok: true, json: { coinBalance: 100000, models: [{ modelCode: 'K5', price: 30000 }] } };
    if (path === '/api/v1/customization/items') return { ok: true, json: [{ id: 'hat', slot: 'head', price: 300 }] };
    if (path === '/api/v1/agent/decide') return { ok: true, json: { pick: 'buy_car' } };
    if (method !== 'GET' && !path.startsWith('/api/v1/agent/')) { bought.push(path); return { ok: true, json: {} }; }
    return { ok: true, json: {} };
  };
  const budget = new Budget({ api: async () => ({ ok: true, json: { earnLeftToday: 1, spendLeftToday: 1000, bigPurchasesLeft: 0 } }) });
  const goals = new Goals({ card: { wish: '슈퍼카', talk: 50 }, api, budget });
  const r = await goals.check();
  assert.equal(r.action, 'buy_style', '차는 한도 밖 · 모자는 한도 안');
  assert.ok(!bought.some((p) => p.includes('vehicle-models')));
});

test('소식: 본인 일은 듣는 쪽에 "상대가 한 말", 그걸 또 전하면 "소문" · 같은 소식은 같은 사람에게 한 번', () => {
  const news = new NewsBoard({ now: () => 0 });
  news.post('돼산', '집 샀어');
  const first = news.share('돼산', '와카치카');
  assert.equal(first.line, '나 집 샀어');
  assert.equal(first.memory[1].origin, 'claim');
  assert.equal(first.memory[1].counterpartName, '돼산');
  assert.equal(news.share('돼산', '와카치카'), null, '이미 전함');
  const rumor = news.share('와카치카', '소딴지');
  assert.equal(rumor.line, '돼산 집 샀어래');
  assert.equal(rumor.memory[1].origin, 'rumor');
  assert.equal(news.share('와카치카', '돼산'), null, '본인에게 본인 소문은 전하지 않는다');
});

test('취미 모임: 같은 취미를 가진 2명 이상, 모이는 시간은 매일 같다', () => {
  const clubs = clubsOf([
    { nickname: '돼산', likes: ['casino', 'fishing'] },
    { nickname: '소딴지', likes: ['explore', 'fishing', 'minigame'] },
    { nickname: '와카치카', likes: ['kart', 'minigame'] },
  ]);
  assert.deepEqual(clubs.map((c) => c.hobby).sort(), ['fishing', 'minigame']);
  const fishing = clubs.find((c) => c.hobby === 'fishing');
  assert.deepEqual(fishing.members, ['돼산', '소딴지']);
  assert.ok(fishing.hour >= 10 && fishing.hour <= 22);
  assert.deepEqual(clubsOf([{ nickname: 'a', likes: ['fishing'] }, { nickname: 'b', likes: ['fishing'] }])[0].hour, fishing.hour);
});

test('에이전트끼리 대화가 끝나면 양쪽이 기억하고, 소식이 있으면 한 줄 더 전한다', async () => {
  const news = new NewsBoard({ now: () => 0 });
  news.post('A', '새 차 뽑았어');
  const sent = [], talks = [], heard = [];
  const member = (name) => ({
    card: { nickname: name }, available: () => true, recent: () => [],
    api: async () => ({ ok: true, json: { script: [{ who: 'self', text: '안녕' }, { who: 'partner', text: '응 안녕' }, { who: 'self', text: '뭐해' }] } }),
    send: (t) => sent.push(`${name}:${t}`), remember: () => {},
    afterTalk: (partner) => talks.push(`${name}>${partner}`), hear: (m) => heard.push(`${name}:${m[1].origin}`),
  });
  let t = 0;
  const d = new Dialogues({ news, sleep: async () => {}, now: () => t, rng: () => 0 });
  t += 99 * 60 * 60_000;
  d.register('A', member('A'));
  d.register('B', member('B'));
  assert.equal(await d.tick('A'), true);
  assert.deepEqual(talks, ['A>B', 'B>A']);
  assert.equal(sent.at(-1), 'A:나 새 차 뽑았어');
  assert.deepEqual(heard, ['B:claim']);
});

test('취미 모임 시간이 되면 무작위 모집보다 먼저 모이고, 모인 사람끼리 관계(같이 놀기)를 남긴다', async () => {
  const hour = new Date(2026, 10, 7, 15).getTime();
  const met = [];
  const member = (name) => ({ card: { nickname: name, speech: '반말', talk: 60 }, available: () => true, randomSpot: () => 'coex',
    say: () => {}, invite: () => true, met: (others) => met.push(`${name}:${others.join(',')}`) });
  const m = new Meetups({ now: () => hour, sleep: async () => {}, rng: () => 0.99, clubs: [{ hobby: 'fishing', members: ['A', 'B'], hour: 15 }] });
  m.register('A', member('A'));
  m.register('B', member('B'));
  m.register('C', member('C'));
  assert.equal(await m.tick('A'), true);
  assert.deepEqual(met, ['A:B', 'B:A']);
  assert.equal(await m.tick('A'), false, '오늘은 이미 모임');
});

test('관계 기록은 서버가 잠깐 죽어도 줄에 남았다가 보낸다', async () => {
  let up = false;
  const sent = [];
  const r = new Relations({ api: async (m, p, body) => (up ? (sent.push(body), { ok: true, status: 200 }) : null) });
  r.report('B', 'compete', 'win');
  r.report('', 'chat');
  assert.equal(await r.flush(), false);
  up = true;
  await r.flush();
  assert.deepEqual(sent, [{ otherName: 'B', kind: 'compete', outcome: 'win' }]);
});
