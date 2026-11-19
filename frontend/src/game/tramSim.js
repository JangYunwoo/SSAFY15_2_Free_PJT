// ============================================================
//  2호선 트램 움직임 (서버 IslandTram 과 같은 규칙 · 서버에 못 붙었을 때 이 화면 혼자 씀)
//  - 열차는 노선 방향으로 늘 돈다. 시청역에는 항상 10초 서고, 다른 역에는 승객이 있을 때만 섬
//  - 서기로 하는 건 제때 설 수 있을 때만 (이미 제동 거리 안이면 그냥 지나감 → 다음 열차)
//  - 앞 열차와 minGap 안으로는 붙지 않음 (역에 선 열차 뒤에서 기다림)
//  - 사건: board { who, train } (기다리던 사람이 탐) · alight { who, train } (목적지에 섬)
// ============================================================
const BOARD_HOLD = 2; // 누가 막 탔으면 적어도 이만큼은 더 서 있음 (걸어서 타는 시간)

export class TramSim {
  constructor(line) {
    this.line = line;
    this.accel = line.speed / line.ramp;
    this.trains = Array.from({ length: line.trains }, (_, k) => ({ d: this.wrap((k * line.len) / line.trains), v: line.speed, dwell: 0, at: null, stopFor: null }));
    this.waiting = new Map(); // who → { from, to }
    this.riders = new Map();  // who → { train, to }
  }
  wrap(d) { const L = this.line.len; return ((d % L) + L) % L; }
  station(id) { return this.line.stations.find((s) => s.id === id) || null; }

  wait(who, from, to) {
    if (this.riders.has(who) || from === to || !this.station(from) || !this.station(to)) return false;
    this.waiting.set(who, { from, to });
    return true;
  }
  cancel(who) { return this.waiting.delete(who); }
  gone(who) { this.waiting.delete(who); this.riders.delete(who); }

  // 맨 앞 칸 d 에서 바로 앞 역과 거리 (방금 선 역은 빼고)
  ahead(d) {
    let best = null, bx = Infinity;
    for (const s of this.line.stations) {
      let x = this.wrap(s.d - d);
      if (x < 0.01) x += this.line.len;
      if (x < bx) { bx = x; best = s; }
    }
    return [best, bx];
  }
  demand(k, id) {
    for (const w of this.waiting.values()) if (w.from === id) return true;
    for (const r of this.riders.values()) if (r.train === k && r.to === id) return true;
    return false;
  }
  gapAhead(k) {
    const me = this.trains[k];
    let g = Infinity;
    this.trains.forEach((o, i) => { if (i !== k) g = Math.min(g, this.wrap(o.d - me.d) || this.line.len); });
    return g;
  }

  tick(dt) {
    const events = [], L = this.line;
    this.trains.forEach((t, k) => {
      if (t.dwell > 0) {
        this.boardAt(k, t, events);
        t.dwell -= dt;
        if (t.dwell <= 0) { t.dwell = 0; t.at = null; }
        return;
      }
      const [s, x] = this.ahead(t.d), brake = (t.v * t.v) / (2 * this.accel);
      if (!s.scheduledDwell && !this.demand(k, s.id)) t.stopFor = null;
      else if (t.stopFor === s.id || x >= brake - 0.05) t.stopFor = s.id;
      const gap = this.gapAhead(k) - L.minGap;
      const target = Math.min(t.stopFor ? x : Infinity, Math.max(0, gap));
      let a = this.accel;
      if (target < Infinity) { const need = (t.v * t.v) / (2 * Math.max(target, 1e-3)); if (need >= this.accel * 0.95) a = -need; }
      t.v = Math.min(L.speed, Math.max(0, t.v + a * dt));
      let step = t.v * dt;
      if (t.stopFor && (step >= x - 0.02 || (t.v < 0.05 && x < 0.5))) { // 역에 닿음
        t.d = s.d; t.v = 0; t.stopFor = null; t.dwell = s.scheduledDwell || L.dwell; t.at = s.id;
        for (const [who, r] of this.riders) if (r.train === k && r.to === s.id) { this.riders.delete(who); events.push({ type: 'alight', who, train: k }); }
        this.boardAt(k, t, events);
        return;
      }
      if (step > Math.max(0, gap)) { step = Math.max(0, gap); t.v = step / dt; } // 앞 열차에 붙지 않게
      t.d = this.wrap(t.d + step);
    });
    return events;
  }
  boardAt(k, t, events) {
    for (const [who, w] of this.waiting) {
      if (w.from !== t.at) continue;
      this.waiting.delete(who);
      this.riders.set(who, { train: k, to: w.to });
      t.dwell = Math.max(t.dwell, BOARD_HOLD);
      events.push({ type: 'board', who, train: k });
    }
  }
  /** 보낼 모양 [[d, v, 서 있는 역 | null], …] (서버 tram 메시지의 tr 과 같음) */
  state() { return this.trains.map((t) => [Math.round(t.d * 100) / 100, Math.round(t.v * 100) / 100, t.dwell > 0 ? t.at : null]); }
}
