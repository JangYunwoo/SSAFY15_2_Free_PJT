// ============================================================
//  🏗️ 협동 건설 퀘스트 (docs/designs/coop-build-quest.md)
//  - 공사 현장 E → 참가(서버 REST) → 대기 · 준비 → 서버가 시작
//  - 판 안: 자재 줍기(E) → 납품함(E) → 조립대에서 E 길게 누르기 (끝 판정은 서버 틱)
//  - 서버는 바뀔 때마다 판 전체(coop)를 섬 소켓으로 보냄 → 여기서는 덮어쓰기만
//  - 건물 모습은 현장 완공도 단계(빈 터 · 골조 · 완공). 손님도 보임
// ============================================================
import * as THREE from 'three';
import { box, makeSign, mat } from './world.js';
import { ui, toast } from './ui.js';
import { sfx } from './sfx.js';
import { coopApi } from '../api/coopApi.js';
import { HOLD_CANCEL_MOVE, STAGE_NAMES, holdProgress, panelView, promptBlocked, sitePrompt } from './coopRules.js';

const SITE_POLL_MS = 8000;

export class CoopSites {
  // net: IslandNet (send) · save: 회원 여부 · 벨 잔액
  constructor({ world, net, save }) {
    this.world = world; this.net = net; this.save = save;
    this.sites = [];          // 서버가 준 현장 (배치 · 완공도 · 지금 판 요약)
    this.online = false;      // 현장 목록을 받았는가 (서버 연결)
    this.session = null;      // 내가 참여 중인 판 (서버 판 그대로)
    this.offset = 0;          // 서버 시각 - 내 시각
    this.hold = null;         // 조립 홀드 { slot, x, z }
    this.leaving = false;
    this.lastPoll = 0;
    this.groups = new Map();  // siteId → { root, stages[], materials: Map, slots[] }
    this.dynamic = [];        // 판 안 상호작용 (자재 · 납품함 · 조립대)
    this.statics = [];        // 현장 입구 E
    this.refresh();
  }

  get member() { return this.save.member && this.save.authenticated; }
  get myId() { return this.save.playerId; }
  mine(siteId) { return !!this.session && this.session.siteId === siteId && ['WAITING', 'READY', 'PLAYING', 'FINISHED'].includes(this.session.status); }

  // ---------- 서버 ----------

  async refresh() {
    this.lastPoll = performance.now();
    try {
      const r = await coopApi.sites();
      this.online = true;
      this.sites = r?.items || [];
      for (const s of this.sites) this.build(s);
    } catch { this.online = false; }
  }

  // 새로고침 · 섬 재접속 뒤: 내가 참여 중인 판이 있으면 다시 보여 줌
  async resume() {
    if (!this.member) { this.setSession(null); return; }
    try { this.setSession(await coopApi.me()); } catch { /* 서버 꺼짐: 그대로 */ }
  }

  receive(m) {
    switch (m.t) {
      case 'coop': this.setSession(m.session); break;
      case 'coop.denied': sfx.miss(); toast(m.message); break;
      case 'coop.reward':
        sfx.coin(); toast(`🏗️ 공사 보상 ${m.amount.toLocaleString()}벨을 받았어요!`);
        this.save.setCoins(m.coinBalance);
        break;
      case 'coop.site': {
        const s = this.sites.find((x) => x.siteId === m.siteId);
        if (s) { Object.assign(s, { progress: m.progress, maxProgress: m.maxProgress, stage: m.stage }); this.build(s); }
        if (m.stageUp) { sfx.gold(); toast(`🏗️ ${s?.name || '공사 현장'}이 ${STAGE_NAMES[m.stage]} 단계가 됐어요!`); }
        break;
      }
      case 'coop.recruit':
        if (!this.mine(m.siteId)) toast(`🏗️ ${m.name}에서 ${m.by}님이 일꾼을 모집해요! (2~4명)`);
        this.refresh();
        break;
      default:
    }
  }

  setSession(session) {
    const prev = this.session;
    if (!session || session.status === 'CANCELLED') session = null;
    this.session = session;
    if (session) this.offset = session.serverNow - Date.now();
    if (prev?.status !== 'PLAYING' && session?.status === 'PLAYING') { sfx.go(); toast('공사 시작! 자재를 주워 납품함에 넣고, 조립대에서 E를 길게 눌러요'); }
    if (prev?.status === 'PLAYING' && session?.status === 'FINISHED') sfx.end();
    if (session?.status !== 'PLAYING') this.hold = null;
    else if (this.hold && !session.slots?.some((s) => s.by === this.myId)) this.hold = null;
    const site = this.sites.find((s) => s.siteId === (session?.siteId || prev?.siteId));
    if (site) this.drawSession(site);
    this.rebuildInteractables();
    this.publish();
  }

  publish() {
    const v = panelView(this.session, this.myId, this.offset);
    const site = this.sites.find((s) => s.siteId === v?.siteId);
    ui.set({ coop: v ? { ...v, siteName: site?.name || '공사 현장', holding: !!this.hold } : null });
  }

  // ---------- 화면 버튼 (CoopPanel) ----------

  async ready(on) {
    try { this.setSession(await coopApi.ready(on)); } catch (e) { toast(e.message); }
  }

  async leave() {
    if (this.leaving) return;
    this.leaving = true;
    try { await coopApi.leave(); } catch (e) { if (e.status !== 404) toast(e.message); }
    finally { this.leaving = false; }
    this.setSession(null);
    this.refresh();
  }

  close() { // 결과 창 닫기
    this.setSession(null);
    this.refresh();
  }

  // ---------- E ----------

  async interact(it) {
    if (it.kind === 'coop') {
      const site = this.sites.find((s) => s.siteId === it.siteId);
      const who = { online: this.online, member: this.member, mine: this.mine(it.siteId) };
      if (!this.online) { sfx.miss(); toast('서버에 연결되면 공사에 참여할 수 있어요'); this.refresh(); return; }
      if (!this.member) { sfx.miss(); toast('공사는 로그인한 주민만 참여할 수 있어요'); return; }
      if (who.mine) { sfx.click(); toast('공사 창은 화면 위쪽에 있어요'); return; }
      if (promptBlocked(site, who)) { sfx.miss(); return; }
      sfx.open();
      try { this.setSession(await coopApi.join(it.siteId)); toast('공사에 참여했어요! 모두 준비하면 시작해요'); }
      catch (e) { sfx.miss(); toast(e.message); this.refresh(); }
      return;
    }
    if (it.kind === 'coopPick') this.net.send({ t: 'coop.pick', id: it.materialId });
    if (it.kind === 'coopDeliver') { sfx.click(); this.net.send({ t: 'coop.deliver' }); }
    if (it.kind === 'coopAssemble') {
      this.hold = { slot: it.slot, x: it.px, z: it.pz };
      this.net.send({ t: 'coop.assemble', slot: it.slot });
      this.publish();
    }
  }

  // E 를 뗌 → 조립 그만 (서버가 이미 끝냈으면 서버에서 무시)
  release() {
    if (!this.hold) return;
    this.hold = null;
    this.net.send({ t: 'coop.assembleCancel' });
    this.publish();
  }

  // ---------- 매 프레임 ----------

  update(dt, pos) {
    const now = Date.now();
    // E 알약 문구 (현장 판 요약은 가끔 새로)
    for (const it of this.statics) {
      const site = this.sites.find((s) => s.siteId === it.siteId);
      it.label = sitePrompt(site, { online: this.online, member: this.member, mine: this.mine(it.siteId) }, now + this.offset);
    }
    if (performance.now() - this.lastPoll > SITE_POLL_MS && this.statics.some((it) => Math.hypot(it.x - pos.x, it.z - pos.z) < 15)) this.refresh();
    // 홀드 중 움직이면 취소
    if (this.hold && Math.hypot(pos.x - this.hold.x, pos.z - this.hold.z) > HOLD_CANCEL_MOVE) this.release();
    const s = this.session;
    if (s) {
      const site = this.sites.find((x) => x.siteId === s.siteId);
      // 대기 중 현장을 벗어나면 자동으로 나감
      if (site && (s.status === 'WAITING' || s.status === 'READY') && Math.hypot(pos.x - site.x, pos.z - site.z) > site.zoneRadius) {
        toast('공사 현장을 벗어나서 대기에서 나왔어요');
        this.leave();
      }
      if (site) this.animate(site, now);
      if ((this._tick = (this._tick || 0) + dt) > 0.25) { this._tick = 0; this.publish(); }
    }
  }

  // ---------- 상호작용 목록 ----------

  rebuildInteractables() {
    const list = this.world.interactables;
    for (const it of this.dynamic) { const i = list.indexOf(it); if (i >= 0) list.splice(i, 1); }
    this.dynamic = [];
    const s = this.session;
    if (!s || s.status !== 'PLAYING') return;
    const site = this.sites.find((x) => x.siteId === s.siteId);
    const me = s.players.find((p) => p.playerId === this.myId);
    if (!site || !me || me.left !== 'NONE') return;
    const r = site.reach || 1.2;
    if (me.carry < 3) for (const m of s.materials || []) this.dynamic.push({ x: m.x, z: m.z, r, label: '자재 줍기', kind: 'coopPick', materialId: m.id });
    if (me.carry > 0) this.dynamic.push({ x: site.bin.x, z: site.bin.z, r, label: `납품함에 넣기 (${me.carry}개)`, kind: 'coopDeliver' });
    (site.slots || []).forEach((p, i) => {
      const busy = s.slots?.[i]?.by;
      if (busy && busy !== this.myId) return;
      this.dynamic.push({ x: p.x, z: p.z, r, label: busy ? '조립 중… E를 누르고 있어요' : `조립하기 (E 길게 · 재고 ${s.stock}개)`, kind: 'coopAssemble', slot: i, px: p.x, pz: p.z });
    });
    list.push(...this.dynamic);
  }

  // ---------- 그리기 ----------

  build(site) {
    let g = this.groups.get(site.siteId);
    if (!g) {
      const root = new THREE.Group();
      root.position.set(site.x, this.world.groundY(site.x, site.z), site.z);
      this.world.scene.add(root);
      const sign = makeSign(site.name); sign.position.set(0, 0, 3.3); root.add(sign);
      // 울타리 (뒤 · 양옆)
      for (const [w, d, x, z] of [[8.2, 0.08, 0, -3], [0.08, 6, -4.1, 0], [0.08, 6, 4.1, 0]]) box(w, 0.5, d, '#f2c14e', x, 0.25, z, root);
      const bin = box(1.1, 0.7, 0.8, '#3f7fbf', site.bin.x - site.x, 0.35, site.bin.z - site.z, root);
      bin.add(box(1.15, 0.08, 0.85, '#2b5f91', 0, 0.38, 0));
      const slots = (site.slots || []).map((p) => {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 20), mat('#d9d2c3'));
        pad.position.set(p.x - site.x, 0.03, p.z - site.z); root.add(pad);
        const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.08, 20), mat('#6fcf6a'));
        fill.position.y = 0.02; fill.scale.set(0.001, 1, 0.001); pad.add(fill);
        return fill;
      });
      const stages = [stageLot(), stageFrame(), stageHouse()];
      for (const st of stages) { st.position.set(0, 0, -1.6); root.add(st); }
      g = { root, stages, slots, materials: new Map() };
      this.groups.set(site.siteId, g);
      const it = { x: site.x, z: site.z + 3.1, r: 2.2, label: '', kind: 'coop', siteId: site.siteId };
      this.statics.push(it); this.world.interactables.push(it);
    }
    g.stages.forEach((st, i) => { st.visible = i === (site.stage || 0); });
  }

  drawSession(site) {
    const g = this.groups.get(site.siteId);
    if (!g) return;
    const s = this.session?.siteId === site.siteId && this.session.status === 'PLAYING' ? this.session : null;
    const keep = new Set((s?.materials || []).map((m) => m.id));
    for (const [id, mesh] of g.materials) if (!keep.has(id)) { g.root.remove(mesh); g.materials.delete(id); }
    for (const m of s?.materials || []) {
      if (g.materials.has(m.id)) continue;
      const plank = box(0.7, 0.16, 0.28, '#c8894f', m.x - site.x, 0.12, m.z - site.z, g.root);
      plank.add(box(0.7, 0.16, 0.28, '#b07a45', 0, 0.16, 0));
      g.materials.set(m.id, plank);
    }
    if (!s) g.slots.forEach((f) => f.scale.set(0.001, 1, 0.001));
  }

  animate(site, now) {
    const g = this.groups.get(site.siteId);
    const s = this.session;
    if (!g || s?.status !== 'PLAYING') return;
    g.slots.forEach((fill, i) => {
      const p = Math.max(0.001, holdProgress(s.slots?.[i], this.offset, now));
      fill.scale.set(p, 1, p);
    });
    const t = now / 400;
    for (const mesh of g.materials.values()) mesh.position.y = 0.12 + Math.sin(t + mesh.position.x) * 0.04;
  }
}

// 0단계 빈 터: 흙바닥 · 말뚝 · 줄
function stageLot() {
  const g = new THREE.Group();
  box(3.2, 0.04, 2.2, '#a37b52', 0, 0.02, 0, g);
  for (const [x, z] of [[-1.5, -1], [1.5, -1], [-1.5, 1], [1.5, 1]]) box(0.1, 0.6, 0.1, '#e9e3d5', x, 0.3, z, g);
  box(3.0, 0.03, 0.03, '#e2574c', 0, 0.5, -1, g); box(3.0, 0.03, 0.03, '#e2574c', 0, 0.5, 1, g);
  return g;
}

// 1단계 골조: 기둥 · 보
function stageFrame() {
  const g = new THREE.Group();
  box(3.2, 0.12, 2.2, '#c9c4b8', 0, 0.06, 0, g);
  for (const [x, z] of [[-1.4, -0.9], [1.4, -0.9], [-1.4, 0.9], [1.4, 0.9], [0, -0.9], [0, 0.9]]) box(0.16, 1.9, 0.16, '#9aa3ad', x, 1.0, z, g);
  for (const y of [1.0, 1.9]) { box(3.0, 0.12, 0.12, '#7e8892', 0, y, -0.9, g); box(3.0, 0.12, 0.12, '#7e8892', 0, y, 0.9, g); box(0.12, 0.12, 1.9, '#7e8892', -1.4, y, 0, g); box(0.12, 0.12, 1.9, '#7e8892', 1.4, y, 0, g); }
  return g;
}

// 2단계 완공: 동네 사랑방
function stageHouse() {
  const g = new THREE.Group();
  box(3.2, 0.14, 2.2, '#c9c4b8', 0, 0.07, 0, g);
  box(3.0, 1.8, 2.0, '#f4e6cf', 0, 1.0, 0, g);
  box(3.4, 0.25, 2.4, '#b2483c', 0, 2.0, 0, g);
  box(2.6, 0.5, 1.8, '#c95a4b', 0, 2.35, 0, g);
  box(0.7, 1.1, 0.06, '#7a5233', 0, 0.6, 1.02, g);
  for (const x of [-0.95, 0.95]) box(0.6, 0.5, 0.06, '#bfe6fa', x, 1.15, 1.02, g);
  return g;
}

