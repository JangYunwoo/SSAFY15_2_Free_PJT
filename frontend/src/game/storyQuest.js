import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { toonMat } from './toon.js';
import { ui, toast, questCompleted } from './ui.js';
import { sfx } from './sfx.js';
import { authApi } from '../api/authApi.js';
import { expireSession } from '../api/v1.js';
import { PendingActions } from './questActions.js';
import { questApi } from '../api/questApi.js';
import { createQuestMarker, questMarkerSymbol, questMarkerHeight } from './questMarker.js';
import { nearLandmark } from './seoulMap.js';

// ============================================================
//  이야기 퀘스트: 안내원 NPC에게 받기 → 명소 건물 입구 찾아가기 → NPC에게 돌아가 보상
//  퀘스트 목록·대사·목표 장소·선행 조건·보상은 서버(GET /quests)의 데이터. 여기는 보여 주기와 도착 알리기만
//  도착은 서버가 거리·밤 조건·중복을 다시 확인하고, 보상은 서버가 한 번만 지급함
//  ui.storyQuest: HUD 진행 표시 { title, current, target, status, next }
// ============================================================

// NPC 생김새 (화면 전용). 자리·이름은 서버 값이 우선이고, 서버를 못 읽은 손님에게는 이 자리에 세워 둠
const xz = ([x, z]) => ({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 }); // 서버 npc_definitions 와 같은 자리 (V67: 랜드마크 실제 자리·크기 · 걷기·차도 경계로 확인)
export const STORY_NPCS = {
  SEOUL_GUIDE: { name: '해치 안내원', tag: '#D9822B', ...xz(nearLandmark('cheonggye', 5.6, 5.2)), place: '청계광장', // 광장 안내소 부스 서쪽 (섬 좌표 (9.9, −4))
    look: npcLook({ type: 'dog', fur: '#f2c14e', shirt: '#3d8a6e', accent: '#fff3c4', pants: '#f2c14e' }) },
  HANGANG_GUIDE: { name: '한강 지킴이 물결', tag: '#2F7FB8', ...xz(nearLandmark('bank', -32.3, 23.3)), place: '여의도',
    look: npcLook({ type: 'cat', fur: '#a7c4dc', shirt: '#7bc8f6', accent: '#ffffff', pants: '#2f5a8a' }) },
};
const COLLECTING = ['ACCEPTED', 'IN_PROGRESS'];
const ACTIVE = [...COLLECTING, 'READY_TO_CLAIM'];
const isStory = (q) => q?.objectiveConfig?.type === 'VISIT';

// 퀘스트 하나의 지금 상태: done(다시 못 받음) · ready · active · open · locked
export function questState(quest, runs) {
  const all = runs.filter((r) => r.questCode === quest.code);
  const inPeriod = (r) => !quest.periodStart || Date.parse(r.acceptedAt) >= Date.parse(quest.periodStart);
  const mine = quest.repeatType === 'DAILY' ? all.filter(inPeriod) : all;
  const run = mine.find((r) => ACTIVE.includes(r.status)) || null;
  if (run) return { state: run.status === 'READY_TO_CLAIM' ? 'ready' : 'active', run };
  if (quest.repeatType === 'DAILY' && quest.dailyAvailable === false) return { state: 'unavailable', run: null };
  const cleared = mine.some((r) => r.status === 'CLAIMED');
  if (cleared && quest.repeatType !== 'UNLIMITED') return { state: 'done', run: null };
  const today = all.filter((r) => inPeriod(r) || (r.claimedAt && Date.parse(r.claimedAt) >= Date.parse(quest.periodStart)));
  if (quest.objectiveConfig?.dailyLimit && today.length >= quest.objectiveConfig.dailyLimit) return { state: 'done', run: null };
  const pre = quest.prerequisiteCode;
  if (pre && !runs.some((r) => r.questCode === pre && r.status === 'CLAIMED')) return { state: 'locked', run: null, prerequisite: pre };
  return { state: 'open', run: null };
}

// 남은 목표 장소 (서버가 기록한 곳은 뺌)
export function remaining(quest, run) {
  const got = new Set(run?.reachedCheckpoints || []);
  return (quest?.checkpoints || []).filter((c) => !got.has(c.code));
}

// NPC에게 말을 걸었을 때 어떤 퀘스트로 이야기할지: 보상 받기 → 진행 중 → 받을 수 있음 → 잠김 → 모두 끝
export function npcTopic(npcCode, quests, runs) {
  const mine = quests.filter((q) => q.npc?.code === npcCode);
  const states = mine.map((q) => ({ quest: q, ...questState(q, runs) }));
  for (const want of ['ready', 'active', 'open', 'locked']) {
    const hit = states.find((s) => s.state === want);
    if (hit) return hit;
  }
  return mine.length ? { state: 'finished', quest: mine[mine.length - 1] } : null;
}

export class StoryQuests {
  constructor(world) {
    this.world = world;
    this.quests = []; this.runs = [];
    this.owner = null; this.ready = false; this.busy = false;
    this.generation = 0; this.refreshFlight = null; this.onCoins = null;
    this.cool = new Map(); // 목표 장소마다 실패 뒤 잠깐 쉬기 (같은 자리에서 계속 보내지 않게)
    this.beacons = [];
    this.beaconGeo = new THREE.OctahedronGeometry(0.32, 0);
    this.beaconMat = toonMat({ color: '#5fd38a', emissive: '#1f6a3a' });
    this.nightMat = toonMat({ color: '#a99cff', emissive: '#3a2f8a' });
    this.npcs = new Map();
    for (const [code, def] of Object.entries(STORY_NPCS)) this.placeNpc(code, def.name, def.x, def.z);
  }

  placeNpc(code, name, x, z) {
    const look = STORY_NPCS[code] || { tag: '#C9A77A', look: npcLook({}), place: '' };
    const prior = this.npcs.get(code);
    if (prior) {
      prior.villager.x = x; prior.villager.z = z; prior.villager.av.root.position.set(x, 0, z);
      Object.assign(prior.it, { x, z, giver: name, label: `${name}에게 말 걸기 · 이야기 퀘스트` });
      return;
    }
    const face = Math.atan2(-x, -z);
    const villager = new Villager(this.world, { ...look, name }, x, z, face);
    this.world.villagers.push(villager);
    const it = { x, z, r: 1.8, label: `${name}에게 말 걸기 · 이야기 퀘스트`, kind: 'quest', npcCode: code, questCodes: [], giver: name, tag: look.tag, place: look.place };
    this.world.interactables.push(it);
    const marker = createQuestMarker(), bang = marker.sprite;
    this.world.scene.add(bang);
    this.npcs.set(code, { villager, it, bang, marker });
  }

  stop() {
    this.generation++;
    this.owner = null; this.ready = false; this.busy = false; this.runs = [];
    this.refreshFlight = null; this.onCoins = null; this.cool.clear();
    for (const { bang } of this.npcs.values()) bang.visible = false;
    this.syncBeacons(); this.publish();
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
      this.applyQuests(quests);
      this.ready = true;
      await this.refresh();
    } catch (e) { if (gen === this.generation) console.warn('이야기 퀘스트를 불러오지 못함', e.message); }
  }

  applyQuests(quests) {
    this.quests = (quests || []).filter(isStory);
    for (const q of this.quests) {
      const p = q.npc?.position;
      if (q.npc?.code && p) this.placeNpc(q.npc.code, q.npc.name, p.x, p.z);
    }
    for (const { it } of this.npcs.values()) it.questCodes = this.quests.filter((q) => q.npc?.code === it.npcCode).map((q) => q.code);
  }

  async refresh() {
    if (!this.owner || this.busy || this.refreshFlight) return this.refreshFlight;
    const gen = this.generation;
    const flight = (async () => {
      const [runs, quests] = await Promise.all([questApi.myQuestRuns(), questApi.listQuests()]);
      if (gen !== this.generation || this.busy) return;
      this.applyQuests(quests);
      this.runs = runs || [];
      for (const r of this.runs) {
        if (r.status === 'CLAIMED') this.actions?.done(`claim:${r.questRunId}`);
        if (ACTIVE.includes(r.status) || r.status === 'CLAIMED') this.actions?.done(`accept:${r.questCode}`);
        for (const c of r.reachedCheckpoints || []) this.actions?.done(`arrive:${r.questRunId}:${c}`);
      }
      this.syncBeacons(); this.publish();
    })().catch((e) => {
      if (gen !== this.generation) return;
      if (e.status === 401) expireSession();
      else console.warn('이야기 퀘스트 상태 확인 실패', e.message);
    }).finally(() => { if (this.refreshFlight === flight) this.refreshFlight = null; });
    this.refreshFlight = flight;
    return flight;
  }

  activeRuns() {
    return this.quests.map((q) => ({ quest: q, ...questState(q, this.runs) })).filter((s) => s.state === 'active' || s.state === 'ready');
  }

  // 지도·수첩이 쓰는 남은 목표 장소: [{ x, z, label, nightOnly, questCode }]
  targets() {
    const out = [];
    for (const s of this.activeRuns()) {
      if (s.state !== 'active') continue;
      for (const c of remaining(s.quest, s.run)) out.push({ x: c.position.x, z: c.position.z, label: c.label, nightOnly: c.nightOnly, questCode: s.quest.code });
    }
    return out;
  }

  syncBeacons() {
    for (const b of this.beacons) this.world.scene.remove(b);
    this.beacons = [];
    if (!this.owner) return;
    for (const t of this.targets()) {
      const m = new THREE.Mesh(this.beaconGeo, t.nightOnly ? this.nightMat : this.beaconMat);
      m.position.set(t.x, 2.4, t.z); m.userData.target = t;
      this.world.scene.add(m); this.beacons.push(m);
    }
  }

  publish() {
    const list = this.owner ? this.activeRuns() : [];
    const summaries = [...list].sort((a, b) => Number(b.state === 'ready') - Number(a.state === 'ready')).map((s) => ({
      code: s.quest.code, title: s.quest.title, repeatType: s.quest.repeatType, current: s.run.currentCount, target: s.run.targetCount, status: s.run.status,
      next: s.state === 'ready' ? `${s.quest.npc?.name || '안내원'}에게 돌아가 보상 받기` : remaining(s.quest, s.run)[0]?.label || '',
    }));
    ui.set({ storyQuest: summaries[0] || null, storyQuests: summaries });
  }

  giverSymbol(code) {
    if (!this.owner || !this.ready) return null;
    const states = this.quests.filter((q) => q.npc?.code === code).map((q) => questState(q, this.runs).state);
    return questMarkerSymbol(states);
  }

  // 매 프레임: 목표 장소 반짝이기 · 가까이 가면 서버에 도착 알리기 · 받을 거리가 있는 NPC 머리 위 표시
  update(dt, t, pos, night) {
    const resetAt = this.quests[0]?.resetAt;
    if (this.owner && resetAt && Date.now() >= Date.parse(resetAt) && performance.now() >= (this.periodRefreshAt || 0)) {
      this.periodRefreshAt = performance.now() + 60000;
      this.refresh();
    }
    for (const b of this.beacons) { b.position.y = 2.4 + Math.sin(t * 2.6) * 0.18; b.rotation.y = t * 1.8; }
    for (const [code, n] of this.npcs) {
      n.marker.update(this.giverSymbol(code), n.villager.x, questMarkerHeight(n.villager, t), n.villager.z);
    }
    if (!pos || !this.owner || this.busy) return;
    for (const s of this.activeRuns()) {
      if (s.state !== 'active') continue;
      for (const c of remaining(s.quest, s.run)) {
        if (Math.hypot(pos.x - c.position.x, pos.z - c.position.z) > c.radius - 0.3) continue;
        const key = `${s.run.questRunId}:${c.code}`, now = performance.now();
        if ((this.cool.get(key) || 0) > now) continue;
        if (c.nightOnly && !night) { this.cool.set(key, now + 15000); toast(`🌙 ${c.label}은(는) 해가 진 뒤에 기록돼요 (저녁 8시~새벽 5시)`); continue; }
        this.cool.set(key, now + 4000);
        this.arrive(s.run, c, pos);
        return;
      }
    }
  }

  async action(action, send, success) {
    if (this.busy || !this.owner) return;
    this.busy = true;
    const gen = this.generation;
    await this.refreshFlight;
    if (gen !== this.generation) return;
    try {
      const me = await authApi.me();
      if (gen !== this.generation) return;
      if (me.player.id !== this.owner) { expireSession(); return; }
      const r = await send(this.actions.key(action));
      if (gen !== this.generation) return;
      this.actions.done(action); success(r); this.syncBeacons(); this.publish();
    } catch (e) {
      if (gen !== this.generation) return;
      if (e.status === 401) { expireSession(); return; }
      if (e.code !== 'NETWORK' && e.code !== 'SESSION_CHANGED' && e.status < 500) this.actions.done(action);
      sfx.miss(); toast(e.message || '다시 시도해 주세요');
    } finally {
      if (gen === this.generation) { this.busy = false; await this.refresh(); }
    }
  }

  arrive(run, checkpoint, pos) {
    const action = `arrive:${run.questRunId}:${checkpoint.code}`;
    // 응답을 못 받아 같은 키로 다시 보낼 때는 처음 보낸 좌표를 그대로 (요청이 달라지면 서버가 키 재사용으로 거절)
    this.sent ||= new Map();
    if (!this.sent.has(action)) this.sent.set(action, { x: +pos.x.toFixed(2), z: +pos.z.toFixed(2) });
    const at = this.sent.get(action);
    return this.action(action, (key) => questApi.arrive(run.questRunId, checkpoint.code, at, key), (r) => {
      this.sent.delete(action);
      this.runs = this.runs.map((x) => (x.questRunId === run.questRunId ? { ...x, ...r.questRun } : x));
      sfx.coin();
      const q = r.questRun;
      toast(q.status === 'READY_TO_CLAIM' ? `📍 ${checkpoint.label} 도착! 목표 완료 — 안내원에게 돌아가요` : `📍 ${checkpoint.label} 도착! (${q.currentCount}/${q.targetCount})`);
    });
  }

  accept(quest) {
    return this.action(`accept:${quest.code}`, (key) => questApi.acceptQuest(quest.code, key), (r) => {
      this.runs = [r, ...this.runs]; sfx.open(); toast(`퀘스트 시작! ${quest.title}`);
    });
  }

  claim(run, quest) {
    return this.action(`claim:${run.questRunId}`, (key) => questApi.claim(run.questRunId, key), (r) => {
      this.runs = this.runs.map((x) => (x.questRunId === run.questRunId ? { ...x, status: 'CLAIMED' } : x));
      this.onCoins?.(r.coinBalance); sfx.gold();
      questCompleted({ code: quest.code, title: quest.title, coins: r.grantedCoins, icon: '🧭' });
    });
  }

  // NPC에게 말 걸었을 때 대화 (engine 의 openDialog 모양)
  talk(it) {
    const base = { name: it.giver, tag: it.tag };
    if (!this.owner) return { ...base, lines: ['동글서울 이야기 퀘스트는 회원에게 맡기고 있어.', '시작 화면에서 로그인한 뒤 다시 와 줘!'] };
    if (!this.ready) return { ...base, lines: ['미안, 지금은 안내 수첩을 못 찾겠어.\n조금 있다 다시 와 줄래?'] };
    // 받기·보상 요청이 끝나기 전에 다시 말을 걸면 이전 대화를 되풀이하지 않게
    if (this.busy) return { ...base, lines: ['잠깐만, 수첩에 적고 있어!'] };
    const topic = npcTopic(it.npcCode, this.quests, this.runs);
    if (!topic) return { ...base, lines: ['오늘은 부탁할 일이 없어. 즐거운 산책 해!'] };
    const { quest, run } = topic, d = quest.dialog || {};
    if (topic.state === 'ready') return { ...base, lines: [...(d.complete || ['고마워!']), `약속한 ${quest.rewardCoins}냥이야!`], after: () => this.claim(run, quest) };
    if (topic.state === 'active') {
      const left = remaining(quest, run).map((c) => c.label);
      return { ...base, lines: [...(d.progress || []), `남은 곳: ${left.join(', ')}\n(${run.currentCount}/${run.targetCount})`] };
    }
    if (topic.state === 'open') {
      return { ...base, lines: [...(d.offer || [quest.description]), `[${quest.title}] 보상 ${quest.rewardCoins}냥 — 해 볼래?`],
        choices: ['할게요!', '다음에'], onChoose: (c) => (c === 'yes' ? this.accept(quest) : toast('언제든 다시 와!')) };
    }
    if (topic.state === 'locked') {
      const pre = this.quests.find((q) => q.code === topic.prerequisite);
      const who = pre?.npc?.name && pre.npc.code !== it.npcCode ? `${pre.npc.name}의 ` : '';
      return { ...base, lines: [`다음 이야기는 아직 잠겨 있어 🔒`, `먼저 ${who}'${pre?.title || topic.prerequisite}' 퀘스트를 끝내고 와 줘!`] };
    }
    return { ...base, lines: ['내가 준 부탁은 모두 끝냈구나! 정말 고마워.', '동글서울 구석구석 즐겁게 다녀 줘!'] };
  }

  dispose() {
    this.stop();
    for (const b of this.beacons) this.world.scene.remove(b);
    for (const { marker } of this.npcs.values()) marker.dispose();
    this.beaconGeo.dispose();
  }
}
