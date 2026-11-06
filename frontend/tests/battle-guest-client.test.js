import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattleGuestClient, GUEST_NETWORK_MESSAGE } from '../src/game/minigames/battleGuestClient.js';

import { creations } from '../src/game/creations.js';

test('the survival creation store also rejects gun drawings for guests and members', async () => {
  for (const player of [null, { id: 'member', member: true }]) {
    await assert.rejects(creations.put(player, 'blaster', 'default', '', {}), /총 그림/);
  }
  assert.deepEqual(await creations.list(null, 'blaster'), []);
});

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
test('archived guest artwork remains readable without a save operation', async () => {
  const local = storage();
  const items = { pistol: { revision: 2, art: { pixels: [1, 2, 3] } } };
  local.setItem('seoul-island-battle-guest-art-v1', JSON.stringify(items));
  const client = createBattleGuestClient(local);
  assert.deepEqual(await client.artworks(), { items });
  assert.equal(client.saveArtwork, undefined);
});
test('guest network and account history operations require login', async () => {
  const client = createBattleGuestClient(storage());
  for (const operation of ['list', 'history', 'create', 'practice', 'createRoom', 'joinRoom', 'joinCode']) {
    await assert.rejects(client[operation](), { message: GUEST_NETWORK_MESSAGE });
  }
});
test('a guest without saved artwork can use the default weapons', async () => {
  const client = createBattleGuestClient(storage());
  assert.deepEqual(await client.artworks(), { items: {} });
});
