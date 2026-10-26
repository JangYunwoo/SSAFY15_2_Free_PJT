import assert from 'node:assert/strict';
import { test } from 'node:test';
import { maskLine, createRing, LINE_MAX } from '../src/lib/consoleRing.js';
import { collectContext } from '../src/api/feedbackApi.js';

test('console lines hide URL queries, secret values and emails before they are kept', () => {
  assert.equal(maskLine('GET https://a.b/c?token=zz&x=1 failed'), 'GET https://a.b/c?*** failed');
  const s = maskLine('apiKey=K1 sessionId: S2 secret="S3" password=P4');
  for (const v of ['K1', 'S2', 'S3', 'P4']) assert.ok(!s.includes(v), `${v} is masked`);
  assert.equal(maskLine('mail kim.lee@ssafy.com now'), 'mail *** now');
  assert.equal(maskLine('x'.repeat(900)).length, LINE_MAX);
});

test('the ring keeps only the last 20 lines', () => {
  const ring = createRing();
  for (let i = 0; i < 25; i++) ring.push(new Error(`boom ${i}`));
  const lines = ring.list();
  assert.equal(lines.length, 20);
  assert.match(lines[0], /boom 5/);
  assert.match(lines[19], /boom 24/);
});

test('the feedback context shows build, browser, place, coordinates and fps from the engine', () => {
  const engine = { feedbackContext: () => ({ place: 'world', area: '종로구 · 경복궁', x: 1.2, z: -3.4, fps: 59 }) };
  const ctx = collectContext(engine, { nav: { userAgent: 'TestBrowser/1' }, scr: { width: 800, height: 600 } });
  assert.equal(ctx.browser, 'TestBrowser/1');
  assert.equal(ctx.place, 'world');
  assert.equal(ctx.fps, 59);
  assert.equal(ctx.screen, '800x600');
  assert.ok(ctx.build);
  assert.ok(Array.isArray(ctx.errors));
});
