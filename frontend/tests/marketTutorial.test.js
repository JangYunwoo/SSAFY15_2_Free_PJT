import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ko from '../src/i18n/locales/ko.js';
import { MARKET_TUTORIAL, marketTutorialKey, hasSeenMarketTutorial, markMarketTutorialSeen } from '../src/game/marketTutorial.js';

test('market first-entry tutorial is saved per player and can be replayed', () => {
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
  const alice = { member: true, id: 101 }, bob = { member: true, id: 102 };
  assert.notEqual(marketTutorialKey(alice), marketTutorialKey(bob));
  assert.notEqual(marketTutorialKey(alice), marketTutorialKey({ member: false }));
  assert.equal(hasSeenMarketTutorial(alice, storage), false);
  markMarketTutorialSeen(alice, storage);
  assert.equal(hasSeenMarketTutorial(alice, storage), true);
  assert.equal(hasSeenMarketTutorial(bob, storage), false);
  assert.match(MARKET_TUTORIAL.lines.join(' '), /매입상.*판매창/);
});

test('market tutorial appears on first entry and replay is inside the buyer window', () => {
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  const fishMarket = readFileSync(new URL('../src/components/FishMarket.jsx', import.meta.url), 'utf8');
  const interior = readFileSync(new URL('../src/game/noryangjinInterior.js', import.meta.url), 'utf8');
  assert.match(hud, /hasSeenMarketTutorial\(player\)/);
  assert.match(hud, /marketCamera\)/);
  assert.match(hud, /<ShopPanel engine={engine} onMarketTutorial={openMarketTutorial}/);
  assert.match(fishMarket, /onClick={onTutorial}>\{t\('marketFishTutorial'\)\}/);
  assert.equal(ko.marketFishTutorial, '튜토리얼');
  assert.doesNotMatch(interior, /바다 낚시 안내/);
  assert.doesNotMatch(interior, /2층 전망 통로|2층 시장 안내 읽기/);
  assert.match(interior, /this\.buyer\.root\.position\.set\(MARKET_BUYER\.x, 0, MARKET_BUYER\.z\)/);
  assert.match(interior, /this\.buildBuyerCorner\(\)/);
});
