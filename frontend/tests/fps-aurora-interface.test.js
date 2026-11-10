import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsDuelInterface } from '../src/game/fps/duel-interface.js';

test('map selection labels the actual arena, counts breakable panels and links matching practice', () => {
  const nodes = new Map();
  const ui = Object.assign(Object.create(FpsDuelInterface.prototype), {
    mapSelect: {},
    root: { querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, { firstChild: {} });
      return nodes.get(selector);
    } },
  });
  for (const [id, label, count] of [['aurora', '동글 오로라 연구정원', 18], ['garden', '동글스울 골목 정원', 2], ['alley', '느티나무 골목', 0]]) {
    ui.setMap(id);
    assert.equal(ui.mapSelect.value, id);
    assert.equal(nodes.get('.fps-location > div').firstChild.textContent, label);
    assert.equal(nodes.get('a[href^="/fps-prototype.html"]').href, `/fps-prototype.html?map=${id}`);
    assert.match(nodes.get('.fps-menu-note').textContent, count ? new RegExp(`${count}곳`) : /계정 기록과 보상 없음/);
  }
  ui.setMap('unknown');
  assert.equal(ui.mapSelect.value, 'alley');
});
