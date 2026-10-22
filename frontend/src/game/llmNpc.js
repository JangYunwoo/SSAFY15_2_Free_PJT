import * as THREE from 'three';
import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { npcApi } from '../api/npcApi.js';
import { routeTo } from './navigation.js';
import { WALK_SPEED } from './movementSpeed.js';
import { ACTOR } from './seoulMap.js';
import { NpcWalker } from './npcWalker.js';

// ============================================================
//  🤖 로컬 LLM NPC: 광화문광장 시작 지점 양옆의 랑이(파란 호랑이) · 몽실 사장(복덕방 양)
//  - 말을 걸면 대화창 아래 입력칸이 열림 → 서버(POST /api/v1/npcs/{code}/chat)가 이 PC 의 Ollama 로 대답을 만듦
//  - 성격 설명은 서버(NpcPersonas)에만 있음. 여기는 생김새 · 자리 · 고정 대사 · 최근 대화 몇 줄만
//  - 손님이거나 Ollama 가 꺼져 있으면 고정 대사로 대답 (게임은 그대로)
//  - 대답의 행동(손 흔들기 · 명소로 걸어가기 · 따라가기 · 집으로)과 대사는 서버가 섬의 모두에게 알림
//    → npcWalker 가 모든 화면에서 같이 걷게 하고, 근처 주민에게는 대사가 말풍선으로 보임
//  - NPC 를 늘리려면: 서버 NpcPersonas 에 성격 · 예시, 여기 LLM_NPCS 에 생김새 · 자리 · 고정 대사
// ============================================================
export const RANGI = {
  code: 'rangi', name: '랑이', tag: '#3F6FD8', offset: [2.4, 1.2], pitch: 0.7,
  look: { ...npcLook({ type: 'cat', fur: '#5b84e0', shirt: '#5b84e0', pants: '#5b84e0', shoe: '#3f63bd', accent: '#dfe8ff' }), eyes: 'round', mouth: 'open', cheek: 'none' },
  lines: ['…어, 손님이구나. 나는 이 광장 지킴이 랑이야.', '할 말 있으면 아래 칸에 적어 줘. 들어 줄게.'],
  fallback: ['…미안, 방금 깜빡 졸았어.\n조금 있다 다시 말 걸어 줄래?', '응? 바람 소리 때문에 잘 못 들었어. 다시 말해 줄래?'],
  guest: '아직 주민 등록을 안 했구나. 등록하고 오면 천천히 얘기하자.',
  busy: '잠깐, 너무 빨라. 숨 좀 돌리고 하자.',
  missed: '바람 소리 때문에 잘 못 들었어. 한 번만 더 말해 줄래?',
};
export const MONGSIL = {
  code: 'mongsil', name: '몽실 사장', tag: '#B0875A', offset: [-2.4, 1.2], pitch: 1.15,
  look: { ...npcLook({ type: 'sheep', fur: '#ffffff', shirt: '#c9a27a', pants: '#6b5a4e', shoe: '#5a4636', accent: '#ffffff' }), faceAcc: 'glasses_round', eyes: 'smile' },
  lines: ['어서 오세요, 광화문 복덕방 몽실이에요.', '집 이야기든 동네 이야기든 아래 칸에 편하게 물어보세요. 좋지요~'],
  fallback: ['아이고, 손님 잠깐만요. 장부 정리 중이라… 조금 있다 다시 오세요.', '보리차 끓이느라 못 들었네요. 다시 한번 말씀해 주시겠어요?'],
  guest: '주민 등록부터 하고 오세요. 그래야 집 상담을 제대로 해 드릴 수 있어요.',
  busy: '손님, 천천히 말씀하세요. 몽실이 귀가 따라가질 못해요.',
  missed: '어이쿠, 잘 못 들었어요. 한 번만 더 말씀해 주시겠어요?',
};
export const LLM_NPCS = [RANGI, MONGSIL];

// 대답과 함께 이름표 옆에 보여 줄 감정
export const EMOTION_ICON = { happy: '😆', surprised: '😲', scared: '😨', angry: '😤', sad: '😢', neutral: '' };
const HISTORY = 6; // 서버에 같이 보내는 최근 대화 줄 수 (서버도 6줄까지만 씀)

// 고양이 몸에 호랑이 줄무늬 · 노란 눈 테 · 송곳니를 덧붙임 (Avatar.add 는 캐릭터 비율 단위)
function tigerize(av) {
  const stripe = new THREE.SphereGeometry(1, 12, 8), fang = new THREE.ConeGeometry(1, 1, 8);
  const head = av.joints.head, hc = av.hc, dark = '#1f2a4d';
  // 이마 줄무늬 3개 + 양 볼 줄무늬
  for (const [x, y, rz] of [[0, 4.3, 0], [-1.4, 4.0, 0.35], [1.4, 4.0, -0.35]]) av.add(head, stripe, dark, x, hc + y - 0.6, 3.1, 0.28, 1.0, 0.3).rotation.z = rz;
  for (const sx of [-1, 1]) for (const dy of [0.5, -0.5]) av.add(head, stripe, dark, sx * 4.6, hc + dy, 1.4, 0.3, 0.22, 1.1).rotation.y = sx * 0.5;
  // 동그란 눈 뒤 노란 테
  for (const sx of [-1, 1]) av.add(head, stripe, '#ffc94a', sx * 1.7, hc + 0.35, 4.3, 1.35, 1.5, 0.4);
  // 벌린 입 위 송곳니
  for (const sx of [-1, 1]) av.add(head, fang, '#ffffff', sx * 0.5, hc - 1.2, 4.75, 0.3, 0.75, 0.3).rotation.x = Math.PI;
  // 꼬리 줄무늬 고리 + 진한 꼬리 끝
  if (av.tail) {
    for (const [y, z, r] of [[1.6, -1.6, 0.85], [2.9, -1.95, 0.8], [4.2, -2.3, 0.75], [5.4, -1.85, 0.68]]) av.add(av.tail, stripe, dark, 0, y, z, r * 0.78, 0.22, r * 0.78);
    av.add(av.tail, stripe, dark, 0, 6.6, -1.4, 0.55);
  }
  // 뒤통수 줄무늬 (머리 둘레를 따라)
  for (const a of [2.6, 3.14, 3.68]) av.add(head, stripe, dark, Math.sin(a) * 4.95, hc + 2.2, Math.cos(a) * 4.7, 0.3, 1.1, 0.3).rotation.y = a;
}

// 걸어 다니는 LLM NPC: 자리는 npcWalker 가 정하고, 말 걸기 자리도 같이 따라감
class WalkingNpc extends Villager {
  constructor(world, def, x, z, face, { whereIs }) {
    super(world, def, x, z, face, { solid: false });
    this.walker = new NpcWalker({
      home: { x, z }, speed: WALK_SPEED * ACTOR * 0.9, canWalk: (px, pz) => world.canWalk(px, pz), route: routeTo,
      placeSpot: (id) => world.interactables.find((i) => i.at === id) || null, whereIs,
    });
    this.it = null;
  }

  command(m) { return this.walker.command(m); }

  update(dt, t, p) {
    const w = this.walker;
    w.update(dt);
    this.x = w.x; this.z = w.z;
    this.av.root.position.set(w.x, 0, w.z);
    if (this.it) { this.it.x = w.x; this.it.z = w.z; }
    const near = p && Math.hypot(p.x - w.x, p.z - w.z) < 6;
    const yaw = w.heading ?? (near ? Math.atan2(p.x - w.x, p.z - w.z) : w.mode === 'home' ? this.face : this.av.root.rotation.y);
    const close = p && Math.hypot(p.x - w.x, p.z - w.z) < 3;
    this.av.animate(dt, t + this.ph, { yaw, moving: w.moving, wave: w.waving || (!w.moving && close && Math.sin(t * 0.9 + this.ph) > 0.55), fidget: !w.moving });
  }
}

const DECORATE = { rangi: tigerize };

// 시작 지점(world.spawn) 둘레에 세우고 말 걸기 자리를 만듦 → Map(code → { def, npc, it }). whereIs(섬 주민 id) → 그 주민 자리 (따라가기)
export function buildLlmNpcs(world, { whereIs = () => null } = {}) {
  const out = new Map();
  for (const def of LLM_NPCS) {
    const x = world.spawn.x + def.offset[0], z = world.spawn.z + def.offset[1];
    const face = Math.atan2(world.spawn.x - x, world.spawn.z - z);
    const npc = new WalkingNpc(world, def, x, z, face, { whereIs });
    DECORATE[def.code]?.(npc.av);
    world.villagers.push(npc);
    const it = { x, z, r: 1.8, label: `${def.name}에게 말 걸기`, kind: 'dialog', name: def.name, tag: def.tag, lines: def.lines, llm: def.code };
    world.interactables.push(it);
    npc.it = it;
    out.set(def.code, { def, npc, it });
  }
  return out;
}

// 한 NPC 와 나누는 대화: 최근 몇 줄을 들고 있다가 서버에 같이 보냄
export class NpcTalk {
  constructor(def, { member }) {
    this.def = def; this.member = member;
    this.history = []; // { who: 'player' | 'npc', text }
    this.busy = false;
    this.miss = 0;
  }

  // 말 한 마디 → { speech, emotion, action, place, followId, seq } (실패해도 고정 대사로 대답을 돌려줌)
  // clock: 섬 시계 "HH:mm"
  async say(text, clock) {
    const message = text.trim().slice(0, 80);
    if (!message || this.busy) return null;
    if (!this.member()) return { speech: this.def.guest, emotion: 'sad' };
    this.busy = true;
    try {
      const r = await npcApi.chat(this.def.code, message, this.history.slice(-HISTORY), clock);
      this.history.push({ who: 'player', text: message }, { who: 'npc', text: r.speech });
      this.history = this.history.slice(-HISTORY);
      return r;
    } catch (e) {
      if (e?.code === 'RATE_LIMITED') return { speech: this.def.busy, emotion: 'sad' };
      if (e?.code !== 'NPC_UNAVAILABLE' && e?.code !== 'NPC_DISABLED') console.warn('NPC 대화 실패', e?.code || e);
      return { speech: this.def.fallback[this.miss++ % this.def.fallback.length], emotion: 'neutral' };
    } finally {
      this.busy = false;
    }
  }
}
