import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { makeFruitModel, FRUIT_KINDS } from './fruitModels.js';
import { ui, toast, questCompleted } from './ui.js';
import { sfx } from './sfx.js';
import { walletApi } from '../api/walletApi.js';
import { authApi } from '../api/authApi.js';
import { expireSession } from '../api/v1.js';
import { PendingActions } from './questActions.js';
import { questApi, FRUIT_QUEST } from '../api/questApi.js';
import { createQuestMarker, questMarkerHeight } from './questMarker.js';
import { nearLandmark } from './seoulMap.js';

// ============================================================
//  MVP 2 과일 심부름: 농부의마켓 청과상 보리에게 퀘스트 받기 → 시장 둘레 풀밭에서 과일 줍기 → 보리에게 가져다주기
//  퀘스트 내용·과일 자리·수량·보상은 모두 서버(questApi)가 정함. 여기는 보여 주기만
//  서버에 연결하지 못하면 보리가 "지금은 심부름을 줄 수 없어요"라고 말함
//  ui.quest: HUD 진행 표시 { title, current, target, status }
// ============================================================
const GIVER = {
  name: '청과상 보리', tag: '#E0703A',
  look: npcLook({ shirt: '#ff9f43', pants: '#6b4a33', hair: '#3b2416', skin: '#f2c29b', hairStyle: 'short' }),
  ...(([x, z]) => ({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 }))(nearLandmark('gyeongdong', 39.5, -8.8)), // 서버 npc_definitions FRUIT_GUIDE 와 같은 자리 (V67: 커진 농부의마켓 출입구 동쪽 풀밭 · 차도 경계 0.6칸+)
};
const MARKET = nearLandmark('gyeongdong', 37.5, -13.5); // 농부의마켓 가운데 (주인이 바라보는 쪽)
const COLLECTING = ['ACCEPTED', 'IN_PROGRESS'];
const ACTIVE = [...COLLECTING, 'READY_TO_CLAIM'];

export class FruitQuest {
  constructor(world) {
    this.world = world;
    this.run = null;       // 진행 중인 퀘스트 실행 (서버 응답 그대로)
    this.quest = null;     // 퀘스트 정의
    this.busy = false;     // 요청 보내는 중 (두 번 누르기 막기)
    this.ready = false;    // 서버에서 퀘스트를 불러왔는지
    this.generation = 0; this.owner = null; this.poll = null; this.refreshFlight = null;
    this.onFocus = () => { this.syncPolling(); if (document.visibilityState === 'visible') this.refresh(); };
    document.addEventListener('visibilitychange', this.onFocus);
    window.addEventListener('focus', this.onFocus);
    this.onCoins = null;   // 보상 받은 뒤 서버가 알려 준 냥 잔액을 반영할 곳
    // 청과상 주인
    Object.assign(GIVER, world.gyeongdongQuestSpot || {});
    const face = Math.atan2(MARKET[0] - GIVER.x, MARKET[1] - GIVER.z);
    this.giver = new Villager(world, GIVER, GIVER.x, GIVER.z, face);
    world.villagers.push(this.giver);
    // questCode·giver·place: 퀘스트 수첩의 '누가 주는지'와 '지도에서 보기'가 씀 (서버가 퀘스트에 NPC·장소를 주면 그걸로 바꿈)
    this.giverIt = { x: GIVER.x, z: GIVER.z, r: 1.8, label: `${GIVER.name}에게 말 걸기 · 과일 심부름`, kind: 'quest', questCode: FRUIT_QUEST, giver: GIVER.name, place: '농부의마켓' };
    world.interactables.push(this.giverIt);
    this.marker = createQuestMarker(); world.scene.add(this.marker.sprite);
    // 과일 (자리는 서버가 알려 줌 → load 에서 만듦)
    this.fruits = [];
  }

  // 주민이 섬에 들어올 때: 그 주민의 퀘스트·과일 상태 불러오기
  stop() {
    this.generation++; clearInterval(this.poll); this.poll = null;
    this.owner = null; this.run = null; this.ready = false; this.busy = false;
    this.marker.sprite.visible = false;
    this.refreshFlight = null; this.onCoins = null;
    for (const f of this.fruits) { f.mesh.visible = false; f.it.hidden = true; }
    this.publish();
  }

  async start(onCoins, owner) {
    this.stop();
    if (!owner) return;
    this.owner = owner; this.onCoins = onCoins;
    this.actions = new PendingActions(owner);
    const gen = this.generation;
    try {
      const quests = await questApi.listQuests();
      if (gen !== this.generation) return;
      this.quest = quests.find((q) => q.code === FRUIT_QUEST);
      if (this.quest?.npc) {
        const { name, position: p } = this.quest.npc;
        // 서버 배치는 시장의 기존 주민 위치와 함께 마이그레이션된다.
        this.giverIt.giver = name; this.giverIt.label = `${name}에게 말 걸기 · 과일 심부름`;
        Object.assign(this.giverIt, { x: p.x, z: p.z });
        this.giver.x = p.x; this.giver.z = p.z; this.giver.av.root.position.set(p.x, p.y, p.z);
      }
      this.ready = !!this.quest;
      await this.refresh();
      if (gen !== this.generation) return;
      this.syncPolling();
    } catch (e) { if (gen === this.generation) toast(e.message || '퀘스트를 불러오지 못했어요'); }
  }

  async refresh() {
    if (!this.owner || this.busy || this.refreshFlight) return;
    const gen = this.generation;
    const flight = (async () => {
      const me = await authApi.me();
      if (gen !== this.generation) return;
      if (me.player.id !== this.owner) { expireSession(); return; }
      const [runs, spawns, wallet] = await Promise.all([questApi.myQuestRuns(), questApi.listSpawns(), walletApi.wallet()]);
      if (gen !== this.generation || this.busy) return;
      this.run = runs.find((r) => r.questCode === FRUIT_QUEST && ACTIVE.includes(r.status)) || null;
      if (this.run) {
        this.actions?.done(`accept:${FRUIT_QUEST}`);
        // 응답을 잃었어도 서버가 이번 회차 수집을 확인하면 재시도 대기를 끝낸다.
        for (const sp of spawns) if (!sp.available) this.actions?.done(`collect:${this.run.questRunId}:${sp.id}`);
      }
      for (const r of runs) if (r.status === 'CLAIMED') this.actions?.done(`claim:${r.questRunId}`);
      this.placeFruits(spawns); this.onCoins?.(wallet.coinBalance); this.publish();
    })().catch((e) => {
      if (gen !== this.generation) return;
      if (e.status === 401) expireSession();
      else console.warn('퀘스트 상태 확인 실패', e.message);
    })
      .finally(() => { if (this.refreshFlight === flight) this.refreshFlight = null; });
    this.refreshFlight = flight;
    return flight;
  }

  placeFruits(spawns) {
    const w = this.world, existing = new Map(this.fruits.map((f) => [f.id, f]));
    const ids = new Set(spawns.map((sp) => sp.id));
    for (const f of this.fruits) if (!ids.has(f.id)) this.removeFruit(f);
    this.fruits = this.fruits.filter((f) => ids.has(f.id));
    spawns.forEach((sp, i) => {
      const { x, z } = sp.position;
      const prior = existing.get(sp.id);
      if (prior) { prior.available = sp.available; prior.mesh.position.set(x, w.groundY(x, z), z); Object.assign(prior.it, { x, z }); return; }
      const g = new THREE.Group();
      const apple = makeFruitModel(FRUIT_KINDS[i % FRUIT_KINDS.length]); // 사과 · 포도 · 망고 돌아가며
      apple.scale.multiplyScalar(1.2);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.30, 0.40, 24),
        new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.9, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
      g.add(apple, ring);
      g.position.set(x, w.groundY(x, z), z);
      w.scene.add(g);
      const it = { x, z, r: 1.2, label: '과일 줍기', kind: 'fruit', spawnId: sp.id, hidden: true };
      w.interactables.push(it);
      this.fruits.push({ id: sp.id, mesh: g, apple, it, available: sp.available, ph: i * 0.7 });
    });
  }

  // 매 프레임: 모으는 중일 때만 과일이 보임 · 다시 생길 시각이 되면 다시 보임
  update(dt, t) {
    const symbol = this.owner && this.ready ? this.run?.status === 'READY_TO_CLAIM' ? '?' : !this.run ? '!' : null : null;
    this.marker.update(symbol, this.giver.x, questMarkerHeight(this.giver, t), this.giver.z);
    const collecting = !!this.owner && !!this.run && COLLECTING.includes(this.run.status);
    for (const f of this.fruits) {
      const show = collecting && f.available === true;
      f.mesh.visible = show; f.it.hidden = !show;
      if (show) { f.apple.position.y = 0.3 + Math.sin(t * 2.4 + f.ph) * 0.06; f.mesh.rotation.y = t * 0.8 + f.ph; }
    }
  }

  syncPolling() {
    clearInterval(this.poll); this.poll = null;
    if (this.owner && COLLECTING.includes(this.run?.status) && document.visibilityState === 'visible') {
      this.poll = setInterval(() => this.refresh(), 2000);
    }
  }

  publish() {
    this.syncPolling();
    const r = this.run;
    ui.set({ quest: r ? { title: this.quest?.title || '과일 심부름', repeatType: this.quest?.repeatType || 'UNLIMITED', current: r.currentCount, target: r.targetCount, status: r.status } : null });
  }

  // 보리에게 말 걸었을 때 대화 (engine 의 openDialog 모양)
  talk() {
    const base = { name: this.giverIt.giver, tag: GIVER.tag, resident: 'bori' };
    if (!this.owner) return { ...base, lines: ['과일 심부름은 회원에게 맡기고 있어요.', '시작 화면에서 로그인한 뒤 다시 와 주세요!'] };
    if (!this.ready) return { ...base, lines: ['어서 와요! 농부의마켓 청과상 보리예요.', '미안해요, 지금은 심부름 장부를 못 찾겠어요.\n조금 있다 다시 와 줄래요?'],
      choices: ['이야기하기', '다음에'], keys: ['talk', 'no'] };
    const r = this.run, reward = this.quest.rewardCoins, target = this.quest.objectiveConfig.targetCount;
    if (!r) {
      return { ...base, lines: ['어서 와요! 농부의마켓 청과상 보리예요.', `광장 분수 둘레에 과일이 떨어져 있어요.\n${target}개만 주워다 줄래요? ${reward}냥 줄게요!`],
        choices: ['할게요!', '다음에', '이야기하기'], keys: ['yes', 'no', 'talk'],
        onChoose: (c) => (c === 'yes' ? this.accept() : toast('언제든 다시 와요!')) };
    }
    if (r.status === 'READY_TO_CLAIM') return { ...base, lines: [`와, ${r.targetCount}개 다 모았네요!`, `과일을 전달하면 ${r.rewardCoins}냥을 드릴게요!`],
      choices: ['과일 전달하기', '이야기하기'], keys: ['yes', 'talk'], onChoose: (c) => { if (c === 'yes') this.claim(); } };
    return { ...base, lines: [`지금 ${r.currentCount}/${r.targetCount}개 모았네요.`, '시장 둘레 풀밭을 둘러봐요.\n주운 자리에는 조금 있으면 과일이 다시 생겨요.'],
      choices: ['계속 모을게요', '이야기하기'], keys: ['no', 'talk'] };
  }

  async action(action, send, success) {
    if (this.busy || !this.owner) return;
    this.busy = true;
    // 진행 중인 조회가 쓰기 이후 과거 상태를 덮지 않도록 먼저 끝낸다.
    const gen = this.generation;
    await this.refreshFlight;
    if (gen !== this.generation) return;
    try {
      const me = await authApi.me();
      if (gen !== this.generation) return;
      if (me.player.id !== this.owner) { expireSession(); return; }
      const r = await send(this.actions.key(action));
      if (gen !== this.generation) return;
      this.actions.done(action); success(r); this.publish();
    } catch (e) {
      if (gen !== this.generation) return;
      if (e.status === 401) { expireSession(); return; }
      if (e.code !== 'NETWORK' && e.code !== 'SESSION_CHANGED' && e.status < 500) this.actions.done(action);
      sfx.miss(); toast(e.message || '다시 시도해 주세요');
    } finally {
      if (gen === this.generation) { this.busy = false; await this.refresh(); }
    }
  }

  accept() {
    return this.action(`accept:${FRUIT_QUEST}`, (key) => questApi.acceptQuest(FRUIT_QUEST, key), (r) => {
      this.run = r; sfx.open(); toast(`퀘스트 시작! ${this.quest.title}`);
    });
  }
  pick(it) {
    if (!this.run || !COLLECTING.includes(this.run.status)) return;
    const runId = this.run.questRunId;
    return this.action(`collect:${runId}:${it.spawnId}`, (key) => questApi.collect(it.spawnId, runId, key), (r) => {
      this.run = { ...this.run, ...r.questRun, questRunId: r.questRun.id };
      const f = this.fruits.find((x) => x.id === it.spawnId); if (f) f.available = false;
      sfx.coin(); toast(r.questRun.status === 'READY_TO_CLAIM' ? `과일 10개를 다 모았어요! ${this.giverIt.giver}에게 가져다주세요` : `🍎 과일 +1 (${r.questRun.currentCount}/${r.questRun.targetCount})`);
    });
  }
  claim() {
    if (!this.run) return;
    const runId = this.run.questRunId;
    return this.action(`claim:${runId}`, (key) => questApi.claim(runId, key), (r) => {
      this.run = null; this.onCoins?.(r.coinBalance); sfx.gold();
      questCompleted({ code: FRUIT_QUEST, title: this.quest?.title || '과일 심부름', coins: r.grantedCoins, icon: '🍎' });
    });
  }
  removeFruit(f) {
    this.world.scene.remove(f.mesh);
    this.world.interactables = this.world.interactables.filter((it) => it !== f.it);
    f.mesh.traverse((m) => { if (m.isMesh && !m.userData.shared) { m.material.dispose(); m.geometry.dispose(); } }); // 과일 모양·재질은 같이 씀 → 위치 표시만
  }
  dispose() {
    this.marker.dispose();
    this.stop(); document.removeEventListener('visibilitychange', this.onFocus); window.removeEventListener('focus', this.onFocus);
    for (const f of this.fruits) this.removeFruit(f);
    this.fruits = [];
  }
}
