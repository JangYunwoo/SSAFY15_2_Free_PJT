import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { WEAPON_IDS } from '../src/game/fps/weapons.js';
import { getFpsMap } from '../src/game/fps/maps.js';
import { startBattleBridge, readBody } from './fps-battle-transport.mjs';
import { createFpsBattle } from '../src/game/fps/battle-match.js';

const defaults = ['http://127.0.0.1:5277', 'http://localhost:5277', 'http://127.0.0.1:5278', 'http://localhost:5278', 'http://127.0.0.1:5173', 'http://localhost:5173'];
const secret = () => randomBytes(24).toString('base64url');
const code = () => randomBytes(6).toString('hex').slice(0, 6).toUpperCase();
const validFrame = f => f && Number.isSafeInteger(f.epoch) && f.epoch >= 0 && Number.isSafeInteger(f.lifeId) && f.lifeId > 0 && Number.isSafeInteger(f.seq) && f.seq >= 0 &&
  (!('weaponId' in f) || WEAPON_IDS.includes(f.weaponId)) &&
  (f.weaponSlot===undefined||Number.isInteger(f.weaponSlot)&&f.weaponSlot>=0&&f.weaponSlot<=3) && (f.pronePressed===undefined||typeof f.pronePressed==='boolean') &&
  ['moveX', 'moveZ'].every(k => Number.isFinite(f[k]) && Math.abs(f[k]) <= 1) &&
  Number.isFinite(f.yaw) && Math.abs(f.yaw) <= 10000 && Number.isFinite(f.pitch) && Math.abs(f.pitch) <= 1.5 &&
  (!('fireCancelled' in f) || typeof f.fireCancelled === 'boolean') &&
  ['jumpPressed', 'crouchHeld', 'sprintHeld', 'aimHeld', 'fireHeld', 'reloadPressed'].every(k => typeof f[k] === 'boolean');

export async function startFpsServer({ port = 0, host = '127.0.0.1', allowedOrigins = defaults, maxRooms = 100, idleMs = 120000,
  internalHost = process.env.FPS_INTERNAL_HOST || '127.0.0.1', internalPort = null, bridgeSecret = process.env.FPS_BRIDGE_SECRET || '', prewarm = false } = {}) {
  const rooms = new Map();
  let last = performance.now(), accumulator = 0, ticks = 0, creating = 0;
  function remove(room) {
    rooms.delete(room.code);
    for (const player of room.players.values()) { const stream = player.stream; player.stream = null; stream?.end(); }
    room.duel.dispose();
  }
  function send(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
  function push(room) {
    let shared;
    const viewers=room.battle?[...room.players].filter(([,p])=>p.stream&&p.stream.writableLength<=262144).map(([id])=>id):[];
    const personal=viewers.length?room.duel.snapshots(viewers):null;
    for (const [id,player] of room.players) {
      const stream = player.stream;
      if (!stream) continue;
      if (stream.writableLength > 262144) stream.destroy();
      else if(room.battle)stream.write(`data: ${JSON.stringify(personal.get(id))}\n\n`);
      else stream.write(shared ??= `data: ${JSON.stringify(room.duel.snapshot())}\n\n`);
    }
  }
  const bridge=await startBattleBridge({rooms,remove,maxRooms,internalHost,internalPort,bridgeSecret});
  const timer = setInterval(() => {
    const now = performance.now();
    accumulator += Math.min((now - last) / 1000, 0.25); last = now;
    let count = 0;
    while (accumulator >= 1 / 120 && count++ < 30) {
      for (const room of rooms.values()) room.duel.step();
      accumulator -= 1 / 120;
      if (++ticks % 6 === 0) for (const room of rooms.values()) push(room);
    }
    for (const room of rooms.values()) {
      const expired=room.battle?Date.now()-room.contact>60000:Date.now()-room.active>idleMs && [...room.players.values()].every(p=>!p.stream);
      if(expired)remove(room);
    }
  }, 8);
  timer.unref();
  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) return send(res, 403, { error: 'Origin not allowed' });
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    let pathname;
    try { pathname = new URL(req.url, 'http://localhost').pathname; }
    catch { return send(res, 400, { error: 'Invalid URL' }); }
    if (pathname === '/fps-api/health' && req.method === 'GET') return send(res, 200, { ok: true });
    const exchange = pathname === '/fps-api/battle/session' && req.method === 'POST';
    const match = pathname.match(/^\/fps-api\/rooms(?:\/([A-Z0-9]{6}|[A-F0-9]{32})(?:\/(join|resume|events|inputs|rematch|loaded|action|leave))?)?$/);
    if (!match && !exchange) return send(res, 404, { error: 'Not found' });
    let body = {};
    if (req.method === 'POST') {
      try { body=await readBody(req); }
      catch (error) { return send(res, error.status || 400, { error: 'Invalid request body' }); }
    }
    if(exchange)return bridge.exchange(body,res);
    const [, roomCode, action] = match;
    try {
      if (req.method === 'POST' && (!roomCode || action === 'join')) {
        if(roomCode?.length===32)return send(res,403,{error:'Battle admission required'});
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name || name.length > 24) return send(res, 400, { error: 'Invalid name' });
        let room = rooms.get(roomCode);
        if (!roomCode) {
          const arena = getFpsMap(body.mapId);
          if (!arena) return send(res, 400, { error: 'Invalid map' });
          if (rooms.size + creating >= maxRooms) return send(res, 503, { error: 'Room limit reached' });
          let roomKey; do { roomKey = code(); } while (rooms.has(roomKey));
          creating++;
          try { room = { code: roomKey, duel: await createFpsDuel({ code: roomKey, arena }), players: new Map(), active: Date.now() }; }
          finally { creating--; }
          rooms.set(roomKey, room);
        } else if (!room) return send(res, 404, { error: 'Room not found' });
        if (room.players.size >= 2) return send(res, 409, { error: 'Room full' });
        const playerId = secret(), resumeToken = secret();
        if (!room.duel.join(playerId, name)) return send(res, 409, { error: 'Room unavailable' });
        room.players.set(playerId, { token: resumeToken, stream: null }); room.active = Date.now();
        return send(res, 200, { roomCode: room.code, playerId, resumeToken, snapshot: room.duel.snapshot() });
      }
      const room = rooms.get(roomCode);
      if (!room) return send(res, 404, { error: 'Room not found' });
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      const entry = [...room.players.entries()].find(([, p]) => { const a = Buffer.from(token), b = Buffer.from(p.token); return a.length === b.length && timingSafeEqual(a, b); });
      if (!entry) return send(res, 401, { error: 'Unauthorized' });
      const [playerId, player] = entry; room.active = Date.now();
      if (req.method === 'GET' && action === 'events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
        const old = player.stream; player.stream = res; old?.end(); room.duel.setConnected(playerId, true);
        res.write(`data: ${JSON.stringify(room.duel.snapshot(playerId))}\n\n`);
        res.on('close', () => { if (player.stream === res) { player.stream = null; room.active = Date.now(); room.duel.setConnected(playerId, false); } });
        return;
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
      if (action === 'resume') {
        return send(res, 200, { roomCode: room.code, playerId, resumeToken: player.token, snapshot: room.duel.snapshot(playerId) });
      } else if (action === 'inputs') {
        if (!Array.isArray(body.frames) || body.frames.length > 64 || !body.frames.every(validFrame)) return send(res, 400, { error: 'Invalid inputs' });
        for (const frame of body.frames) room.duel.submitInput(playerId, frame);
      } else if (action === 'rematch') {
        if(room.battle)return send(res,409,{error:'Start the next match in the lobby'});
        if (!Number.isSafeInteger(body.epoch) || body.epoch < 0) return send(res, 400, { error: 'Invalid epoch' });
        room.duel.voteRematch(playerId, body.epoch);
      } else if (action === 'loaded' && room.battle) {
        if(!room.duel.ready(playerId,body.loadingId))return send(res,409,{error:'Loading attempt unavailable'});
      } else if (action === 'action' && room.battle) {
        if(!room.duel.action(playerId,body))return send(res,409,{error:'Action unavailable'});
      } else if (action === 'leave') {
        room.duel.leave(playerId); const stream = player.stream; player.stream = null; stream?.end(); room.players.delete(playerId);
        if (!room.battle && !room.players.size) remove(room);
      } else return send(res, 404, { error: 'Not found' });
      return send(res, 200, { ok: true });
    } catch { return send(res, 400, { error: 'Request rejected' }); }
  });
  try {await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });}
  catch(error){clearInterval(timer);await bridge.close();throw error;}
  const address = server.address();
  if (prewarm) prewarmBattle();
  return { server, address, internalAddress:bridge.address, url: `http://${host.includes(':') ? `[${host}]` : host}:${address.port}/fps-api`, close: async () => { clearInterval(timer); await bridge.close(); for (const room of [...rooms.values()]) remove(room); await new Promise(resolve => server.close(resolve)); } };
}

/** 배포 직후 첫 경기 만들기가 느리지 않게 정원 맵 물리 · 경기를 한 번 만들어 버린다 (실패해도 서버는 그대로) */
export async function prewarmBattle(mapId = 'garden') {
  const started = Date.now();
  try {
    const roster = [{ id: '00000000-0000-4000-8000-000000000001', name: 'warm', team: 0, bot: false }, { id: '00000000-0000-4000-8000-000000000002', name: 'warm-bot', team: 0, bot: true }];
    const duel = await createFpsBattle({ code: 'PREWARM', arena: getFpsMap(mapId), roster, gameMode: 'solo', zones: [{ start: 0, end: 60, from: 100, to: 50, damage: 1 }], loadingId: '00000000-0000-4000-8000-000000000003' });
    duel.dispose();
    console.log(`[fps] prewarmed ${mapId} in ${Date.now() - started}ms`);
    return true;
  } catch (error) { console.warn(`[fps] prewarm ${mapId} failed: ${error?.message || error}`); return false; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const instance = await startFpsServer({ port: Number(process.env.FPS_PORT || 5280), host: process.env.FPS_HOST || '127.0.0.1',
    allowedOrigins:[...defaults,...(process.env.FPS_ALLOWED_ORIGINS || '').split(',').filter(Boolean)],internalPort:Number(process.env.FPS_INTERNAL_PORT || 5281), prewarm: true });
  console.log(`FPS server listening at ${instance.url}`);
}
