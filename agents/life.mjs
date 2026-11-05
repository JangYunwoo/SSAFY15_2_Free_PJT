// ============================================================
//  에이전트 생활 (3단계: 돈 벌기). 걸음은 walk.mjs(Wanderer), 여기서는 "다음에 뭘 할지"와 콘텐츠 진행.
//
//  할 일 고르기 (지금은 규칙 — 4단계에서 AI 가 후보 중 고르고, 이 규칙은 AI 가 꺼졌을 때 그대로 씀)
//    물고기가 sellAt 마리 이상 → 노량진 수산시장에 가서 팔기
//    아니면 낚시 / 명소 구경 (낚시를 좋아하면 낚시를 더 자주)
//  낚시: 유저와 같은 길. 물가에 서서 물을 보고 → 힘 모으기 · 던지기 · 기다리기 · 입질 · 릴 · 낚음
//    서버 API: POST /api/v1/fishing/casts → biteInMs 뒤 + 3초 넘어 POST /casts/{id}/claim (연타 결과는 안 보냄 — 서버 허용)
//    다른 화면에는 자세 'fish' + { t:fishing, phase } 로 던지기 · 릴 동작이 보인다 (브라우저 engine.js 와 같음)
//  팔기: 노량진 문 앞까지 걸어가 가게 안(pl 'shop:noryangjin')으로 들어가서 POST /catches/sell-all
//
//  api(method, path, body, { idem }) → { ok, status, json }   idem: Idempotency-Key 를 새로 붙임
// ============================================================

const MIN_CAST_GAP_MS = 3200;  // 서버: 던지기 사이 3초 (FISH_CAST_COOLDOWN)
const MIN_REEL_MS = 3000;      // 서버: 입질 뒤 3초가 지나야 낚기 인정

export function lifeHabits(card) {
  const likes = new Set(card.likes || []);
  const saving = Math.max(0, Math.min(100, Number(card.saving) || 50));
  return {
    fishChance: likes.has('fishing') ? 0.65 : 0.4,                    // 할 일을 고를 때 낚시를 고를 확률
    castsPerSession: likes.has('fishing') ? [8, 16] : [4, 10],        // 한 번 앉으면 던지는 횟수
    sellAt: [4 + Math.round(saving / 20), 8 + Math.round(saving / 10)], // 이만큼 모이면 팔러 감 (저축형은 모았다가 한꺼번에)
    missChance: 0.1,                                                   // 입질을 놓침 (사람처럼)
  };
}

export class Life {
  constructor({ wander, card, api, log = () => {}, rng = Math.random, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
    Object.assign(this, { wander, card, api, log, rng, sleep, now });
    this.grid = wander.grid;
    this.habits = lifeHabits(card);
    this.state = 'free';   // free · toFish · fishing · toMarket · market
    this.phase = 'off';    // 낚시 단계 (다른 화면에 보낼 것)
    this.fish = 0;         // 들고 있는 물고기 수
    this.sellAt = this.randInt(...this.habits.sellAt);
    this.stopped = false;
    this.lastCastAt = 0;
    this.onEvent = () => {}; // (kind, info) → 감정표현 (social.mjs): caught · missed · sold · arrived
    wander.autopilot = false; // 걸음은 여기서 정한다
  }

  rand(a, b) { return a + (b - a) * this.rng(); }
  randInt(a, b) { return Math.floor(this.rand(a, b + 1)); }
  get busy() { return this.state !== 'free'; }

  async start() {
    const r = await this.api('GET', '/api/v1/fishing/catches').catch(() => null);
    const list = Array.isArray(r?.json) ? r.json : r?.json?.items ?? r?.json?.catches ?? [];
    this.fish = list.length;
    this.loop().catch((err) => this.log(`생활 오류: ${err.message}`));
  }

  stop() { this.stopped = true; }

  async loop() {
    while (!this.stopped) {
      // 걷는 중이거나 아직 쉬는 중이면 기다림
      if (this.wander.path || this.wander.rest > 0) { await this.sleep(500); continue; }
      await this.next();
    }
  }

  /** 다음 할 일 하나를 고르고 끝까지 한다 */
  async next() {
    const { fish, sellAt } = this;
    if (fish >= sellAt && this.grid.markets.length) {
      this.log(`할 일: 물고기 팔기 (${fish}마리 모음, ${sellAt}마리 넘으면 팔기로 함)`);
      return this.sell();
    }
    if (this.grid.fishSpots.length && this.rng() < this.habits.fishChance) {
      this.log(`할 일: 낚시 (물고기 ${fish}/${sellAt}마리${(this.card.likes || []).includes('fishing') ? ', 낚시 좋아함' : ''})`);
      return this.goFish();
    }
    // 구경: 명소 · 집 · 근처 (walk.mjs 가 고름)
    if (!this.wander.startWalk()) { this.wander.rest = this.rand(10, 30); return; }
    const why = this.wander.destination;
    this.log(`할 일: 구경 → ${why}`);
    while (!this.stopped && this.wander.path) await this.sleep(500);
    if (this.grid.spots.some((s) => s.id === why)) this.onEvent('arrived', { id: why });
  }

  // ---------- 낚시 ----------
  pickFishSpot() {
    const { x, z } = this.wander;
    const near = [...this.grid.fishSpots].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, 5);
    return near[Math.floor(this.rng() * near.length)];
  }

  async walkAndWait(target, why, opts = {}) {
    if (!this.wander.walkTo(target, { why, ...opts })) return false;
    const deadline = this.now() + 30 * 60_000;
    while (!this.stopped && this.wander.arrived !== why && this.now() < deadline) await this.sleep(300);
    return this.wander.arrived === why;
  }

  async goFish() {
    const spot = this.pickFishSpot();
    this.state = 'toFish';
    const ok = await this.walkAndWait(spot, 'fishing');
    if (!ok) { this.state = 'free'; this.wander.rest = this.rand(5, 15); return; }
    this.state = 'fishing';
    try { await this.fishSession(spot); } finally {
      this.phase = 'off'; this.wander.anim = null; this.state = 'free';
      this.wander.rest = this.rand(10, 40);
    }
  }

  async fishSession(spot) {
    const w = this.wander;
    w.yaw = Math.atan2(spot.dx, spot.dz); // 물 쪽을 봄
    w.anim = 'fish';
    this.phase = 'ready';
    await this.sleep(this.rand(1500, 4000));
    const casts = this.randInt(...this.habits.castsPerSession);
    let caught = 0, earned = 0;
    for (let k = 0; k < casts && !this.stopped; k++) {
      const gap = this.lastCastAt + MIN_CAST_GAP_MS - this.now();
      if (gap > 0) await this.sleep(gap);
      this.phase = 'charge'; await this.sleep(this.rand(700, 1600));
      this.phase = 'fly'; await this.sleep(this.rand(700, 1000));
      const d = this.rand(7, 18); // 찌가 떨어진 자리 (브라우저: (2.2 + 힘 × 4) × 3)
      const bob = { x: +(w.x + spot.dx * d).toFixed(2), z: +(w.z + spot.dz * d).toFixed(2) };
      this.phase = 'wait';
      const castAt = this.now();
      this.lastCastAt = castAt;
      const c = await this.api('POST', '/api/v1/fishing/casts', { x: bob.x, z: bob.z, water: spot.water }, { idem: true });
      if (!c.ok) {
        this.log(`낚시: 던지기 실패 ${c.status} ${c.json?.code ?? ''}`);
        if (c.status === 429) { this.phase = 'ready'; await this.sleep(3500); continue; }
        break;
      }
      const biteAt = castAt + (Number(c.json?.biteInMs) || 5000);
      await this.sleep(Math.max(0, biteAt - this.now()));
      if (this.rng() < this.habits.missChance) { // 입질 놓침 → 찌 거둬들이기
        this.phase = 'bite'; await this.sleep(this.rand(600, 1200));
        this.phase = 'retrieve'; this.onEvent('missed'); await this.sleep(this.rand(1200, 2000));
        this.phase = 'ready'; await this.sleep(this.rand(1500, 4000));
        continue;
      }
      this.phase = 'bite'; await this.sleep(this.rand(400, 900));
      this.phase = 'reel';
      await this.sleep(Math.max(0, biteAt + MIN_REEL_MS + this.rand(400, 2500) - this.now()));
      this.phase = 'claim';
      const r = await this.api('POST', `/api/v1/fishing/casts/${c.json.castId}/claim`, undefined, { idem: true });
      if (r.ok) {
        this.fish++; caught++; earned += Number(r.json?.salePrice) || 0;
        this.log(`낚시: ${r.json?.name ?? '물고기'} ${r.json?.lengthCm ?? '?'}cm (${r.json?.salePrice ?? '?'}냥짜리)`);
        this.phase = 'caught'; this.onEvent('caught', { price: Number(r.json?.salePrice) || 0 });
        await this.sleep(this.rand(3000, 4500));
      } else {
        this.log(`낚시: 끌어올리기 실패 ${r.status} ${r.json?.code ?? ''}`);
        this.phase = 'retrieve'; await this.sleep(1500);
      }
      this.phase = 'ready'; await this.sleep(this.rand(1500, 5000));
    }
    this.log(`낚시 끝: ${caught}마리 (팔면 약 ${earned}냥) · 들고 있는 물고기 ${this.fish}마리`);
  }

  // ---------- 팔기 ----------
  async sell() {
    const m = this.grid.markets[0];
    this.state = 'toMarket';
    const ok = await this.walkAndWait(m, m.id, { look: { x: m.lx, z: m.lz } });
    if (!ok) { this.state = 'free'; this.wander.rest = this.rand(5, 15); return; }
    this.state = 'market';
    const w = this.wander;
    try {
      w.place = m.place;                       // 가게 안으로 (다른 화면에서는 사라짐)
      await this.sleep(this.rand(8000, 25000)); // 둘러보기
      const r = await this.api('POST', '/api/v1/fishing/catches/sell-all', undefined, { idem: true });
      if (r.ok) {
        this.log(`팔기: ${r.json?.soldCount ?? '?'}마리 → +${r.json?.paidCoins ?? r.json?.totalPrice ?? '?'}냥 (지갑 ${r.json?.coinBalance ?? '?'}냥)`);
        this.fish = Number(r.json?.keptCount) || 0;
        this.onEvent('sold', { coins: r.json?.paidCoins });
      } else {
        this.log(`팔기 실패 ${r.status} ${r.json?.code ?? ''}`);
        if (r.json?.code === 'FISH_EMPTY') this.fish = 0;
      }
      this.sellAt = this.randInt(...this.habits.sellAt);
      await this.sleep(this.rand(5000, 15000));
    } finally {
      w.place = 'world';
      this.state = 'free';
      w.rest = this.rand(10, 40);
    }
  }
}
