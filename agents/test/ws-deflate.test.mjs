// 섬 WebSocket 압축 선택 (AGENT_WS_DEFLATE · core/ws-deflate.mjs)
// 설정 · 요청 범위 · 실제 handshake(작은 로컬 WebSocket 서버, 압축 지원 · 미지원) · 재접속 · 실패 정리
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  createNoDeflateDispatcher, islandSocketConfig, parseWsDeflate, undiciSupport, withoutDeflateOffer,
} from '../core/ws-deflate.mjs';

const SUPPORTED = undiciSupport();

// ---------- 설정 ----------

test('AGENT_WS_DEFLATE: 미설정 · on 계열은 on, off 계열은 off, 그 밖은 on(잘못된 값)', () => {
  for (const raw of [undefined, null, '', 'on', 'ON', ' on ', 'true', '1']) assert.deepEqual(parseWsDeflate(raw), { mode: 'on', valid: true }, String(raw));
  for (const raw of ['off', 'OFF', ' off ', 'false', '0']) assert.deepEqual(parseWsDeflate(raw), { mode: 'off', valid: true }, raw);
  for (const raw of ['no', 'disable', 'of', '2']) assert.deepEqual(parseWsDeflate(raw), { mode: 'on', valid: false }, raw);
});

test('검증한 undici 판(6.x)만 off 를 적용한다', () => {
  assert.equal(undiciSupport({ undici: '6.29.1' }).ok, true);
  assert.equal(undiciSupport({ undici: '7.11.0' }).ok, false);
  assert.equal(undiciSupport({}).ok, false);
});

test('설정: 기본은 지금과 같고, off 는 연결마다 새 dispatcher, 지원 안 되면 기본 연결로 돌아가며 알림은 한 번', () => {
  const unset = islandSocketConfig({ env: {}, versions: { undici: '6.29.1' } });
  assert.equal(unset.requested, 'on');
  assert.equal(unset.applied, false);
  assert.deepEqual(unset.init('a=1'), { headers: { Cookie: 'a=1' } });
  assert.match(unset.notice, /on \(압축 요청, 기본\)/);

  const off = islandSocketConfig({ env: { AGENT_WS_DEFLATE: 'off' }, versions: { undici: '6.29.1' } });
  assert.equal(off.applied, true);
  const first = off.init('a=1'), second = off.init('a=1');
  assert.equal(first.headers.Cookie, 'a=1');
  assert.equal(typeof first.dispatcher.dispatch, 'function');
  assert.notEqual(first.dispatcher, second.dispatcher); // 재접속도 같은 설정 · 연결끼리 공유 안 함
  assert.match(off.notice, /off 적용/);
  assert.equal(off.checkOpened(''), null);
  assert.match(off.checkOpened('permessage-deflate'), /압축이 협상됨/);
  assert.equal(off.checkOpened('permessage-deflate'), null); // 한 번만

  const fallback = islandSocketConfig({ env: { AGENT_WS_DEFLATE: 'off' }, versions: { undici: '7.11.0' } });
  assert.equal(fallback.requested, 'off');
  assert.equal(fallback.applied, false);
  assert.equal(fallback.init('a=1').dispatcher, undefined);
  assert.match(fallback.notice, /off 미적용 — undici 7\.11\.0 미검증/);
  assert.equal(fallback.checkOpened('permessage-deflate'), null); // 적용 안 했으니 따로 알리지 않음 (시작 알림으로 구분)

  const invalid = islandSocketConfig({ env: { AGENT_WS_DEFLATE: 'banana' }, versions: { undici: '6.29.1' } });
  assert.equal(invalid.applied, false);
  assert.match(invalid.notice, /알 수 없어 on/);
  for (const c of [unset, off, fallback, invalid]) assert.doesNotMatch(c.notice, /a=1|cookie/i);
});

// ---------- 요청 범위 ----------

test('압축 요청 헤더만 뺀다 (대소문자 무관 · 객체와 배열 · 입력은 그대로)', () => {
  const input = { cookie: 'a=1', 'Sec-WebSocket-Extensions': 'permessage-deflate; client_max_window_bits', 'sec-websocket-protocol': 'v2', authorization: 'x', 'sec-websocket-key': 'k' };
  const copy = structuredClone(input);
  assert.deepEqual(withoutDeflateOffer(input), { cookie: 'a=1', 'sec-websocket-protocol': 'v2', authorization: 'x', 'sec-websocket-key': 'k' });
  assert.deepEqual(input, copy);
  const list = ['cookie', 'a=1', 'sec-websocket-extensions', 'permessage-deflate', 'origin', 'https://x'];
  assert.deepEqual(withoutDeflateOffer(list), ['cookie', 'a=1', 'origin', 'https://x']);
  assert.equal(list.length, 6);
});

test('dispatcher: upgrade 가 아닌 요청은 보내지 않고 오류로 돌려준다', () => {
  let sent = 0, error = null;
  const d = createNoDeflateDispatcher({ request: () => { sent++; } });
  assert.equal(d.dispatch({ origin: 'http://x', path: '/', method: 'GET' }, { onError: (e) => { error = e; } }), false);
  assert.equal(sent, 0);
  assert.match(error.message, /upgrade 요청만/);
});

test('dispatcher: 다른 헤더 · 경로는 그대로, TLS 설정은 Node 기본(검증 끄기 없음)', () => {
  const calls = [];
  const fake = { once() { return fake; }, on() { return fake; }, end() {}, destroy() {}, setTimeout() {} };
  const d = createNoDeflateDispatcher({ request: (url, options) => { calls.push({ url: url.href, options }); return fake; } });
  const headers = { cookie: 'a=1', 'sec-websocket-key': 'k', 'sec-websocket-version': '13', 'sec-websocket-protocol': 'v2', 'sec-websocket-extensions': 'permessage-deflate' };
  d.dispatch({ origin: 'https://example.test', path: '/ws/island?x=1', method: 'GET', headers, upgrade: 'websocket' }, { onConnect() {}, onError() {}, onUpgrade() {} });
  assert.equal(calls[0].url, 'https://example.test/ws/island?x=1');
  const sentHeaders = calls[0].options.headers;
  assert.equal(sentHeaders['sec-websocket-extensions'], undefined);
  assert.equal(sentHeaders.cookie, 'a=1');
  assert.equal(sentHeaders['sec-websocket-protocol'], 'v2');
  assert.equal(sentHeaders.upgrade, 'websocket');
  assert.equal('rejectUnauthorized' in calls[0].options, false);
  assert.equal('ca' in calls[0].options, false);
  assert.equal(headers['sec-websocket-extensions'], 'permessage-deflate'); // 입력 헤더는 그대로
});

// ---------- 실제 handshake: 작은 로컬 WebSocket 서버 ----------

function frame(opcode, payload, compressed) {
  let body = Buffer.from(payload);
  if (compressed) {
    body = zlib.deflateRawSync(body, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
    body = body.subarray(0, body.length - 4); // 00 00 ff ff 꼬리 빼기 (RFC 7692)
  }
  const first = 0x80 | (compressed ? 0x40 : 0) | opcode;
  const head = body.length < 126 ? Buffer.from([first, body.length]) : Buffer.from([first, 126, body.length >> 8, body.length & 255]);
  return Buffer.concat([head, body]);
}

const TEXT = JSON.stringify({ t: 'state', ps: [{ id: 7, x: 1.25, z: -3.5, a: 'walk', name: '테스트' }], filler: 'x'.repeat(300) });
const BINARY = Uint8Array.from([2, 0, 7, 255, 1, 2, 3]);

async function wsServer({ deflate = true, reject = null } = {}) {
  const seen = [], sockets = new Set(), httpSeen = [];
  const server = http.createServer((req, res) => { httpSeen.push(req.headers); res.end('ok'); });
  server.on('upgrade', (req, socket) => {
    seen.push(req.headers);
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    // 클라이언트가 닫기 프레임(opcode 8)을 보내면 닫기로 답하고 끊는다 (닫기 handshake)
    socket.on('data', (data) => { if ((data[0] & 0x0f) === 8 && !socket.closing) { socket.closing = true; socket.end(frame(8, Buffer.from([0x03, 0xe8]), false)); } });
    if (reject) { socket.end(`HTTP/1.1 ${reject} Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`); return; }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    const offered = /permessage-deflate/.test(req.headers['sec-websocket-extensions'] ?? '');
    const useDeflate = deflate && offered;
    const protocol = req.headers['sec-websocket-protocol']?.split(',')[0].trim();
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`,
      ...(useDeflate ? ['Sec-WebSocket-Extensions: permessage-deflate'] : []), ...(protocol ? [`Sec-WebSocket-Protocol: ${protocol}`] : []), '', ''].join('\r\n'));
    socket.write(frame(1, TEXT, useDeflate));
    socket.write(frame(2, BINARY, useDeflate));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  return {
    url: `ws://127.0.0.1:${port}/ws/island`, httpUrl: `http://127.0.0.1:${port}/api/x`, seen, httpSeen, sockets,
    closeAll() { for (const s of sockets) s.end(frame(8, Buffer.from([0x03, 0xe8]), false)); }, // 1000
    async stop() { for (const s of sockets) s.destroy(); await new Promise((r) => server.close(r)); },
  };
}

function connect(url, init) {
  const ws = new WebSocket(url, init);
  ws.binaryType = 'arraybuffer';
  const messages = [];
  let resolveMessages;
  const gotTwo = new Promise((r) => { resolveMessages = r; });
  const events = [];
  const opened = new Promise((resolve) => { ws.onopen = () => { events.push('open'); resolve(); }; });
  const closed = new Promise((resolve) => { ws.onclose = (e) => { events.push(`close:${e.code}`); resolve(e.code); }; });
  ws.onerror = () => events.push('error');
  ws.onmessage = (e) => {
    messages.push(typeof e.data === 'string' ? e.data : [...new Uint8Array(e.data)]);
    if (messages.length === 2) resolveMessages();
  };
  return { ws, opened, closed, gotTwo, messages, events };
}

const withTimeout = (promise, ms = 5000) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('시간 초과')), ms))]);
const settings = (mode) => islandSocketConfig({ env: { AGENT_WS_DEFLATE: mode } });

test('실제 handshake: on 은 압축이 협상되고, off 는 요청 · 응답 모두 압축 없음 · 받은 메시지는 같다', async (t) => {
  const server = await wsServer({ deflate: true });
  t.after(() => server.stop());
  const results = {};
  for (const mode of ['on', 'off']) {
    const config = settings(mode);
    const c = connect(server.url, { ...config.init('sid=abc'), protocols: ['v2'] });
    await withTimeout(c.opened);
    await withTimeout(c.gotTwo);
    results[mode] = { extensions: c.ws.extensions, protocol: c.ws.protocol, messages: c.messages, request: server.seen.at(-1), applied: config.applied };
    c.ws.close();
    await withTimeout(c.closed);
  }
  assert.match(results.on.request['sec-websocket-extensions'], /permessage-deflate/);
  assert.match(results.on.extensions, /permessage-deflate/);
  assert.deepEqual(results.on.messages, [TEXT, [...BINARY]]);
  if (SUPPORTED.ok) {
    assert.equal(results.off.applied, true);
    assert.equal(results.off.request['sec-websocket-extensions'], undefined);
    assert.equal(results.off.extensions, '');
  } else {
    // 이 Node 의 undici 는 미검증: off 를 적용하지 않고 기본 연결(압축)로 돌아간다
    assert.equal(results.off.applied, false);
    assert.match(results.off.extensions, /permessage-deflate/);
  }
  assert.deepEqual(results.off.messages, results.on.messages);
  for (const mode of ['on', 'off']) {
    assert.equal(results[mode].request.cookie, 'sid=abc');
    assert.equal(results[mode].request['sec-websocket-protocol'], 'v2');
    assert.equal(results[mode].protocol, 'v2');
  }
});

test('실제 handshake: 서버가 압축을 지원하지 않아도 on · off 모두 연결된다', async (t) => {
  const server = await wsServer({ deflate: false });
  t.after(() => server.stop());
  for (const mode of ['on', 'off']) {
    const c = connect(server.url, settings(mode).init('sid=abc'));
    await withTimeout(c.opened);
    await withTimeout(c.gotTwo);
    assert.equal(c.ws.extensions, '');
    assert.deepEqual(c.messages, [TEXT, [...BINARY]]);
    c.ws.close();
    await withTimeout(c.closed);
  }
});

test('서버가 끊으면 닫히고, 다시 붙을 때도 같은 설정 · 남는 연결 없음', async (t) => {
  const server = await wsServer({ deflate: true });
  t.after(() => server.stop());
  const config = settings('off');
  for (let round = 0; round < 3; round++) {
    const c = connect(server.url, config.init('sid=abc'));
    await withTimeout(c.opened);
    await withTimeout(c.gotTwo);
    server.closeAll();
    assert.equal(await withTimeout(c.closed), 1000);
    assert.equal(server.seen.at(-1)['sec-websocket-extensions'], SUPPORTED.ok ? undefined : 'permessage-deflate; client_max_window_bits');
  }
  assert.equal(server.seen.length, 3);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(server.sockets.size, 0);
});

test('upgrade 대신 401 이면 on · off 모두 열리지 않고 같은 이벤트로 끝난다 (남는 연결 없음)', async (t) => {
  // Node 22(undici 6.29.1)는 기본 연결도 handshake 실패에 error 만 주고 close 는 주지 않는다 (기존 동작).
  // Node 24(undici 7)는 error 뒤 close 1006. 어느 쪽이든 off 가 on 과 같아야 한다.
  const server = await wsServer({ reject: 401 });
  t.after(() => server.stop());
  const events = {};
  for (const mode of ['on', 'off']) {
    const c = connect(server.url, settings(mode).init('sid=abc'));
    await withTimeout(new Promise((resolve) => { const id = setInterval(() => { if (c.events.includes('error')) { clearInterval(id); resolve(); } }, 5); }));
    await new Promise((r) => setTimeout(r, 300));
    events[mode] = [...c.events];
    assert.ok(!c.events.includes('open'), mode);
  }
  assert.deepEqual(events.off, events.on);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(server.sockets.size, 0);
});

test('off 의 handshake 헤더는 압축 요청만 빼고 기본 연결과 같다 (쿠키 · origin 유무 · user-agent …)', async (t) => {
  const server = await wsServer({ deflate: true });
  t.after(() => server.stop());
  const sent = {};
  for (const mode of ['on', 'off']) {
    const config = settings(mode);
    const c = connect(server.url, config.init('sid=abc'));
    await withTimeout(c.opened);
    c.ws.close();
    await withTimeout(c.closed);
    const { 'sec-websocket-key': key, ...rest } = server.seen.at(-1);
    assert.ok(key);
    sent[mode] = rest;
  }
  const { 'sec-websocket-extensions': offered, ...onWithout } = sent.on;
  assert.match(offered, /permessage-deflate/);
  if (SUPPORTED.ok) assert.deepEqual(sent.off, onWithout);
});

test('upgrade 응답이 연결 시간 제한보다 늦어도 off 는 기본 연결처럼 기다린다 (연결 10초 · 응답 300초를 따로)', async (t) => {
  // 회귀: 처음 구현은 연결 시간 제한(10초)을 응답 대기까지 썼다 → 11초 뒤 응답하는 서버에 on 은 붙고 off 는 실패
  const server = http.createServer();
  const live = new Set();
  server.on('upgrade', (req, socket) => {
    live.add(socket); socket.on('close', () => live.delete(socket)); socket.on('error', () => {});
    socket.on('data', (d) => { if ((d[0] & 0x0f) === 8 && !socket.closing) { socket.closing = true; socket.end(frame(8, Buffer.from([0x03, 0xe8]), false)); } });
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    setTimeout(() => socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`), 400);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const s of live) s.destroy(); return new Promise((r) => server.close(r)); });
  const url = `ws://127.0.0.1:${server.address().port}/ws/island`;
  const c = connect(url, { headers: { Cookie: 'sid=abc' }, dispatcher: createNoDeflateDispatcher({ connectTimeoutMs: 100, headersTimeoutMs: 3000 }) });
  await withTimeout(c.opened);
  c.ws.close();
  await withTimeout(c.closed);
});

test('upgrade 응답이 끝내 없으면 응답 시간 제한 뒤 실패하고 연결을 정리한다', async (t) => {
  const server = http.createServer();
  const live = new Set();
  // 서버 쪽 upgrade 소켓은 반쯤 열림(allowHalfOpen)이라 클라이언트가 끊으면 'end' 로 안다
  const all = new Set();
  server.on('upgrade', (req, socket) => { all.add(socket); live.add(socket); socket.on('end', () => live.delete(socket)); socket.on('error', () => {}); socket.resume(); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const s of all) s.destroy(); return new Promise((r) => server.close(r)); });
  const errors = [];
  const d = createNoDeflateDispatcher({ connectTimeoutMs: 1000, headersTimeoutMs: 200 });
  d.dispatch({ origin: `http://127.0.0.1:${server.address().port}`, path: '/ws/island', method: 'GET', headers: { cookie: 'a=1' }, upgrade: 'websocket' },
    { onConnect() {}, onUpgrade() { errors.push('upgraded?'); }, onError(e) { errors.push(e.message); } });
  await withTimeout(new Promise((resolve) => { const id = setInterval(() => { if (errors.length) { clearInterval(id); resolve(); } }, 10); }));
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(errors, ['WebSocket upgrade 응답 시간 초과']);
  assert.equal(live.size, 0);
});

test('연결 단계에서 시간 제한이 지나면 연결 시간 초과로 한 번만 실패한다', async () => {
  const { EventEmitter } = await import('node:events');
  const req = new EventEmitter();
  const timeouts = [];
  let destroyed = 0;
  req.setTimeout = (ms) => timeouts.push(ms);
  req.end = () => {};
  req.destroy = () => { destroyed++; };
  const errors = [];
  const d = createNoDeflateDispatcher({ request: () => req, connectTimeoutMs: 111, headersTimeoutMs: 222 });
  d.dispatch({ origin: 'https://example.test', path: '/ws/island', headers: {}, upgrade: 'websocket' }, { onConnect() {}, onUpgrade() {}, onError: (e) => errors.push(e.message) });
  const socket = new EventEmitter();
  socket.connecting = true;
  req.emit('socket', socket);
  assert.deepEqual(timeouts, [111]); // 아직 연결 중 (TLS 끝나기 전)
  req.emit('timeout');
  req.emit('timeout');
  assert.deepEqual(errors, ['WebSocket 연결 시간 초과']);
  assert.equal(destroyed, 1);
  socket.emit('secureConnect'); // 실패한 뒤 늦게 연결돼도 시간 제한을 다시 걸지 않는다
  assert.deepEqual(timeouts, [111]);
  // 연결이 끝나면 응답 대기 시간 제한으로 바꾼다
  const req2 = new EventEmitter();
  const timeouts2 = [];
  req2.setTimeout = (ms) => timeouts2.push(ms); req2.end = () => {}; req2.destroy = () => {};
  createNoDeflateDispatcher({ request: () => req2, connectTimeoutMs: 111, headersTimeoutMs: 222 })
    .dispatch({ origin: 'https://example.test', path: '/', headers: {}, upgrade: 'websocket' }, { onConnect() {}, onUpgrade() {}, onError() {} });
  const socket2 = new EventEmitter();
  socket2.connecting = true;
  req2.emit('socket', socket2);
  socket2.emit('secureConnect');
  assert.deepEqual(timeouts2, [111, 222]);
});

test('일반 HTTP 요청과 전역 dispatcher 는 그대로다', async (t) => {
  const server = await wsServer({ deflate: true });
  t.after(() => server.stop());
  const key = Symbol.for('undici.globalDispatcher.1'); // 읽기만: 바꾸지 않았는지 확인
  await (await fetch(server.httpUrl)).text();
  const before = globalThis[key];
  const c = connect(server.url, settings('off').init('sid=abc'));
  await withTimeout(c.opened);
  c.ws.close();
  await withTimeout(c.closed);
  const r = await fetch(server.httpUrl, { headers: { cookie: 'h=1' } });
  assert.equal(await r.text(), 'ok');
  assert.equal(globalThis[key], before);
  assert.equal(server.httpSeen.at(-1).cookie, 'h=1');
  assert.equal(server.httpSeen.at(-1)['sec-websocket-extensions'], undefined);
  // 다른 WebSocket(설정 없이 만든 연결)은 기본 압축 요청 그대로
  const other = connect(server.url, { headers: { Cookie: 'x=1' } });
  await withTimeout(other.opened);
  assert.match(server.seen.at(-1)['sec-websocket-extensions'], /permessage-deflate/);
  other.ws.close();
  await withTimeout(other.closed);
});
