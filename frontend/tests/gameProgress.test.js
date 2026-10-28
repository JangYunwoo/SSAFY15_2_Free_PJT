import test from 'node:test';
import assert from 'node:assert/strict';
import { progressLines, xpGameId } from '../src/game/gameProgress.js';

test('entrance game ids map to the server XP game', () => {
  assert.equal(xpGameId('fruit'), 'fruit');
  assert.equal(xpGameId('racing'), 'kart');
  assert.equal(xpGameId('duckboatmulti'), 'duckboat');
  assert.equal(xpGameId('battleroyale'), null);
  assert.equal(xpGameId(undefined), null);
});

test('progress lines show record, xp and the next title condition', () => {
  const lines = progressLines({ gameId: 'fruit', xp: 120, level: 5, tier: 'BRONZE', tierLabel: '브론즈', nextLevelXp: 150, plays: 9, wins: 0, best: 1240,
    nextMilestone: { level: 10, xpRequired: 360, xpRemaining: 240 } });
  assert.equal(lines.head, '🥉 브론즈 Lv 5 · 내 기록 1,240점');
  assert.equal(lines.xp, '경험치 120 / 150');
  assert.equal(lines.next, 'Lv10 숙련 칭호까지 240 XP');
  assert.equal(progressLines({ xp: 120, level: 5, tier: 'BRONZE', nextLevelXp: 150, plays: 9, best: 10,
    nextMilestone: { level: 10, xpRemaining: 240, title: '한강 낚시꾼' } }).next, "Lv10 '한강 낚시꾼' 칭호까지 240 XP");
});

test('no record yet, wins-only games and all titles collected', () => {
  assert.match(progressLines({ xp: 0, level: 1, tier: 'BRONZE', tierLabel: '브론즈', nextLevelXp: 20, plays: 0, wins: 0, best: null, nextMilestone: { level: 10, xpRemaining: 360 } }).head, /아직 기록 없음/);
  assert.match(progressLines({ xp: 900, level: 14, tier: 'SILVER', tierLabel: '실버', nextLevelXp: 950, plays: 40, wins: 3, best: null, nextMilestone: { level: 25, xpRemaining: 960 } }).head, /우승 3번/);
  assert.equal(progressLines({ xp: 7000, level: 50, tier: 'PLATINUM', tierLabel: '플래티넘', nextLevelXp: 7100, plays: 500, wins: 0, best: 10, nextMilestone: null }).next, '숙련 칭호를 모두 모았어요');
  assert.equal(progressLines(null), null);
});
