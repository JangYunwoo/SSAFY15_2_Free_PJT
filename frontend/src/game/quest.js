import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { toonMat } from './toon.js';
import { ui, toast } from './ui.js';
import { sfx } from './sfx.js';
import { questApi, FRUIT_QUEST, newKey } from '../api/questApi.js';

// ============================================================
//  MVP 2 과일 심부름: 경동시장 청과상 보리에게 퀘스트 받기 → 시장 둘레 풀밭에서 과일 줍기 → 보리에게 가져다주기
//  퀘스트 내용·과일 자리·수량·보상은 모두 서버(questApi)가 정함. 여기는 보여 주기만
//  서버에 연결하지 못하면 보리가 "지금은 심부름을 줄 수 없어요"라고 말함
//  ui.quest: HUD 진행 표시 { title, current, target, status }
// ============================================================
const GIVER = {
  name: '청과상 보리', tag: '#E0703A',
  look: npcLook({ shirt: '#ff9f43', pants: '#6b4a33', hair: '#3b2416', skin: '#f2c29b', hairStyle: 'short' }),
  x: 34.9, z: -8.9,
};
const COLLECTING = ['ACCEPTED', 'IN_PROGRESS'];

export class FruitQuest {
  constructor(world) {
    this.world = world;
    this.run = null;       // 진행 중인 퀘스트 실행 (서버 응답 그대로)
    this.quest = null;     // 퀘스트 정의
    this.busy = false;     // 요청 보내는 중 (두 번 누르기 막기)
    this.ready = false;    // 서버에서 퀘스트를 불러왔는지
    this.onCoins = null;   // 보상 받은 뒤 서버가 알려 준 벨 잔액을 반영할 곳
    // 청과상 주인
    const face = Math.atan2(37.5 - GIVER.x, -13.5 - GIVER.z);
    this.giver = new Villager(world, GIVER, GIVER.x, GIVER.z, face);
    world.villagers.push(this.giver);
    // questCode·giver·place: 퀘스트 수첩의 '누가 주는지'와 '지도에서 보기'가 씀 (서버가 퀘스트에 NPC·장소를 주면 그걸로 바꿈)
    world.interactables.push({ x: GIVER.x, z: GIVER.z, r: 1.8, label: `${GIVER.name}에게 말 걸기 · 과일 심부름`, kind: 'quest', questCode: FRUIT_QUEST, giver: GIVER.name, place: '경동시장' });
    // 과일 (자리는 서버가 알려 줌 → load 에서 만듦)
    this.fruits = [];
    this.fruitGeo = new THREE.SphereGeometry(0.24, 14, 10);
    this.leafGeo = new THREE.SphereGeometry(0.1, 8, 6); this.leafGeo.scale(1.4, 0.4, 0.8);
  }

  // 주민이 섬에 들어올 때: 그 주민의 퀘스트·과일 상태 불러오기
  async start(onCoins) {
    this.onCoins = onCoins;
    this.run = null; this.ready = false; this.publish();
    try {
      const [{ items: quests }, { items: runs }, { items: spawns }] = await Promise.all([questApi.listQuests(), questApi.myQuestRuns(), questApi.listSpawns()]);
      this.quest = quests.find((q) => q.code === FRUIT_QUEST);
      this.run = runs.find((r) => r.questCode === FRUIT_QUEST && r.status !== 'CLAIMED') || null;
      this.placeFruits(spawns);
      this.ready = !!this.quest;
      this.publish();
    } catch (e) { console.warn('퀘스트를 불러오지 못함', e.message); }
  }

  placeFruits(spawns) {
    const w = this.world, old = new Set(this.fruits.map((f) => f.it));
    for (const f of this.fruits) w.scene.remove(f.mesh);
    w.interactables = w.interactables.filter((i) => !old.has(i));
    this.fruits = [];
    spawns.forEach((sp, i) => {
      const { x, z } = sp.position;
      const g = new THREE.Group();
      const apple = new THREE.Mesh(this.fruitGeo, toonMat(i % 3 === 2 ? '#ffb84d' : '#ff5a4f'));
      const leaf = new THREE.Mesh(this.leafGeo, toonMat('#5fae3e')); leaf.position.set(0.08, 0.24, 0); leaf.rotation.z = -0.5;
      const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.26, 16), new THREE.MeshBasicMaterial({ color: '#2c4a2a', transparent: true, opacity: 0.18, depthWrite: false }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.02;
      g.add(apple, leaf, shadow);
      g.position.set(x, w.groundY(x, z), z);
      w.scene.add(g);
      const it = { x, z, r: 1.2, label: '과일 줍기', kind: 'fruit', spawnId: sp.id, hidden: true };
      w.interactables.push(it);
      this.fruits.push({ id: sp.id, mesh: g, apple, it, availableAt: sp.availableAt, respawn: (sp.respawnSeconds || 60) * 1000, ph: i * 0.7 });
    });
  }

  // 매 프레임: 모으는 중일 때만 과일이 보임 · 다시 생길 시각이 되면 다시 보임
  update(dt, t) {
    const collecting = !!this.run && COLLECTING.includes(this.run.status), now = Date.now();
    for (const f of this.fruits) {
      const show = collecting && (!f.availableAt || f.availableAt <= now);
      if (show && f.availableAt) f.availableAt = null;
      f.mesh.visible = show; f.it.hidden = !show;
      if (show) { f.apple.position.y = 0.3 + Math.sin(t * 2.4 + f.ph) * 0.06; f.mesh.rotation.y = t * 0.8 + f.ph; }
    }
  }

  publish() {
    const r = this.run;
    ui.set({ quest: r ? { title: this.quest?.title || '과일 심부름', current: r.currentCount, target: r.targetCount, status: r.status } : null });
  }

  // 보리에게 말 걸었을 때 대화 (engine 의 openDialog 모양)
  talk() {
    const base = { name: GIVER.name, tag: GIVER.tag };
    if (!this.ready) return { ...base, lines: ['어서 와요! 경동시장 청과상 보리예요.', '미안해요, 지금은 심부름 장부를 못 찾겠어요.\n조금 있다 다시 와 줄래요?'] };
    const r = this.run, reward = this.quest.rewardCoins, target = this.quest.objectiveConfig.targetCount;
    if (!r) {
      return { ...base, lines: ['어서 와요! 경동시장 청과상 보리예요.', `시장 둘레 풀밭에 과일이 떨어져 있어요.\n${target}개만 주워다 줄래요? ${reward}벨 줄게요!`],
        choices: ['할게요!', '다음에'], onChoose: (c) => (c === 'yes' ? this.accept() : toast('언제든 다시 와요!')) };
    }
    if (r.status === 'READY_TO_CLAIM') return { ...base, lines: [`와, ${r.targetCount}개 다 모았네요!`, `약속한 ${r.rewardCoins}벨이에요. 정말 고마워요!`], after: () => this.claim() };
    return { ...base, lines: [`지금 ${r.currentCount}/${r.targetCount}개 모았네요.`, '시장 둘레 풀밭을 둘러봐요.\n주운 자리에는 조금 있으면 과일이 다시 생겨요.'] };
  }

  async accept() {
    if (this.busy) return;
    this.busy = true;
    try {
      this.run = await questApi.acceptQuest(FRUIT_QUEST, newKey());
      this.publish(); sfx.open();
      toast(`퀘스트 시작! ${this.quest.title}`);
    } catch (e) { sfx.miss(); toast(e.message || '퀘스트를 받지 못했어요'); }
    this.busy = false;
  }

  async pick(it) {
    if (this.busy || !this.run) return;
    this.busy = true;
    const f = this.fruits.find((x) => x.id === it.spawnId);
    try {
      const r = await questApi.collect(it.spawnId, this.run.id, newKey());
      this.run = { ...this.run, ...r.questRun };
      if (f) f.availableAt = Date.now() + f.respawn;
      this.publish(); sfx.coin();
      if (r.questRun.status === 'READY_TO_CLAIM') toast(`과일 ${r.questRun.targetCount}개를 다 모았어요! ${GIVER.name}에게 가져다주세요`);
      else toast(`🍎 과일 +1 (${r.questRun.currentCount}/${r.questRun.targetCount})`);
    } catch (e) {
      sfx.miss(); toast(e.message || '과일을 줍지 못했어요');
      if (e.code === 'ALREADY_COLLECTED' && f) f.availableAt = e.details?.availableAt || Date.now() + f.respawn;
    }
    this.busy = false;
  }

  async claim() {
    if (this.busy || !this.run) return;
    this.busy = true;
    try {
      const r = await questApi.claim(this.run.id, newKey());
      this.run = null; this.publish(); sfx.gold();
      this.onCoins?.(r.coinBalance);
      toast(`퀘스트 완료! +${r.grantedCoins}벨`);
    } catch (e) { sfx.miss(); toast(e.message || '보상을 받지 못했어요'); }
    this.busy = false;
  }
}
