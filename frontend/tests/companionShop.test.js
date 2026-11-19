import test from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOM_ITEMS } from '../src/data/customization.js';
import { shopOutfits, pickOutfit, CompanionShopVisit, VISIT, OUTFIT_SLOTS } from '../src/game/companionShop.js';
import { seeded } from '../src/game/companionPlay.js';

const human = { type: 'human', top: 'tee', bottom: 'pants', hat: 'none', shoes: 'none', onepiece: 'none', outer: 'none' };

test('only real catalog clothes the resident can wear (no rewards, costumes, swimwear, furniture or defaults)', () => {
  const pool = shopOutfits(human);
  assert.ok(pool.length > 20);
  for (const i of pool) {
    assert.equal(CUSTOM_ITEMS[i.id], i, 'a real catalog id');
    assert.ok(OUTFIT_SLOTS.includes(i.slot));
    assert.ok(!i.reward && !i.costume && i.category !== 'swim' && i.kind !== 'furniture');
  }
  const animal = shopOutfits({ type: 'cat' });
  assert.ok(animal.length > 0 && animal.every((i) => ['top', 'hat'].includes(i.slot)), 'animals wear only tops and hats');
});

test('a random outfit is worn with the shop wearing rules; the same seed picks the same one', () => {
  const a = pickOutfit(human, seeded(4)), b = pickOutfit(human, seeded(4));
  assert.equal(a.item.id, b.item.id);
  assert.equal(a.look[a.item.slot], a.item.id);
  if (a.item.slot === 'onepiece') assert.equal(a.look.top, 'tee');
  assert.equal(human.top, 'tee', 'the original look is not mutated');
  const picks = new Set(Array.from({ length: 40 }, (_, s) => pickOutfit(human, seeded(s + 1)).item.id));
  assert.ok(picks.size > 10, 'varies');
  assert.equal(pickOutfit(human, Math.random, []), null);
});

function room() {
  const added = [];
  return { added, scene: { add: (o) => added.push(o) }, player: { position: { x: 0, y: 0, z: 0, clone() { return { ...this }; } } }, halfX: 4, halfZ: 3, ox: 0 };
}
const fakeAvatar = (look) => {
  const root = { position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); }, copy(p) { Object.assign(this, { x: p.x, y: p.y, z: p.z }); } }, removeFromParent() { this.gone = true; } };
  return { look, root, disposed: 0, animate() {}, dispose() { this.disposed++; } };
};

test('visit: enter → browse → choose → buy once → wears it and follows; the user coins are never touched', () => {
  const said = [], r = room(), made = [];
  const v = new CompanionShopVisit({ room: r, name: '몽실', look: human, makeAvatar: (l) => { const a = fakeAvatar(l); made.push(a); return a; }, say: (t) => said.push(t), rng: seeded(2) });
  assert.match(said[0], /몽실 님도 같이 들어왔어요/);
  for (let i = 0; i < 100; i++) v.update(0.1, i * 0.1);
  assert.ok(v.result, 'bought something');
  assert.equal(v.avatar.look[v.result.item.slot], v.result.item.id, 'wearing it');
  assert.ok(said.some((t) => t.includes('사서 입었어요')));
  assert.ok(!said.some((t) => t.includes('냥')), 'no coin wording');
  const bought = said.filter((t) => t.includes('사서 입었어요')).length;
  for (let i = 0; i < 300; i++) v.update(0.1, i);
  assert.equal(said.filter((t) => t.includes('사서 입었어요')).length, bought, 'only one purchase per visit');
  assert.equal(made.length, 2, 'one avatar for the old look, one for the new');
  assert.equal(made[0].disposed, 1);
});

test('leaving before the purchase keeps the old outfit; a broken new look keeps the old one', () => {
  const r = room();
  const early = new CompanionShopVisit({ room: r, name: '몽실', look: human, makeAvatar: fakeAvatar, rng: seeded(3) });
  early.update(VISIT.decide - 1, 0);
  assert.equal(early.result, null);
  early.dispose();
  let n = 0;
  const broken = new CompanionShopVisit({ room: room(), name: '몽실', look: human, makeAvatar: (l) => { if (n++ > 0) throw new Error('broken item'); return fakeAvatar(l); }, rng: seeded(3) });
  for (let i = 0; i < 100; i++) broken.update(0.1, i);
  assert.equal(broken.result, null, 'no new outfit');
  assert.deepEqual(broken.avatar.look, human, 'old look kept');
});
