import assert from 'node:assert/strict';
import { test } from 'node:test';

// camctl.js 는 import 할 때 HandInput(video·canvas)을 만든다 → 아주 작은 document 흉내
const node = () => ({ className: '', textContent: '', title: '', style: {}, remove() { this.removed = true; }, appendChild() {}, getContext: () => null });
globalThis.document ??= { createElement: () => node(), getElementById: () => ({ appendChild() {}, innerHTML: '' }) };
globalThis.cancelAnimationFrame ??= () => {};
const { CamControl } = await import('../src/game/minigames/camctl.js');

const game = (state) => ({ meta: { id: 't' }, state, restarts: 0, switched: [], restart() { this.restarts++; }, onInputSource(on) { this.switched.push(on); } });

test('default CamControl still restarts the game when toggled (other minigames unchanged)', () => {
  const g = game('play'), c = new CamControl(g);
  c.set(false);
  assert.equal(g.restarts, 1); assert.deepEqual(g.switched, []);
});

test('live CamControl switches the input source mid-race without restarting', () => {
  const g = game('play'), c = new CamControl(g, { live: true });
  c.set(false);
  assert.equal(g.restarts, 0); assert.deepEqual(g.switched, [false]);
  const idle = game('choose'), c2 = new CamControl(idle, { live: true });
  c2.set(false); assert.equal(idle.restarts, 1, 'outside a race it behaves like before');
});
