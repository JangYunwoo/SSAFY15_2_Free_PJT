import test from 'node:test';
import assert from 'node:assert/strict';
import { gridOf, walkPath, secondsLeft, estimateText, settingsError, tollNote, diceProgress, won, roomBalance } from '../src/game/marbleView.js';

const config = { minPlayers: 2, maxPlayers: 4, minRounds: 5, maxRounds: 30, minStake: 1000, maxStake: 100000, stakeStep: 1000, secondsPerRound: 15 };

test('currency selection uses its own wallet and unit with legacy coin defaults', () => {
  const room = { coinBalance: 5000, chipBalance: 1200 };
  assert.equal(roomBalance(room), 5000);
  assert.equal(roomBalance({ ...room, currency: 'COIN' }), 5000);
  assert.equal(roomBalance({ ...room, currency: 'LOUNGE_CHIP' }), 1200);
  assert.equal(won(1200, 'LOUNGE_CHIP'), '1,200칩');
  assert.equal(won(5000), '5,000냥');
  const settings = { capacity: 4, rounds: 15, stake: 5000, currency: 'LOUNGE_CHIP' };
  assert.equal(settingsError(config, settings), '');
  assert.match(settingsError(config, { ...settings, stake: 500 }), /칩/);
  assert.match(settingsError(config, { ...settings, currency: 'INVALID' }), /재화/);
});

test('16 tiles sit on the border of a 5x5 grid without overlapping', () => {
  const cells = Array.from({ length: 16 }, (_, i) => gridOf(i));
  assert.equal(new Set(cells.map(([x, z]) => `${x},${z}`)).size, 16);
  assert.ok(cells.every(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) === 2));
  for (let i = 0; i < 16; i++) { // neighbours are one step apart
    const [ax, az] = cells[i], [bx, bz] = cells[(i + 1) % 16];
    assert.equal(Math.abs(ax - bx) + Math.abs(az - bz), 1);
  }
});

test('walk path steps forward one tile at a time and wraps past tile 15', () => {
  assert.deepEqual(walkPath(14, 4), [15, 0, 1, 2]);
  assert.equal(walkPath(3, 18).length, 18);
  assert.equal(walkPath(3, 18).at(-1), (3 + 18) % 16);
  assert.deepEqual(walkPath(3, 0), []);
});

test('countdown uses the server clock plus local elapsed time and never goes negative', () => {
  assert.equal(secondsLeft(10_000, 2_000, 500, 500), 8);
  assert.equal(secondsLeft(10_000, 2_000, 500, 3_600), 5);
  assert.equal(secondsLeft(10_000, 2_000, 500, 99_000), 0);
});

test('lobby estimate and settings limits come from the server config', () => {
  assert.equal(estimateText(15, 15), '약 4분');
  assert.equal(estimateText(5, 15), '약 1분');
  assert.equal(settingsError(config, { capacity: 4, rounds: 15, stake: 5000 }), '');
  assert.match(settingsError(config, { capacity: 5, rounds: 15, stake: 5000 }), /정원/);
  assert.match(settingsError(config, { capacity: 4, rounds: 31, stake: 5000 }), /라운드/);
  assert.match(settingsError(config, { capacity: 4, rounds: 4.5, stake: 5000 }), /라운드/);
  assert.match(settingsError(config, { capacity: 4, rounds: 15, stake: 5500 }), /베팅액/);
  assert.match(settingsError(config, { capacity: 4, rounds: 15, stake: 0 }), /베팅액/);
  assert.notEqual(settingsError(null, { capacity: 4, rounds: 15, stake: 5000 }), '');
});

test('toll note lists every multiplier that was applied', () => {
  assert.equal(tollNote({ level: 0 }), '빈 땅');
  assert.equal(tollNote({ level: 2, monopoly: true, fever: true }), '빌딩 ×4 · 독점 ×1.5 · 피버 ×2');
  assert.equal(won(12400), '12,400냥');
});

test('dice progress follows the sic bo length, the fast setting and reduced motion', () => {
  assert.equal(diceProgress(1400, 2800), 0.5);
  assert.equal(diceProgress(9999, 2800), 1);
  assert.equal(diceProgress(350, 2800, { fast: true }), 0.5);
  assert.equal(diceProgress(0, 2800, { reduced: true }), 1);
  assert.equal(diceProgress(-50, 2800), 0);
});
