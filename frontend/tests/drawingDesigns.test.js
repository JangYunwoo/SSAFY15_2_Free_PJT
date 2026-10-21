import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingOwner, readDrawings, saveDrawing, readyDesign } from '../src/game/drawingDesigns.js';
import { designApi, designConnected, setDesignProvider } from '../src/api/designApi.js';
const storage = new Map();
globalThis.localStorage = { getItem: (k) => storage.get(k), setItem: (k, v) => storage.set(k, v) };
const draft = { id: 'one', kind: 'top', name: '줄무늬', art: 'data:image/png;base64,aGVsbG8=' };
test('drawing drafts are isolated by account and survive a new read', () => {
  storage.clear(); const a = drawingOwner({ id: 'A' }), b = drawingOwner({ id: 'B' });
  saveDrawing(a, draft); assert.equal(readDrawings(a)[0].name, '줄무늬'); assert.deepEqual(readDrawings(b), []);
  saveDrawing(a, { ...draft, name: '바꾼 이름' }); assert.equal(readDrawings(a).length, 1);
});
test('invalid inputs and exhausted storage never report success', () => {
  assert.throws(() => saveDrawing('A', { ...draft, kind: 'car' }));
  assert.throws(() => saveDrawing('A', { ...draft, art: 'javascript:bad' }));
  const original = localStorage.setItem; localStorage.setItem = () => { throw new Error('quota'); };
  assert.throws(() => saveDrawing('A', draft), /공간/); localStorage.setItem = original;
});
test('unconnected service never returns a fake successful generation', () => {
  setDesignProvider(null); assert.equal(designConnected(), false);
  assert.throws(() => designApi.create({ kind: 'hair' }), /연결/);
  assert.equal(readyDesign({ status: 'SUCCEEDED', artifact: {} }), false);
  assert.equal(readyDesign({ status: 'SUCCEEDED', artifact: { modelUrl: 'javascript:bad' } }), false);
});
test('future provider receives stable job and application request keys', async () => {
  const calls = [];
  setDesignProvider({ create: async (...args) => { calls.push(args); return { jobId: 'job', status: 'QUEUED' }; },
    get: async () => ({ jobId: 'job', status: 'SUCCEEDED', artifact: { modelUrl: 'https://assets.example/car.glb' } }),
    apply: async (...args) => { calls.push(args); return { playerId: 'A' }; } });
  assert.equal((await designApi.create({ kind: 'furniture' }, 'create-key')).jobId, 'job');
  assert(readyDesign(await designApi.get('job')));
  assert.equal((await designApi.apply('job', 'apply-key')).playerId, 'A');
  assert.equal(calls[0][1], 'create-key'); assert.equal(calls[1][1], 'apply-key'); setDesignProvider(null);
});
