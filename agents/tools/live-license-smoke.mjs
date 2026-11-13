// Invoked by AgentDrivingFlowApiTest against its disposable server/database. Never production.
import assert from 'node:assert/strict';
import { runLicenseExam } from '../license-run.mjs';
import { islandSocketConfig } from '../core/ws-deflate.mjs';
import { START_POSE } from '../license/exam.mjs';

const base = process.env.DRIVING_SMOKE_BASE, cookie = process.env.DRIVING_SMOKE_COOKIE;
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base ?? '') || !cookie) throw new Error('Disposable local server and session required');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const config = islandSocketConfig({ env: { AGENT_WS_DEFLATE: 'off' } });
const sockets = [], observed = [new Set(), new Set()]; let actorId;
async function open(name, session = '') {
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws/island', config.init(session)); sockets.push(socket);
  return await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Socket welcome timeout')), 10000);
    socket.onerror = () => reject(new Error('Socket connection failed'));
    socket.onopen = () => socket.send(JSON.stringify({ t: 'hello', name, look: {}, x: START_POSE.x, z: START_POSE.z, v: 1 }));
    socket.onmessage = ({ data }) => {
      if (typeof data !== 'string') return;
      const message = JSON.parse(data);
      if (message.t === 'welcome') { clearTimeout(timeout); resolve({ socket, id: message.you }); }
    };
  });
}
let timer;
try {
  const actor = await open('Driver', cookie); actorId = actor.id;
  for (let i = 0; i < 2; i++) {
    const { socket } = await open(`Observer${i}`);
    socket.onmessage = ({ data }) => {
      if (typeof data !== 'string') return;
      const message = JSON.parse(data);
      for (const p of message.ps ?? []) {
        const car = p.car ?? p.c;
        if (p.id === actorId && car?.d) observed[i].add(`${car.x},${car.z}`);
      }
    };
  }
  let csrf;
  const api = async (method, path, body, options = {}) => {
    const headers = { Cookie: cookie, 'Content-Type': 'application/json' };
    if (csrf) headers[csrf.headerName] = csrf.token;
    if (options.key) headers['Idempotency-Key'] = options.key;
    const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    return { ok: r.ok, status: r.status, json: r.status === 204 ? {} : await r.json() };
  };
  csrf = (await api('GET', '/api/v1/auth/csrf')).json;
  const wander = { ...START_POSE, yaw: START_POSE.heading, driving: false };
  let rental = false;
  function send(dt) {
    const next = !!wander.examRental && !!wander.driving;
    if (next !== rental) { rental = next; actor.socket.send(JSON.stringify({ t: 'rental', on: rental })); }
    const pose = wander.externalDrive ? wander.externalDrive(dt) : { x: wander.x, z: wander.z, y: 0, yaw: wander.yaw, a: 'idle', car: null };
    actor.socket.send(JSON.stringify({ t: 'move', ...pose, pl: 'world' }));
  }
  timer = setInterval(() => send(.1), 100);
  const life = { wander, travelAndWait: async () => true, walkAndWait: async () => true, syncPlace: async () => { send(0); await sleep(200); } };
  const result = await runLicenseExam({ api, life, now: Date.now, sleep, stopped: () => false, travel: async () => true,
    status: (s) => actor.socket.send(JSON.stringify({ t: 'status', s })) });
  assert.equal(result.count, 1, JSON.stringify(result));
  for (const poses of observed) assert.ok(poses.size > 100, `Observer received ${poses.size} driving poses`);
  const common = [...observed[0]].filter((pose) => observed[1].has(pose)).length;
  assert.ok(common > 100, `Observers shared ${common} poses`);
  assert.equal((await api('GET', '/api/v1/agent/driving/profile')).json.licensed, true);
  console.log(JSON.stringify({ passed: true, observerPoseCounts: observed.map((x) => x.size), commonPoses: common }));
} finally {
  clearInterval(timer);
  for (const socket of sockets) socket.close();
}
