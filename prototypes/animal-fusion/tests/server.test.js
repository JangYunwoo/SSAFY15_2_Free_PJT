import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { request } from 'node:http';
import { createGameServer } from '../server.js';
import { BASE_CREATURES, mixCreatures, imagePrompt } from '../creatures.js';

// 1x1 PNG fixture. This verifies our protocol and storage, not model image quality.
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
async function setup(t, options = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'animal-fusion-test-'));
  const server = await createGameServer({ dataDir: dir, apiKey: '', ...options });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  const fuse = (parents = ['rabbit', 'fox'], mode = 'demo', extra = {}) => fetch(`${url}/api/fuse`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extra }, body: JSON.stringify({ parents, mode }) });
  return { url, fuse, server, dir };
}

test('demo discovers a coherent hybrid, caches either order, and supports another generation', async t => {
  const { url, fuse } = await setup(t);
  const catalog = await (await fetch(`${url}/api/catalog`)).json();
  assert.equal(catalog.creatures.length, 8); assert.equal(catalog.aiAvailable, false);
  const first = await (await fuse()).json(); assert.equal(first.cached, false);
  assert.equal(first.creature.generation, 1); assert.deepEqual(first.creature.genes, { fox: .5, rabbit: .5 });
  const reverse = await (await fuse(['fox', 'rabbit'])).json();
  assert.equal(reverse.cached, true); assert.equal(reverse.creature.id, first.creature.id);
  const image = await fetch(`${url}${first.creature.image}`); assert.equal(image.status, 200);
  assert.match(image.headers.get('content-type'), /svg/); assert.match(await image.text(), /<svg/);
  const next = await (await fuse([first.creature.id, 'owl'])).json();
  assert.equal(next.creature.generation, 2); assert.equal(next.creature.genes.owl, .5);
  assert.equal(next.creature.genes.rabbit, .25); assert.equal(next.creature.rarity, '희귀종');
});

test('saved discoveries survive restarting the server', async t => {
  const { dir, fuse } = await setup(t);
  const original = await (await fuse()).json();
  const restored = await createGameServer({ dataDir: dir, apiKey: '' });
  restored.listen(0, '127.0.0.1'); await once(restored, 'listening');
  t.after(() => new Promise(resolve => restored.close(resolve)));
  const data = await (await fetch(`http://127.0.0.1:${restored.address().port}/api/catalog`)).json();
  assert.equal(data.creatures.length, 9); assert.ok(data.creatures.some(c => c.id === original.creature.id));
});

test('AI protocol uses server-only credentials, returns PNG, and deduplicates concurrent and cached recipes', async t => {
  let calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const { fuse, url } = await setup(t, { apiKey: 'test-private-key', fetchImpl: async (url, request) => {
    calls++; assert.equal(url, 'https://api.openai.com/v1/images/generations');
    assert.equal(request.headers.Authorization, 'Bearer test-private-key');
    const body = JSON.parse(request.body); assert.equal(body.background, 'transparent');
    assert.equal(body.n, 1); assert.equal(body.output_format, 'png');
    assert.match(body.prompt, /rabbit/); assert.match(body.prompt, /fox/);
    await gate;
    return Response.json({ data: [{ b64_json: png }] });
  } });
  const a = fuse(['rabbit', 'fox'], 'ai');
  // Wait until the first request is inside the provider before issuing its duplicate.
  for (let attempt = 0; !calls && attempt < 200; attempt++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(calls, 1, 'first request reached the provider');
  const b = fuse(['fox', 'rabbit'], 'ai');
  const other = await fuse(['owl', 'bear'], 'ai'); assert.equal(other.status, 429);
  release();
  const both = await Promise.all([a, b]);
  const results = await Promise.all(both.map(r => r.json()));
  assert.equal(calls, 1); assert.equal(results[0].creature.id, results[1].creature.id);
  const cached = await (await fuse(['fox', 'rabbit'], 'ai')).json(); assert.equal(cached.cached, true); assert.equal(calls, 1);
  const image = await fetch(`${url}${cached.creature.image}`); assert.equal(image.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(png, 'base64'));
  assert.ok(!(await (await fetch(`${url}/api/catalog`)).text()).includes('test-private-key'));
});

test('failed provider requests release the lock and may be retried without storing a false discovery', async t => {
  let calls = 0;
  const { fuse, url, dir } = await setup(t, { apiKey: 'test', fetchImpl: async () => ++calls === 1
    ? Response.json({ error: { message: 'provider-private-detail' } }, { status: 429 })
    : Response.json({ data: [{ b64_json: png }] }) });
  const fail = await fuse(['rabbit', 'fox'], 'ai'); assert.equal(fail.status, 429);
  assert.ok(!(await fail.text()).includes('provider-private-detail'));
  assert.equal((await readdir(dir)).length, 0);
  assert.equal((await (await fetch(`${url}/api/catalog`)).json()).creatures.length, 8);
  assert.equal((await fuse(['rabbit', 'fox'], 'ai')).status, 200); assert.equal(calls, 2);
});

test('invalid provider image never becomes a discovery', async t => {
  const { fuse, dir } = await setup(t, { apiKey: 'test', fetchImpl: async () => Response.json({ data: [{ b64_json: Buffer.from('not an image').toString('base64') }] }) });
  assert.equal((await fuse(['rabbit', 'fox'], 'ai')).status, 502); assert.equal((await readdir(dir)).length, 0);
});

test('provider timeout is recoverable and has an actionable message', async t => {
  const { fuse } = await setup(t, { apiKey: 'test', fetchImpl: async () => { throw new DOMException('test timeout', 'TimeoutError'); } });
  const response = await fuse(['rabbit', 'fox'], 'ai'); assert.equal(response.status, 504);
  assert.match((await response.json()).message, /시간이 초과/);
});

test('rejects invalid parents, same animals, missing key, cross-site requests, and file probing', async t => {
  const { fuse, url } = await setup(t);
  assert.equal((await fuse(['rabbit', 'rabbit'])).status, 400);
  assert.equal((await fuse(['rabbit', 'unknown'])).status, 400);
  assert.equal((await fuse(['rabbit'])).status, 400);
  assert.equal((await fuse(['rabbit', 'fox'], 'other')).status, 400);
  assert.equal((await fuse(['rabbit', 'fox'], 'ai')).status, 503);
  assert.equal((await fuse(['rabbit', 'fox'], 'demo', { Origin: 'https://unrelated.example' })).status, 403);
  for (const name of ['/.env', '/server.js', '/data/', '/toString', '/%2e%2e%2f.env']) assert.equal((await fetch(`${url}${name}`)).status, 404);
  // Node fetch normalizes Host to the URL, so exercise rebinding with raw HTTP.
  const hostileStatus = await new Promise((resolve, reject) => {
    const req = request(`${url}/api/catalog`, { headers: { Host: 'unrelated.example' } }, response => { response.resume(); resolve(response.statusCode); });
    req.on('error', reject); req.end();
  });
  assert.equal(hostileStatus, 403);
  assert.equal((await fetch(`${url}/api/fuse`, { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetch(`${url}/api/fuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
  assert.equal((await fetch(`${url}/api/fuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' })).status, 400);
  assert.equal((await fetch(`${url}/api/fuse`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ extra: 'a'.repeat(5000) }) })).status, 413);
});

test('caps recursive generations and keeps inherited proportions normalized', async t => {
  const { fuse } = await setup(t);
  let id = 'rabbit';
  for (let generation = 1; generation <= 6; generation++) {
    const data = await (await fuse([id, generation % 2 ? 'fox' : 'owl'])).json();
    assert.equal(data.creature.generation, generation);
    assert.equal(Object.values(data.creature.genes).reduce((a, b) => a + b, 0), 1);
    id = data.creature.id;
  }
  assert.equal((await fuse([id, 'bear'])).status, 400);
});

test('prompts inherit traits across generations without relying on growing display names', () => {
  const first = mixCreatures(BASE_CREATURES.slice(0, 2), 'demo');
  const child = mixCreatures([first, BASE_CREATURES.find(c => c.id === 'owl')], 'ai');
  const prompt = imagePrompt(child);
  assert.match(prompt, /50% owl/); assert.match(prompt, /25% rabbit/); assert.match(prompt, /25% fox/);
  assert.match(prompt, /ONE coherent/);
  assert.notEqual(mixCreatures(BASE_CREATURES.slice(0, 2), 'demo').id, mixCreatures(BASE_CREATURES.slice(0, 2), 'ai').id);
});
