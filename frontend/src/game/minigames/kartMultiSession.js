import { gridPoses, project } from './kartTrack.js';
import { MULTI, ROOM_KINDS, InterpBuffer, Reporter } from './kartMulti.js';
import { KartRoomClient } from './kartRoomClient.js';
import { TRACK_DEFS } from './kartTracks.js';
import { ITEM_LABEL } from './kartItems.js';

// ============================================================
//  카트 미니게임 안의 멀티 레이스 진행 (18단계 · kart.js 연결부)
//  - 대기실(방 목록 · 만들기 · 참가 · 준비 · 출발 · 나가기)을 카트 화면 아래 버튼 줄에 그림
//  - 서버가 racing 이 되기 전에는 내 카트를 내 출발 칸에 세워 두고 시뮬레이션을 돌리지 않음
//  - 달리는 동안 15Hz 로 위치 보고 · snap 이 오면 그 자리로 · 다른 카트는 보간 버퍼로
// ============================================================

const PHASE_LABEL = { waiting: '대기 중', countdown: '곧 출발', racing: '경주 중', finished: '끝' };

export class KartMultiSession {
  constructor(game, deps) {
    this.game = game; this.deps = deps; // deps: { member(), modelCode(), clientFactory?(cbs) }
    this.room = null; this.error = ''; this.buffers = new Map(); this.reporter = new Reporter(); this.list = []; this.clockSkew = 0;
    const cbs = { onRoom: (r) => this.onRoom(r), onSnap: (m) => this.onSnap(m), onError: (e) => { this.error = e; this.render(); }, onStatus: (s) => { this.status = s; this.render(); } };
    this.client = deps.clientFactory ? deps.clientFactory(cbs) : new KartRoomClient(cbs);
  }

  get me() { return this.room?.players.find((p) => p.id === this.room.me) ?? null; }
  get phase() { return this.room?.phase ?? null; }
  get racing() { return this.phase === 'racing' && this.me && !this.me.spectator; }
  get done() { return this.phase === 'finished' || !!(this.me && (this.me.finished || this.me.dnf)); }

  async reset() {
    this.error = '';
    if (!this.deps.member()) { this.error = '로그인한 주민만 멀티 레이스를 할 수 있어요'; this.render(); return; }
    if (!this.room) { try { const mine = await this.client.mine(); if (mine?.id) this.client.connect(mine); } catch { /* 없음 */ } }
    if (!this.room) await this.refresh();
    this.render();
  }

  async refresh() { try { this.list = await this.client.list(); } catch (e) { this.error = e?.message || '방 목록을 못 불러왔어요'; } this.render(); }
  async create(kind) {
    try { await this.client.create({ kind, track: this.game.trackId, capacity: 4, modelCode: kind === 'FRIENDLY' ? this.deps.modelCode?.() : null }); }
    catch (e) { this.error = e?.message || '방을 못 만들었어요'; this.render(); }
  }
  async join(id) {
    try { await this.client.join(id, { modelCode: this.deps.modelCode?.() }); }
    catch (e) { this.error = e?.message || '참가하지 못했어요'; this.render(); }
  }
  async leave() { await this.client.leave(); this.room = null; this.buffers.clear(); await this.refresh(); }

  onRoom(room) {
    const before = this.room?.phase;
    if (this.room?.id !== room.id) this.lastEvent = Math.max(0, ...(room.events ?? []).map((e) => e.id)); // 새 방: 지난 이벤트는 건너뜀
    this.room = room;
    if (this.game.race && room.track !== this.game.race.track.id) { this.game.switchTrack?.(room.track); return; }
    // 19단계 아이템전: 새 서버 이벤트만 한 번씩 (id 오름차순)
    const names = Object.fromEntries(room.players.map((p) => [p.id, p.nickname]));
    for (const e of room.events ?? []) if (e.id > (this.lastEvent ?? 0)) { this.lastEvent = e.id; this.game.multiItem?.(e, room.me, names); }
    this.clockSkew = room.serverTime - Date.now();
    const st = room.serverTime / 1000;
    for (const p of room.players) {
      if (p.id === room.me) continue;
      if (!this.buffers.has(p.id)) this.buffers.set(p.id, new InterpBuffer());
      this.buffers.get(p.id).push({ t: st, x: p.x, z: p.z, h: p.h, v: p.v });
    }
    if (before !== room.phase && (room.phase === 'countdown' || room.phase === 'racing')) this.game.multiPlace?.(this.me);
    this.render();
  }

  onSnap(m) { this.game.multiSnap?.(m); this.snaps = (this.snaps || 0) + 1; }

  // kart.js step 에서 프레임마다 (달리는 중일 때만 보고)
  useItem() { if (this.racing && this.room?.kind === 'ITEM' && this.me?.item) this.client.useItem(); }

  report(dt, kart) { if (!this.racing || this.me?.finished) return; const msg = this.reporter.tick(dt, kart); if (msg) this.client.position(msg); }

  // 다른 카트 자세 (서버 시각 − 100ms)
  remotePoses() {
    const t = (Date.now() + this.clockSkew) / 1000 - MULTI.interpDelay, out = [];
    for (const p of this.room?.players ?? []) {
      if (p.id === this.room.me || p.spectator || p.left) continue;
      const s = this.buffers.get(p.id)?.sample(t);
      if (s) out.push({ id: p.id, nickname: p.nickname, ...s });
    }
    return out;
  }

  // 내 출발 칸 자세 (서버 slot)
  startPose(track) { const slot = Math.max(0, this.me?.slot ?? 0); return gridPoses(track, slot + 1)[slot]; }

  hud() {
    const r = this.room, me = this.me;
    if (!r) return null;
    const left = Math.max(0, MULTI.duration - (r.elapsed || 0));
    return { phase: r.phase, rank: me?.rank || 1, lap: Math.min(3, (me?.lap ?? 0) + 1), timeLeft: left, countdown: r.countdown,
      rankText: `${me?.spectator ? '관전' : `${me?.rank || '-'}위`} / ${r.players.filter((p) => !p.spectator).length}명${r.kind === 'ITEM' ? ` · ${me?.item ? `${ITEM_LABEL[me.item] ?? me.item} (Q)` : '아이템 없음'}${me?.shield ? ' · 🛡️' : ''}` : ''}` };
  }

  results() {
    return (this.room?.players ?? []).filter((p) => !p.spectator).sort((a, b) => (a.rank || 9) - (b.rank || 9))
      .map((p) => [`${p.rank}위 ${p.nickname}${p.id === this.room.me ? ' (나)' : ''}`, p.finished ? `${p.finishTime.toFixed(2)}초` : 'DNF']);
  }

  // 대기실 DOM (카트 옵션 줄 안 · 한 번 만들고 다시 그림)
  mount(container) { this.el = document.createElement('div'); this.el.className = 'kart-multi'; this.el.id = 'kartMulti'; container.appendChild(this.el); this.render(); }
  render() {
    const el = this.el;
    if (!el) return;
    const btn = (label, fn, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.className = `btn small ${cls}`; b.textContent = label; b.onclick = () => { b.blur(); fn(); }; return b; };
    el.replaceChildren();
    const line = (text, cls = '') => { const d = document.createElement('div'); d.className = cls; d.textContent = text; el.appendChild(d); return d; };
    if (this.error) line(this.error, 'kart-multi-error');
    const r = this.room;
    if (!r) {
      if (!this.deps.member()) return;
      const row = document.createElement('div'); row.className = 'kart-multi-row';
      row.append(btn('랭킹전 방 만들기', () => this.create('RANKED'), 'green'), btn('친선전 방 만들기', () => this.create('FRIENDLY')), btn('아이템전 방 만들기', () => this.create('ITEM')), btn('새로고침', () => this.refresh()));
      el.appendChild(row);
      for (const it of this.list) {
        const row2 = document.createElement('div'); row2.className = 'kart-multi-row';
        const t = TRACK_DEFS.find((d) => d.id === it.track)?.name ?? it.track;
        row2.append(document.createTextNode(`${it.name} · ${t} · ${ROOM_KINDS[it.kind] ?? it.kind} · ${it.players}/${it.capacity} · ${PHASE_LABEL[it.phase]}`), btn(it.phase === 'waiting' ? '참가' : '관전', () => this.join(it.id)));
        el.appendChild(row2);
      }
      if (!this.list.length) line('열린 방이 없어요. 방을 만들어 친구를 불러 보세요', 'sub');
      return;
    }
    const t = TRACK_DEFS.find((d) => d.id === r.track)?.name ?? r.track;
    line(`${r.name} · ${t} · ${ROOM_KINDS[r.kind] ?? r.kind} · ${PHASE_LABEL[r.phase]}${this.status === 'offline' ? ' · 다시 연결 중…' : ''}`, 'kart-multi-title');
    for (const p of r.players) line(`${p.id === r.host ? '👑 ' : ''}${p.nickname}${p.id === r.me ? ' (나)' : ''}${p.spectator ? ' · 관전' : p.ready ? ' · 준비 완료' : ' · 준비 전'}${p.connected ? '' : ' · 연결 끊김'}${r.kind === 'FRIENDLY' && !p.spectator ? ` · 성능 ×${p.factor}` : ''}`, 'kart-multi-player');
    const row = document.createElement('div'); row.className = 'kart-multi-row';
    if (r.phase === 'waiting' && this.me && !this.me.spectator) {
      row.append(btn(this.me.ready ? '준비 취소' : '준비', () => this.client.ready(!this.me.ready), this.me.ready ? '' : 'green'));
      if (r.host === r.me) row.append(btn('출발', () => this.client.start(), 'green'));
    }
    if (r.phase !== 'racing') row.append(btn('방 나가기', () => this.leave()));
    el.appendChild(row);
  }

  dispose() { this.client.close(); this.el?.remove(); this.el = null; }
}

// 서버 자리로 내 카트를 옮김 (출발 칸 · snap)
export function placeKart(race, k, pose) {
  k.position.x = pose.x; k.position.z = pose.z; k.prevPosition.x = pose.x; k.prevPosition.z = pose.z;
  if (pose.heading != null) k.heading = pose.heading;
  k.velocity.x = 0; k.velocity.z = 0;
  const p = project(race.track, k.position, null); k.trackIndex = p.index; k.lateral = p.lateral; k.s = p.s;
}
