import test from 'node:test';
import assert from 'node:assert/strict';
import { gameSummaryLine, titleOptionLabel } from '../src/game/gameTitles.js';

test('profile game line shows tier, level, rank, record and title steps', () => {
  const g = gameSummaryLine({ gameId: 'fish', title: '낚시', level: 12, tier: 'SILVER', tierLabel: '실버', xp: 500, plays: 30, wins: 0, best: 1240, rank: 3,
    steps: [{ level: 10, label: '한강 낚시꾼', earned: true }, { level: 25, label: '월척 사냥꾼', earned: false }, { level: 50, label: '낚시왕', earned: false }] });
  assert.equal(g.icon, '🥈');
  assert.equal(g.name, '낚시');
  assert.equal(g.line, '실버 Lv 12 · 숙련 3위 · 내 기록 1,240점 · 30판');
  assert.equal(g.steps, '✅ 한강 낚시꾼 · ⬜ 월척 사냥꾼 · ⬜ 낚시왕');
  assert.match(gameSummaryLine({ level: 2, tier: 'BRONZE', tierLabel: '브론즈', plays: 4, wins: 2, best: null, rank: 1, steps: [] }).line, /4판 2승/);
  assert.equal(gameSummaryLine(null), null);
});

test('title picker labels name the game or the season', () => {
  assert.equal(titleOptionLabel({ kind: 'PERMANENT', label: '한강 낚시꾼', gameTitle: '낚시' }), '한강 낚시꾼 · 낚시');
  assert.equal(titleOptionLabel({ kind: 'SEASON', label: '이번 시즌 월척왕', season: 3 }), '🏆 이번 시즌 월척왕 (S3)');
  assert.equal(titleOptionLabel({ kind: 'SEASON', label: 'S3 월척왕', season: 3 }), '🏆 S3 월척왕');
});

test('profile game line shows this season rank when the server sends one', () => {
  const g = gameSummaryLine({ level: 12, tier: 'SILVER', tierLabel: '실버', plays: 3, wins: 0, best: 90, rank: 3, seasonRank: 2, steps: [] });
  assert.equal(g.line, '실버 Lv 12 · 숙련 3위 · 시즌 2위 · 내 기록 90점 · 3판');
});
