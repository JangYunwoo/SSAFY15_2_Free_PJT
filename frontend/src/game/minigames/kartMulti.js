import { KART_PHYSICS, KART_TUNING, BOOST } from './kartConfig.js';
import { TRACK_IDS, getTrack } from './kartTracks.js';

// ============================================================
//  실시간 멀티 카트 레이스 (18단계 · 순수 · DOM/WebSocket 없음)
//  - 서버가 정본: 방 · 준비 · 카운트다운 · checkpoint · lap · 순위 · 완주/DNF · 결과 · 보상
//  - 내 카트는 내 화면에서 같은 kartPhysics 로 달리고 위치만 15Hz 로 보냄(seq 증가). 서버가 속도·트랙 범위로 검사해
//    어긋나면 마지막으로 인정한 자리로 되돌림(snap). 다른 카트는 받은 상태를 100ms 늦춰 보간
//  - 랭킹전(RANKED) = 모든 카트 같은 성능 · 친선전(FRIENDLY) = 내 차 성능 모델의 최고 속도 배율(0.9~1.15)
// ============================================================

export const MULTI = Object.freeze({
  minPlayers: 2, maxPlayers: 4, updateHz: 15, interpDelay: 0.1, extrapolate: 0.15, snapDistance: 6,
  reconnectSeconds: 20, countdown: 3, duration: 150,
});
export const ROOM_KINDS = Object.freeze({ RANKED: '랭킹전 (같은 성능)', FRIENDLY: '친선전 (내 차 성능)', ITEM: '아이템전 (같은 성능 · 랭킹 제외)' });

// 친선전 성능 배율: 차 성능 모델의 최고 속도 / 기본 차(11) → 0.9~1.15 (서버 KartRoomRules.friendlyFactor 와 같은 식)
export function friendlyFactor(physics) {
  const f = (physics?.maxSpeed ?? 11) / 11;
  return Math.round(Math.min(1.15, Math.max(0.9, f)) * 1000) / 1000;
}
export function roomPhysics(kind, factor = 1) {
  if (kind !== 'FRIENDLY' || factor === 1) return KART_PHYSICS;
  return Object.freeze({ ...KART_PHYSICS, maxSpeed: Math.round(KART_PHYSICS.maxSpeed * factor * 1000) / 1000 });
}
// 서버가 받아들이는 최고 속도 (m/s): 부스터 포함 상한 × 배율
export const maxLegalSpeed = (factor = 1) => Math.max(KART_TUNING.speedCap, KART_PHYSICS.maxSpeed * BOOST.speedMul * factor);

// 서버용 트랙 샘플 (shared/kart-track-samples.json). 소수 넷째 자리
export function trackSamples() {
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const tracks = {};
  for (const id of TRACK_IDS) {
    const t = getTrack(id);
    tracks[id] = { n: t.N, wall: t.shape.wall, laps: t.shape.laps, gates: t.gates.map((g) => g.index), pts: t.pts.map((p) => [r4(p.x), r4(p.z)]) };
  }
  return { version: 1, tracks };
}

// 다른 카트 보간 버퍼: 서버 시각(초)이 붙은 상태를 받아 renderTime 의 자세를 돌려줌
export class InterpBuffer {
  constructor(cap = 32) { this.items = []; this.cap = cap; }
  push(s) {
    const last = this.items[this.items.length - 1];
    if (last && s.t <= last.t) return false; // 늦게 온(역순) 상태는 버림
    this.items.push(s); if (this.items.length > this.cap) this.items.shift();
    return true;
  }
  sample(time) {
    const it = this.items;
    if (!it.length) return null;
    if (time <= it[0].t) return { ...it[0] };
    for (let i = 1; i < it.length; i++) {
      const a = it[i - 1], b = it[i];
      if (time <= b.t) {
        const u = (time - a.t) / (b.t - a.t || 1);
        if (Math.hypot(b.x - a.x, b.z - a.z) > MULTI.snapDistance) return { ...b }; // 복귀·snap 은 미끄러지지 않고 바로
        let dh = b.h - a.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        return { t: time, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + dh * u, v: a.v + (b.v - a.v) * u };
      }
    }
    const last = it[it.length - 1], over = Math.min(MULTI.extrapolate, time - last.t); // 끊기면 잠깐만 앞으로
    return { ...last, x: last.x + Math.sin(last.h) * last.v * over, z: last.z + Math.cos(last.h) * last.v * over };
  }
}

// 내 위치 보고: seq 는 1씩 증가 (서버는 지난 seq 이하를 버림)
export class Reporter {
  constructor() { this.seq = 0; this.acc = 0; }
  // dt 마다 호출 → 보낼 때가 되면 메시지
  tick(dt, kart, extra = {}) {
    this.acc += dt;
    if (this.acc < 1 / MULTI.updateHz) return null;
    this.acc = 0;
    const v = Math.hypot(kart.velocity.x, kart.velocity.z);
    return { t: 'pos', seq: ++this.seq, x: r3(kart.position.x), z: r3(kart.position.z), h: r3(kart.heading), v: r3(v), ...extra };
  }
}
const r3 = (v) => Math.round(v * 1000) / 1000;

// 서버 순위표 → HUD 문자열
export function standingsText(room, me) {
  return (room?.players || []).filter((p) => !p.spectator).sort((a, b) => a.rank - b.rank)
    .map((p) => `${p.rank}. ${p.nickname}${p.id === me ? ' (나)' : ''}${p.finished ? ` ${p.finishTime.toFixed(2)}초` : p.dnf ? ' DNF' : ` ${p.lap + 1}바퀴`}`);
}
