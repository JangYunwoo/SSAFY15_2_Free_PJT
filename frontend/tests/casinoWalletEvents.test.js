import test from 'node:test';
import assert from 'node:assert/strict';
import { observeCasinoWallet, onCasinoWalletChanged } from '../src/api/casinoWalletEvents.js';

test('successful server responses refresh the HUD without replacing response data', async () => {
  let changes = 0;
  const stop = onCasinoWalletChanged(() => changes++);
  const result = { wallet: { balance: 975 } };
  assert.equal(await observeCasinoWallet(Promise.resolve(result)), result);
  assert.equal(changes, 1);
  stop();
  await observeCasinoWallet(Promise.resolve(null));
  assert.equal(changes, 1);
});

test('failed bets retain their error and do not announce a wallet change', async () => {
  let changes = 0;
  const stop = onCasinoWalletChanged(() => changes++);
  const failure = new Error('insufficient chips');
  await assert.rejects(observeCasinoWallet(Promise.reject(failure)), failure);
  assert.equal(changes, 0);
  stop();
});
