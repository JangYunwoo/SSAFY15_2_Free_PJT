import test from 'node:test';
import assert from 'node:assert/strict';
import { CompanionDemo, loadDemoFeatures } from '../src/game/companionDemo.js';

test('switch off: no companion is reported even after a conversation opens', () => {
  const c = new CompanionDemo();
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  assert.equal(c.current(), null);
});

test('a conversation with an AI resident becomes the companion with its own name (never a fixed string)', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실', publicId: 'p1' });
  assert.deepEqual([c.current().kind, c.current().id, c.current().name, c.current().publicId], ['agent', 'a1', '몽실', 'p1']);
  c.fromAgentConversation({ sessionId: 's2', playerId: 'b1', name: '하늘' });
  assert.equal(c.current().name, '하늘', 'switching residents switches the name used everywhere');
});

test('a pending open does not count; the same resident keeps its version, another bumps it', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ pending: true, name: '몽실' });
  assert.equal(c.current(), null);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  const v = c.current().version;
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실', interaction: { id: 'x' } });
  assert.equal(c.current().version, v);
  c.fromAgentConversation({ sessionId: 's9', playerId: 'b1', name: '하늘' });
  assert.ok(c.current().version > v);
});

test('activity and space changes keep the same companion (game, shop, car are not an ending)', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  const v = c.current().version;
  for (const [a, sp] of [['game', 'mini:fruit'], ['shop', 'interior'], ['car', 'world'], ['walk', 'world']]) {
    c.activity(a, sp);
    assert.equal(c.current().id, 'a1'); assert.equal(c.current().version, v);
    assert.equal(c.current().activity, a); assert.equal(c.current().space, sp);
  }
  c.activity('flying');
  assert.equal(c.current().activity, 'walk', 'unknown activity is ignored');
});

test('a goodbye (session gone) ends an agent companion; an npc companion ends only by its own end', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  c.fromAgentConversation(null);
  assert.equal(c.current(), null);
  c.fromNpc('rangi', '랑이', true);
  assert.equal(c.current().kind, 'npc'); assert.equal(c.current().name, '랑이');
  c.fromAgentConversation(null);
  assert.equal(c.current().code, 'rangi', 'closing an unrelated agent chat does not end the npc companion');
  c.fromNpc('other', null, false);
  assert.equal(c.current().code, 'rangi');
  c.fromNpc('rangi', null, false);
  assert.equal(c.current(), null);
});

test('a late result for an earlier companion is not attached to the next one', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  const old = c.current().version;
  c.fromAgentConversation({ sessionId: 's2', playerId: 'b1', name: '하늘' });
  assert.equal(c.patch({ car: { id: 'late' } }, old), false);
  assert.equal(c.current().car, null);
  assert.equal(c.same(old), false);
  assert.equal(c.patch({ car: { id: 'ok' } }), true);
  assert.equal(c.current().car.id, 'ok');
  c.clear();
  assert.equal(c.patch({ car: { id: 'after-end' } }, c.version), false, 'nothing is summoned back after the end');
});

test('turning the switch off clears the companion and runs every registered cleanup once', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  let cleaned = 0; const off = c.onDisable(() => cleaned++); c.onDisable(() => { throw new Error('broken'); }); c.onDisable(() => cleaned++);
  c.setEnabled(false);
  assert.equal(c.current(), null); assert.equal(cleaned, 2);
  off(); c.setEnabled(true); c.setEnabled(false);
  assert.equal(cleaned, 3, 'an unregistered cleanup is not run again');
});

test('subscribers hear every change; a broken subscriber does not stop the others', () => {
  const c = new CompanionDemo(); c.setEnabled(true);
  const seen = []; c.subscribe(() => { throw new Error('x'); }); c.subscribe(v => seen.push(v?.name ?? null));
  c.fromAgentConversation({ sessionId: 's1', playerId: 'a1', name: '몽실' });
  c.clear();
  assert.deepEqual(seen, ['몽실', null]);
});

test('features: the server switch, off when unreadable', async () => {
  assert.deepEqual(await loadDemoFeatures(async () => ({ companion: true })), { companion: true });
  assert.deepEqual(await loadDemoFeatures(async () => ({ companion: 'yes' })), { companion: false });
  assert.deepEqual(await loadDemoFeatures(async () => { throw new Error('offline'); }), { companion: false });
});
