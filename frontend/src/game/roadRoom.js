import { KartRoomClient } from './minigames/kartRoomClient.js';
import { MULTI } from './minigames/kartMulti.js';
import { fallbackModels } from './vehicleModels.js';
import { raceSpace } from './raceSpace.js';

export { raceSpace };

// ============================================================
//  서울섬 도로 레이스 "같이 달리기" 방 (engine 연결부)
//  - 출발 깃발 근처에서 방을 만들거나 들어감(카트 방과 같은 서버 · 같은 소켓 /ws/kart-race/{방})
//  - 출발(countdown)부터 내 섬 장소가 race:{방} → 같은 지도지만 같은 방 사람끼리만 보이고(others.js) 섬 주민에게는 안 보임
//  - 서버가 정해 준 출발 칸으로 차를 옮기고 3초 잠금 → 15Hz 위치 보고 · 서버가 체크포인트 · 순위 · 완주 판정, 이상하면 snap
//  - 순위전: 모두 같은 표준 성능(기본 차 물리)으로 달리고 끝나면 내 차 성능으로 되돌림 · 친선전: 내 차 그대로 · 보상은 서버가 한 번
//  - 차에서 내리거나 섬을 떠나면 방에서 나감(경주 중이면 DNF)
// ============================================================

const PHASE_LABEL = { waiting: '대기 중', countdown: '곧 출발', racing: '경주 중', finished: '끝' };
export const ROAD_ROOM_KINDS = { RANKED: '순위전', FRIENDLY: '친선전' };
export const STANDARD_PHYSICS = Object.freeze({ ...fallbackModels().find((m) => m.starter).physics });

export class RoadRoomSession {
  // deps: { car, ui, sfx, toast, member(), courses: Map(id → course), showCheckpoint(course, next), clientFactory?(cbs), now?() }
  constructor(deps) {
    this.d = deps; this.room = null; this.courseId = null; this.list = []; this.error = ''; this.status = null;
    this.seq = 0; this.acc = 0; this.last = null; this.saved = null; this.left = false;
    this.conn = null;
  }

  // 방 연결: 로그인 계정이 바뀌면(sessionVersion) 지난 연결은 버리고 지금 계정으로 새로 (이전 계정의 늦은 응답을 쓰지 않음)
  get client() {
    if (this.conn && (this.conn.current?.() ?? true)) return this.conn;
    this.conn?.close?.();
    if (this.room) { this.restorePhysics(); this.room = null; this.d.showCheckpoint?.(null); }
    const cbs = { onRoom: (r) => this.onRoom(r), onSnap: (m) => this.onSnap(m), onError: (e) => { this.error = e; this.publish(); }, onStatus: (s) => { this.status = s; this.publish(); } };
    this.conn = this.d.clientFactory ? this.d.clientFactory(cbs) : new KartRoomClient(cbs);
    return this.conn;
  }

  get me() { return this.room?.players?.find((p) => p.id === this.room.me) ?? null; }
  get open() { return !!this.courseId; }
  get inRoom() { return !!this.room; }
  get place() { return raceSpace(this.room); }
  get racing() { return this.room?.phase === 'racing' && !!this.me && !this.me.spectator && !this.me.finished && !this.me.dnf; }
  get inputLocked() { return this.room?.phase === 'countdown' && !!this.me && !this.me.spectator; }
  get course() { return this.d.courses.get(this.room?.track ?? this.courseId) ?? null; }

  // 도심(터보 금지) 코스는 경기 중 Shift 를 뺌
  keys(keys) {
    if (!this.place || this.course?.def.turbo !== false || !(keys.has('ShiftLeft') || keys.has('ShiftRight'))) return keys;
    const out = new Set(keys); out.delete('ShiftLeft'); out.delete('ShiftRight'); return out;
  }

  // ---------- 대기실 ----------
  async openLobby(courseId) {
    this.error = '';
    if (!this.d.member()) { this.d.toast?.('로그인한 주민만 같이 달리기를 할 수 있어요'); return; }
    if (this.room) { this.publish(); return; }
    this.courseId = courseId;
    try { const mine = await this.client.mine(); if (mine?.id && mine.game === 'ROAD') this.client.connect(mine); } catch { /* 없음 */ }
    if (!this.room) await this.refresh();
    this.publish();
  }
  async refresh() {
    try { this.list = (await this.client.list(this.courseId)).filter((r) => r.game === 'ROAD'); } catch (e) { this.error = e?.message || '방 목록을 못 불러왔어요'; }
    this.publish();
  }
  async create(kind) {
    if (!this.d.car.driving) { this.error = '차를 탄 채로 방을 만들어 주세요'; this.publish(); return; }
    try { await this.client.create({ kind, track: this.courseId, capacity: 4 }); } catch (e) { this.error = e?.message || '방을 못 만들었어요'; this.publish(); }
  }
  async join(id) {
    if (!this.d.car.driving) { this.error = '차를 탄 채로 들어와 주세요'; this.publish(); return; }
    try { await this.client.join(id, {}); } catch (e) { this.error = e?.message || '들어가지 못했어요'; this.publish(); }
  }
  ready(on) { this.client.ready(on); }
  start() { this.client.start(); }

  /** 방에서 나감 (경주 중이면 서버가 DNF). reason 이 있으면 안내 */
  async leave(reason = null) {
    if (!this.room && !this.courseId) return;
    const wasRacing = this.racing;
    this.restorePhysics();
    if (this.room) await this.client.leave();
    this.room = null; this.courseId = null; this.list = []; this.last = null;
    this.d.showCheckpoint?.(null);
    if (reason && wasRacing) this.d.toast?.(reason);
    this.publish();
  }
  /** 창만 닫기 (방에 없을 때) */
  close() { if (!this.room) { this.courseId = null; this.publish(); } }

  // ---------- 서버 상태 ----------
  onRoom(room) {
    const before = this.room?.phase;
    this.room = room; this.courseId = room.track;
    if (before !== room.phase) {
      if (room.phase === 'countdown') this.toStart();
      if (room.phase === 'racing') this.d.sfx?.open?.();
      if (room.phase === 'finished') { this.restorePhysics(); this.d.showCheckpoint?.(null); this.d.sfx?.gold?.(); }
    }
    if (this.me && (this.me.finished || this.me.dnf)) { this.restorePhysics(); this.d.showCheckpoint?.(null); }
    this.publish();
  }

  // 출발: 서버가 정한 내 출발 칸으로 · 순위전이면 표준 성능
  toStart() {
    const me = this.me, car = this.d.car;
    if (!me || me.spectator) return;
    car.pos.set(me.x, 0, me.z); car.heading = me.h; car.v = 0; car.sync?.(0);
    this.last = { x: me.x, z: me.z }; this.acc = 0;
    if (this.room.kind === 'RANKED' && !this.saved) { this.saved = car.tpl; car.tpl = { ...car.tpl, physics: { ...car.tpl.physics, ...STANDARD_PHYSICS } }; }
    this.d.sfx?.talk?.();
  }
  restorePhysics() {
    const car = this.d.car;
    if (this.saved) { if (car.tpl?.physics) car.tpl = this.saved; this.saved = null; }
  }

  onSnap(m) {
    const car = this.d.car;
    car.pos.set(m.x, 0, m.z); car.heading = m.h; car.v = 0; car.sync?.(0);
    this.last = { x: m.x, z: m.z }; this.snaps = (this.snaps || 0) + 1;
    this.d.toast?.('코스로 되돌렸어요');
  }

  // ---------- 프레임마다 ----------
  update(dt) {
    if (!this.room) return;
    const car = this.d.car;
    if ((this.racing || this.inputLocked) && !car.driving) { this.leave('차에서 내려서 레이스를 포기했어요'); return; }
    if (this.inputLocked) { car.v = 0; return; }
    if (!this.racing) return;
    this.acc += dt;
    if (this.acc >= 1 / MULTI.updateHz) {
      const x = car.pos.x, z = car.pos.z, moved = this.last ? Math.hypot(x - this.last.x, z - this.last.z) : 0;
      const v = moved / this.acc; // 월드 거리/초 (서버 속도 상한과 같은 단위)
      this.client.position({ t: 'pos', seq: ++this.seq, x: r3(x), z: r3(z), h: r3(car.heading), v: r3(v) });
      this.last = { x, z }; this.acc = 0;
    }
    this.d.showCheckpoint?.(this.course, this.me?.checkpoints ?? 0);
  }

  // ---------- 화면 ----------
  view() {
    const r = this.room, me = this.me, course = this.course;
    if (!this.courseId && !r) return null;
    const name = course?.def.name ?? this.courseId;
    if (!r) return { state: 'lobby', name, courseId: this.courseId, error: this.error, list: this.list.map((it) => ({ ...it, kindName: ROAD_ROOM_KINDS[it.kind] ?? it.kind, phaseName: PHASE_LABEL[it.phase] ?? it.phase })) };
    const racers = r.players.filter((p) => !p.spectator && !(r.phase === 'waiting' && p.left));
    return {
      state: 'room', name, id: r.id, title: r.name, kind: r.kind, kindName: ROAD_ROOM_KINDS[r.kind] ?? r.kind, phase: r.phase, phaseName: PHASE_LABEL[r.phase] ?? r.phase,
      host: r.host === r.me, me: me && { ready: me.ready, spectator: me.spectator, rank: me.rank, finished: me.finished, dnf: me.dnf, checkpoints: me.checkpoints },
      countdown: Math.ceil(r.countdown || 0), elapsed: r.elapsed || 0, offline: this.status === 'offline', error: this.error,
      cps: course?.checkpoints.length ?? 0,
      players: racers.sort((a, b) => (r.phase === 'waiting' ? a.slot - b.slot : (a.rank || 9) - (b.rank || 9))).map((p) => ({
        id: p.id, nickname: p.nickname, me: p.id === r.me, host: p.id === r.host, ready: p.ready, connected: p.connected, rank: p.rank,
        checkpoints: p.checkpoints, finished: p.finished, finishTime: p.finishTime, dnf: p.dnf })),
    };
  }
  publish() { this.d.ui.set({ roadRoom: this.view() }); }

  dispose() { this.restorePhysics(); this.conn?.close?.(); }
}

const r3 = (v) => Math.round(v * 1000) / 1000;
