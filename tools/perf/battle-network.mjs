const DEFAULT_CLIENTS_PER_ROOM = 8;

export function parseBattleNetworkMix(value) {
  const text = String(value ?? '').trim();
  if (!text || text === 'true') return [];
  const grouped = new Map();
  for (const raw of text.split(',')) {
    const match = raw.trim().match(/^(\d+)v(\d+)=(\d+)$/);
    if (!match) throw new Error('--battle-network-mix must use 1v1=rooms,1v3=rooms syntax');
    const teamOnePlayers = Number(match[1]);
    const teamTwoPlayers = Number(match[2]);
    const rooms = Number(match[3]);
    const players = teamOnePlayers + teamTwoPlayers;
    if (teamOnePlayers < 1 || teamTwoPlayers < 1 || teamOnePlayers > teamTwoPlayers || players > 8) {
      throw new Error('battle mix teams must be canonical 1v1 through 4v4 with 2 to 8 total players');
    }
    if (!Number.isInteger(rooms) || rooms < 1 || rooms > 16) throw new Error('battle mix room count must be an integer from 1 to 16');
    const label = `${teamOnePlayers}v${teamTwoPlayers}`;
    grouped.set(label, { label, players, teamOnePlayers, teamTwoPlayers, rooms: (grouped.get(label)?.rooms ?? 0) + rooms });
  }
  const shapes = [...grouped.values()];
  if (shapes.reduce((sum, shape) => sum + shape.rooms, 0) > 16) throw new Error('battle mix total room count must not exceed 16');
  return shapes;
}

export function expandBattleNetworkMix(shapes) {
  return shapes.flatMap((shape) => Array.from({ length: shape.rooms }, () => ({
    label: shape.label, players: shape.players, gameMode: 'team', teamOnePlayers: shape.teamOnePlayers,
  })));
}

export function createBattleNetworkStats(rooms, clientsPerRoom = DEFAULT_CLIENTS_PER_ROOM, gameMode = 'solo', teamOnePlayers = 0) {
  return {
    rooms,
    clientsPerRoom,
    gameMode,
    teamOnePlayers: gameMode === 'team' ? teamOnePlayers : 0,
    accounts: rooms * clientsPerRoom,
    created: 0,
    started: 0,
    finished: 0,
    recycled: 0,
    failed: 0,
    failures: {},
    apiFailures: 0,
    connectionsOpened: 0,
    connectionsFailed: 0,
    sendFailures: 0,
    unexpectedCloses: 0,
    closeCodes: {},
    messages: 0,
    stateMessages: 0,
    bytes: 0,
    maxStateGapMs: 0,
    ackedInputs: 0,
    maxAckLag: 0,
    invalidReason: null,
  };
}

export function validateBattleNetworkOptions(rooms, visibility, clientsPerRoom = DEFAULT_CLIENTS_PER_ROOM, gameMode = 'solo', teamOnePlayers = 0) {
  if (!Number.isInteger(rooms) || rooms < 0 || rooms > 16) throw new Error('--battle-network must be an integer from 0 to 16');
  if (!['public', 'private'].includes(visibility)) throw new Error('--battle-visibility must be public or private');
  if (!Number.isInteger(clientsPerRoom) || clientsPerRoom < 2 || clientsPerRoom > 8) throw new Error('--battle-players-per-room must be an integer from 2 to 8');
  if (!['solo', 'team'].includes(gameMode)) throw new Error('--battle-game-mode must be solo or team');
  if (gameMode === 'team' && (!Number.isInteger(teamOnePlayers) || teamOnePlayers < 1 || teamOnePlayers >= clientsPerRoom)) {
    throw new Error('--battle-team-one must leave at least one player on each team');
  }
}

export function battleNetworkInput(seq, now) {
  return {
    t: 'input', seq,
    x: Math.sin(now / 700), z: Math.cos(now / 900),
    yaw: (now / 500) % (Math.PI * 2), pitch: Math.sin(now / 2300) * 0.15,
    fire: seq % 3 !== 0, sprint: seq % 80 < 40,
    crouch: false, prone: false, aim: seq % 20 < 12, autoAmmo: true,
  };
}

function recordFailure(stats, key) {
  stats.failed++;
  stats.failures[key] = (stats.failures[key] ?? 0) + 1;
}

/**
 * Runs one real-network battle room. All eight users must already have unique
 * authenticated cookies. Any partial join, connect, or send failure invalidates
 * the whole load run and asks the caller to stop every room safely.
 */
export async function runBattleNetworkRoom({
  index, users, api, wsBase, running, invalidate, stats,
  gameMode = 'solo', teamOnePlayers = 0,
  socketFactory = (url, options) => new WebSocket(url, options),
  now = () => Date.now(), setEvery = setInterval, clearEvery = clearInterval,
  setAfter = setTimeout, clearAfter = clearTimeout,
}) {
  if (users.length < 2 || users.length > 8 || new Set(users.map((u) => u.cookie)).size !== users.length) {
    throw new Error('battle network room requires 2 to 8 unique authenticated users');
  }
  if (gameMode === 'team' && (teamOnePlayers < 1 || teamOnePlayers >= users.length)) {
    throw new Error('team battle network room must leave at least one player on each team');
  }

  const stop = (reason) => {
    if (!stats.invalidReason) stats.invalidReason = reason;
    invalidate(reason);
  };
  const made = await api('POST', '/api/v1/survival/battle/rooms', users[0].cookie, {
    mode: 'create', name: `perf-network-${index + 1}`, visibility: users[0].visibility, gameMode, look: {},
  });
  const roomId = made.json?.id;
  if (!roomId) {
    stats.apiFailures++;
    recordFailure(stats, `create:${made.status}:${made.json?.code ?? ''}`.slice(0, 100));
    stop(`room ${index + 1} create failed`);
    return;
  }
  stats.created++;
  if (users[0].visibility === 'private' && !made.json?.joinCode) {
    stats.apiFailures++;
    recordFailure(stats, 'create:missing-join-code');
    stop(`room ${index + 1} private join code missing`);
    await api('POST', `/api/v1/survival/battle/rooms/${roomId}/leave`, users[0].cookie, {});
    return;
  }

  const members = [{ ...users[0], playerId: made.json?.you }];
  for (let i = 1; i < users.length; i++) {
    const privateRoom = users[0].visibility === 'private';
    const joinPath = privateRoom ? '/api/v1/survival/battle/join' : `/api/v1/survival/battle/rooms/${roomId}/join`;
    const joinBody = privateRoom ? { code: made.json.joinCode, look: {} } : { look: {} };
    const joined = await api('POST', joinPath, users[i].cookie, joinBody);
    if (joined.status !== 200 || !joined.json?.id) {
      stats.apiFailures++;
      recordFailure(stats, `join:${joined.status}:${joined.json?.code ?? ''}`.slice(0, 100));
      stop(`room ${index + 1} participant ${i + 1} join failed`);
      await api('POST', `/api/v1/survival/battle/rooms/${roomId}/leave`, users[0].cookie, {});
      return;
    }
    members.push({ ...users[i], playerId: joined.json?.you });
  }

  const sockets = [];
  const clients = members.map((member) => ({ member, socket: null, timer: null, seq: 0, ack: -1, lastStateAt: 0, open: false }));
  let started = false;
  let finished = false;
  let recycling = false;
  let closing = false;
  let startTimer = null;
  let watchTimer = null;
  let forceCloseTimer = null;
  let settled = false;
  let resolveDone;
  const done = new Promise((resolve) => { resolveDone = resolve; });

  const closeAll = () => {
    closing = true;
    if (startTimer) clearEvery(startTimer);
    if (watchTimer) clearEvery(watchTimer);
    for (const client of clients) {
      if (client.timer) clearEvery(client.timer);
      try { client.socket?.close(1000, 'load room complete'); } catch { /* already closed */ }
    }
    if (!settled && sockets.length === 0) { settled = true; resolveDone(); }
    else if (!settled && !forceCloseTimer) {
      forceCloseTimer = setAfter(() => {
        forceCloseTimer = null;
        if (!settled) { settled = true; resolveDone(); }
      }, 1000);
    }
  };
  const abort = (reason) => { stop(reason); closeAll(); };
  const recycle = () => {
    if (recycling || closing) return;
    recycling = true;
    stats.recycled++;
    closeAll();
  };
  const send = (client, value) => {
    try { client.socket.send(JSON.stringify(value)); return true; }
    catch {
      stats.sendFailures++;
      recordFailure(stats, 'send');
      abort(`room ${index + 1} send failed`);
      return false;
    }
  };
  const maybeResolve = () => {
    if (!settled && closing && sockets.every((socket) => socket.__closed)) {
      if (forceCloseTimer) clearAfter(forceCloseTimer);
      forceCloseTimer = null;
      settled = true;
      resolveDone();
    }
  };
  const connectBy = now() + 15_000;
  const socketUrl = made.json?.ws
    ? new URL(made.json.ws, `${wsBase}/`).toString()
    : `${wsBase}/ws/battle/${roomId}`;
  watchTimer = setEvery(() => {
    if (!running()) return closeAll();
    if (!closing && now() >= connectBy && !clients.every((client) => client.open)) {
      stats.connectionsFailed += clients.filter((client) => !client.open).length;
      recordFailure(stats, 'connect:timeout');
      abort(`room ${index + 1} connection timeout`);
    }
  }, 250);

  for (let i = 0; i < clients.length; i++) {
    const client = clients[i];
    let socket;
    try { socket = socketFactory(socketUrl, { headers: { Cookie: client.member.cookie } }); }
    catch {
      stats.connectionsFailed++;
      recordFailure(stats, 'connect:constructor');
      abort(`room ${index + 1} participant ${i + 1} connect failed`);
      break;
    }
    client.socket = socket;
    sockets.push(socket);
    socket.__closed = false;
    socket.onopen = () => {
      if (closing) { socket.close(); return; }
      client.open = true;
      stats.connectionsOpened++;
      if (gameMode === 'team' && !send(client, { t: 'team', team: i < teamOnePlayers ? 1 : 2 })) return;
      if (!send(client, { t: 'ready', ready: true })) return;
      client.timer = setEvery(() => {
        if (!running()) { closeAll(); return; }
        const seq = ++client.seq;
        if (!send(client, battleNetworkInput(seq, now()))) return;
        if (seq % 120 === 0) send(client, { t: 'action', kind: 'reload', target: -1 });
      }, 50);
      if (clients.every((value) => value.open) && !startTimer) {
        startTimer = setEvery(() => {
          if (!running()) return closeAll();
          if (!started) send(clients[0], { t: 'start' });
        }, 1000);
      }
    };
    socket.onmessage = (event) => {
      const text = typeof event.data === 'string' ? event.data : '';
      stats.messages++;
      stats.bytes += typeof event.data === 'string' ? Buffer.byteLength(event.data) : event.data?.byteLength ?? 0;
      let message; try { message = JSON.parse(text); } catch { return; }
      if (message.t === 'denied') {
        if (started && !finished) { recycle(); return; }
        recordFailure(stats, `denied:${message.message ?? ''}`.slice(0, 100));
        abort(`room ${index + 1} server denied command`);
        return;
      }
      if (message.t !== 'state' && message.t !== 'welcome' && message.t !== 'roster') return;
      const room = message.room;
      if (!room) return;
      if (message.t === 'state') {
        stats.stateMessages++;
        const at = now();
        if (client.lastStateAt) stats.maxStateGapMs = Math.max(stats.maxStateGapMs, at - client.lastStateAt);
        client.lastStateAt = at;
        const ownId = room.you ?? client.member.playerId;
        const own = room.players?.find((player) => player.id === ownId);
        if (room.phase === 'playing' && own?.alive === false) { recycle(); return; }
        if (Number.isInteger(own?.ack) && own.ack > client.ack) {
          stats.ackedInputs += own.ack - client.ack;
          client.ack = own.ack;
          stats.maxAckLag = Math.max(stats.maxAckLag, client.seq - own.ack);
        }
      }
      if (!started && ['countdown', 'playing'].includes(room.phase)) { started = true; stats.started++; }
      if (!finished && room.phase === 'finished') { finished = true; stats.finished++; closeAll(); }
    };
    socket.onerror = () => { /* onclose owns failure accounting */ };
    socket.onclose = (event = {}) => {
      socket.__closed = true;
      if (client.timer) clearEvery(client.timer);
      const code = Number(event.code ?? 0);
      stats.closeCodes[code] = (stats.closeCodes[code] ?? 0) + 1;
      if (!closing && running()) {
        stats.unexpectedCloses++;
        recordFailure(stats, `close:${code}`);
        abort(`room ${index + 1} connection closed unexpectedly`);
      }
      maybeResolve();
    };
  }

  if (sockets.length && !closing) await done;
  else maybeResolve();
  await Promise.allSettled(members.map((member) => api('POST', `/api/v1/survival/battle/rooms/${roomId}/leave`, member.cookie, {})));
}

export const BATTLE_NETWORK_DEFAULT_CLIENTS_PER_ROOM = DEFAULT_CLIENTS_PER_ROOM;
