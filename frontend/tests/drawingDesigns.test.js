import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingOwner, readDrawings, saveDrawing, readyDesign } from '../src/game/drawingDesigns.js';
import { designApi, designConnected, setDesignProvider } from '../src/api/designApi.js';
import { creations } from '../src/game/creations.js';
const draft = { id: 'one', kind: 'hair', name: '줄무늬', art: 'data:image/png;base64,aGVsbG8=' };
test('guest drawings stay in this session memory only, never browser storage', async () => {
  creations.clearGuest();
  globalThis.localStorage = { getItem: () => { throw new Error('no storage'); }, setItem: () => { throw new Error('no storage'); } };
  const guest = { nickname: '손님' };
  await saveDrawing(guest, draft); assert.equal((await readDrawings(guest))[0].name, '줄무늬');
  await saveDrawing(guest, { ...draft, name: '바꾼 이름' }); assert.equal((await readDrawings(guest)).length, 1);
  assert.notEqual(drawingOwner({ id: 'A' }), drawingOwner({ id: 'B' }));
  delete globalThis.localStorage;
});
test('member drawings are saved to the server creation store', async () => {
  const calls = [], original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body && JSON.parse(init.body) });
    const body = init.method === 'PUT' ? { slot: 'one', name: '줄무늬', data: { kind: 'hair', art: draft.art, status: 'DRAFT' }, updatedAt: '2026-10-23T00:00:00Z' }
      : { items: [{ slot: 'one', name: '줄무늬', data: { kind: 'hair', art: draft.art }, updatedAt: '2026-10-23T00:00:00Z' },
        { slot: 'old-top', name: '예전 의상', data: { kind: 'top', art: draft.art }, updatedAt: '2026-10-22T00:00:00Z' }], limit: 20 };
    return { ok: true, status: 200, text: async () => JSON.stringify(body), headers: { get: () => null } };
  };
  try {
    const member = { id: 'A', member: true };
    const saved = await saveDrawing(member, { ...draft, status: 'DRAFT' });
    assert.equal(saved.id, 'one');
    assert.equal(calls[0].method, 'PUT'); assert.match(calls[0].url, /\/api\/v1\/me\/creations\/drawing\/one$/);
    assert.deepEqual(calls[0].body, { name: '줄무늬', data: { kind: 'hair', art: draft.art, status: 'DRAFT' } });
    // 편집샵 의상 그리기를 뺀 뒤: 예전에 보관한 의상(top) 그림은 서버에 남지만 목록에는 안 나옴
    assert.deepEqual((await readDrawings(member)).map((d) => d.id), ['one']);
    assert.equal(calls[1].method, 'GET');
  } finally { globalThis.fetch = original; }
});
test('invalid inputs never report success', async () => {
  await assert.rejects(() => saveDrawing({}, { ...draft, kind: 'car' }));
  await assert.rejects(() => saveDrawing({}, { ...draft, kind: 'top' }), '편집샵 의상 그리기는 없음');
  await assert.rejects(() => saveDrawing({}, { ...draft, art: 'javascript:bad' }));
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
