import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tierOf, tierLock, tierLockMessage, tierUnlocked, CONTENT_TIERS } from '../src/game/contentTiers.js';
import { MainStory } from '../src/game/mainStory.js';

const tiers = (c, b, a) => ({
  C: { unlocked: c, unlockAfter: '1차 메인', lockMessage: '1차 메인 완료 후 C급 해금' },
  B: { unlocked: b, unlockAfter: '2차 메인', lockMessage: '2차 메인 완료 후 B급 해금' },
  A: { unlocked: a, unlockAfter: '3차 메인', lockMessage: '3차 메인 완료 후 A급 해금' },
});
const base = { enabled: true, enrolled: true, contentTierGates: true, contentTiers: tiers(false, false, false), missionContent: [] };

test('every registered minigame has a C/B/A tier and the lock copy names the exact act', () => {
  // minigames/index.js 는 three · json 을 불러와 node 에서 import 할 수 없으니 등록 id 를 소스에서 읽는다.
  const index = readFileSync(new URL('../src/game/minigames/index.js', import.meta.url), 'utf8');
  const ids = [...index.matchAll(/(\w+): \w+Game\b/g), ...index.matchAll(/GAMES\.(\w+) =/g)].map((m) => m[1]);
  assert.ok(ids.length >= 26, `registered games: ${ids.length}`);
  for (const id of ids) assert.ok(['C', 'B', 'A'].includes(tierOf(id)), id);
  assert.equal(tierOf('fruit'), 'C');
  assert.equal(tierOf('soccermulti'), 'B');
  assert.equal(tierOf('RACING'), 'A');
  assert.equal(tierOf('DELIVERY'), null);
  assert.equal(tierLockMessage('C'), '1차 메인 완료 후 C급 해금');
  assert.equal(tierLockMessage('A'), '3차 메인 완료 후 A급 해금');
  assert.equal(CONTENT_TIERS.FARMING, 'B');
});

test('locked tiers show the exact unlock condition unless the current mission requires that content', () => {
  assert.equal(tierLock(base, 'fruit'), '1차 메인 완료 후 C급 해금');
  assert.equal(tierLock(base, 'soccer'), '2차 메인 완료 후 B급 해금');
  assert.equal(tierLock({ ...base, missionContent: ['fruit'] }, 'fruit'), null);
  assert.equal(tierLock({ ...base, missionContent: ['fruit'] }, 'soccer'), '2차 메인 완료 후 B급 해금');
  assert.equal(tierLock({ ...base, contentTiers: tiers(true, false, false) }, 'stairs'), null);
  assert.equal(tierLock(base, 'DELIVERY'), null);
});

test('gates stay open when the server switch is off, before enrollment, or for older servers', () => {
  assert.equal(tierLock({ ...base, contentTierGates: false }, 'fruit'), null);
  assert.equal(tierLock({ ...base, enrolled: false }, 'fruit'), null);
  assert.equal(tierLock(null, 'fruit'), null);
  assert.equal(tierUnlocked({ enrolled: true }, 'A'), true);
});

test('MainStory exposes tier helpers from the adopted snapshot', () => {
  const story = new MainStory({});
  story.adopt({ ...base, contentTiers: tiers(true, false, false) });
  assert.equal(story.unlockedTier('C'), true);
  assert.equal(story.unlockedTier('B'), false);
  assert.equal(story.tierLock('duckboat'), '2차 메인 완료 후 B급 해금');
});

test('island entrances check tier locks before opening content', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  for (const code of ["tierLocked(it.game)", "tierLocked(nearest.game)", "tierLocked('RACING')", "tierLocked('FARMING')", "tierLocked('FISHING')", "tierLocked('CASINO')", "tierLocked('COOP_BUILD')"]) {
    assert.ok(engine.includes(code), code);
  }
});
