import { StairsInput } from './core/stairs-layout.mjs';
import { stopInteractionTravel } from './interaction.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 63빌딩 입구 근처면 도착으로 본다 (건물 가운데 점은 걸을 수 없는 자리일 수 있음) */
export const STAIRS_ARRIVE_M = 14;
/** Why the resident is slow to come (shown to the inviting user as "○○ 오는 중 (…)"). */
export function slowReason(life) {
  const w = life?.wander ?? {};
  if (['waiting', 'riding'].includes(w.tripPhase)) return 'SUBWAY';
  if ((w.place ?? 'world') !== 'world') return 'INSIDE';
  return null;
}

/** A real room socket runs only inside Life's existing body task. No coordinate or score writes. */
export class StairsRelayResident {
  constructor({ api, fencingToken, active, socket, log = () => {}, speed = 1 }) { Object.assign(this, { api, fencingToken, active, socket, log, speed }); this.blocked = true; this.initialized = false; }
  async request(method, path, body) {
    try { return await this.api(method, path, body); } catch { return null; }
  }
  async state() {
    const r = await this.request('GET', `/api/v1/agent/stairs/state?fencingToken=${this.fencingToken()}`);
    if(r?.status===404 && !this.initialized && !this.running){this.unsupported=true;this.initialized=true;this.blocked=false;}
    return r?.ok ? r.json : null;
  }
  /** An invitation that arrives while a check is running is checked again right after it (no waiting for the next heartbeat). */
  reconcile(life) {
    if(this.syncing){this.again=true;return this.syncing;}
    this.syncing=this.sync(life).finally(()=>{this.syncing=null;if(this.again){this.again=false;void this.reconcile(life).catch(()=>{});}});return this.syncing;
  }
  async report(roomId, state, reason = null) {
    if (!UUID.test(roomId ?? '')) return null;
    return this.request('POST', `/api/v1/agent/stairs/${roomId}/report`, { fencingToken: this.fencingToken(), state, reason });
  }
  async sync(life) {
    if (!this.active() || this.running || this.unsupported) return;
    if (!this.initialized || this.blocked) {
      const state = await this.state();
      if (!state || this.running || !this.active()) return;
      if (state.room?.id) { await this.request('POST', `/api/v1/agent/stairs/${state.room.id}/leave`, { fencingToken: this.fencingToken() }); return; }
      if (state.place === 'mini:stairsrelay') { life.wander.place = 'world'; await life.syncPlace(); return; }
      if (state.place === 'offline') return;
      this.initialized = true; this.blocked = false; life.wander.rest = 0;
    }
    const r = await this.request('GET', `/api/v1/agent/stairs/invitations?fencingToken=${this.fencingToken()}`);
    if(this.running || !this.active())return;
    for (const invitation of r?.json?.items ?? []) {
      // Invited = come (bundle 2 rule): what it was doing stops at its next check and resumes after the game.
      const queued = life.forceStairs(invitation.roomId, { point: invitation.point ?? null, expiresAt: invitation.expiresAt ?? null });
      const why = life.stairsRefusal;
      if (queued) {
        const slow = slowReason(life);
        this.log(`63빌딩 경기 초대 받음 ${invitation.roomId}${slow ? ` — 지금은 바로 못 끊는 중 (${slow}), 끝나는 대로 감` : ''}`);
        await this.report(invitation.roomId, 'COMING', slow);
      } else if (why && why !== 'already_queued') {
        this.log(`63빌딩 경기 초대 ${invitation.roomId} 못 받음: ${why}`);
        await this.report(invitation.roomId, 'FAILED', why);
      }
    }
  }
  async cleanup(life, id) {
    this.blocked = true;
    await this.request('POST', `/api/v1/agent/stairs/${id}/leave`, { fencingToken: this.fencingToken() });
    life.wander.place = 'world'; await life.syncPlace();
    const state = await this.state();
    if (state && !state.room && state.place === 'world') { this.blocked = false; life.wander.rest = 0; return true; }
    life.wander.rest = Infinity; life.state = 'cleanup_required'; return false;
  }
  /**
   * Walk to the 63 building (no distance limit; subway when far), then join the invited room and play with a real socket.
   * Not there before the invitation runs out: tell the server why, so the user can pick another resident.
   */
  async travel(life, id, { point = null, expiresAt = null } = {}) {
    const spot = life.grid?.spots?.find?.((s) => s.id === 'b63') ?? (Number.isFinite(point?.x) && Number.isFinite(point?.z) ? { x: point.x, z: point.z } : null);
    if (!spot || typeof life.travelAndWait !== 'function') return { ok: true };
    const near = () => Math.hypot(life.wander.x - spot.x, life.wander.z - spot.z) <= STAIRS_ARRIVE_M;
    if (near()) return { ok: true };
    await this.report(id, 'COMING', null);
    const before = life.deadline;
    if (Number.isFinite(expiresAt)) life.deadline = Math.min(before ?? Infinity, expiresAt);
    let reached = false;
    try { reached = await life.travelAndWait(spot, 'b63'); } catch { reached = false; } finally { life.deadline = before; }
    if (reached || near()) { this.log(`63빌딩 도착 (${id})`); return { ok: true }; }
    const failure = Number.isFinite(expiresAt) && life.now() >= expiresAt ? 'TIMEOUT' : 'PATH_FAILED';
    this.log(`63빌딩 가는 길 실패 (${failure})`);
    await this.report(id, 'FAILED', failure);
    return { ok: false, failure };
  }
  async perform(life, id, invitation = {}) {
    if (!UUID.test(id ?? '') || !this.active()) return { ok: false, failure: 'STALE_LEASE', count: 0 };
    this.running = true; this.blocked = true;
    const fence = this.fencingToken(), input = new StairsInput({ now: life.now, speed: this.speed });
    let ws, socketPath, snapshot, wireError, lastState = life.now(), reconnectAt = 0, result = { ok: false, failure: 'NETWORK', count: 0 };
    const connect = () => {
      const current = this.socket(id, fence, socketPath); ws = current;
      current.onmessage = event => { if (ws !== current) return; try { const m = JSON.parse(String(event.data)); if (m.room?.id === id) { snapshot = m.room; lastState = life.now(); } if (m.t === 'denied') wireError = 'GAME_DENIED'; } catch {} };
      current.onerror = () => {};
      current.onclose = () => { if (ws === current) reconnectAt = life.now() + 500; };
    };
    try {
      stopInteractionTravel(life.wander);
      const came = await this.travel(life, id, invitation);
      if (!came.ok) { result.failure = 'TRAVEL_FAILED'; result.summary = `63빌딩 경기에 못 감 (${came.failure})`; return result; }
      stopInteractionTravel(life.wander); life.wander.rest = Infinity;
      const joined = await this.request('POST', `/api/v1/agent/stairs/${id}/join`, { fencingToken: fence });
      if (!joined?.ok) { result.failure='JOIN_FAILED';await this.report(id,'FAILED','JOIN_FAILED');return result; }
      socketPath=joined.json?.ws;
      life.wander.place = 'mini:stairsrelay'; await life.syncPlace(); connect();
      const end = life.now() + 6 * 60_000;
      while (this.active() && this.fencingToken() === fence && !life.shouldYield() && life.now() < end) {
        if (wireError || life.now() - lastState > 12_000) break;
        // The user replaced this seat (or the invitation ended) while waiting: leave the room and go back.
        if (snapshot?.phase === 'waiting' && snapshot.cohort && !snapshot.cohort.agents?.includes?.(snapshot.you)) { result.failure = 'SEAT_RELEASED'; break; }
        if (snapshot?.phase === 'finished') {
          const me = snapshot.players.find(p => p.id === snapshot.you);
          result = { ok: !me?.bot && !me?.left && me?.acceptedSteps > 0, failure: me?.bot || !me?.acceptedSteps ? 'INCOMPLETE' : null, count: me?.acceptedSteps ?? 0, summary: '63빌딩 공동 경기 종료', roomId: id, participantId: snapshot.you, results: snapshot.results };
          this.log(JSON.stringify({ event: 'stairs-finished', roomId: id, participantId: snapshot.you, acceptedSteps: me?.acceptedSteps, bot: me?.bot, results: snapshot.results })); break;
        }
        if (ws?.readyState === 3 && life.now() >= reconnectAt) connect();
        const message = ws?.readyState === 1 ? input.observe(snapshot) : null;
        if(input.failed){result.failure='INPUT_ACK_TIMEOUT';break;}
        if (message) ws.send(JSON.stringify({ ...message, fencingToken: fence }));
        life.step(); await life.sleep(50);
      }
      return result;
    } finally {
      if (ws) { ws.onclose = null; ws.close(); }
      let clean=false;
      try{clean=await this.cleanup(life,id);}catch{this.blocked=true;life.wander.rest=Infinity;life.state='cleanup_required';}
      if (!clean) { result.ok=false;result.failure='CLEANUP_REQUIRED'; }
      this.running = false;
      this.log(JSON.stringify({ event: 'stairs-return', roomId: id, cleared: clean }));
    }
  }
}
