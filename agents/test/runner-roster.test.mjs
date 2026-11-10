import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRosterStops, loginForDuty, rosterPlan, runnerRoster, singleFlight } from '../runner-roster.mjs';

const cards = Array.from({ length: 300 }, (_, i) => ({ loginId: `agent${String(i).padStart(3, '0')}`, nickname: `에이전트${i}` }));

test('전체 300명 중 서버가 고른 4명이 앞 10명 밖이어도 그 4명을 실행한다', () => {
  const active = ['agent299', 'agent240', 'agent180', 'agent120'];
  assert.deepEqual(runnerRoster(cards, active, 10).map((card) => card.loginId), active);
});

test('교대 명단이 바뀌면 지난 명단은 멈추고 새 명단을 시작한다', () => {
  const plan = rosterPlan({ cards, activeLogins: ['agent120', 'agent121'], runningLogins: ['agent001', 'agent120'], maxAgents: 10 });
  assert.deepEqual(plan.stop, ['agent001']);
  assert.deepEqual(plan.start.map((card) => card.loginId), ['agent121']);
});

test('정원이 가득 차도 기존 행동을 마친 뒤 자리를 비워 새 계정이 입장한다', () => {
  const pending = { loginId: 'pending', nickname: '새 주민' };
  const activeCards = [pending, cards[0], cards[1]];
  const running = new Map([
    ['agent000', { online: true, stopped: false, retiring: false, retire() { this.retiring = true; } }],
    ['agent001', { online: true, stopped: false, retiring: false, retire() { this.retiring = true; } }],
  ]);
  const plan = rosterPlan({ cards: activeCards, activeLogins: ['pending', 'agent000', 'agent001'], runningLogins: running.keys(), maxAgents: 2 });
  assert.deepEqual(plan.start.map((card) => card.loginId), ['pending']);
  assert.deepEqual(plan.stop, ['agent001']);

  const stopped = [];
  const stopCard = (loginId) => { stopped.push(loginId); running.delete(loginId); };
  applyRosterStops(plan, running, stopCard);
  assert.equal(running.get('agent001').retiring, true);
  assert.deepEqual(stopped, []);

  running.get('agent001').online = false;
  running.get('agent001').stopped = true;
  applyRosterStops(plan, running, stopCard);
  assert.deepEqual(stopped, ['agent001']);
  assert.equal(running.size, 1);
  assert.deepEqual(rosterPlan({ cards: activeCards, activeLogins: ['pending', 'agent000'], runningLogins: running.keys(), maxAgents: 2 }).start.map((card) => card.loginId), ['pending']);
});

test('다음 명단에 다시 포함되면 대기 중인 퇴장을 취소한다', () => {
  const agent = { online: true, stopped: false, retiring: true, retire() { assert.fail('retire'); } };
  const running = new Map([['agent000', agent]]);
  applyRosterStops({ desired: [cards[0]], stop: [] }, running, () => assert.fail('stop'));
  assert.equal(agent.retiring, false);
});

test('실행기 상한보다 교대자가 많으면 서버 명단 순서대로 상한까지만 고른다', () => {
  const active = ['agent299', 'agent298', 'agent297'];
  assert.deepEqual(runnerRoster(cards, active, 2).map((card) => card.loginId), active.slice(0, 2));
});

test('모두 퇴근이면 한 명만 대기해 다음 명령을 받고, 예 서버면 기존 상한 방식을 유지한다', () => {
  assert.deepEqual(runnerRoster(cards, [], 10).map((card) => card.loginId), ['agent000']);
  assert.equal(runnerRoster(cards, undefined, 10).length, 10);
});

// Value: protects=AGENT_ONLY 범위 안에서 서버 명단의 중복·잘못된 ID를 제거한다; fails_when=필터나 중복 제거가 빠져 대상 외 계정이 실행된다; why_new=기존 테스트는 only·중복·없는 ID 조합을 다루지 않는다; seam=none; no_claim=실제 프로세스 기동은 검증하지 않는 순수 함수 테스트
test('AGENT_ONLY 대상만 남기고 서버 명단의 중복·잘못된 ID는 무시한다', () => {
  const active = ['agent121', 'agent121', null, 'missing', 'agent122'];
  assert.deepEqual(runnerRoster(cards, active, 10, ['agent121', 'agent122']).map((card) => card.loginId), ['agent121', 'agent122']);
});

test('카드 동기화는 앞 요청이 끝나기 전에 다음 요청을 시작하지 않는다', async () => {
  let release;
  let calls = 0;
  const run = singleFlight(async () => { calls++; await new Promise((resolve) => { release = resolve; }); });
  const first = run();
  assert.equal(await run(), false);
  assert.equal(calls, 1);
  release();
  assert.equal(await first, true);
});

test('새 계정은 로그인 직후 출근 상태를 다시 읽고 모두 퇴근이면 입장하지 않는다', async () => {
  const order = [];
  const agent = {
    onDuty: null,
    async loggedIn() { order.push('session'); return false; },
    async login() { order.push('login'); },
    async checkDuty() { order.push('duty'); this.onDuty = false; return true; },
  };
  assert.equal(await loginForDuty(agent), false);
  assert.deepEqual(order, ['session', 'login', 'duty']);
});

test('카드 동기화가 실패해도 잠금을 풀어 다음 요청은 실행한다', async () => {
  let calls = 0;
  const run = singleFlight(async () => { calls++; if (calls === 1) throw new Error('network'); });
  await assert.rejects(run(), /network/);
  assert.equal(await run(), true);
  assert.equal(calls, 2);
});

test('기존 로그인은 재로그인 없이 계속하고, 새 로그인의 출근·조회 실패도 안전하게 처리한다', async () => {
  const existing = { onDuty: true, async loggedIn() { return true; }, async login() { assert.fail('login'); }, async checkDuty() { assert.fail('duty'); } };
  assert.equal(await loginForDuty(existing), true);

  const working = { onDuty: null, async loggedIn() { return false; }, async login() {}, async checkDuty() { this.onDuty = true; return true; } };
  assert.equal(await loginForDuty(working), true);

  let session = false;
  const unavailable = { onDuty: null, async loggedIn() { return session; }, async login() { session = true; }, async checkDuty() { return false; } };
  assert.equal(await loginForDuty(unavailable), false);
  assert.equal(await loginForDuty(unavailable), false);
});
