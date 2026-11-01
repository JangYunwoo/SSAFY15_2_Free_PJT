#!/usr/bin/env node
// ============================================================
//  섬 WebSocket 지연 · 손실 · 순서 역전 · 중복 주입 중계 (14번 T7)
//
//  봇(sync-probe) 또는 브라우저 ↔ [이 중계] ↔ 서버 /ws/island. 프레임마다 방향별로 규칙(netem.mjs)을 적용한다.
//  서버 · 브라우저 코드는 안 바꾼다. 의존성 없음 (서버 쪽 WebSocket 은 RFC 6455 최소 구현, 서버로는 Node 내장 WebSocket).
//
//  node tools/perf/netem-proxy.mjs --target ws://localhost:18080 [--port 18081] [--seed 1]
//       [--delay 80 --jitter 40 --loss 0.02 --reorder 0.05 --dup 0.02 --burst-drop 3000@20s]
//       [--up-delay 30 ... (브라우저 → 서버만) --down-loss 0.05 ... (서버 → 브라우저만)] [--keep-first 1] [--verbose]
//
//  - 접속마다 번호(0, 1, 2 …)를 매기고 난수 줄을 seedFor(seed, 번호, 방향) 으로 → 같은 씨앗 · 같은 접속 순서면 같은 결정
//  - burst-drop 은 접속마다 그 접속 시작부터 잰 시각 (3000@20s = 접속 20초째부터 3초 동안 그 방향 프레임 전부 버림)
//  - --keep-first N: 방향마다 앞 N 프레임은 버리지 않음 (hello · welcome). 기본 1
//  - ping/pong · close 는 규칙 없이 바로 (TCP 연결 자체는 끊지 않는다 — 앱 프레임만 잃는 흉내)
//  - GET /stats → 접속별 · 방향별 버림 · 역전 · 중복 수 JSON
//  - 브라우저로 쓸 때: 쿠키는 포트를 안 가리므로 localhost 로그인 쿠키가 그대로 실린다. Cookie 헤더만 서버로 넘긴다.
// ============================================================
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createFaultSchedule, createLane, parseDirection, seedFor } from './netem.mjs';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OP = { CONT: 0, TEXT: 1, BIN: 2, CLOSE: 8, PING: 9, PONG: 10 };

/** 서버 → 클라이언트 프레임 (마스크 없음) */
export function encodeFrame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload ?? '');
  const n = body.length;
  const head = n < 126 ? Buffer.alloc(2) : n < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
  head[0] = 0x80 | opcode;
  if (n < 126) head[1] = n;
  else if (n < 65536) { head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, body]);
}

/** 클라이언트 → 서버 프레임 읽기 (마스크 풀기 · 조각 합치기). onMessage(opcode, Buffer) */
export function frameReader(onMessage) {
  let buf = Buffer.alloc(0);
  let frag = null; // { opcode, parts }
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0, opcode = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const need = off + (masked ? 4 : 0) + len;
      if (buf.length < need) return;
      let payload = buf.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const key = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= key[i & 3];
      }
      buf = buf.subarray(need);
      if (opcode >= 8) { onMessage(opcode, Buffer.from(payload)); continue; } // 제어 프레임은 조각 사이에도 옴
      if (opcode !== OP.CONT) frag = { opcode, parts: [] };
      if (!frag) continue;
      frag.parts.push(Buffer.from(payload));
      if (fin) { const f = frag; frag = null; onMessage(f.opcode, Buffer.concat(f.parts)); }
    }
  };
}

export function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

/**
 * 중계 시작. → { port, close(), stats() }
 * opts: { target: 'ws://host:port', port: 0(빈 포트), seed, up, down (netem 규칙), keepFirst, log }
 */
export function startNetemProxy({ target, port = 0, host = '127.0.0.1', seed = 1, up, down, keepFirst = 1, log = () => {} }) {
  const conns = [];
  const sockets = new Set();
  let next = 0;
  const server = createServer((req, res) => {
    if (req.url === '/stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(statsOf()));
      return;
    }
    res.writeHead(426); res.end('websocket only');
  });

  function statsOf() {
    return { seed, up, down, connections: conns.map((c) => ({ id: c.id, path: c.path, up: c.up.stats, down: c.down.stats })) };
  }

  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return; }
    const id = next++;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    const t0 = performance.now();
    const c = {
      id, path: req.url,
      up: createFaultSchedule(up, seedFor(seed, id, 'up'), { keepFirst }), upLane: createLane(up),
      down: createFaultSchedule(down, seedFor(seed, id, 'down'), { keepFirst }), downLane: createLane(down),
    };
    conns.push(c);
    socket.setNoDelay(true);
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`, '', ''].join('\r\n'));

    let closed = false;
    const timers = new Set();
    const later = (ms, fn) => { const t = setTimeout(() => { timers.delete(t); if (!closed) fn(); }, Math.max(0, ms)); timers.add(t); };
    const headers = {};
    if (req.headers.cookie) headers.Cookie = req.headers.cookie;
    const upstream = new WebSocket(target.replace(/\/$/, '') + req.url, { headers });
    upstream.binaryType = 'arraybuffer';
    const waiting = []; // 서버 소켓이 열리기 전에 내보낼 차례가 된 프레임

    const shut = (code = 1000) => {
      if (closed) return;
      closed = true;
      for (const t of timers) clearTimeout(t);
      try { socket.write(encodeFrame(OP.CLOSE, Buffer.from([code >> 8, code & 255]))); } catch { }
      socket.end();
      try { upstream.close(); } catch { }
      log(`#${id} 닫힘 up=${JSON.stringify(c.up.stats)} down=${JSON.stringify(c.down.stats)}`);
    };

    const toServer = (data) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data);
      else if (upstream.readyState === WebSocket.CONNECTING) waiting.push(data);
    };
    upstream.onopen = () => { for (const d of waiting.splice(0)) upstream.send(d); };
    upstream.onmessage = (e) => {
      const now = performance.now();
      const isText = typeof e.data === 'string';
      const payload = isText ? Buffer.from(e.data) : Buffer.from(e.data);
      const d = c.down.next(now - t0);
      for (const at of c.downLane.plan(d, now)) later(at - now, () => socket.write(encodeFrame(isText ? OP.TEXT : OP.BIN, payload)));
    };
    upstream.onclose = (e) => shut(e.code && e.code !== 1005 && e.code !== 1006 ? e.code : 1000);
    upstream.onerror = () => { };

    socket.on('data', frameReader((opcode, payload) => {
      if (opcode === OP.PING) { socket.write(encodeFrame(OP.PONG, payload)); return; }
      if (opcode === OP.PONG) return;
      if (opcode === OP.CLOSE) { shut(payload.length >= 2 ? payload.readUInt16BE(0) : 1000); return; }
      const now = performance.now();
      const d = c.up.next(now - t0);
      const data = opcode === OP.TEXT ? payload.toString('utf8') : payload;
      for (const at of c.upLane.plan(d, now)) later(at - now, () => toServer(data));
    }));
    socket.on('close', () => shut());
    socket.on('error', () => shut());
  });

  return new Promise((resolveStart, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      resolveStart({
        port: server.address().port,
        stats: statsOf,
        close: () => new Promise((r) => {
          server.close(() => r());
          server.closeAllConnections?.();
          for (const s of sockets) s.destroy();
        }),
      });
    });
  });
}

function parseArgs(argv) {
  return Object.fromEntries(argv.reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
    return acc;
  }, []));
}

const direct = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (direct) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.target || args.target === 'true') {
    console.error('사용법: node tools/perf/netem-proxy.mjs --target ws://localhost:18080 [--port 18081] [--seed 1] [--delay 80 --jitter 40 --loss 0.02 --reorder 0.05 --dup 0.02 --burst-drop 3000@20s]');
    process.exit(2);
  }
  const up = parseDirection(args, 'up'), down = parseDirection(args, 'down');
  const p = await startNetemProxy({
    target: args.target.replace(/^http/, 'ws'), port: Number(args.port ?? 18081), seed: Number(args.seed ?? 1),
    up, down, keepFirst: Number(args['keep-first'] ?? 1), log: args.verbose ? (s) => console.log(s) : () => {},
  });
  console.log(`netem-proxy :${p.port} → ${args.target} seed=${args.seed ?? 1} up=${JSON.stringify(up)} down=${JSON.stringify(down)}`);
  const bye = async () => { console.log(JSON.stringify(p.stats())); await p.close(); process.exit(0); };
  process.on('SIGINT', bye);
  process.on('SIGTERM', bye);
}
