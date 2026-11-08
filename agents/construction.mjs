// ============================================================
//  건설 알바 (1108 작업 1번 9): 사람과 같은 서버 협동 현장(coop)에서 혼자 한 교대(1분)를 한다.
//
//  서버(CoopSession)가 모든 것을 판정한다. 에이전트도 브라우저와 같은 말을 쓴다:
//    REST  POST /api/v1/coop/sites/{site}/join  (현장 반경 10 안이어야 함)  →  POST /api/v1/coop/ready {ready:true}
//    섬 소켓 → coop.move {x,z,yaw} (초당 2.5 이하) · coop.pick {id} · coop.deliver {slot,task} · coop.assemble {slot,task}
//            · coop.hit {slot,task} (조립 타이밍: since + timingMs 의 0.38~0.62 가 PERFECT)
//          ← { t:'coop', session } 상태 · coop.denied · coop.timing · coop.reward { amount, coinBalance }
//  흐름: 현장 입구까지 걸어감 → 참가 · 준비 → 자재 줍기 → 칸에 나르기 → 조립(타이밍) → 지붕 → 교대 끝 → 서버 정산(보상 · 경험치)
//  보상 · 기록은 서버 원장(coop_session_results · coin_transactions · game_xp_grants)에만 있다. 실행기는 받은 결과만 보고한다.
// ============================================================

export const SITE = { id: 'gwanghwa-site', x: 83, z: -111, entrance: { x: 83, z: -104.8 } }; // application.yml app.coop.sites · coopSiteLayout ARENA_ENTRY
export const REACH = 2.0;        // 서버 판정 1.2 + 여유 1.0 = 2.2 보다 조금 안쪽
export const STEP_MS = 100;
export const SPEED = 2.3;        // 서버 상한 2.5/초 + 0.35 보다 안쪽
const VISIT_GAP_MS = 2 * 60 * 60_000;   // 한 사람이 두 시간에 한 번쯤
const FAIL_REST_MS = 30 * 60_000;
const NO_PAY_REST_MS = 6 * 60 * 60_000; // 오늘 건설 수입 한도에 걸리면 오래 쉼
const TIMING_AT = 0.5;           // 조립 타이밍 칸 가운데

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Construction {
  constructor({ api, send, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}, rng = Math.random } = {}) {
    Object.assign(this, { api, send, now, sleep, log, rng });
    this.view = null;      // 마지막 서버 상태 (coop)
    this.viewAt = 0;       // 받은 때 (내 시계)
    this.reward = null;    // coop.reward
    this.denied = [];      // 최근 거절 코드
    this.timings = [];     // PERFECT · GOOD · MISS
    this.restUntil = 0;
    this.lastAt = 0;
    this.active = false;
  }

  /** 섬 소켓 메시지 (runner 가 모든 메시지를 넘긴다) */
  onMessage(m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'coop' && m.session) {
      if (this.view && m.session.sessionId && this.view.sessionId && m.session.sessionId !== this.view.sessionId && this.active) return;
      this.view = m.session; this.viewAt = this.now();
    } else if (m.t === 'coop.reward') this.reward = { amount: Number(m.amount) || 0, coinBalance: m.coinBalance ?? null };
    else if (m.t === 'coop.denied') this.denied.push(String(m.code ?? 'DENIED').slice(0, 30));
    else if (m.t === 'coop.timing') this.timings.push(String(m.grade ?? '').toUpperCase());
  }

  /** 생활 후보: 두 시간에 한 번쯤 · 실패 · 한도 뒤에는 쉰다 */
  candidate() {
    const now = this.now();
    if (this.active || now < this.restUntil || now - this.lastAt < VISIT_GAP_MS) return null;
    return { id: 'construction', about: '광화문 건설 현장에서 1분 건설 알바 (자재 나르기 · 조립)' };
  }

  /** 서버 시계 추정: 마지막 상태의 serverNow + 받은 뒤 지난 시간 */
  serverNow() {
    const s = Number(this.view?.serverNow);
    return Number.isFinite(s) ? s + (this.now() - this.viewAt) : this.now();
  }

  me() {
    const v = this.view;
    if (!v?.players?.length) return null;
    return v.players.find((p) => (p.id ?? p.playerId) === v.hostId) ?? v.players[0];
  }

  coop(t, body = {}) { this.send({ t, sessionId: this.view?.sessionId, ...body }); }

  /** pos 를 target 쪽으로 한 걸음 (서버 속도 제한 안) — 현장 칸 밖으로 나가지 않게 자른다 */
  stepToward(pos, target, dt) {
    const d = dist(pos, target);
    if (d < 0.05) return pos;
    const move = Math.min(d, SPEED * dt);
    const v = this.view;
    let x = pos.x + (target.x - pos.x) / d * move, z = pos.z + (target.z - pos.z) / d * move;
    if (v && Number.isFinite(v.siteX)) { x = Math.max(v.siteX - 4.9, Math.min(v.siteX + 4.9, x)); z = Math.max(v.siteZ - 4.4, Math.min(v.siteZ + 4.4, z)); }
    const next = { x: +x.toFixed(3), z: +z.toFixed(3) };
    this.coop('coop.move', { x: next.x, z: next.z, yaw: +Math.atan2(target.x - pos.x, target.z - pos.z).toFixed(2) });
    return next;
  }

  /**
   * 지금 할 일 하나 (순수 판단 — 테스트에서 씀). 돌려주는 값: { go:{x,z} } 또는 { send:[t, body] } 또는 { wait:true }
   * hold: 내가 잡은 조립 칸 { slot, task } (타이밍 보내기 전)
   */
  plan(pos, hold) {
    const v = this.view, me = this.me();
    if (!v || v.status !== 'PLAYING' || !me) return { wait: true };
    const carry = Number(me.carry) || 0;
    const slots = v.slots ?? [];
    if (v.phase === 'ROOF') {
      const roof = slots.filter((s) => !s.by || s.by === v.hostId).sort((a, b) => dist(pos, a) - dist(pos, b))[0];
      if (!roof) return { wait: true };
      if (dist(pos, roof) > REACH) return { go: roof };
      if (roof.by === v.hostId) return { wait: true };
      return { send: ['coop.assemble', { slot: roof.slot, task: roof.task }] };
    }
    if (v.phase && v.phase !== 'BUILD') return { wait: true };
    if (hold) return { wait: true };
    const ready = slots.filter((s) => !s.by && Number(s.stock) >= Number(s.required ?? 2)).sort((a, b) => dist(pos, a) - dist(pos, b))[0];
    if (ready) return dist(pos, ready) > REACH ? { go: ready } : { send: ['coop.assemble', { slot: ready.slot, task: ready.task }] };
    const need = slots.filter((s) => !s.by && Number(s.stock) < Number(s.required ?? 2)).sort((a, b) => dist(pos, a) - dist(pos, b))[0];
    if (carry > 0 && need) return dist(pos, need) > REACH ? { go: need } : { send: ['coop.deliver', { slot: need.slot, task: need.task }] };
    const mat = (v.materials ?? []).slice().sort((a, b) => dist(pos, a) - dist(pos, b))[0];
    if (mat && carry < 2) return dist(pos, mat) > REACH ? { go: mat } : { send: ['coop.pick', { id: mat.id }] };
    return { wait: true };
  }

  /**
   * 한 교대. life: travelAndWait · wander. 돌려주는 값은 생활 활동 결과 { ok, failure?, coins, summary, serverProof }
   */
  async session(life) {
    this.lastAt = this.now();
    this.reward = null; this.denied = []; this.timings = [];
    if (!(await life.travelAndWait(SITE.entrance, 'construction'))) return this.fail('TRAVEL_FAILED', '건설 현장 입구까지 못 감');
    await this.sleep(1200); // 섬이 내 자리를 받을 시간
    const join = await this.api('POST', `/api/v1/coop/sites/${SITE.id}/join`).catch(() => null);
    if (!join?.ok) {
      const code = join?.json?.code ?? join?.status ?? 'NETWORK';
      if (code === 'ALREADY_IN_SESSION') await this.api('POST', '/api/v1/coop/leave').catch(() => null);
      return this.fail(code === 'NOT_AT_SITE' ? 'TRAVEL_FAILED' : join ? 'CONTENT_LOCKED' : 'NETWORK', `건설 현장 참가 실패 (${code})`);
    }
    this.view = join.json; this.viewAt = this.now(); this.active = true;
    const w = life.wander, place = w.place;
    try {
      w.place = 'mini:construction'; // 사람 화면처럼 현장 안에 있음 (보이는 곳만 바뀜)
      life.waiting = 'game_entry';
      const ready = await this.api('POST', '/api/v1/coop/ready', { ready: true }).catch(() => null);
      if (!ready?.ok) return this.fail('CONTENT_LOCKED', `건설 준비 실패 (${ready?.json?.code ?? ready?.status ?? 'network'})`, true);
      if (ready.json?.sessionId) { this.view = ready.json; this.viewAt = this.now(); }
      life.waiting = null;
      return await this.play();
    } finally {
      this.active = false;
      w.place = place;
      life.waiting = null;
    }
  }

  async play() {
    const startedAt = this.now();
    let pos = { x: this.view.siteX ?? SITE.x, z: (this.view.siteZ ?? SITE.z) + 2.8 };
    let hold = null, sentAt = 0, lastSend = null, lastSendAt = 0;
    const hit = new Set(); // 같은 칸 · 같은 단계는 한 번만 친다
    let settle = null;     // 친 뒤 칸이 끝날 때까지 제자리 (서버: 칸에서 멀어지면 조립 취소 · 재료 환불)
    const limit = 4 * 60_000;
    while (this.now() - startedAt < limit) {
      const v = this.view;
      if (v?.outcome || ['FINISHED', 'DONE', 'ENDED', 'CLOSED'].includes(v?.status)) break;
      // 조립 타이밍: 내가 잡은 칸이 오면 since + timingMs * 0.5 에 hit
      const mine = hold && (v?.slots ?? []).find((s) => s.slot === hold.slot && s.by === v.hostId);
      if (mine && Number.isFinite(Number(mine.since)) && Number.isFinite(Number(mine.timingMs))) {
        const at = Number(mine.since) + Number(mine.timingMs) * TIMING_AT;
        const k = `${mine.slot}:${mine.task}`;
        if (hit.has(k)) hold = null;
        else if (this.serverNow() >= at) { this.coop('coop.hit', { slot: mine.slot, task: mine.task }); hit.add(k); hold = null; settle = { slot: mine.slot, task: mine.task, at: this.now() }; }
      } else if (hold && this.now() - sentAt > 1500) hold = null; // 잡지 못함 (다른 칸으로 옮겨 감 · 거절)
      if (settle) {
        const still = (v?.slots ?? []).some((s) => s.slot === settle.slot && s.task === settle.task && s.by === v.hostId);
        if (!still || this.now() - settle.at > 2000) settle = null;
      }
      if (!hold && !settle) {
        const next = this.plan(pos, hold);
        if (next.go) pos = this.stepToward(pos, next.go, STEP_MS / 1000);
        else if (next.send) {
          const key = JSON.stringify(next.send);
          if (key !== lastSend || this.now() - lastSendAt > 700) { // 상태가 오기 전에 같은 말을 거듭 보내지 않는다
            const [t, body] = next.send;
            this.coop(t, body);
            lastSend = key; lastSendAt = this.now();
            if (t === 'coop.assemble' && this.view?.phase !== 'ROOF') { hold = { slot: body.slot, task: body.task }; sentAt = this.now(); }
          }
        }
      }
      await this.sleep(STEP_MS);
    }
    // 정산: 교대가 끝나면 서버가 보상을 따로 알린다 (몇 초)
    for (let i = 0; i < 50 && !this.reward; i++) await this.sleep(200);
    const v = this.view ?? {};
    const outcome = v.outcome ?? null;
    const units = Number(this.me()?.completedUnits) || 0;
    const perfect = this.timings.filter((g) => g === 'PERFECT').length;
    const proof = { sessionId: v.sessionId ?? null, outcome, assembled: Number(v.assembled) || 0, goal: Number(v.goal) || 0, units, perfect };
    if (!outcome) return this.fail('TIMEOUT', `건설 교대가 끝나지 않음 (조립 ${proof.assembled}/${proof.goal})`, true);
    const amount = this.reward?.amount ?? Number((v.results ?? []).find((r) => (r.id ?? r.playerId) === v.hostId)?.amount ?? 0);
    if (!amount) this.restUntil = this.now() + NO_PAY_REST_MS;
    return {
      ok: units > 0, failure: units > 0 ? undefined : 'GAME_FAILED', coins: amount, count: units,
      serverProof: proof, worldProof: { site: SITE.id, place: 'mini:construction' },
      summary: `건설 알바 ${outcome}: 조립 ${proof.assembled}/${proof.goal} · 내 작업 ${units} · PERFECT ${perfect} → ${amount}냥`,
    };
  }

  async fail(code, summary, leave = false) {
    if (leave) await this.api('POST', '/api/v1/coop/leave').catch(() => null);
    this.restUntil = this.now() + FAIL_REST_MS;
    return { ok: false, failure: code, summary, count: 0 };
  }
}
