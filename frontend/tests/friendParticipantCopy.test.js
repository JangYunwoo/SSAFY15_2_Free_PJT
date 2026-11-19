import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ko from '../src/i18n/locales/ko.js';
import en from '../src/i18n/locales/en.js';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const technicalLabel = /\b(?:AI|BOT|bots?|agents?)\b|(?<!로)봇|에이전트/i;

/** 63빌딩 2:2 에 AI 주민 부르기 (4-1): 사용자 결정으로 이 문구만 "AI 주민"이라고 부른다 (친구 목록과 헷갈리지 않게). */
const residentInvite = /^miniStairsRelay(?:InviteResidents|AddResidents|ReplaceResidents|Residents|ChooseResidents|ResidentSelection|InviteSelected)/;
const friendWord = /친구|friend/i;

test('participant copy hides implementation names in both game languages', () => {
  for (const catalog of [ko, en]) {
    for (const [key, value] of Object.entries(catalog)) {
      if (/^(mini|casino|blackjack|poker)/.test(key) && !residentInvite.test(key)) {
        assert.doesNotMatch(value, technicalLabel, key);
      }
    }
    assert.match(catalog.miniStairsRelayPracticeNote, /보상 없음|no reward/);
    assert.match(catalog.miniDuckboatSoloWarning, /보상은 없|no reward/);
  }
});

test('63 building relay copy says "AI 주민" for invited residents and never "친구" (4-1)', () => {
  for (const catalog of [ko, en]) {
    for (const [key, value] of Object.entries(catalog)) {
      if (/^miniStairsRelay|stairsrelay$/.test(key)) assert.doesNotMatch(value, friendWord, key);
    }
  }
  assert.equal(ko.miniStairsRelayInviteResidents, 'AI 주민 부르기');
  assert.equal(en.miniStairsRelayInviteResidents, 'Call AI residents');
  assert.match(ko.miniStairsRelayInviteSelected, /AI 주민/);
  assert.equal(ko.miniStairsRelayResidentComing.replace('{name}', '세연').replace('{seconds}', '90'), '세연 오는 중 · 90초 남음');
  assert.doesNotMatch(read('../src/game/minigames/stairsRelay.js'), /친구/);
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
const menuMethods = source.slice(source.indexOf('  paintMenu('), source.indexOf('  // 방 안:'));
const methods = source.slice(source.indexOf('  paintRoom('), source.indexOf('  // ---------- 서버 상태 받기'));
const translator = catalog => (key, args = {}) => catalog[key].replace(/\{(\w+)\}/g, (_, name) => args[name] ?? '');

test('relay room list counts pending AI seats and disables full rooms', () => {
  const view = Function('node', 'i18n', `return new class {${menuMethods}}`)(node, { t: translator(ko) });
  view.client = {}; view.rooms = [{ id: 'room', name: 'AI 방', size: 2, count: 1, reserved: 3, capacity: 4, teams: [1, 0] }];
  let panel = node('section'); view.paintMenu(panel);
  assert.ok(panel.textContent.includes('3/4'));
  assert.equal(panel.children.find(el => el.tag === 'ul').find(el => el.tag === 'button').disabled, false);
  view.rooms[0].reserved = 4;
  panel = node('section'); view.paintMenu(panel);
  assert.ok(panel.textContent.includes('4/4'));
  assert.ok(panel.children.find(el => el.tag === 'ul').find(el => el.tag === 'button').disabled);
});

test('relay invitation renders residents for empty, selected, busy, waiting, failed and ready states', () => {
  for (const catalog of [ko, en]) {
    const i18n = { t: translator(catalog) };
    const view = Function('node', 'i18n', 'document', 'TEAM_COLORS', `return new class {${methods}}`)(
      node, i18n, { createTextNode: text => node('#text', text) }, ['blue', 'red']);
    const room = { id: 'room', size: 2, you: 'me', host: 'me', players: [{ id: 'me', name: '나', team: 0, connected: true }] };
    Object.assign(view, { status: 'online', busy: false, client: {}, residentRoom: room.id, residentSelection: new Set() });
    let panel = node('section'); view.paintRoom(panel, room, null);
    assert.equal(panel.find(el => el.tag === 'button').text, catalog.miniStairsRelayInviteResidents);
    assert.doesNotMatch(panel.textContent, friendWord);
    const t = translator(catalog);
    room.players.push({ id: 'guest', name: '손님', team: 1, connected: true });
    panel = node('section'); view.paintRoom(panel, room);
    assert.equal(panel.find(el => el.tag === 'button' && el.text === catalog.miniStairsRelayStartNow).disabled, false);
    assert.ok(panel.find(el => el.tag === 'button' && el.text === catalog.miniStairsRelayInviteResidents), 'a human guest leaves two AI invitation slots');
    room.players.pop();

    view.residents = []; panel = node('section'); view.paintResidents(panel, room);
    assert.ok(panel.textContent.includes(catalog.miniStairsRelayResidentsNeeded));
    assert.equal(panel.find(el => el.className === 'btn green').disabled, true);

    view.residents = ['a', 'b', 'c'].map((playerId, i) => ({ playerId, name: playerId, distance: i * 100, state: 'available', withMe: i === 0 }));
    view.residents.push({ playerId: 'd', name: 'd', distance: 400, state: 'busy', reason: '다른 사람과 이야기하는 중이에요' });
    view.residentSelection = new Set(['a', 'b', 'c']);
    panel = node('section'); view.paintResidents(panel, room);
    assert.ok(panel.textContent.includes(t('miniStairsRelayChooseResidents', { count: 3 })));
    assert.ok(panel.textContent.includes(catalog.miniStairsRelayResidentWithMe), 'my conversation partner is marked and selectable');
    assert.ok(panel.textContent.includes(`${catalog.miniStairsRelayResidentBusy}: 다른 사람과 이야기하는 중이에요`), 'busy residents are shown with the reason');
    assert.ok(panel.find(el => el.tag === 'input' && el.disabled === true), 'a busy resident cannot be chosen');
    assert.equal(panel.find(el => el.className === 'btn green').disabled, false);
    for (const ids of [['a'], ['a', 'b']]) {
      view.residentSelection = new Set(ids); panel = node('section'); view.paintResidents(panel, room);
      assert.equal(panel.find(el => el.className === 'btn green' && el.text === t('miniStairsRelayInviteSelected', { count: ids.length })).disabled, false);
    }
    view.residentSelection = new Set(['a', 'b', 'd']); panel = node('section'); view.paintResidents(panel, room);
    assert.equal(panel.find(el => el.className === 'btn green').disabled, true, 'a busy pick does not count');
    view.residentSelection = new Set(['a', 'b', 'c']);
    view.status = 'off'; panel = node('section'); view.paintResidents(panel, room);
    assert.equal(panel.find(el => el.className === 'btn green').disabled, true);
    view.status = 'online';

    view.residentSelection = new Set();
    room.cohort = { ready: true, seats: [{ playerId: 'a', name: '세연', state: 'ARRIVED' }] };
    room.phase = 'waiting'; panel = node('section'); view.paintRoom(panel, room);
    assert.ok(panel.find(el => el.tag === 'button' && el.text === catalog.miniStairsRelayAddResidents));
    view.residents = [{ playerId: 'b', name: '진우', state: 'available' }];
    view.residentSelection = new Set(['b']); panel = node('section'); view.paintRoom(panel, room);
    assert.equal(panel.find(el => el.className === 'btn green' && el.text === t('miniStairsRelayInviteSelected', { count: 1 })).disabled, false);
    room.players.push({ id: 'a', name: '세연', team: 0, connected: true }, { id: 'guest', name: '손님', team: 1, connected: true });
    panel = node('section'); view.paintRoom(panel, room);
    assert.ok(panel.textContent.includes(t('miniStairsRelayChooseResidents', { count: 1 })), 'an arrived AI and a human guest leave one invitation slot');
    room.players.pop(); room.players.pop();

    for (const ready of [false, true]) {
      room.cohort = { ready, waitSeconds: 180, seats: [
        { playerId: 'a', name: '세연', state: ready ? 'ARRIVED' : 'COMING', remaining: 95.2, note: ready ? null : '지하철을 타고 있어요' },
        { playerId: 'b', name: '진우', state: 'ARRIVED' }, { playerId: 'c', name: '신일', state: 'ARRIVED' }] };
      panel = node('section'); view.paintRoom(panel, room, null);
      assert.ok(panel.textContent.includes(ready ? catalog.miniStairsRelayResidentsReady : t('miniStairsRelayResidentsWaiting', { minutes: 3 })));
      if (!ready) assert.ok(panel.textContent.includes(`${t('miniStairsRelayResidentComing', { name: '세연', seconds: 96 })} (지하철을 타고 있어요)`));
      assert.doesNotMatch(panel.textContent, friendWord);
    }
    // One could not come in 3 minutes: its reason shows and only that seat is offered again.
    room.cohort = { ready: false, waitSeconds: 180, seats: [
      { playerId: 'a', name: '세연', state: 'FAILED', reason: '3분 안에 도착하지 못했어요' },
      { playerId: 'b', name: '진우', state: 'ARRIVED' }, { playerId: 'c', name: '신일', state: 'ARRIVED' }] };
    room.phase = 'waiting'; view.residents = null; panel = node('section'); view.paintRoom(panel, room, null);
    assert.ok(panel.textContent.includes(t('miniStairsRelayResidentFailed', { name: '세연', reason: '3분 안에 도착하지 못했어요' })));
    assert.ok(panel.find(el => el.tag === 'button' && el.text === catalog.miniStairsRelayReplaceResidents));
    view.residents = [{ playerId: 'e', name: 'e', distance: 5, state: 'available' }]; view.residentSelection = new Set(['e']);
    panel = node('section'); view.paintRoom(panel, room, null);
    assert.equal(panel.find(el => el.className === 'btn green' && el.text === t('miniStairsRelayInviteSelected', { count: 1 })).disabled, false);
    delete room.cohort; delete room.phase;
  }
});

test('conversation and blackjack name labels do not identify participant implementation', () => {
  assert.doesNotMatch(read('../src/components/AgentConversation.jsx'), /· AI/);
  assert.doesNotMatch(read('../src/components/BlackjackPanel.jsx'), />AI<|SINGLE · AI/);
});
