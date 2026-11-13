import { StairsInput } from './core/stairs-layout.mjs';
import { stopInteractionTravel } from './interaction.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real room socket runs only inside Life's existing body task. No coordinate or score writes. */
export class StairsRelayResident {
  constructor({ api, fencingToken, active, socket, log = () => {} }) { Object.assign(this, { api, fencingToken, active, socket, log }); this.blocked = true; this.initialized = false; }
  async request(method, path, body) {
    try { return await this.api(method, path, body); } catch { return null; }
  }
  async state() {
    const r = await this.request('GET', `/api/v1/agent/stairs/state?fencingToken=${this.fencingToken()}`);
    if(r?.status===404 && !this.initialized && !this.running){this.unsupported=true;this.initialized=true;this.blocked=false;}
    return r?.ok ? r.json : null;
  }
  reconcile(life) {
    if(this.syncing)return this.syncing;
    this.syncing=this.sync(life).finally(()=>{this.syncing=null;});return this.syncing;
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
    for (const invitation of r?.json?.items ?? []) life.forceStairs(invitation.roomId);
  }
  async cleanup(life, id) {
    this.blocked = true;
    await this.request('POST', `/api/v1/agent/stairs/${id}/leave`, { fencingToken: this.fencingToken() });
    life.wander.place = 'world'; await life.syncPlace();
    const state = await this.state();
    if (state && !state.room && state.place === 'world') { this.blocked = false; life.wander.rest = 0; return true; }
    life.wander.rest = Infinity; life.state = 'cleanup_required'; return false;
  }
  async perform(life, id) {
    if (!UUID.test(id ?? '') || !this.active()) return { ok: false, failure: 'STALE_LEASE', count: 0 };
    this.running = true; this.blocked = true;
    const fence = this.fencingToken(), input = new StairsInput({ now: life.now });
    let ws, socketPath, snapshot, wireError, lastState = life.now(), reconnectAt = 0, result = { ok: false, failure: 'NETWORK', count: 0 };
    const connect = () => {
      const current = this.socket(id, fence, socketPath); ws = current;
      current.onmessage = event => { if (ws !== current) return; try { const m = JSON.parse(String(event.data)); if (m.room?.id === id) { snapshot = m.room; lastState = life.now(); } if (m.t === 'denied') wireError = 'GAME_DENIED'; } catch {} };
      current.onerror = () => {};
      current.onclose = () => { if (ws === current) reconnectAt = life.now() + 500; };
    };
    try {
      stopInteractionTravel(life.wander); life.wander.rest = Infinity;
      const joined = await this.request('POST', `/api/v1/agent/stairs/${id}/join`, { fencingToken: fence });
      if (!joined?.ok) { result.failure='JOIN_FAILED';return result; }
      socketPath=joined.json?.ws;
      life.wander.place = 'mini:stairsrelay'; await life.syncPlace(); connect();
      const end = life.now() + 6 * 60_000;
      while (this.active() && this.fencingToken() === fence && !life.shouldYield() && life.now() < end) {
        if (wireError || life.now() - lastState > 12_000) break;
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
