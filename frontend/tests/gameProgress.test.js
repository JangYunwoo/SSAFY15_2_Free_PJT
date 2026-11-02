import test from 'node:test';
import assert from 'node:assert/strict';
import { progressLines, xpGameId, seasonLine, soccerMatchSeasonLine, remaining, resultSummary } from '../src/game/gameProgress.js';
import { createProgressWatch } from '../src/game/progressWatch.js';

test('entrance game ids map to the server XP game', () => {
  assert.equal(xpGameId('fruit'), 'fruit');
  assert.equal(xpGameId('racing'), 'kart');
  assert.equal(xpGameId('duckboatmulti'), 'duckboat');
  assert.equal(xpGameId('battleroyale'), 'battleroyale');
  assert.equal(xpGameId('COOP_BUILD'), 'coopbuild');
  assert.equal(xpGameId(undefined), null);
});

test('progress lines show record, xp and the next title condition', () => {
  const lines = progressLines({ gameId: 'fruit', xp: 120, level: 5, tier: 'BRONZE', tierLabel: '브론즈', nextLevelXp: 150, plays: 9, wins: 0, best: 1240,
    nextMilestone: { level: 10, xpRequired: 360, xpRemaining: 240 } });
  assert.equal(lines.head, '🥉 브론즈 Lv 5 · 내 기록 1,240점');
  assert.equal(lines.xp, '경험치 120 / 150 (다음 레벨까지 30)');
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

test('season line shows rank, participants and time left, or no record yet', () => {
  const now = Date.parse('2026-10-31T00:00:00Z');
  const season = { season: 3, endsAt: '2026-11-05T03:00:00Z', mine: { fruit: { rank: 12, total: 340, score: 900 } } };
  assert.equal(seasonLine(season, 'fruit', now), '🏆 S3 시즌 12위 / 340명 · 종료까지 5일 3시간');
  assert.equal(seasonLine(season, 'bug', now), '🏆 S3 시즌 아직 기록 없음 · 종료까지 5일 3시간');
  assert.equal(seasonLine(null, 'fruit', now), null);
  assert.equal(remaining('2026-10-31T02:20:00Z', now), '2시간 20분');
  assert.equal(remaining('2026-10-31T00:12:00Z', now), '12분');
  assert.equal(remaining('2026-10-31T00:00:30Z', now), '곧 끝나요');
});

const before = { level: 9, tier: 'BRONZE', tierLabel: '브론즈', best: 100, nextMilestone: { level: 10, title: '과일 줍줍이', xpRemaining: 5 },
  lastGrant: { id: 'g1', xp: 8, outcome: 'COMPLETE', reason: null } };

test('result summary shows gained xp, reason, level up, new title, record and season change', () => {
  const after = { level: 10, tier: 'SILVER', tierLabel: '실버', best: 140, nextMilestone: { level: 25 },
    lastGrant: { id: 'g2', xp: 12, outcome: 'WIN', reason: 'time_cap' } };
  const s = resultSummary(before, after, { rank: 15 }, { rank: 9 });
  assert.deepEqual(s.lines, [
    '+12 XP (승리) · 플레이 시간만큼만 받았어요',
    '🎉 Lv 9 → Lv 10 · 실버 등급!',
    "🎖️ 새 칭호 '과일 줍줍이'",
    '⭐ 개인 최고 기록 140점',
    '🏆 시즌 순위 15위 → 9위',
  ]);
  assert.equal(s.levelUp, true);
  assert.equal(s.newTitle, '과일 줍줍이');
});

test('result summary explains zero xp and stays quiet without a new grant', () => {
  const left = resultSummary(before, { ...before, lastGrant: { id: 'g3', xp: 0, outcome: 'LOSS', reason: 'left' } });
  assert.deepEqual(left.lines, ['중간에 나가서 경험치가 없어요']);
  assert.equal(left.levelUp, false);
  assert.equal(resultSummary(before, before), null); // 같은 마지막 지급 = 이번 판 지급 없음 (재전송 · 거절)
  assert.equal(resultSummary(before, null), null);
});

test('progress watch compares once after returning and ignores stale or failed lookups', async () => {
  const seen = [];
  let t = 0;
  const after = { ...before, level: 10, lastGrant: { id: 'g9', xp: 5, outcome: 'COMPLETE', reason: null } };
  const watch = createProgressWatch({ progress: async () => after, season: async () => ({ mine: {} }), notify: (s) => seen.push(s), now: () => t });
  assert.equal(await watch.settle(), null); // 입구를 거치지 않음
  watch.arm('fruit', before, null);
  const s = await watch.settle();
  assert.equal(s.levelUp, true);
  assert.equal(seen.length, 1);
  assert.equal(await watch.settle(), null); // 한 번만
  watch.arm('fruit', before);
  t = 2 * 60 * 60 * 1000; // 너무 오래 전 입구
  assert.equal(await watch.settle(), null);
  const broken = createProgressWatch({ progress: async () => { throw new Error('offline'); }, notify: () => assert.fail('no notify') });
  broken.arm('fruit', before);
  assert.equal(await broken.settle(), null);
});

test('축구 방 경기 시즌 줄은 기록이 있을 때만', () => {
  assert.equal(soccerMatchSeasonLine({ season: 3, mine: { soccer_match: { rank: 4, total: 52 } } }), '⚽ 3:3 경기 시즌 4위 / 52명');
  assert.equal(soccerMatchSeasonLine({ season: 3, mine: { soccer: { rank: 1, total: 2 } } }), null);
  assert.equal(soccerMatchSeasonLine(null), null);
});
