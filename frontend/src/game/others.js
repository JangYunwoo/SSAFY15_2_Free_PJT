// ============================================================
//  다른 주민들 (멀티플레이)
//  - 서버가 0.1초마다 보내 주는 위치를 0.15초 늦게 따라가며 부드럽게 보여 줌 (보간)
//  - 머리 위 이름표 · 채팅 말풍선은 DOM(#nameTags)으로 그림 (글씨가 또렷하게)
//    휘는 지평선 셰이더와 같은 식으로 화면 위치를 계산해서 캐릭터 머리에 딱 붙음
//  - 가게 안 · 미니게임 · 열차 안에 있는 주민은 섬에서 안 보임 (주민 목록엔 나옴)
//  - 주민의 차(서버가 확인한 AI 차 또는 기본 차)도 같은 식으로 따라감. 주인이 가게에 들어가도 세워 둔 차는 섬에 보임
//    주민이 나가면(leave · 연결 끊김 · 다시 접속) 차도 같이 지움 → 유령 차가 남지 않음
//  - 주민이 그린 탈것을 소환 중이면(dv) 그 몸통으로 그림 (RemoteCar.setDrawn)
//  - 친구 차에 동승 중인 주민(on = 운전자 id)은 숨기고, 운전자 이름표를 "🚗 운전자 · 동승자" 로 합침 (rideAlong.js)
//  - 로그인 주민은 vk(보이스 identity = player:<uuid>)를 가짐
//  - id 는 공개 번호: 다시 붙어도 같음 (서버 다듬기 S1). 탭을 숨긴 주민(aw · away)은 이름표 앞에 💤
// ============================================================
import * as THREE from 'three';
import { Avatar } from './character.js';
import { makeTaxiBoat } from './watertaxi.js';
import { ACTOR, PERSON } from './seoulMap.js';
import { U } from './toon.js';
import { ui } from './ui.js';
import { ModelCache, RemoteCar, lerpCar } from './remoteCars.js';
import { isRace, sameRaceSpace } from './raceSpace.js';
import { racingTitleOf } from './racingTitles.js';
import { bindReport } from './reportTarget.js';

const DELAY = 150;          // ms: 이만큼 지난 위치를 보여 줌
const SNAP = 12;            // 한 번에 이만큼 넘게 움직이면 순간이동(택시·지하철)으로 보고 바로 옮김
const NAME_FAR = 42, BUBBLE_FAR = 70, HIDE_FAR = 130;
const BUBBLE_SECS = 6, EMOTE_SECS = 2.6, NPC_BUBBLE_SECS = 8;
export const EMOTES = { wave: '👋', heart: '❤️', laugh: '😆', wow: '❗' };
const SEEN_ON_ISLAND = new Set(['world', 'tour', 'boat']);

const v3 = new THREE.Vector3();

export class Others {
  // where(place, x, z): 주민 목록에 보여 줄 "어디에 있는지" 글자
  constructor(world, layer, { where }) {
    this.world = world; this.layer = layer; this.where = where;
    this.list = new Map();
    this.me = { id: null, name: '', tag: null };
    this.listT = 0; this.listKey = '';
    this.models = new ModelCache(); // 차 GLB 는 id 당 한 번만 받음 (다시 접속해도 그대로 씀)
    this.npcTags = new Map(); // LLM NPC 말풍선: code → { tag, pos() }
  }

  // ---------- 서버 메시지 ----------
  welcome(m, myName) {
    this.clear();
    this.me.id = m.you; this.me.name = myName;
    this.me.tag = this.makeTag('', true);
    for (const p of m.players) this.add(p);
    this.publish(true);
  }
  add(p) {
    if (this.list.has(p.id)) this.remove(p.id);
    const r = { id: p.id, name: p.name, member: p.m || null, vk: p.vk || null, look: p.look, buf: [], anim: 'idle', place: 'world', waveUntil: 0, boat: null, away: !!p.aw };
    r.av = this.makeAvatar(p.look);
    r.tag = this.makeTag(p.name);
    if (r.member) { // 🚨 회원의 말풍선: 오른쪽 클릭 · 길게 누르기 → 신고
      r.tag.el.classList.add('reportable');
      bindReport(r.tag.bubble, () => (r.tag.bubble.textContent ? { id: r.id, name: r.name } : null));
    }
    r.car = new RemoteCar(this.world.scene, this.models);
    r.car.setVehicle(p.v ?? null);
    r.car.setDrawn(p.dv ?? null);
    this.list.set(p.id, r);
    this.push(r, p);
    this.publish(true);
  }
  remove(id) {
    const r = this.list.get(id);
    if (!r) return;
    r.av.dispose(); r.tag.el.remove(); r.car.dispose();
    if (r.boat) this.world.scene.remove(r.boat);
    this.list.delete(id);
    this.publish(true);
  }
  state(ps) { for (const p of ps) { const r = this.list.get(p.id); if (r) this.push(r, p); } }
  look(id, look) {
    const r = this.list.get(id);
    if (!r) return;
    const { position, rotation } = r.av.root;
    const pos = position.clone(), ry = rotation.y;
    r.av.dispose();
    r.look = look; r.av = this.makeAvatar(look);
    r.av.root.position.copy(pos); r.av.root.rotation.y = ry;
  }
  // 자리 비움 💤 (그 주민 탭이 뒤로 감). 모르는 주민이면 무시
  away(id, on) { const r = this.list.get(id); if (r) { r.away = !!on; this.publish(true); } }
  // 주민이 탈 차를 바꿈 (v: { id, glb, tpl } 또는 null = 기본 차). 모르는 주민이면 무시
  vehicle(id, v) { this.list.get(id)?.car.setVehicle(v ?? null); }
  // 주민이 그린 탈것을 소환 · 내림 · 꾸밈 (dv: { id, r } 또는 null). 모르는 주민이면 무시
  drawn(id, dv) { this.list.get(id)?.car.setDrawn(dv ?? null); }
  // 주민 차 외형만 바뀜 { residentId, vehicleAssetId, app }. 그 주민이 지금 그 차를 탈 때 · 더 새 리비전일 때만 (RemoteCar.setAppearance)
  appearance(m) { return this.list.get(m?.residentId)?.car.setAppearance(m.vehicleAssetId, m.app) ?? false; }
  chat(id, text) { this.bubble(id, text, BUBBLE_SECS, false); }
  emote(id, e) {
    this.bubble(id, EMOTES[e] || '❗', EMOTE_SECS, true);
    const r = this.list.get(id);
    if (r && e === 'wave') r.waveUntil = performance.now() + EMOTE_SECS * 1000;
  }
  clear() {
    for (const id of [...this.list.keys()]) this.remove(id);
    this.me.tag?.el.remove();
    this.me = { id: null, name: '', tag: null };
    this.publish(true);
  }

  // ---------- 그리기 ----------
  makeAvatar(look) {
    const av = new Avatar(look, { height: 1.7 });
    av.root.visible = false;
    av.root.scale.setScalar(PERSON); // 내 캐릭터와 같은 크기
    this.world.scene.add(av.root);
    return av;
  }
  makeTag(name, mine = false) {
    const el = document.createElement('div');
    el.className = `ntag${mine ? ' mine' : ''}`;
    const bubble = document.createElement('div'); bubble.className = 'nbubble';
    const label = document.createElement('div'); label.className = 'nname'; label.textContent = name;
    el.append(bubble, label);
    if (mine) label.remove();
    this.layer?.appendChild(el);
    return { el, bubble, label, until: 0 };
  }
  // LLM NPC 대사를 그 NPC 머리 위 말풍선으로 (다른 주민이 말을 걸었을 때 근처에서 보임). pos() → 지금 NPC 자리
  npcSay(code, text, pos) {
    let n = this.npcTags.get(code);
    if (!n) { n = { tag: this.makeTag('', true), pos }; this.npcTags.set(code, n); }
    n.pos = pos;
    n.tag.bubble.textContent = text;
    n.tag.bubble.classList.remove('emoji', 'pop'); void n.tag.bubble.offsetWidth; n.tag.bubble.classList.add('pop');
    n.tag.until = performance.now() + NPC_BUBBLE_SECS * 1000;
  }
  bubble(id, text, secs, emoji) {
    const tag = id === this.me.id ? this.me.tag : this.list.get(id)?.tag;
    if (!tag) return;
    tag.bubble.textContent = text;
    tag.bubble.classList.toggle('emoji', emoji);
    tag.bubble.classList.remove('pop'); void tag.bubble.offsetWidth; tag.bubble.classList.add('pop');
    tag.until = performance.now() + secs * 1000;
  }

  push(r, p) {
    const now = performance.now(), last = r.buf[r.buf.length - 1];
    if (last && Math.hypot(p.x - last.x, p.z - last.z) > SNAP) r.buf.length = 0;
    // 한동안 가만히 있다가 움직이면, 멈춰 있던 자리에서부터 걸어가게 점 하나 더 넣음
    else if (last && now - last.t > 300) r.buf.push({ ...last, t: now - 100 });
    // 차 자리 { x, z, h, d } · null 이면 차 없음 · 예전 서버처럼 car 가 아예 없으면 직전 값 그대로
    const c = 'car' in p ? p.car : (last?.c ?? null);
    r.buf.push({ t: now, x: p.x, y: p.y, z: p.z, yaw: p.yaw, c: c && [c.x, c.z, c.h].every(Number.isFinite) ? c : null });
    if (r.buf.length > 24) r.buf.splice(0, r.buf.length - 24);
    if (p.a) r.anim = p.a;
    if (p.pl) r.place = p.pl;
    if ('on' in p) r.on = p.on ?? null;
  }

  sample(r, now) {
    const b = r.buf, rt = now - DELAY;
    if (!b.length) return null;
    if (rt <= b[0].t) return b[0];
    for (let i = 1; i < b.length; i++) {
      if (b[i].t >= rt) {
        const a = b[i - 1], c = b[i], k = (rt - a.t) / Math.max(1, c.t - a.t);
        if (i > 2) b.splice(0, i - 2);
        return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k, z: a.z + (c.z - a.z) * k, yaw: c.yaw, c: lerpCar(a.c, c.c, k) };
      }
    }
    return b[b.length - 1];
  }

  // show: 섬 화면일 때만 true · me: 내 위치(내 말풍선용)
  update(dt, t, camera, { show, me, meVisible = true, space = null, scene = this.world.scene }) {
    const now = performance.now();
    this.layer?.classList.toggle('hidden', !show);
    camera.updateMatrixWorld();
    const riders = new Map(); // 운전자 id → 동승자 이름
    for (const r of this.list.values()) if (r.on) riders.set(r.on, r.name);
    for (const r of this.list.values()) {
      const s = this.sample(r, now), root = r.av.root;
      r.carNow = s?.c ?? null;
      if (root.parent !== scene) scene.add(root);
      root.scale.setScalar(space ? 1 : r.place === 'boat' ? ACTOR : PERSON); // 수상택시 안은 지붕 아래로 (내 캐릭터와 같게)
      const onIsland = space ? r.place === `space:${space}` : sameRaceSpace(me?.place, r.place) ?? SEEN_ON_ISLAND.has(r.place);
      if (s) root.position.set(s.x, s.y, s.z);
      const far = !me || Math.hypot(root.position.x - me.x, root.position.z - me.z) > HIDE_FAR;
      root.visible = show && onIsland && !!s && !far;
      r.av.setRiderHidden(!!s?.c?.d || !!r.on);   // 차를 타고 가는 중(car.d) · 동승 중(on)이면 차만 보이게 · 내리면 바로 다시
      if (root.visible) {
        const moving = r.anim === 'walk' || r.anim === 'run';
        r.av.animate(dt, t, { moving, run: r.anim === 'run', air: r.anim === 'air', yaw: s.yaw, wave: now < r.waveUntil && !moving, fidget: true });
      }
      this.boatFor(r, root.visible && r.place === 'boat', s);
      this.carFor(r, show && !space && (sameRaceSpace(me?.place, r.place) ?? !isRace(r.place)), s?.c, me);
      const title = racingTitleOf(r.member); // 레이싱 리그 칭호 (시즌 챔피언 · 오늘의 서킷 왕)
      const label = (r.away ? '💤 ' : '') + (title ? `${title} · ` : '') + (riders.has(r.id) ? `🚗 ${r.name} · ${riders.get(r.id)}` : r.name);
      if (r.tag.label.textContent !== label) r.tag.label.textContent = label;
      // 다른 주민 차에 탄 동승자는 운전자 이름표에 합쳐 보여 줌 (내 차에 탔으면 그대로 따로)
      this.placeTag(r.tag, root.position, camera, root.visible && !(r.on && this.list.has(r.on)), now, me, !!space);
    }
    if (this.me.tag) this.placeTag(this.me.tag, me, camera, show && meVisible, now, me, !!space);
    for (const n of this.npcTags.values()) this.placeTag(n.tag, n.pos(), camera, show && !space, now, me);
    this.listT -= dt;
    if (this.listT <= 0) { this.listT = 0.5; this.publish(false, me); }
  }

  boatFor(r, on, s) {
    if (on && !r.boat) { r.boat = makeTaxiBoat(); this.world.scene.add(r.boat); }
    if (!r.boat) return;
    r.boat.visible = on;
    if (on) {
      r.boat.position.set(s.x + Math.sin(s.yaw) * 0.55, s.y + 0.3, s.z + Math.cos(s.yaw) * 0.55);
      r.boat.rotation.set(0, r.av.root.rotation.y, 0);
    }
  }

  // 세워 둔 차 · 타고 가는 차: 땅 높이에 맞춰 그 방향으로
  carFor(r, show, c, me) {
    const car = r.car;
    car.root.visible = !!(show && c && me && Math.hypot(c.x - me.x, c.z - me.z) <= HIDE_FAR);
    if (car.root.visible) car.place(c.x, this.world.levelY ? this.world.levelY(c.x, c.z, car.root.position.y) : this.world.groundY(c.x, c.z), c.z, c.h); // 고가 진입로 밑·위 (city.js levelY)
  }

  // 같이 타기 (rideAlong.js): 지금 보이는 차 자리 { x, z, h } · 타기 후보 목록
  carOf(id) { return this.list.get(id)?.carNow ?? null; }
  rideCandidates() {
    const taken = new Set([...this.list.values()].map((r) => r.on).filter(Boolean));
    return [...this.list.values()].map((r) => ({ id: r.id, name: r.name, member: r.member, place: r.place, car: r.carNow, hasRider: taken.has(r.id) || !!r.on }));
  }

  // 장소 라벨의 "근처 주민 수" — 섬에 보이는 주민만
  countNear(x, z, hw, hd) {
    let n = 0;
    for (const r of this.list.values()) {
      const p = r.av.root.position;
      if (r.av.root.visible && Math.abs(p.x - x) < hw && Math.abs(p.z - z) < hd) n++;
    }
    return n;
  }

  placeTag(tag, pos, camera, visible, now, me, inside = false) {
    const talking = now < tag.until;
    const d = me && pos ? Math.hypot(pos.x - me.x, pos.z - me.z) : 0;
    const showName = visible && tag.label.isConnected && d < NAME_FAR;
    const showBubble = visible && talking && d < BUBBLE_FAR;
    if (!showName && !showBubble) { tag.el.style.display = 'none'; return; }
    // 휘는 지평선 셰이더와 같은 계산 (toon.js: mvPosition.y -= z² · uCurve)
    v3.set(pos.x, pos.y + 2.0 * (inside ? 1 : PERSON), pos.z).applyMatrix4(camera.matrixWorldInverse);
    if (v3.z > -0.5) { tag.el.style.display = 'none'; return; }
    if (!inside) v3.y -= v3.z * v3.z * U.uCurve.value;
    v3.applyMatrix4(camera.projectionMatrix);
    tag.el.style.display = '';
    tag.el.style.transform = `translate(${(v3.x * 0.5 + 0.5) * innerWidth}px, ${(-v3.y * 0.5 + 0.5) * innerHeight}px) translate(-50%, -100%)`;
    tag.el.style.opacity = d > NAME_FAR * 0.7 && !talking ? String(Math.max(0, 1 - (d - NAME_FAR * 0.7) / (NAME_FAR * 0.3))) : '';
    tag.label.style.display = showName ? '' : 'none';
    tag.bubble.style.display = showBubble ? '' : 'none';
  }

  // 주민 목록 (React 👥 창) — 바뀌었을 때만
  publish(force, me) {
    const rows = [];
    if (this.me.id) rows.push({ id: this.me.id, name: this.me.name, where: me ? this.where(me.place, me.x, me.z) : '', me: true });
    for (const r of this.list.values()) {
      const p = r.av.root.position;
      rows.push({ id: r.id, name: r.name, member: r.member, vk: r.vk, where: (r.away ? '💤 자리 비움 · ' : '') + this.where(r.place, p.x, p.z), shirt: r.look?.shirt });
    }
    const key = JSON.stringify(rows);
    if (!force && key === this.listKey) return;
    this.listKey = key;
    ui.set({ residents: rows });
    ui.merge('net', { count: rows.length });
  }

  // 🎙️ 보이스 거리 판정용: 로그인 주민만 (vk = 서버가 준 안정 identity). 보간된 지금 위치 · 있는 곳
  voiceRemotes() {
    const out = [];
    for (const r of this.list.values()) if (r.vk && r.buf.length) out.push({ id: r.id, vk: r.vk, x: r.av.root.position.x, z: r.av.root.position.z, place: r.place });
    return out;
  }

  // 미니맵 점
  dots() {
    const out = [];
    for (const r of this.list.values()) if (r.av.root.visible || (SEEN_ON_ISLAND.has(r.place) && r.buf.length)) out.push({ x: r.av.root.position.x, z: r.av.root.position.z, name: r.name });
    return out;
  }
}
