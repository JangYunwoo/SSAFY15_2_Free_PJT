import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const technicalLabel = /\b(?:AI|BOT|bots?|agents?)\b|(?<!로)봇|에이전트/i;

test('participant copy calls everyone friends in both game languages', () => {
  for (const catalog of [ko, en]) {
    for (const [key, value] of Object.entries(catalog)) {
      if (/^(mini|casino|blackjack|poker)/.test(key)) {
        assert.doesNotMatch(value, technicalLabel, key);
      }
    }
    assert.match(catalog.miniStairsRelayPracticeNote, /보상 없음|no reward/);
    assert.match(catalog.miniDuckboatSoloWarning, /보상은 없|no reward/);
  }
  assert.equal(ko.miniStairsRelayInviteFriends, '친구 초대하기');
  assert.equal(en.miniStairsRelayInviteFriends, 'Invite friends');
});

// Exercise the actual lobby methods without importing the Three.js renderer.
class Element {
  constructor(tag, text = '', className = '') {
    this.tag = tag; this.text = text; this.className = className; this.children = [];
    this.style = { setProperty() {} };
  }
  append(...children) { this.children.push(...children); }
  get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
  find(predicate) { return predicate(this) ? this : this.children.map(child => child.find(predicate)).find(Boolean); }
}
const node = (...args) => new Element(...args);
const source = read('../src/game/minigames/stairsRelay.js');
const methods = source.slice(source.indexOf('  paintRoom('), source.indexOf('  // ---------- 서버 상태 받기'));
const translator = catalog => (key, args = {}) => catalog[key].replace(/\{(\w+)\}/g, (_, name) => args[name] ?? '');

test('relay invitation renders friends for empty, selected, waiting and ready states', () => {
  for (const catalog of [ko, en]) {
    const i18n = { t: translator(catalog) };
    const view = Function('node', 'i18n', 'document', 'TEAM_COLORS', `return new class {${methods}}`)(
      node, i18n, { createTextNode: text => node('#text', text) }, ['blue', 'red']);
    const room = { id: 'room', size: 2, you: 'me', host: 'me', players: [{ id: 'me', name: '나', team: 0, connected: true }] };
    Object.assign(view, { status: 'online', busy: false, client: {}, residentRoom: room.id, residentSelection: new Set() });
    let panel = node('section'); view.paintRoom(panel, room, null);
    assert.equal(panel.find(el => el.tag === 'button').text, catalog.miniStairsRelayInviteFriends);
    assert.doesNotMatch(panel.textContent, technicalLabel);

    view.residents = []; panel = node('section'); view.paintResidents(panel, room);
    assert.ok(panel.textContent.includes(catalog.miniStairsRelayFriendsNeeded));
    assert.equal(panel.find(el => el.className === 'btn green').disabled, true);

    view.residents = ['a', 'b', 'c'].map(playerId => ({ playerId, name: playerId }));
    view.residentSelection = new Set(['a', 'b', 'c']);
    panel = node('section'); view.paintResidents(panel, room);
    assert.ok(panel.textContent.includes(catalog.miniStairsRelayChooseFriends));
    assert.equal(panel.find(el => el.className === 'btn green').disabled, false);
    view.status = 'off'; panel = node('section'); view.paintResidents(panel, room);
    assert.equal(panel.find(el => el.className === 'btn green').disabled, true);

    for (const ready of [false, true]) {
      room.cohort = { ready }; panel = node('section'); view.paintRoom(panel, room, null);
      assert.ok(panel.textContent.includes(catalog[ready ? 'miniStairsRelayFriendsReady' : 'miniStairsRelayFriendsWaiting']));
      assert.doesNotMatch(panel.textContent, technicalLabel);
    }
  }
});

test('conversation and blackjack name labels do not identify participant implementation', () => {
  assert.doesNotMatch(read('../src/components/AgentConversation.jsx'), /· AI/);
  assert.doesNotMatch(read('../src/components/BlackjackPanel.jsx'), />AI<|SINGLE · AI/);
});
