import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 레이싱 레벨로 차(클래스) 열기 (src/racing/unlocks.ts · shared/racing-tiers.json unlockLevel): 잠긴 클래스 표시 · 해금 알림.
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-unlocks-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'src/racing/unlocks.ts'))};`);
const out = join(dir, 'unlocks.mjs');
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', nodePaths: [join(root, 'node_modules')] });
const U = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const tiersJson = JSON.parse(readFileSync(join(root, '../shared/racing-tiers.json'), 'utf8'));

test('해금 레벨: 카트 1 → 투어링 → GT3 → F1 순서로 올라간다 (서버와 같은 표)', () => {
  const levels = tiersJson.tiers.map((t) => [t.id, t.unlockLevel]);
  assert.deepEqual(levels, [['silver', 1], ['gold', 2], ['platinum', 4], ['diamond', 6]]);
  for (const [id, lv] of levels) assert.equal(U.unlockLevel(id), lv);
});

test('레벨만 있으면 레벨로 판단: 레벨 1 은 카트만, 레벨 4 는 GT3 까지', () => {
  assert.equal(U.isTierUnlocked('silver', { level: 1 }), true);
  assert.equal(U.isTierUnlocked('gold', { level: 1 }), false);
  assert.equal(U.isTierUnlocked('gold', { level: 2 }), true);
  assert.equal(U.isTierUnlocked('platinum', { level: 4 }), true);
  assert.equal(U.isTierUnlocked('diamond', { level: 5 }), false);
  // 손님 · 프로필 없음 = 레벨 1
  assert.equal(U.isTierUnlocked('gold', null), false);
  assert.equal(U.isTierUnlocked('silver', undefined), true);
});

test('서버가 준 unlocked 가 있으면 그것을 따른다 (운영자 F1 · 랭크로 오른 티어)', () => {
  const xp = { level: 1, unlocked: ['silver', 'diamond'] };
  assert.equal(U.isTierUnlocked('diamond', xp), true);
  assert.equal(U.isTierUnlocked('gold', xp), false);
});

test('랭크전 내 티어 · 프로필을 아직 못 받은 회원은 막지 않는다', () => {
  assert.equal(U.isTierUnlocked('platinum', { level: 1 }, { rankTier: 'platinum' }), true);
  assert.equal(U.isTierUnlocked('diamond', { level: 1 }, { rankTier: 'platinum' }), false);
  assert.equal(U.isTierUnlocked('diamond', null, { unknown: true }), true);
});

test('잠긴 카드 글 · 잠긴 클래스를 골라 두면 열린 가장 높은 클래스로', () => {
  assert.equal(U.lockLabel('diamond'), '🔒 레벨 6 필요');
  assert.equal(U.lockLabel('gold'), '🔒 레벨 2 필요');
  assert.equal(U.fitUnlockedTier('diamond', { level: 4 }), 'platinum');
  assert.equal(U.fitUnlockedTier('gold', { level: 1 }), 'silver');
  assert.equal(U.fitUnlockedTier('gold', { level: 3 }), 'gold');
});

test('다음 해금 안내 · 새 차 해금 알림', () => {
  assert.deepEqual(U.nextUnlock({ level: 1 }), { tier: 'gold', name: '투어링 클래스', level: 2 });
  assert.equal(U.nextUnlock({ level: 3 }).tier, 'platinum');
  assert.equal(U.nextUnlock({ level: 9 }), null);
  assert.equal(U.unlockNotice(['gold']), '🔓 새 차 해금: 투어링 클래스');
  assert.equal(U.unlockNotice(['platinum', 'diamond']), '🔓 새 차 해금: GT3 클래스 · F1');
  assert.equal(U.unlockNotice([]), null);
  assert.equal(U.unlockNotice(undefined), null);
  assert.equal(U.unlockNotice(['nope']), null);
});
