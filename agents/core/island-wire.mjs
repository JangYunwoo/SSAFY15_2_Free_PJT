// 섬 위치 바이너리 v2 받기 — 브라우저 frontend/src/game/netWire.js StateTable 과 같은 규칙 (서버 IslandWire.java).
// 실행기 배포는 agents/ 만 가져가므로 읽기 쪽만 옮겨 둔다. 두 쪽이 같은지는 test/island-wire.test.mjs 가 브라우저 코드로 확인한다.
//
// hello 에 v:2 → 서버가 state 를 JSON(주민마다 약 90자) 대신 바이너리 프레임으로 보낸다:
//   [u8 1] 그다음 주민마다 u16 짧은 번호 · u8 표시 F, 바뀐 칸만 (F.POS i16 x · i16 z 0.02m · F.Y · F.YAW · F.STATUS · F.CAR · F.TS)
//   장소 · 동승이 바뀌면 같은 tick 에 JSON {t:'pl', ps:[{id, pl, on}]} 가 먼저 온다.
//   짧은 번호는 welcome.players[].s · join.p.s 로 배운다.
// 옛 서버(v2 를 모름)는 JSON state 를 그대로 보낸다 → 실행기는 두 모양을 다 받는다.

export const ISLAND_WIRE_VERSION = 2;
/**
 * hello.stateMs: 위치 state 를 0.2초마다 묶어 받는다 (서버가 이 접속에만 2 tick 마다 보냄 · 그동안 바뀐 칸이 다음 묶음에 모임).
 * 실행기는 이웃 목록을 0.2초마다 새로 만든다. 다른 주민 자리는 최대 0.1초 더 늦게 보일 수 있다 (감정표현 인사 · 동승 끝 자리 · 이웃).
 * 모르는 서버는 무시하고 0.1초마다 보낸다.
 */
export const ISLAND_STATE_MS = 200;
const KIND_STATE = 1;
const XZ = 0.02, Y_UNIT = 0.25, Y_BASE = -8, Y_FINE = 0.01, Y_OUT = 255, TURN = Math.PI * 2;
const F = { POS: 1, Y: 2, YAW: 4, STATUS: 8, CAR: 16, PLACE: 32, MID: 64, TS: 128 };
const S = { ANIM: 7, CAR: 8, DRIVING: 16, AWAY: 32 };
const ANIMS = ['idle', 'walk', 'run', 'air', 'sit', 'bench', 'fish', 'study'];

const fin = (v) => (Number.isFinite(v) ? v : 0);
const dxz = (q) => q * XZ;
const dy = (q, fine) => (q === Y_OUT ? fine * Y_FINE : Y_BASE + q * Y_UNIT);
const dAngle = (q) => (q >= 128 ? q - 256 : q) * TURN / 256;

/** 짧은 번호 → 주민의 마지막 값. welcome · join 으로 배우고 leave 로 잊는다 (접속마다 새로) */
export class StateTable {
  constructor() { this.bySid = new Map(); this.sidOf = new Map(); }

  reset() { this.bySid.clear(); this.sidOf.clear(); }

  /** 주민 프로필 (welcome.players[] · join.p): 짧은 번호 s 가 있을 때만 */
  learn(p) {
    if (!p || typeof p.id !== 'string' || !Number.isInteger(p.s) || p.s <= 0 || p.s > 65535) return;
    const old = this.sidOf.get(p.id);
    if (old !== undefined && old !== p.s) this.bySid.delete(old);
    const prev = this.bySid.get(p.s);
    if (prev && prev.id !== p.id) this.sidOf.delete(prev.id); // 번호가 다른 주민에게 넘어감
    const c = p.car && [p.car.x, p.car.z, p.car.h].every(Number.isFinite) ? { x: p.car.x, z: p.car.z, h: p.car.h, d: !!p.car.d } : null;
    this.bySid.set(p.s, {
      id: p.id, x: fin(p.x), y: fin(p.y), z: fin(p.z), yaw: fin(p.yaw), a: ANIMS.includes(p.a) ? p.a : 'idle',
      pl: typeof p.pl === 'string' ? p.pl : 'world', on: p.on ?? null, car: c, aw: !!p.aw,
    });
    this.sidOf.set(p.id, p.s);
  }

  forget(id) {
    const s = this.sidOf.get(id);
    if (s === undefined) return;
    this.sidOf.delete(id);
    if (this.bySid.get(s)?.id === id) this.bySid.delete(s);
  }

  /** {t:'pl', ps:[{ id, pl, on }]} — 같은 tick 의 바이너리보다 먼저 온다 */
  places(ps) {
    if (!Array.isArray(ps)) return;
    for (const p of ps) {
      const e = this.bySid.get(this.sidOf.get(p?.id));
      if (!e) continue;
      if (typeof p.pl === 'string') e.pl = p.pl;
      e.on = p.on ?? null;
    }
  }

  /** 섬 JSON 메시지 하나로 번호표를 맞춘다 (welcome · join · leave · pl). 다른 메시지는 그대로 둔다 */
  onMessage(m) {
    if (m.t === 'welcome') { this.reset(); if (Array.isArray(m.players)) for (const p of m.players) this.learn(p); }
    else if (m.t === 'join') this.learn(m.p);
    else if (m.t === 'leave') this.forget(m.id);
    else if (m.t === 'pl') this.places(m.ps);
  }

  /** state 프레임 → 주민 자세 목록 (JSON state 의 ps 와 같은 모양). 모르는 번호는 건너뜀 · 잘린 프레임은 읽은 데까지 */
  decode(data) {
    const u = data instanceof Uint8Array ? data : new Uint8Array(data);
    const out = [];
    if (!u.length || u[0] !== KIND_STATE) return out;
    const b = new DataView(u.buffer, u.byteOffset, u.length);
    let i = 1;
    const need = (n) => i + n <= u.length;
    while (need(3)) {
      const sid = b.getUint16(i), f = u[i + 2];
      i += 3;
      const size = (f & F.POS ? 4 : 0) + (f & F.Y ? 1 : 0) + (f & F.YAW ? 1 : 0) + (f & F.STATUS ? 1 : 0) + (f & F.CAR ? 5 : 0) + (f & F.TS ? 2 : 0);
      if (!need(size)) break;
      const e = this.bySid.get(sid);
      let x, z, y, fine = 0, yaw, st, cx, cz, ch, ts;
      if (f & F.POS) { x = b.getInt16(i); z = b.getInt16(i + 2); i += 4; }
      if (f & F.Y) {
        y = u[i++];
        if (y === Y_OUT) { if (!need(2)) break; fine = b.getInt16(i); i += 2; }
      }
      if (f & F.YAW) yaw = u[i++];
      if (f & F.STATUS) st = u[i++];
      if (f & F.CAR) { cx = b.getInt16(i); cz = b.getInt16(i + 2); ch = u[i + 4]; i += 5; }
      if (f & F.TS) { if (!need(2)) break; ts = b.getUint16(i); i += 2; }
      if (!e) continue;
      if (x !== undefined) { e.x = dxz(x); e.z = dxz(z); }
      if (y !== undefined) e.y = dy(y, fine);
      if (yaw !== undefined) e.yaw = dAngle(yaw);
      if (st !== undefined) {
        e.a = ANIMS[Math.min(st & S.ANIM, ANIMS.length - 1)];
        e.aw = (st & S.AWAY) !== 0;
        if (!(st & S.CAR)) e.car = null;
        else e.car = { ...(e.car ?? { x: e.x, z: e.z, h: 0 }), d: (st & S.DRIVING) !== 0 };
      }
      if (cx !== undefined && e.car) e.car = { x: dxz(cx), z: dxz(cz), h: dAngle(ch), d: e.car.d };
      const p = { id: e.id, x: e.x, y: e.y, z: e.z, yaw: e.yaw, a: e.a, pl: e.pl, on: e.on, car: e.car ? { ...e.car } : null, aw: e.aw };
      if (f & F.MID) p.hz = 2;
      if (ts !== undefined) p.ts = ts;
      out.push(p);
    }
    return out;
  }
}
