import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ko from '../src/i18n/locales/ko.js';

// 가구점 '내 집에 놓아 보기': 가구마다 살 개수 = 모자란 만큼 (기본) + 더 · 모자란 개수 아래로는 안 내려감 · 모자람/충분 대신 수량으로
// @covers src/game/furnitureTryRoom.js
// @covers src/components/FurnitureTryRoom.jsx
const source = fs.readFileSync(new URL('../src/game/furnitureTryRoom.js', import.meta.url), 'utf8');
const view = fs.readFileSync(new URL('../src/components/FurnitureTryRoom.jsx', import.meta.url), 'utf8');
// counts · summary · changeBuy (여러 줄) + reset · bought (한 줄짜리)
const lines = source.split(/\r?\n/);
const line = (start) => lines.find((l) => l.startsWith(start));
const block = (from, to) => lines.slice(lines.findIndex((l) => l.startsWith(from)), lines.findIndex((l) => l.startsWith(to)))
  .filter((l) => !l.trim().startsWith('//')).join('\n');
const methods = [block('  counts() {', '  summary() {'), block('  summary() {', '  changeBuy('), line('  changeBuy('), line('  reset() {'), line('  bought(')];
const plain = (v) => JSON.parse(JSON.stringify(v));

function room(layout, allowance) {
  const context = { ITEMS: { sofa: { name: '소파', price: 100 }, lamp: { name: '스탠드', price: 30 } }, plain: (items) => items.map(({ itemId }) => ({ itemId })) };
  vm.createContext(context);
  const proto = vm.runInContext(`({${methods.join(',\n')}})`, context);
  const r = Object.assign(Object.create(proto), { extra: {}, saved: [], home: { spaceId: 's', name: '집', allowance: { ...allowance } },
    room: { layout: layout.map((itemId) => ({ itemId })), placing: null, setLayout(items) { this.layout = items; } } });
  return r;
}

test('the buy count starts at the missing count and can go higher, but not below it', () => {
  const r = room(['sofa', 'sofa', 'lamp'], { sofa: 1, lamp: 1 });
  const row = (id) => plain(r.summary().rows.find((x) => x.id === id));
  assert.equal(row('sofa').buy, 1); assert.equal(row('lamp').buy, 0);
  r.changeBuy('lamp', 1); r.changeBuy('lamp', 1); r.changeBuy('sofa', -1);
  assert.equal(row('lamp').buy, 2); assert.equal(row('sofa').buy, 1, '모자란 개수 아래로는 안 내려감');
  const s = plain(r.summary());
  assert.equal(s.buying, 3); assert.equal(s.cost, 100 + 2 * 30);
});

test('buying or starting over clears the extra count', () => {
  const r = room(['lamp'], { lamp: 1 });
  r.changeBuy('lamp', 3); r.bought('lamp', 3);
  assert.equal(plain(r.summary()).rows[0].buy, 0); assert.equal(r.home.allowance.lamp, 4);
  r.changeBuy('lamp', 2); r.reset();
  assert.deepEqual(plain(r.extra), {});
});

test('rows show counts with a quantity stepper instead of missing / enough wording', () => {
  assert.match(view, /t\('furnitureTryRow', \{ count: r\.count, have: r\.have, price: r\.price\.toLocaleString\(\) \}\)/);
  assert.match(ko.furnitureTryRow, /^놓은 \{count\}개 · 가진 \{have\}개/);
  assert.match(view, /engine\.tryRoomChangeBuy\(r\.id, 1\)/);
  assert.doesNotMatch(view, /모자람 ·|가진 것으로 충분/);
  assert.doesNotMatch(ko.furnitureTryRow, /모자람 ·|가진 것으로 충분/);
});
