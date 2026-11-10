import { createFpsWorld } from './core.js';
import { getFpsMap } from './maps.js';
import { getWeapon } from './weapons.js';

const axis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
const BEAM_SNAPSHOT_MAX_AGE_MS = 150;

export class FpsDuelClient {
  constructor({ baseUrl = '/fps-api', onState = () => {}, onStatus = () => {}, onError = () => {}, onMap = () => {}, now = () => performance.now() } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, ''); this.onState = onState; this.onStatus = onStatus; this.onError = onError;
    this.session = null; this.world = null; this.state = null; this.history = []; this.pending = [];
    this.seq = 0; this.generation = 0; this.controller = null; this.timer = null; this.sending = false; this.identity = ''; this.connected = false;
    this.now = now; this.acceptedBeamFrame = null; this.leaving = null; this.onMap = onMap;
  }
  async request(path, body, { session = this.session, signal } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (session) headers.Authorization = `Bearer ${session.resumeToken}`;
    const response = await fetch(`${this.baseUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
    if (!response.ok) throw new Error(`FPS request failed (${response.status})`);
    return response.json();
  }
  async create(name, mapId = 'alley') {
    const generation = this.generation;
    const result = await this.request('/rooms', { name, mapId }, { session: null });
    return generation === this.generation ? this.start(result) : result;
  }
  async join(code, name) {
    const generation = this.generation;
    const result = await this.request(`/rooms/${encodeURIComponent(code.toUpperCase())}/join`, { name }, { session: null });
    return generation === this.generation ? this.start(result) : result;
  }
  async resume(session) {
    const generation = this.generation;
    const result = await this.request(`/rooms/${encodeURIComponent(session.roomCode)}/resume`, {}, { session });
    return generation === this.generation ? this.start(result) : result;
  }
  async start(result) {
    this.close();
    const generation = this.generation;
    const arena = getFpsMap(result.snapshot?.mapId || result.mapId || 'alley');
    if (!arena) throw new Error('Unknown FPS map');
    this.session = { roomCode: result.roomCode, playerId: result.playerId, resumeToken: result.resumeToken, mapId: arena.id };
    const world = await createFpsWorld({ ...arena, targets: [] });
    if (generation !== this.generation) { world.dispose(); return result; }
    const current = () => generation === this.generation;
    this.world = world;
    this.world.addPlayer(this.session.playerId, arena.spawn);
    this.seq = 0; this.history = []; this.pending = []; this.identity = '';
    if (result.snapshot) this.accept(result.snapshot);
    this.timer = setInterval(() => this.flush(), 33);
    this.connect(generation);
    // Admit the stream before GPU/model preparation so loading cannot delay the handshake.
    try { await this.onMap(arena, current); } catch (error) { if (current()) this.close(); throw error; }
    if (!current()) return result;
    return result;
  }
  accept(state) {
    if (!this.session) return false;
    const previous = this.acceptedBeamFrame;
    if (previous && (state.epoch < previous.epoch || state.epoch === previous.epoch && Number.isFinite(state.tick) && state.tick <= previous.serverTick)) return false;
    if (Number.isFinite(state.tick)) this.acceptedBeamFrame = { epoch: state.epoch, serverTick: state.tick, receivedAtMs: this.now() };
    for (const wall of state.walls || []) this.world.addCoverWall(wall);
    this.world?.syncDestruction?.(state.destruction);
    const player = state.players.find(p => p.id === this.session.playerId);
    if (player) {
      const identity = `${state.epoch}:${player.lifeId}`;
      if (this.identity !== identity) { this.history = []; this.pending = []; this.identity = identity; }
      if (state.pausedForReconnect || !player.connected || state.phase !== 'playing') { this.history = []; this.pending = []; }
      this.history = this.history.filter(frame => frame.seq > (player.ack ?? 0) && frame.epoch === state.epoch);
      this.seq = Math.max(this.seq, player.ack ?? 0, player.acceptedSeq ?? 0);
      if (player.checkpoint) {
        this.world.restore(player.id, player.checkpoint);
        if (player.hp > 0 && state.phase === 'playing' && !state.pausedForReconnect) {
          for (const frame of this.history) this.world.step({ [player.id]: frame }, { weapons: false, snapshot: false });
        }
      }
    }
    this.state = state; this.onState(state);
    return true;
  }
  async connect(generation) {
    let delay = 250;
    const session = this.session;
    const current = () => generation === this.generation && this.session === session;
    while (current()) {
      const controller = new AbortController(); this.controller = controller;
      try {
        this.onStatus('connecting');
        if (!current()) break;
        const response = await fetch(`${this.baseUrl}/rooms/${session.roomCode}/events`, { headers: { Authorization: `Bearer ${session.resumeToken}` }, signal: controller.signal });
        if (!current()) break;
        if (!response.ok || !response.body) throw new Error(`FPS stream failed (${response.status})`);
        delay = 250;
        const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
        while (generation === this.generation) {
          const { value, done } = await reader.read(); if (!current() || done) break;
          buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
          if (buffer.length > 1048576) throw new Error('FPS stream overflow');
          let end;
          while ((end = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, end); buffer = buffer.slice(end + 2);
            const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
            if (!current()) break;
            if (data) { this.accept(JSON.parse(data)); if (current() && !this.connected) { this.connected = true; this.onStatus('connected'); } }
          }
        }
      } catch (error) { if (current() && error.name !== 'AbortError' && !(this.state?.mode==='battle'&&this.state.phase==='finished')) this.onError(error); }
      if (!current()) break;
      if(this.state?.mode==='battle'&&this.state.phase==='finished')break;
      this.connected = false; this.history = []; this.pending = [];
      this.world?.stopBeams();
      this.world?.cancelPreparedAttacks();
      this.onStatus('reconnecting');
      await new Promise(resolve => setTimeout(resolve, delay)); delay = Math.min(delay * 2, 4000);
    }
  }
  advance(input) {
    if (!this.state || !this.world || !this.session) return null;
    const player = this.state.players.find(p => p.id === this.session.playerId);
    if (!this.connected || !player || player.hp <= 0 || this.state.phase !== 'playing' || this.state.pausedForReconnect) return this.localActor();
    const selected = input.weaponId !== undefined && getWeapon(input.weaponId);
    const current = getWeapon(player.actor?.weaponId ?? player.actor?.rifle?.weaponId ?? this.localActor()?.weaponId);
    const frame = { epoch: this.state.epoch, lifeId: player.lifeId, seq: ++this.seq, moveX: axis(input.moveX), moveZ: axis(input.moveZ), yaw: input.yaw || 0, pitch: input.pitch || 0,
      weaponId: selected?.id || current?.id || 'rifle',
      ...(Number.isInteger(input.weaponSlot)?{weaponSlot:input.weaponSlot}:{}), pronePressed:!!input.pronePressed, kitHeld: !!input.kitHeld, jumpPressed: !!input.jumpPressed, crouchHeld: !!input.crouchHeld, sprintHeld: !!input.sprintHeld, aimHeld: !!input.aimHeld, fireHeld: !!input.fireHeld, fireCancelled: !!input.fireCancelled, reloadPressed: !!input.reloadPressed };
    this.history.push(frame); this.pending.push(frame);
    if (this.history.length > 240) this.history.shift();
    if (this.pending.length > 240) this.pending.shift();
    this.world.step({ [player.id]: frame }, { weapons: false, snapshot: false });
    return this.localActor();
  }
  localActor() { return this.world && this.session ? this.world.player(this.session.playerId) : null; }
  previewBeam(input, queryPlayers = []) {
    if (!this.beamsAvailable()) return null;
    const player = this.state.players.find(p => p.id === this.session.playerId);
    if (!player?.connected || player.hp <= 0) return null;
    const activeId = this.localActor()?.weaponId;
    if (this.history.some(frame => frame.reloadPressed || frame.weaponId && frame.weaponId !== activeId)) return null;
    this.world.setQueryPlayers(queryPlayers);
    return this.world.previewBeam(player.id, input);
  }
  previewTrajectory(input) {
    if (!this.beamsAvailable()) return null;
    const player = this.state.players.find(p => p.id === this.session.playerId);
    if (!player?.connected || player.hp <= 0) return null;
    const activeId = this.localActor()?.weaponId;
    if (this.history.some(frame => frame.fireCancelled || frame.reloadPressed || frame.weaponId && frame.weaponId !== activeId)) return null;
    return this.world.previewTrajectory(player.id, input);
  }
  beamsAvailable() {
    return Boolean(this.connected && this.world && this.session && this.state?.phase === 'playing' && !this.state.pausedForReconnect && this.acceptedBeamFrame && this.now() - this.acceptedBeamFrame.receivedAtMs < BEAM_SNAPSHOT_MAX_AGE_MS);
  }
  remoteBeams() {
    if (!this.beamsAvailable()) return [];
    return this.state.players.filter(player => player.id !== this.session.playerId && player.connected && player.hp > 0 && player.actor?.beam?.remainingTicks > 0)
      .map(player => ({ actorId: player.id, beam: player.actor.beam }));
  }
  stopBeams() { this.world?.stopBeams(); }
  snapshot() { return this.state; }
  async flush() {
    if (this.sending || !this.pending.length || !this.session) return;
    const sending = { controller: new AbortController() }; this.sending = sending; const session = this.session; const frames = this.pending.splice(0, 64);
    sending.promise = this.request(`/rooms/${session.roomCode}/inputs`, { frames }, { session, signal: sending.controller.signal });
    try { await sending.promise; }
    catch (error) { if (this.session === session) { const player = this.state?.players.find(p => p.id === session.playerId); if (this.connected && this.state?.phase === 'playing' && !this.state.pausedForReconnect) this.pending.unshift(...frames.filter(frame => frame.epoch === this.state.epoch && frame.lifeId === player?.lifeId)); this.pending = this.pending.slice(-240); this.onError(error); } }
    finally { if (this.sending === sending) this.sending = false; }
  }
  async rematch() { if (this.session && this.state) return this.request(`/rooms/${this.session.roomCode}/rematch`, { epoch: this.state.epoch }); }
  leave() {
    if (!this.session) return this.leaving?.promise ?? Promise.resolve();
    const session = this.session, sending = this.sending;
    const controller = new AbortController();
    let resolveOperation, rejectOperation;
    const promise = new Promise((resolve, reject) => { resolveOperation = resolve; rejectOperation = reject; });
    const leaving = { promise }; this.leaving = leaving;
    this.close();
    const timeout = setTimeout(() => {
      sending?.controller?.abort(); controller.abort();
      rejectOperation(new Error('FPS leave timed out'));
    }, 5000);
    (async () => {
      try {
        if (sending) await sending.promise;
        if (controller.signal.aborted) return;
        await this.request(`/rooms/${session.roomCode}/leave`, {}, { session, signal: controller.signal });
        resolveOperation();
      } catch (error) { rejectOperation(error); }
    })();
    promise.finally(() => { clearTimeout(timeout); if (this.leaving === leaving) this.leaving = null; }).catch(() => {});
    return promise;
  }
  close() {
    this.generation++; this.connected = false; this.sending = false; this.controller?.abort(); this.controller = null; clearInterval(this.timer); this.timer = null;
    this.world?.dispose(); this.world = null; this.session = null; this.state = null; this.history = []; this.pending = []; this.identity = '';
    this.acceptedBeamFrame = null;
    this.onStatus('closed');
  }
}

export function createFpsDuelClient(options) { return new FpsDuelClient(options); }
