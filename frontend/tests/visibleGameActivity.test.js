// @covers ../src/game/engine.js
// @covers ../src/game/others.js
// @covers ../src/game/net.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { visibleGameActivity, activityStatusChanged, localGameStatus } from '../src/game/visibleGameActivity.js';
import { createI18n } from '../src/i18n.js';

const source = name => readFileSync(new URL(`../src/game/${name}.js`, import.meta.url), 'utf8');

test('낚시와 면허 시험은 섬에서 보이는 장소에만 표시한다', () => {
  for (const place of ['world', 'tour', 'boat']) {
    assert.equal(visibleGameActivity({ place, anim: 'fish' }), '🎣 낚시 중');
    assert.equal(visibleGameActivity({ place, status: 'license_testing' }), '🚦 운전 면허 시험 보는 중');
  }
  for (const place of ['mini:soccer', 'mini:construction', 'mini:racing', 'shop:car', 'space:home', 'train', undefined]) {
    assert.equal(visibleGameActivity({ place, anim: 'fish', status: 'license_testing' }), '');
  }
  for (const status of [null, 'license_done', 'license_failed', 'unknown', '__proto__']) {
    assert.equal(visibleGameActivity({ place: 'world', anim: 'idle', status }), '');
  }
});

test('언어별 활동 문구와 면허 상태 우선순위', () => {
  const en = createI18n({ storage: { getItem: () => 'en' } });
  assert.equal(visibleGameActivity({ place: 'world', anim: 'fish' }, en.t), '🎣 Playing Fishing');
  assert.match(visibleGameActivity({ place: 'world', anim: 'fish', status: 'license_testing' }), /^🚦/);
});

test('시험 시작·종료에만 송신하고 연결 중단 중의 최신 상태도 보관한다', () => {
  const sent = [], net = { online: true, send: m => sent.push(m) };
  activityStatusChanged(net, 'license_testing');
  activityStatusChanged(net, 'license_testing');
  activityStatusChanged(net, null);
  assert.deepEqual(sent, [{ t: 'status', s: 'license_testing' }, { t: 'status', s: '' }]);
  net.online = false;
  activityStatusChanged(net, 'license_testing');
  assert.equal(sent.length, 2);
  assert.equal(net.activityState, 'license_testing');
  assert.match(source('net'), /if \(this\.activityState !== undefined\) this\.send\(\{ t: 'status', s: this\.activityState \|\| '' \}\)/);
});

test('본인과 다른 주민에 같은 활동을 전달하고 종료 후 이름표를 복원한다', () => {
  assert.match(source('engine'), /localGameStatus\(\{ place: myPlace\(\), casino: ui\.get\(\)\.casino, licenseActive: licenseRun\.active\(\) \}\)/);
  assert.match(source('engine'), /anim: seaFishing\.active \? 'fish' : 'idle', status: activityStatus/);
  const others = source('others');
  assert.match(others, /visibleGameActivity\(\{ place: r\.place, anim: r\.anim, status: r\.status \}\)/);
  assert.match(others, /visibleGameActivity\(me\)/);
  const method = others.match(/  renderNameTag\([\s\S]*?\n  }/)[0];
  const node = () => ({ dataset: {}, children: [], classList: { toggle() {} }, replaceChildren(...children) { this.children = children; this.replaced = (this.replaced || 0) + 1; } });
  const render = vm.runInNewContext(`({${method}}).renderNameTag`, { document: { createElement: node }, FISHING_ACTIVITY_ICON: 'fishing-activity.svg' });
  const label = node();
  render(label, '테크 리더', '<동글이>', false, '🎣 낚시 중');
  assert.deepEqual(Array.from(label.children, n => n.textContent), ['🎣 낚시 중', '테크 리더', ' · ', '<동글이>']);
  assert.equal(label.children[0].className, 'n-game-activity');
  assert.equal(label.children[0].children[0].src, 'fishing-activity.svg');
  assert.equal(label.children[0].children[0].alt, '');
  assert.equal(label.children[0].children[1].textContent, '낚시 중');
  render(label, '테크 리더', '<동글이>', false, '🎣 낚시 중');
  assert.equal(label.replaced, 1);
  render(label, '테크 리더', '<동글이>');
  assert.equal(label.children.length, 3);
  assert.equal(label.children[0].textContent, '테크 리더');
});

test('카지노는 종류별 구분 없이 하나로 표시하고 창 닫기·퇴장 시 해제한다', () => {
  for (const kind of ['poker', 'blackjack', 'lounge', 'slot', 'roulette']) {
    const status = localGameStatus({ place: 'shop:casino', casino: { kind } });
    assert.equal(status, 'casino_playing');
    assert.equal(visibleGameActivity({ place: 'shop:casino', status }), '🎲 카지노 게임 중');
  }
  assert.equal(localGameStatus({ place: 'shop:casino', casino: null }), null);
  assert.equal(localGameStatus({ place: 'world', casino: { kind: 'poker' } }), null);
  assert.equal(visibleGameActivity({ place: 'world', status: 'casino_playing' }), '');
  assert.equal(visibleGameActivity({ place: 'shop:casino', status: null }), '');
  assert.equal(localGameStatus({ place: 'world', licenseActive: true }), 'license_testing');
  assert.match(source('engine'), /me:\{x:p\.x,y:p\.y,z:p\.z,place:room,status:activityStatus\}/);
});
