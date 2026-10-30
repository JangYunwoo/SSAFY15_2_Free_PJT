import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONTENT_GUIDES, CONTENT_TIERS, tasteAccess, tierLock, tierLockMessage, tierOf, tierUnlocked } from '../src/game/contentTiers.js';
import { MainStory } from '../src/game/mainStory.js';

const tiers = (c, b, a) => ({ C: { unlocked: c }, B: { unlocked: b }, A: { unlocked: a } });
const base = {
  enabled: true, enrolled: true, contentTierGates: true,
  contentTiers: tiers(false, false, false), missionContent: [],
  tasteContent: ['soccer', 'duckboat'], tastedToday: [],
};

test('every registered minigame has a tier and C tier is open from the start', () => {
  const index = readFileSync(new URL('../src/game/minigames/index.js', import.meta.url), 'utf8');
  const ids = [...index.matchAll(/(\w+): \w+Game\b/g), ...index.matchAll(/GAMES\.(\w+) =/g)].map((m) => m[1]);
  assert.ok(ids.length >= 26, `registered games: ${ids.length}`);
  for (const id of ids) assert.ok(['C', 'B', 'A'].includes(tierOf(id)), id);
  assert.equal(tierOf('fruit'), 'C');
  assert.equal(tierOf('soccermulti'), 'B');
  assert.equal(tierOf('RACING'), 'A');
  assert.equal(tierOf('DELIVERY'), null);
  assert.equal(tierLock(base, 'fruit'), null);
  assert.equal(tierUnlocked(base, 'C'), true);
  assert.equal(CONTENT_TIERS.FARMING, 'B');
});

test('locked B/A copy names chapter, resident, and reason from one guide map', () => {
  assert.equal(tierLockMessage('B', 'soccer'), '5장에서 레미에게 팀 스포츠를 배우면 열려요.');
  assert.equal(tierLock(base, 'soccer'), '5장에서 레미에게 팀 스포츠를 배우면 열려요.');
  assert.match(tierLock(base, 'RACING'), /6장에서 김싸피에게/);
  assert.deepEqual(CONTENT_GUIDES.duckboat, { chapter: 5, resident: '레미', reason: '팀 스포츠를 배우면 열려요.', guideKind: 'minigame' });
});

test('current mission exception and disabled gate leave content open', () => {
  assert.equal(tierLock({ ...base, missionContent: ['soccer'] }, 'soccer'), null);
  assert.equal(tierLock({ ...base, contentTierGates: false }, 'soccer'), null);
  assert.equal(tierLock({ ...base, enrolled: false }, 'soccer'), null);
  assert.equal(tierLock(null, 'soccer'), null);
  assert.equal(tierUnlocked({ enrolled: true }, 'A'), true);
});

test('taste state exposes first play, daily exhaustion, and unsupported locks', () => {
  const first = tasteAccess(base, 'soccer');
  assert.equal(first.supported, true);
  assert.match(first.message, /맛보기 한 판/);
  assert.match(first.message, /보상 · 랭킹 없음/);
  assert.match(first.resultMessage, /5장에서 레미/);
  const used = tasteAccess({ ...base, tastedToday: ['soccer'] }, 'soccer');
  assert.equal(used.tasted, true);
  assert.match(used.message, /^오늘 맛보기는 끝!/);
  assert.equal(tasteAccess(base, 'kart').supported, false);
});

test('MainStory exposes lock and taste helpers from adopted snapshot', () => {
  const story = new MainStory({});
  story.adopt({ ...base, contentTiers: tiers(true, false, false) });
  assert.equal(story.unlockedTier('C'), true);
  assert.equal(story.unlockedTier('B'), false);
  assert.match(story.tierLock('duckboat'), /5장에서 레미/);
  assert.equal(story.tasteAccess('duckboat').supported, true);
});

test('island minigame entrances pass their entry into the taste gate', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  for (const code of ["tierLocked(it.game, it)", "tierLocked(nearest.game, nearest)", "tierLocked('RACING')", "tierLocked('FARMING')", "tierLocked('FISHING')", "tierLocked('CASINO')", "tierLocked('COOP_BUILD')"]) {
    assert.ok(engine.includes(code), code);
  }
  assert.match(engine, /save\.startTaste\(code\)/);
  assert.match(engine, /if \(!r\.taste\) playedGames\.mark\(id\)/);
});
