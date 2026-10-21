import test from 'node:test';
import assert from 'node:assert/strict';
import { furnitureTestApi } from '../src/api/furnitureTestApi.js';

test('furniture experiment submits images separately from member and vehicle APIs', async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return new Response(JSON.stringify({ jobId: 'chair-1', status: 'QUEUED' }), { status: 202 });
  };
  const input = { category: 'chair', image: 'data:image/png;base64,test' };
  const job = await furnitureTestApi.create(input);
  assert.equal(job.status, 'QUEUED');
  assert.equal(requests[0].url, '/furniture-test/jobs');
  assert.deepEqual(JSON.parse(requests[0].options.body), input);
  await furnitureTestApi.get('id/with/slash');
  assert.equal(requests[1].url, '/furniture-test/jobs/id%2Fwith%2Fslash');
});

test('disconnected service and invalid responses never become successful models', async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(furnitureTestApi.create({}), /테스트 서버/);
  globalThis.fetch = async () => new Response('<html>proxy error</html>', { status: 502 });
  await assert.rejects(furnitureTestApi.get('missing'), /테스트 서버/);
  globalThis.fetch = async () => new Response(JSON.stringify({ message: '가구를 생성하고 있어요.' }), { status: 409 });
  await assert.rejects(furnitureTestApi.create({}), /생성하고 있어요/);
});
