import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyDemoNpcs, isDemoNpc } from '../src/game/demoTrio.js';

function fakeOthers() {
  const list = new Map(), calls = [];
  return {
    list, calls,
    add(p) { calls.push(['add', p]); list.set(p.id, { id: p.id, look: p.look }); },
    look(id, look) { calls.push(['look', id]); list.get(id).look = look; },
    state(ps) { calls.push(['state', ps]); },
  };
}

test('demo NPCs appear like other residents once their look arrives, then only move', () => {
  const o = fakeOthers();
  const pose = { id: 'npc-hyunmin', name: '현민', x: -12.5, z: 90.5, yaw: 3.14, a: 'work', pl: 'world', ts: 1 };
  applyDemoNpcs(o, { list: [pose] }, () => 2);
  assert.equal(o.calls.length, 0, '외형이 오기 전에는 그리지 않음');
  applyDemoNpcs(o, { list: [{ ...pose, look: { top: 'tee' } }] }, () => 2);
  assert.equal(o.calls[0][0], 'add');
  assert.equal(o.calls[0][1].name, '현민');
  assert.equal(o.calls[0][1].y, 2, '발밑 높이');
  assert.equal(o.calls[0][1].a, 'work');
  applyDemoNpcs(o, { list: [{ ...pose, x: -12, ts: 2 }] }, () => 2);
  assert.equal(o.calls[1][0], 'state');
  applyDemoNpcs(o, { list: [{ ...pose, look: { top: 'hoodie' } }] }, () => 2);
  assert.deepEqual(o.calls.slice(2).map(c => c[0]), ['look', 'state'], '외형이 바뀌면 다시 입힘');
});

test('only npc- ids with finite positions are accepted', () => {
  const o = fakeOthers();
  applyDemoNpcs(o, { list: [{ id: 'player-1', x: 0, z: 0, look: {} }, { id: 'npc-x', x: NaN, z: 0, look: {} }, null] });
  applyDemoNpcs(o, null);
  assert.equal(o.calls.length, 0);
  assert.equal(isDemoNpc('npc-jongbin'), true);
  assert.equal(isDemoNpc('jongbin'), false);
});

test('engine and net route demo-npc messages to the others list', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(net, /case 'demo-npc': this\.on\.demoNpc\?\.\(m\); break;/);
  assert.match(engine, /demoNpc: \(m\) => applyDemoNpcs\(others, m, \(x, z\) => world\.groundY\(x, z\)\)/);
});

test('admins can double-click the demo NPCs: it toggles follow on the server without any notice', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const fn = engine.slice(engine.indexOf('async function agentAtPointer'), engine.indexOf("canvas.addEventListener('dblclick',agentAtPointer)"));
  assert.match(fn, /if \(ui\.get\(\)\.account\?\.role === 'ADMIN'\) for \(const r of others\.list\.values\(\)\)/);
  assert.match(fn, /if\(isDemoNpc\(targetId\)\) \{ await call\('POST',`\/demo-trio\/\$\{encodeURIComponent\(targetId\)\}\/toggle`\); return; \}/);
});

test('a demo NPC riding my car carries the seat like a human passenger', () => {
  const o = fakeOthers();
  const base = { id: 'npc-jongbin', name: '종빈', x: 1, z: 2, yaw: 0, a: 'sit', pl: 'world', ts: 1, look: {} };
  applyDemoNpcs(o, { list: [{ ...base, on: 'me', st: 3 }] });
  assert.equal(o.calls[0][1].on, 'me');
  assert.equal(o.calls[0][1].st, 3);
  applyDemoNpcs(o, { list: [{ ...base, look: undefined, on: null }] });
  assert.equal(o.calls[1][1][0].on, null, '내리면 on 을 비움');
  assert.equal('st' in o.calls[1][1][0], false);
});

test('demo-ride messages open the ride card and its answer goes to the demo-trio API', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const net = readFileSync(new URL('../src/game/net.js', import.meta.url), 'utf8');
  assert.match(net, /case 'demo-ride': this\.on\.demoRide\?\.\(m\); break;/);
  assert.match(engine, /demoRide: \(m\) => ride\.demoOffer\(m\)/);
  assert.match(engine, /demoAnswer: \(r, ok\) => void call\('POST', `\/demo-trio\/\$\{encodeURIComponent\(r\.code\)\}\/ride`, \{ ok \}\)/);
});

test('inside a home the demo NPC stands on the room floor, not the island ground', () => {
  const o = fakeOthers();
  applyDemoNpcs(o, { list: [{ id: 'npc-hyunmin', name: '현민', x: 1, z: 2, yaw: 0, a: 'walk', pl: 'space:abc', ts: 1, look: {} }] }, () => 7);
  assert.equal(o.calls[0][1].y, 0);
  assert.equal(o.calls[0][1].pl, 'space:abc');
});
