import { FPS_ARENA } from './arena.js';
import { createFpsWorld, FIXED_DT } from './core.js';
import { WEAPON_IDS, getWeapon } from './weapons.js';

const SPAWNS = [
  { x: 0, y: 0, z: 13, yaw: 0 },
  { x: 0, y: 0, z: -13, yaw: Math.PI },
];
const MAX_INPUTS = 240;
const INPUT_BUFFER = 12;
const MAX_EVENTS = 256;
const axis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
const releaseGesture = id => Boolean(getWeapon(id)?.projectile?.chargeSeconds || getWeapon(id)?.projectile?.throw?.holdToAim);

export function compactQueuedInputs(queue, equippedId, triggerDown) {
  const result=[];let start=0,weaponId=equippedId,held=triggerDown;
  const append=frames=>{
    if(frames.length>INPUT_BUFFER)compactLegacyInputs(frames,weaponId,held);
    for(const frame of frames){result.push(frame);weaponId=frame.weaponId||weaponId;held=!!frame.fireHeld;}
  };
  for(let i=0;i<queue.length;i++){
    const frame=queue[i],previous=queue[i-1];
    if(frame.pronePressed||previous&&(frame.weaponSlot!==previous.weaponSlot||frame.crouchHeld!==previous.crouchHeld)){
      append(queue.slice(start,i));append([frame]);start=i+1;
    }
  }
  if(!start){compactLegacyInputs(queue,equippedId,triggerDown);return;}
  append(queue.slice(start));queue.splice(0,queue.length,...result);
}

function compactLegacyInputs(queue, equippedId, triggerDown) {
  let weaponId = equippedId, held = triggerDown;
  const resolved = queue.map(input => { weaponId = input.weaponId || weaponId; return { ...input, weaponId }; });
  if (releaseGesture(equippedId) || resolved.some(input => releaseGesture(input.weaponId))) {
    const controls = [];
    let open = triggerDown && releaseGesture(equippedId) ? -1 : null, complete = null;
    weaponId = equippedId;
    for (let index = 0; index < resolved.length; index++) {
      const input = resolved[index];
      const control = input.weaponId !== weaponId || input.fireCancelled || input.reloadPressed && getWeapon(input.weaponId)?.ammoMode !== 'reserve';
      if (control) { controls.push(index); open = null; }
      if (!control && releaseGesture(input.weaponId)) {
        if (input.fireHeld && !held) open = index;
        if (!input.fireHeld && held && open !== null) { complete = { start: open, end: index }; open = null; }
      }
      weaponId = input.weaponId;
      held = input.fireHeld;
    }
    const keep = new Set(controls.slice(-3));
    const gestures = [complete?.start, complete?.end, open].filter(index => index !== null && index !== undefined && index >= 0);
    for (const index of gestures) keep.add(index);
    const gestureStart = complete && complete.start >= 0 ? complete.start : open;
    if (gestureStart > 0) {
      for (let index = gestureStart - 1; index >= 0; index--) if (!resolved[index].fireHeld || resolved[index].fireCancelled) {
        if (triggerDown && releaseGesture(equippedId) && index !== complete?.end) resolved[index].fireCancelled = true;
        keep.add(index);
        break;
      }
    }
    const latestControl = controls.at(-1);
    const fillFrom = gestures.length ? Math.min(...gestures) : latestControl ?? Math.max(0, resolved.length - INPUT_BUFFER);
    for (let index = resolved.length - 1; index >= fillFrom && keep.size < INPUT_BUFFER; index--) keep.add(index);
    const retained = [...keep].sort((a, b) => a - b).map(index => resolved[index]);
    retained[0].jumpPressed ||= resolved.some((input, index) => !keep.has(index) && input.jumpPressed);
    queue.splice(0, queue.length, ...retained);
    return;
  }
  const skipped = queue.splice(0, queue.length - INPUT_BUFFER);
  const survivor = queue[0];
  survivor.jumpPressed ||= skipped.some(input => input.jumpPressed);
  let inheritedId = equippedId;
  const skippedResolved = skipped.map(input => {
    inheritedId = input.weaponId || inheritedId;
    return { input, weaponId: inheritedId };
  });
  const survivorId = survivor.weaponId || inheritedId;
  if (survivor.weaponId === undefined && survivorId !== equippedId) survivor.weaponId = survivorId;
  survivor.fireCancelled ||= skipped.some(input => input.fireCancelled);
  for (const action of ['reloadPressed', 'fireHeld']) {
    if (action === 'fireHeld' && getWeapon(survivorId)?.beamMode === 'continuous') continue;
    survivor[action] ||= skippedResolved.some(({ input, weaponId }) => weaponId === survivorId && input[action]);
  }
}

export async function createFpsDuel({ code = 'TEST', arena = FPS_ARENA, winKills = 3, respawnSeconds = 3, reconnectSeconds = 15 } = {}) {
  const world = await createFpsWorld({ ...arena, targets: [] });
  const spawns = arena.duelSpawns || SPAWNS;
  const players = new Map();
  const rematchVotes = new Set();
  const respawnTicks = Math.max(1, Math.ceil(respawnSeconds / FIXED_DT));
  const reconnectTicks = Math.max(1, Math.ceil(reconnectSeconds / FIXED_DT));
  let epoch = 1;
  let tick = 0;
  let elapsedTicks = 0;
  let eventId = 0;
  let events = [];
  let phase = 'waiting';
  let winnerId = null;

  function emit(event) {
    events.push({ ...event, eventId: ++eventId, epoch, tick });
    if (events.length > MAX_EVENTS) events.splice(0, events.length - MAX_EVENTS);
  }

  const paused = () => phase !== 'finished' && [...players.values()].some(player => !player.connected);

  function snapshot() {
    const worldState = world.snapshot();
    return {
      roomCode: code, mapId: arena.id || 'alley', epoch, tick, projectiles: worldState.projectiles, destruction: worldState.destruction, time: elapsedTicks * FIXED_DT, phase, pausedForReconnect: paused(), winnerId, winKills,
      players: [...players.values()].map(player => ({
        id: player.id, name: player.name, connected: player.connected, hp: player.hp, kills: player.kills, deaths: player.deaths,
        lifeId: player.lifeId, respawnIn: player.respawnTicks * FIXED_DT, ack: player.ack, acceptedSeq: player.acceptedSeq,
        actor: world.player(player.id), checkpoint: world.checkpoint(player.id),
      })),
      events: events.map(event => ({ ...event })), rematchVotes: [...rematchVotes],
    };
  }

  function finish(winner, reason) {
    world.stopBeams();
    world.cancelPreparedAttacks();
    world.clearProjectiles();
    world.clearBurns();
    phase = 'finished';
    winnerId = winner;
    for (const player of players.values()) player.queue = [];
    emit({ type: 'finished', winnerId, reason });
  }

  function join(id, name) {
    if (phase !== 'waiting' || players.has(id) || players.size >= 2 || typeof id !== 'string' || !id) return false;
    const slot = [...players.values()].some(player => player.slot === 0) ? 1 : 0;
    const player = { id, name: String(name || 'Player').slice(0, 24), slot, connected: true, disconnectedAt: null, hp: 100, kills: 0, deaths: 0, lifeId: 1, respawnTicks: 0, ack: -1, acceptedSeq: -1, queue: [] };
    players.set(id, player);
    world.addPlayer(id, spawns[slot]);
    emit({ type: 'joined', actorId: id });
    if (players.size === 2) {
      phase = 'playing';
      emit({ type: 'started' });
    }
    return true;
  }

  function setConnected(id, connected) {
    const player = players.get(id);
    if (!player) return false;
    connected = Boolean(connected);
    if (player.connected === connected) return true;
    player.connected = connected;
    if (!connected) world.clearBurns();
    world.stopBeams();
    world.cancelPreparedAttacks();
    player.disconnectedAt = connected ? null : tick;
    rematchVotes.delete(id);
    for (const participant of players.values()) participant.queue = [];
    emit({ type: connected ? 'reconnected' : 'disconnected', actorId: id });
    return true;
  }

  function submitInput(id, frame) {
    const player = players.get(id);
    if (!player || !player.connected || player.hp <= 0 || phase !== 'playing' || paused() || !frame || frame.epoch !== epoch || frame.lifeId !== player.lifeId) return false;
    if (!Number.isSafeInteger(frame.seq) || frame.seq < 0 || frame.seq <= player.acceptedSeq || player.queue.length >= MAX_INPUTS) return false;
    if ('fireCancelled' in frame && typeof frame.fireCancelled !== 'boolean') return false;
    if ('weaponId' in frame && !WEAPON_IDS.includes(frame.weaponId)) return false;
    const input = {
      seq: frame.seq, moveX: axis(frame.moveX), moveZ: axis(frame.moveZ),
      jumpPressed: frame.jumpPressed === true, crouchHeld: frame.crouchHeld === true, sprintHeld: frame.sprintHeld === true,
      aimHeld: frame.aimHeld === true, fireHeld: frame.fireHeld === true, fireCancelled: frame.fireCancelled === true, reloadPressed: frame.reloadPressed === true,
    };
    if (Number.isFinite(frame.yaw)) input.yaw = frame.yaw % (Math.PI * 2);
    if (Number.isFinite(frame.pitch)) input.pitch = Math.max(-1.5, Math.min(1.5, frame.pitch));
    if (frame.weaponId !== undefined) input.weaponId = frame.weaponId;
    player.acceptedSeq = frame.seq;
    player.queue.push(input);
    return true;
  }

  function voteRematch(id, voteEpoch) {
    const player = players.get(id);
    if (phase !== 'finished' || voteEpoch !== epoch || !player?.connected || players.size !== 2 || [...players.values()].some(participant => !participant.connected)) return false;
    rematchVotes.add(id);
    if (rematchVotes.size !== 2) return true;
    epoch++;
    tick = 0;
    elapsedTicks = 0;
    winnerId = null;
    events = [];
    rematchVotes.clear();
    world.reset();
    for (const participant of players.values()) {
      Object.assign(participant, { hp: 100, kills: 0, deaths: 0, lifeId: participant.lifeId + 1, respawnTicks: 0, ack: -1, acceptedSeq: -1, queue: [], disconnectedAt: null });
    }
    phase = 'playing';
    emit({ type: 'started' });
    return true;
  }

  function leave(id) {
    const player = players.get(id);
    if (!player) return false;
    if (phase === 'waiting') {
      players.delete(id);
      world.removePlayer(id);
      emit({ type: 'left', actorId: id });
    } else {
      setConnected(id, false);
      if (phase === 'playing') finish([...players.values()].find(other => other.id !== id && other.connected)?.id || null, 'left');
    }
    return true;
  }

  function step() {
    tick++;
    if (phase === 'finished') return snapshot();
    if (paused()) {
      const expired = [...players.values()].find(player => !player.connected && tick - player.disconnectedAt >= reconnectTicks);
      if (expired) finish([...players.values()].find(player => player.id !== expired.id && player.connected)?.id || null, 'disconnect-timeout');
      return snapshot();
    }
    if (phase !== 'playing') return snapshot();
    elapsedTicks++;
    const inputs = new Map();
    for (const player of players.values()) {
      if (player.hp <= 0) {
        player.respawnTicks--;
        if (player.respawnTicks <= 0) {
          Object.assign(player, { hp: 100, lifeId: player.lifeId + 1, respawnTicks: 0, queue: [] });
          world.resetPlayer(player.id, spawns[player.slot]);
          emit({ type: 'respawn', actorId: player.id, lifeId: player.lifeId });
        }
      }
      if (player.queue.length > INPUT_BUFFER) {
        compactQueuedInputs(player.queue, world.player(player.id).weaponId, world.checkpoint(player.id).arsenal.triggerDown);
      }
      const input = player.hp > 0 ? player.queue.shift() : null;
      if (input) { inputs.set(player.id, input); player.ack = input.seq; }
    }
    const frame = world.step(inputs);
    const deaths = [];
    for (const event of frame.events) {
      if (event.type !== 'hit' || event.targetType !== 'player') { emit(event); continue; }
      const victim = players.get(event.targetId);
      if (!victim || victim.hp <= 0) continue;
      victim.hp = Math.max(0, victim.hp - event.damage);
      emit({ ...event, hp: victim.hp, killed: victim.hp === 0 });
      if (victim.hp === 0) deaths.push({ victim, attacker: players.get(event.actorId) });
    }
    for (const { victim, attacker } of deaths) {
      victim.deaths++;
      victim.respawnTicks = respawnTicks;
      victim.queue = [];
      if (attacker) attacker.kills++;
      world.setAlive(victim.id, false);
      emit({ type: 'death', actorId: attacker?.id, targetId: victim.id, lifeId: victim.lifeId });
    }
    const winners = [...players.values()].filter(player => player.kills >= winKills);
    if (winners.length) finish(winners.length === 1 ? winners[0].id : null, winners.length === 1 ? 'score' : 'draw');
    return snapshot();
  }

  return { join, setConnected, submitInput, voteRematch, leave, step, snapshot, dispose: world.dispose };
}
