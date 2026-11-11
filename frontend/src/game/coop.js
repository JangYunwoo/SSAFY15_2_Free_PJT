// ============================================================
//  🏗️ 협동 건설 퀘스트 (docs/designs/coop-build-quest.md)
//  - 공사 현장 E → 참가(서버 REST) → 대기 · 준비 → 서버가 시작
//  - 별도 작업장: 자재 줍기(E) → 작업 지점에 직접 운반(E) → E 길게 조립
//  - 서버는 바뀔 때마다 판 전체(coop)를 섬 소켓으로 보냄 → 여기서는 덮어쓰기만
//  - 서울아레나 한 현장으로 통합하고 완공 6초 뒤 초기화. 손님도 같은 단계를 봄
// ============================================================
import * as THREE from 'three';
import { ui, toast } from './ui.js';
import { sfx } from './sfx.js';
import { coopApi } from '../api/coopApi.js';
import { holdMoved, acceptSession, constructionView, panelView, promptBlocked } from './coopRules.js';
import { ARENA_SITE, ARENA_ENTRY, buildCoopSiteExterior } from './coopSiteExterior.js';

const SITE_POLL_MS = 8000;

export class CoopSites {
  // net: IslandNet (send) · save: 회원 여부 · 냥 잔액
  constructor({ world, net, save, onSession=()=>{} }) {
    this.world = world; this.net = net; this.save = save;
    this.onSession=onSession;this.inside=false;
    this.sites = [];          // 서버가 준 현장 (배치 · 완공도 · 지금 판 요약)
    this.online = false;      // 현장 목록을 받았는가 (서버 연결)
    this.session = null;      // 내가 참여 중인 판 (서버 판 그대로)
    this.offset = 0;          // 서버 시각 - 내 시각
    this.hold = null;         // 조립 홀드 { slot, x, z }
    this.leaving = false;
    this.lastPoll = 0;
    this.groups = new Map();  // siteId → { root, dome }
    this.statics = [];        // 현장 입구 E
    this.sites=[{...ARENA_SITE}];
    this.build(this.sites[0]);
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
      const configured=(r?.items || []).find(s=>s.siteId===ARENA_SITE.siteId);
      this.configMismatch=!!configured&&(configured.x!==ARENA_SITE.x||configured.z!==ARENA_SITE.z);
      this.online = !!configured&&!this.configMismatch;
      const previous = this.sites;
      this.sites = [{...configured,...ARENA_SITE}].map(site => {
        const latest = previous.find(s => s.siteId === site.siteId)?.construction;
        if (latest?.serverNow > (site.construction?.serverNow || 0)) site.construction = latest;
        return site;
      });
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
      case 'coop.pose': this.onPose?.(m); break;
      case 'coop.denied': sfx.miss(); toast(m.message); break;
      case 'coop.timing':
        if(m.grade==='MISS'){this.hold=null;sfx.miss();toast('미스! 자재는 그대로예요. 다시 도전해요');}
        else{sfx.coin();toast(m.grade==='PERFECT'?'퍼펙트! 크레인 지원 충전 +1 (최대 2회)':'굿! 시공 성공');}
        this.publish();break;
      case 'coop.boosted':sfx.go();toast('크레인 지원! 2초 동안 지붕 설치가 빨라져요');break;
      case 'coop.reward':
        sfx.coin(); toast(`🏗️ 공사 보상 ${m.amount.toLocaleString()}냥을 받았어요!`);
        this.save.setCoins(m.coinBalance);
        break;
      case 'coop.build': {
        const s = this.sites.find((x) => x.siteId === m.siteId);
        if (s && (m.construction?.serverNow || 0) >= (s.construction?.serverNow || 0)) s.construction = m.construction;
        break;
      }
      case 'coop.recruit':
        if (!this.mine(m.siteId)) toast(`🏗️ ${m.name}에서 ${m.by}님이 일꾼을 모집해요! (1~4명)`);
        this.refresh();
        break;
      default:
    }
  }

  setSession(session) {
    const prev = this.session;
    if(!acceptSession(session,prev,this.dismissedSessionId))return;
    if(session && !session.players?.some(p=>p.playerId===this.myId && p.left==='NONE'))session=null;
    if (!session || session.status === 'CANCELLED') session = null;
    this.session = session;
    if (session) this.offset = session.serverNow - Date.now();
    if (prev?.status !== 'PLAYING' && session?.status === 'PLAYING') { sfx.go(); toast(session.labGame?'협동 공사 시작! 자재 운반과 크레인·유리·지붕 작업을 함께 진행해요.':session.skillGame?'공사 시작! 자재 운반 → E로 조립 시작 → 초록에서 E / Space!':'공사 시작! 자재를 필요한 작업 지점으로 가져가 놓고 E를 길게 눌러요'); }
    if(prev?.phase!=='ROOF'&&session?.phase==='ROOF'&&session.status==='PLAYING'){this.hold=null;sfx.go();toast('마지막 단계! 앞쪽 작업 지점에서 E를 길게 눌러 지붕을 함께 올려요');}
    if(prev?.sessionId===session?.sessionId&&session?.status==='PLAYING'&&session.phase==='BUILD'&&session.buildStage&&session.buildStage.index!==prev.buildStage?.index){this.hold=null;sfx.go();toast(`${session.buildStage.index+1}/${session.buildStage.count} · ${session.buildStage.name} 시작! 완성한 부분은 유지돼요.`);}
    if (prev?.status === 'PLAYING' && session?.status === 'FINISHED') sfx.end();
    if (session?.status !== 'PLAYING') this.hold = null;
    else if (this.hold && !session.slots?.some((s) => s.by === this.myId)) this.hold = null;
    const site = this.sites.find((s) => s.siteId === (session?.siteId || prev?.siteId));
    if (site && session && session.serverNow >= (site.construction?.serverNow || 0)) {
      const finished = session.status === 'FINISHED';
      site.construction = { ...session, resetAt: finished && (session.outcome === 'SUCCESS'||session.completedRounds>0) ? session.resetAt : 0 };
    }
    this.publish();
    this.onSession(session);
  }

  publish() {
    const v = panelView(this.session, this.myId, this.offset);
    const site = this.sites.find((s) => s.siteId === v?.siteId);
    ui.set({ coop: v ? { ...v, siteName: `${site?.name || '공사 현장'}${this.inside?' · 작업장':''}`, holding: !!this.hold } : null });
  }

  // ---------- 화면 버튼 (CoopPanel) ----------

  async ready(on) {
    this.release();
    try { this.setSession(await coopApi.ready(on)); } catch (e) { toast(e.message); }
  }

  async shift(minutes){
    this.release();
    try{this.setSession(await coopApi.shift(minutes));}catch(e){toast(e.message);}
  }

  async leave() {
    this.release();
    if (this.leaving) return;
    this.leaving = true;
    try {
      const result=await coopApi.leave();
      if(result?.shiftMinutes){const mine=result.results?.find(r=>r.playerId===this.myId);if(mine)toast(result.outcome==='SHIFT_COMPLETE'?`근무 완료! ${mine.amount}냥 정산`:`중도 정산 ${mine.amount}냥 · 장기 근무 추가금 제외`);}
    } catch (e) { if (e.status !== 404) { toast(e.message);return; } }
    finally { this.leaving = false; }
    this.dismissedSessionId=this.session?.sessionId;
    this.setSession(null);
    this.refresh();
  }

  close() { // 결과 창 닫기
    this.dismissedSessionId=this.session?.sessionId;
    this.setSession(null);
    this.refresh();
  }

  // ---------- E ----------

  async interact(it) {
    if (it.kind === 'coop') {
      const site = this.sites.find((s) => s.siteId === it.siteId);
      const who = { online: this.online, member: this.member, mine: this.mine(it.siteId) };
      if (!this.online) { sfx.miss(); toast(this.configMismatch?'공사장 위치가 바뀌었어요. 백엔드 서버를 재시작해 주세요':'서버에 연결되면 공사에 참여할 수 있어요'); this.refresh(); return; }
      if (!this.member) { sfx.miss(); toast('공사는 로그인한 주민만 참여할 수 있어요'); return; }
      if (who.mine) { sfx.click(); toast('공사 창은 화면 위쪽에 있어요'); return; }
      if (promptBlocked(site, who)) { sfx.miss(); return; }
      sfx.open();
      try { this.setSession(await coopApi.join(it.siteId,!!it.team)); toast(it.team?'협동 공사에 참여했어요! 2~4명이 모여 모두 준비해 주세요':'참여했어요! 혼자 시작하거나 친구들과 함께 준비해 주세요'); }
      catch (e) { sfx.miss(); toast(e.message); this.refresh(); }
      return;
    }
    if (it.kind === 'coopPick') this.net.send({ t: 'coop.pick',sessionId:this.session?.sessionId,id: it.materialId });
    if (it.kind === 'coopDeliver') { sfx.click(); this.net.send({ t: 'coop.deliver',sessionId:this.session?.sessionId,slot:it.slot,task:it.task }); }
    if (it.kind === 'coopAssemble') {
      if(this.session?.skillGame&&this.session.phase!=='ROOF'&&this.session.slots?.some(s=>s.by===this.myId)){this.strike();return;}
      this.hold = { slot: it.slot, x: it.px, z: it.pz };
      this.net.send({ t: 'coop.assemble',sessionId:this.session?.sessionId,slot: it.slot, task: it.task });
      this.publish();
    }
  }

  // E 를 뗌 → 조립 그만 (서버가 이미 끝냈으면 서버에서 무시)
  release(fromInput=false) {
    if(fromInput&&this.session?.skillGame&&this.session.phase!=='ROOF')return;
    if (!this.hold) return;
    this.hold = null;
    this.net.send({ t: 'coop.assembleCancel',sessionId:this.session?.sessionId });
    this.publish();
  }

  strike(){
    if(this.session?.phase==='ROOF'){
      if(this.session.boostCharges>0&&this.session.slots?.some(s=>s.by===this.myId))this.net.send({t:'coop.boost',sessionId:this.session.sessionId});
      return;
    }
    const slot=this.session?.slots?.find(s=>s.by===this.myId&&!s.hit);
    if(!slot||!this.session.skillGame||this.session.phase==='ROOF')return;
    this.net.send({t:'coop.hit',sessionId:this.session.sessionId,slot:slot.slot,task:slot.task});
  }

  // ---------- 매 프레임 ----------

  update(dt, pos) {
    const now = Date.now();
    // E 알약 문구 (현장 판 요약은 가끔 새로)
    for (const it of this.statics) {
      const site = this.sites.find((s) => s.siteId === it.siteId);
      it.label = this.member ? `${site?.name||'서울아레나'} · 건설 게임 시작` : '건설 게임 · 로그인 필요';
    }
    if (performance.now() - this.lastPoll > SITE_POLL_MS && this.statics.some((it) => Math.hypot(it.x - pos.x, it.z - pos.z) < 15)) this.refresh();
    for (const site of this.sites) {
      const state = site.construction;
      const view = constructionView(state, now + (state?.serverNow ? this.siteOffset(state) : this.offset));
      const g = this.groups.get(site.siteId);
      const positions = (state?.slots || []).map(s => ({x:s.x-site.x,z:s.z-site.z}));
      g?.dome.update(view.progress, view.working, now / 1000, view.complete, positions,view.roofProgress,view.boosted);
    }
    // 홀드 중 움직이면 취소
    if (holdMoved(this.hold,pos,this.inside)) this.release();
    const s = this.session;
    if (s) {
      const site = this.sites.find((x) => x.siteId === s.siteId);
      // 대기 중 현장을 벗어나면 자동으로 나감
      if (!this.inside && site && (s.status === 'WAITING' || s.status === 'READY') && Math.hypot(pos.x - site.x, pos.z - site.z) > site.zoneRadius) {
        toast('공사 현장을 벗어나서 대기에서 나왔어요');
        this.leave();
      }
      if ((this._tick = (this._tick || 0) + dt) > 0.25) { this._tick = 0; this.publish(); }
    }
  }

  siteOffset(state) {
    if (state !== this._clockState) { this._clockState = state; this._siteOffset = state.serverNow - Date.now(); }
    return this._siteOffset || 0;
  }

  workYaw(pos) {
    const site=this.sites.find(s=>s.siteId===this.session?.siteId);
    return site?Math.atan2(site.x-pos.x,site.z-.7-pos.z):Math.PI;
  }

  // ---------- 그리기 ----------

  build(site) {
    let g = this.groups.get(site.siteId);
    if (!g) {
      const root = new THREE.Group();
      root.position.set(site.x, this.world.groundY(site.x, site.z), site.z);
      this.world.scene.add(root);
      const exterior=buildCoopSiteExterior();root.add(exterior.root);
      for(const c of exterior.colliders)this.world.addCollider({...c,x0:c.x0+site.x,x1:c.x1+site.x,z0:c.z0+site.z,z1:c.z1+site.z});
      g = { root, dome:exterior.dome };
      this.groups.set(site.siteId, g);
      const it = { x: site.x+ARENA_ENTRY.x, z: site.z+ARENA_ENTRY.z, r: 2.2, label: '', title: site.name, kind: 'coop', siteId: site.siteId };
      this.statics.push(it); this.world.interactables.push(it);
    }
  }

}

