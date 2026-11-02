// ============================================================
//  섬 위치 바이너리 v2 (서버 다듬기 S6, docs/designs/server-scale-and-admin.md B-2 · B-3)
//  서버 backend/.../island/IslandWire.java 와 같은 모양이다 (견본 바이트를 두 쪽 테스트가 같이 확인).
//
//  서버 → 나 state (big-endian):
//    [u8 1] 그다음 주민마다 u16 짧은 번호 · u8 표시 F
//      F.POS i16 x · i16 z (0.02m) · F.Y u8 y (0.25m, 기준 −8m, 255 면 이어서 i16 0.01m) · F.YAW u8 (256단계)
//      F.STATUS u8 (아래 3비트 동작 · S.CAR 차 · S.DRIVING 타는 중 · S.AWAY 자리 비움) · F.CAR i16 x · i16 z · u8 h
//      F.PLACE 장소 · 동승 바뀜 (값은 같은 tick 에 먼저 온 JSON {t:'pl', ps:[{id, pl, on}]}) · F.MID 중간 거리 (hz:2)
//    빠진 칸은 그 주민의 마지막 값 그대로 (서버가 받는 사람마다 같은 칸을 뺌)
//  나 → 서버 move: [u8 2][u8 상태][i16 x 0.02m][i16 y 0.01m][i16 z 0.02m][u8 yaw] (+ 차 [i16 x][i16 z][u8 h]) = 9B · 14B
//    장소는 안 실음 — 장소가 바뀐 한 번은 JSON move 로
//  짧은 번호는 welcome.players[].s · join.p.s 로 알게 된다.
//
//  v3 (실시간 동기화 S1, docs/designs/realtime-sync.md A1): v2 + 보낸 시각 ts (보낸 쪽 performance.now() ms 를 u16 으로 감쌈)
//    move 끝에 [u16 ts] → 11B · 16B. state 는 F.TS 표시가 있으면 주민 칸 맨 끝에 u16 ts (그 주민이 ts 를 보낼 때만)
//  v4 (14번 T4): v3 + move 순번 q (접속마다 1부터, u16 감김 65535 → 1). 바이너리 move 끝(ts 뒤)에 [u16 q] → 13B · 18B, JSON move 는 q.
//    서버는 직전 q 보다 뒤가 아니면 버림 (재전송 · 순서 역전 · 중복). 옛 서버(welcome v ≤ 3)에는 바이너리에 q 를 안 붙임
//  같은 차 빠른 길 rc (S2, A2): 내가 탄 차 운전자의 move 를 서버가 tick 없이 바로 넘겨 줌 (10B)
//    [u8 3][u16 운전자 짧은 번호][u16 ts][i16 차 x 0.02m][i16 차 z 0.02m][u8 차 h]  · v3 가 아니면 JSON {t:'rc', id, ts, x, z, h}
// ============================================================

export const PROTO_V2 = 2;
export const PROTO_V3 = 3;
export const PROTO_V4 = 4;
const KIND_STATE = 1, KIND_MOVE = 2;
export const KIND_RIDE_CAR = 3;
const XZ = 0.02, Y_UNIT = 0.25, Y_BASE = -8, Y_FINE = 0.01, Y_OUT = 255, TURN = Math.PI * 2;
export const F = { POS: 1, Y: 2, YAW: 4, STATUS: 8, CAR: 16, PLACE: 32, MID: 64, TS: 128 };
export const S = { ANIM: 7, CAR: 8, DRIVING: 16, AWAY: 32 };
export const ANIMS = ['idle', 'walk', 'run', 'air', 'sit', 'bench', 'fish', 'study']; // 3비트(8개)까지 · 순서 = 서버 IslandWire.ANIMS · 뒤에만 붙임

const fin = (v) => (Number.isFinite(v) ? v : 0);
const clamp16 = (v) => Math.max(-32767, Math.min(32767, v));
// Java Math.round 와 같게 (반올림: .5 는 위로)
const round = (v) => Math.floor(v + 0.5);
export const qxz = (v) => clamp16(round(fin(v) / XZ));
export const dxz = (q) => q * XZ;
export function qy(y) { const c = round((fin(y) - Y_BASE) / Y_UNIT); return c >= 0 && c < Y_OUT ? c : Y_OUT; }
export const qyFine = (y) => clamp16(round(fin(y) / Y_FINE));
export const dy = (q, fine) => (q === Y_OUT ? fine * Y_FINE : Y_BASE + q * Y_UNIT);
export function qAngle(a) { let t = fin(a) % TURN; if (t < 0) t += TURN; return round(t / TURN * 256) & 255; }
export const dAngle = (q) => (q >= 128 ? q - 256 : q) * TURN / 256;
const animIndex = (a) => Math.max(0, ANIMS.indexOf(a));
/** 보낸 시각 ms → u16 (65.536초마다 감김) */
export const wrapTs = (ms) => Math.round(fin(ms)) & 0xffff;

/** 순번 다음 값: 1 → 65535 → 1 (0 은 안 씀) */
export const nextSeq = (q) => (q % 0xffff) + 1;

/** 내 자세 { x, y, z, yaw, a, car: { x, z, h, d } | null, ts?, q? } → move 바이트 (9 · 14B, withTs 면 끝에 ts 2B, withSeq 면 그 뒤 q 2B 더) */
export function encodeMove(p, withTs = false, withSeq = false) {
  const car = p.car && [p.car.x, p.car.z, p.car.h].every(Number.isFinite) ? p.car : null;
  const base = car ? 14 : 9;
  const seq = withTs && withSeq;
  const b = new DataView(new ArrayBuffer(base + (withTs ? 2 : 0) + (seq ? 2 : 0)));
  b.setUint8(0, KIND_MOVE);
  b.setUint8(1, animIndex(p.a) | (car ? S.CAR : 0) | (car?.d ? S.DRIVING : 0));
  b.setInt16(2, qxz(p.x));
  b.setInt16(4, qyFine(p.y));
  b.setInt16(6, qxz(p.z));
  b.setUint8(8, qAngle(p.yaw));
  if (car) { b.setInt16(9, qxz(car.x)); b.setInt16(11, qxz(car.z)); b.setUint8(13, qAngle(car.h)); }
  if (withTs) b.setUint16(base, wrapTs(p.ts));
  if (seq) b.setUint16(base + 2, (Number(p.q) || 0) & 0xffff);
  return new Uint8Array(b.buffer);
}

/** move 바이트 읽기 (테스트 · 부하 도구 확인용). 모양이 틀리면 null */
export function decodeMove(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const withSeq = u.length === 13 || u.length === 18, withTs = withSeq || u.length === 11 || u.length === 16;
  const base = u.length - (withTs ? 2 : 0) - (withSeq ? 2 : 0);
  if ((base !== 9 && base !== 14) || u[0] !== KIND_MOVE) return null;
  const b = new DataView(u.buffer, u.byteOffset, u.length), st = u[1], car = (st & S.CAR) !== 0;
  if ((st & ~(S.ANIM | S.CAR | S.DRIVING)) || (st & S.ANIM) >= ANIMS.length || car !== (base === 14)) return null;
  return {
    ...(withTs ? { ts: b.getUint16(base) } : {}),
    ...(withSeq ? { q: b.getUint16(base + 2) } : {}),
    x: dxz(b.getInt16(2)), y: b.getInt16(4) * Y_FINE, z: dxz(b.getInt16(6)), yaw: dAngle(u[8]), a: ANIMS[st & S.ANIM],
    car: car ? { x: dxz(b.getInt16(9)), z: dxz(b.getInt16(11)), h: dAngle(u[13]), d: (st & S.DRIVING) !== 0 } : null,
  };
}

/**
 * 짧은 번호 → 주민의 마지막 값. welcome · join 으로 배우고 leave 로 잊는다.
 * decode() 는 서버 state 프레임을 읽어 JSON state 의 ps 와 같은 모양 { id, x, y, z, yaw, a, pl, on, car, hz?, ts? } 으로 돌려준다.
 */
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

  /** state 프레임 → 주민 자세 목록. 모르는 번호는 건너뜀 · 잘린 프레임은 읽은 데까지 */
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

/**
 * state 프레임 쓰기 (테스트 · 견본용, 서버 IslandWire.record 와 같은 규칙).
 * rows: [{ s, p: { x, y, z, yaw, a, aw, car }, known?: 같은 모양(이미 보낸 값), mid?, place?, ts?: v3 보낸 시각 }]
 */
export function encodeState(rows) {
  const bytes = [KIND_STATE];
  const u16 = (v) => bytes.push((v >> 8) & 255, v & 255);
  const quant = (p) => {
    const y = qy(p.y), car = p.car && [p.car.x, p.car.z, p.car.h].every(Number.isFinite) ? p.car : null;
    return {
      x: qxz(p.x), z: qxz(p.z), y, fine: y === Y_OUT ? qyFine(p.y) : 0, yaw: qAngle(p.yaw),
      st: animIndex(p.a) | (car ? S.CAR : 0) | (car?.d ? S.DRIVING : 0) | (p.aw ? S.AWAY : 0),
      cx: car ? qxz(car.x) : 0, cz: car ? qxz(car.z) : 0, ch: car ? qAngle(car.h) : 0,
    };
  };
  for (const r of rows) {
    const c = quant(r.p), k = r.known ? quant(r.known) : null;
    let f = 0;
    if (!k) f = F.POS | F.Y | F.YAW | F.STATUS | (c.st & S.CAR ? F.CAR : 0);
    else {
      if (c.x !== k.x || c.z !== k.z) f |= F.POS;
      if (c.y !== k.y || c.fine !== k.fine) f |= F.Y;
      if (c.yaw !== k.yaw) f |= F.YAW;
      if (c.st !== k.st) f |= F.STATUS;
      if (c.st & S.CAR && (!(k.st & S.CAR) || c.cx !== k.cx || c.cz !== k.cz || c.ch !== k.ch)) f |= F.CAR;
    }
    if (!f && !r.place) continue;
    if (r.place) f |= F.PLACE;
    if (r.mid) f |= F.MID;
    if (Number.isInteger(r.ts)) f |= F.TS;
    u16(r.s); bytes.push(f);
    if (f & F.POS) { u16(c.x & 0xffff); u16(c.z & 0xffff); }
    if (f & F.Y) { bytes.push(c.y); if (c.y === Y_OUT) u16(c.fine & 0xffff); }
    if (f & F.YAW) bytes.push(c.yaw);
    if (f & F.STATUS) bytes.push(c.st);
    if (f & F.CAR) { u16(c.cx & 0xffff); u16(c.cz & 0xffff); bytes.push(c.ch); }
    if (f & F.TS) u16(r.ts & 0xffff);
  }
  return new Uint8Array(bytes);
}

/** rc 프레임 → { id, ts, x, z, h } (짧은 번호는 table 로 공개 번호로). 모양이 틀리거나 모르는 번호면 null */
export function decodeRideCar(data, table) {
  const u = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u.length !== 10 || u[0] !== KIND_RIDE_CAR) return null;
  const b = new DataView(u.buffer, u.byteOffset, u.length);
  const id = table?.bySid.get(b.getUint16(1))?.id;
  if (!id) return null;
  return { id, ts: b.getUint16(3), x: dxz(b.getInt16(5)), z: dxz(b.getInt16(7)), h: dAngle(u[9]) };
}

/** rc 프레임 쓰기 (테스트 · 견본용, 서버 IslandWire.rideCar 와 같은 모양) */
export function encodeRideCar(sid, ts, x, z, h) {
  const b = new DataView(new ArrayBuffer(10));
  b.setUint8(0, KIND_RIDE_CAR);
  b.setUint16(1, sid);
  b.setUint16(3, wrapTs(ts));
  b.setInt16(5, qxz(x));
  b.setInt16(7, qxz(z));
  b.setUint8(9, qAngle(h));
  return new Uint8Array(b.buffer);
}
