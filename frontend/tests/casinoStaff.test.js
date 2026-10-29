import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CASINO_ROOM, CASINO_STAFF, CASINO_TABLES, CASINO_BLACKJACK_TABLE,
  casinoColliderDistance, CASINO_POKER_COLLIDERS, CASINO_BLACKJACK_COLLIDERS } from '../src/game/casinoInterior.js';

test('the casino has two reachable cashiers and one dealer behind each card table', () => {
  const cashiers = CASINO_STAFF.filter((member) => member.role === 'cashier');
  const dealers = CASINO_STAFF.filter((member) => member.role === 'dealer');
  assert.equal(cashiers.length, 2);
  assert.equal(dealers.length, 2);
  for (const cashier of cashiers) {
    assert.ok(Math.abs(cashier.x) < 3.5 && cashier.z < -14.5 && cashier.z > -CASINO_ROOM.halfZ);
    assert.ok(cashier.useZ > -13.1 && cashier.useZ < -11.5, 'the prompt is in front of the counter');
  }
  assert.ok(dealers[0].z < CASINO_TABLES[0].z, 'holdem dealer is behind the table');
  assert.ok(dealers[1].z < CASINO_BLACKJACK_TABLE.z, 'blackjack dealer is behind the table');
  for (const [dealer, colliders] of [[dealers[0], CASINO_POKER_COLLIDERS], [dealers[1], CASINO_BLACKJACK_COLLIDERS]]) {
    assert.ok(Math.min(...colliders.map((collider) => casinoColliderDistance(collider, dealer.x, dealer.z))) > 0.2,
      `${dealer.name} does not clip the table or chairs`);
  }
});

test('old slot hall sign is removed and cashier opens the exchange panel', () => {
  const room = readFileSync(new URL('../src/game/casinoInterior.js', import.meta.url), 'utf8');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(room, /wallSign\('777  SLOT HALL'/);
  assert.match(engine, /n\.kind === 'casino-cashier'[\s\S]*?openShopPanel\('casinochips'\)/);
});
