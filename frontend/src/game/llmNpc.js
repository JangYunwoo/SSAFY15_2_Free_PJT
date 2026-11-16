import { npcLook } from './character.js';
import { Villager } from './npcs.js';
import { npcApi } from '../api/npcApi.js';
import { gaEvent } from '../lib/ga.js';
import { routeTo } from './navigation.js';
import { TRAVEL_WALK_SPEED as WALK_SPEED } from './movementSpeed.js';
import { ACTOR } from './seoulMap.js';
import { NpcWalker } from './npcWalker.js';
import { residentDef, hostCode } from './npcResidents.js';
import { lifeSpot } from './npcLife.js';
import { SIX_NPCS } from './sixNpcs.js';

// ============================================================
//  🤖 로컬 LLM NPC: 광화문광장 시작 지점 양옆의 김싸피(파란 셔츠 청년) · 몽실 사장(복덕방 양)
//  - 말을 걸면 대화창 아래 입력칸이 열림 → 서버(POST /api/v1/npcs/{code}/chat)가 이 PC 의 Ollama 로 대답을 만듦
//  - 성격 설명은 서버(NpcPersonas)에만 있음. 여기는 생김새 · 자리 · 고정 대사 · 최근 대화 몇 줄만
//  - 손님이거나 Ollama 가 꺼져 있으면 고정 대사로 대답 (게임은 그대로)
//  - 말로는 주민이 움직이지 않음 (D5): 대답에는 의도에 맞는 제안 버튼만 오고, 걷기는 버튼(POST /act)을 눌러야 함
//  - 대사는 서버가 섬의 모두에게 알려 근처 주민에게 말풍선으로 보이고, 같이 가기 · 따라가기는 누른 사람 화면이 몰고 다른 화면은 그 자세를 그림 (실시간 동기화 S6)
//  - 주민을 늘리려면 (8단계): 미니 놀이 주인이면 서버 데이터만 (people/{code}.json · notes/{code}/) — 계획표의 people 목록에 오면
//    adoptHostResident 가 그 주인을 걸어 다니는 주민으로 바꾸고 말 걸기 창에 [이야기하기] 를 단다. 새 생김새 · 새 자리가 필요한 주민만 여기 LLM_NPCS 에
// ============================================================
export const RANGI = {
  code: 'rangi', name: '김싸피', tag: '#3F6FD8', offset: [2.4, 0], pitch: 0.7, // code 는 서버에 쌓인 대화 기억 때문에 그대로
  look: { ...npcLook({ shirt: '#3f6fd8', pants: '#2f3542', shoe: '#2b2b33', hair: '#2b1d14', skin: '#ffdcbf' }), gender: 'm', bottom: 'pants_black', eyes: 'smile', mouth: 'open', brows: 'thick', cheek: 'none' },
  lines: ['…어? 진짜 오랜만이다! 고향 친구 김싸피야.', '내가 동글서울에 먼저 와 봤으니, 적응할 때까지 옆에서 도와줄게.'],
  fallback: ['…미안, 방금 깜빡 졸았어.\n조금 있다 다시 말 걸어 줄래?', '응? 바람 소리 때문에 잘 못 들었어. 다시 말해 줄래?'],
  guest: '아직 주민 등록을 안 했구나. 등록하고 오면 천천히 얘기하자.',
  busy: '잠깐, 너무 빨라. 숨 좀 돌리고 하자.',
  // 대화 자리가 꽉 참 (GPU 가 감당하는 만큼만 동시에 대화) · 모든 GPU 가 쉬는 중
  queue: (n) => `지금 다른 주민이랑 얘기 중이야. 조금만 기다려 줄래? (대기 ${n}번째)`,
  resting: '음… 잠깐 숨 좀 돌릴게. 이따 다시 얘기하자!',
  missed: '바람 소리 때문에 잘 못 들었어. 한 번만 더 말해 줄래?',
  stuck: '어? 잠깐, 발이 안 떨어지네. 조금 있다 다시 해 보자.', // 버튼 행동을 서버에 못 보냄
};
export const MONGSIL = {
  code: 'mongsil', name: '몽실 사장', tag: '#B0875A', offset: [-2.4, 0], pitch: 1.15,
  look: { ...npcLook({ type: 'sheep', fur: '#ffffff', shirt: '#c9a27a', pants: '#6b5a4e', shoe: '#5a4636', accent: '#ffffff' }), faceAcc: 'glasses_round', eyes: 'smile' },
  lines: ['어서 오세요, 광화문 복덕방 몽실이에요.', '집 이야기든 동네 이야기든 아래 칸에 편하게 물어보세요. 좋지요~'],
  fallback: ['아이고, 손님 잠깐만요. 장부 정리 중이라… 조금 있다 다시 오세요.', '보리차 끓이느라 못 들었네요. 다시 한번 말씀해 주시겠어요?'],
  guest: '주민 등록부터 하고 오세요. 그래야 집 상담을 제대로 해 드릴 수 있어요.',
  busy: '손님, 천천히 말씀하세요. 몽실이 귀가 따라가질 못해요.',
  queue: (n) => `지금 다른 손님 상담 중이에요. 조금만 기다려 주세요. (대기 ${n}번째)`,
  resting: '아이고, 잠깐 쉬었다 할게요. 조금 있다 다시 오세요.',
  missed: '어이쿠, 잘 못 들었어요. 한 번만 더 말씀해 주시겠어요?',
  stuck: '어이쿠, 무릎이… 조금 있다 다시 해 봐요.',
};
/** 고정 위치 두 곳(농부의마켓 · 농장섬)을 쓰는 보리의 대화 정의. 몸을 하나 더 만들지 않고 두 상호작용에서 이 코드로 연다. */
export const BORI = {
  code: 'bori', name: '농부 보리', tag: '#6E9E3A',
  lines: ['어서 와요! 농부의마켓이든 농장섬이든 편하게 이야기해요.'],
  fallback: ['앗, 잠깐 딴생각했어요. 다시 말해 줄래요?'],
  guest: '주민 등록부터 하고 와요. 그다음에 밥 한 끼 하면서 얘기해요.',
  busy: '어머, 천천히요. 하나씩 들을게요.',
  queue: (n) => `지금 다른 손님이랑 얘기 중이에요. 조금만 기다려 줄래요? (대기 ${n}번째)`,
  resting: '잠깐 텃밭 좀 보고 올게요. 이따 다시 와요!',
  missed: '시장이 시끄러워서 못 들었어요. 한 번만 더 말해 줄래요?',
  stuck: '어머, 바구니가 무거워서… 조금 있다 다시 해요.',
};
// AI 주민 6인방 (4번 작업 3단계, sixNpcs.js): offset 대신 자기 집 지점(home · near)에서 시작해 계획표대로 자기 동네를 오감
export const LLM_NPCS = [RANGI, MONGSIL, ...SIX_NPCS];

// 대화창 늘 있는 버튼 줄 · 버튼 미리 상태 (회색 · 풀리는 시각 · 약속 잡기) — npcButtons.js (설계 14-2 9단계)
export { NPC_ROW, npcRow, npcHint, statusStale, MODE_DOT, npcRequestChip, ACCEPT_CHIP, requestHint, requestToast, hasOffer, pressOffer } from './npcButtons.js';
// [같이 가자 ▸] 목록: 서버 NpcPersonas.PLACES 와 같은 명소 id (이름은 지도 명소에서)
export const NPC_PLACES = ['gyeongbok', 'cheonggye', 'seoulstation', 'ddp', 'namsan', 'namsan_cafe', 'itaewon', 'seoulforest'];
// [같이 놀자 ▸] 목록: 서버 NpcIntent.GAMES 와 같은 놀이 id
export const NPC_GAMES = [{ id: 'catchball', name: '야구' }, { id: 'kart', name: '카트' }, { id: 'karaoke', name: '노래방' }, { id: 'fish', name: '낚시' }];

// 대답과 함께 이름표 옆에 보여 줄 감정
export const EMOTION_ICON = { happy: '😆', surprised: '😲', scared: '😨', angry: '😤', sad: '😢', neutral: '' };
const HISTORY = 6; // 서버에 같이 보내는 최근 대화 줄 수 (서버도 6줄까지만 씀)
const SAY_WAIT_MS = 10_000;
// 서버 대답을 못 받았을 때의 짧은 대답: 재전송 요구 · 바쁨 · 기술 오류를 말하지 않는 존댓말 맞장구 (기록에도 남아 다음 말이 이어받음)
export const NPC_FALLBACK = ['그렇군요. 얘기 들으니까 재밌어요.', '아, 그랬군요. 좀 더 얘기해 주세요.', '네, 저도 그렇게 생각해요.'];
export const npcFallback = (n) => NPC_FALLBACK[Math.abs(n) % NPC_FALLBACK.length];

// 하루 생활 걷기 빠르기 (npcLife 경로 위 시간 비례 · 따라잡기 기준) — 모든 화면이 같은 값
export const NPC_WALK_SPEED = WALK_SPEED * ACTOR * 0.9;

// 생활 동작 (5-2 anim): 다리 · 무릎 · 고개 각도와 몸을 내리는 정도(엉덩이 높이 비율). 눕기는 없음 → 자기도 앉아서 고개 숙임 + 💤 (npcMutter)
const POSES = {
  sit: { legs: -1.45, knee: 0.1, head: 0, drop: 0.78 },
  crouch: { legs: -1.15, knee: 2.0, head: 0.3, drop: 0.45 },
  doze: { legs: -1.45, knee: 0.1, head: 0.5, drop: 0.78 },
  sleep: { legs: -1.45, knee: 0.1, head: 0.65, drop: 0.78 },
};
const mix = (a, b, w) => a + (b - a) * w;

// 걸어 다니는 LLM NPC: 자리는 npcWalker 가 정하고 (하루 계획표 · 같이 다니기 · 대화 멈춤), 말 걸기 자리도 같이 따라감
class WalkingNpc extends Villager {
  // stand: 자리를 정해 둔 미니 놀이 주인(hostAt)의 { y, dance, dress } — 이태원 축제 무대 위 라온처럼 땅보다 높은 자리 · 제자리 춤
  constructor(world, def, x, z, face, { whereIs, life, stand = null }) {
    super(world, def, x, z, face, { solid: false, y: stand?.y ?? null, dance: stand?.dance ?? null, dress: stand?.dress ?? null });
    this.standY = stand?.y ?? null; this.home = { x, z };
    this.walker = new NpcWalker({
      home: { x, z }, speed: NPC_WALK_SPEED, canWalk: (px, pz) => world.canWalkUnder(px, pz), route: routeTo,
      placeSpot: (id) => world.interactables.find((i) => i.at === id) || null, whereIs,
      life: () => life?.(def.code) || null,
    });
    this.whereIs = whereIs;
    this.it = null;
    this.post = null; // 미니 놀이 주인이면 그 입구 (8단계) — 입구 옆에선 입구 말 걸기 창([이야기하기])으로 대화
    this.poseW = 0; this.poseCur = null; this.hip = null;
    this.lookBody = null; this.lookT = 0; // 내 화면 꾸미기 몸 (설계 14-3, npcLookBody.characterBody)
  }

  // 내 화면에서만 주민 몸을 내 그린 캐릭터로 (null 이면 원래 몸). 원래 몸은 숨기기만 (관절 · 앉기 계산은 그대로)
  setLookBody(group) {
    if (this.lookBody) this.av.root.remove(this.lookBody);
    this.lookBody = group || null;
    for (const c of this.av.root.children) c.visible = !group;
    if (group) this.av.root.add(group);
  }

  // 팔다리 없는 몸: 걸으면 통통 튀며 좌우로 흔들고, 서 있으면 숨 쉬듯 부풀고, 자거나 졸면 살짝 숙임
  animateLookBody(dt, t, moving, anim) {
    const b = this.lookBody, k = 1 - Math.exp(-dt * 10);
    this.lookT += dt * (moving ? 9 : 2.2);
    const sway = moving ? Math.sin(this.lookT) * 0.12 : 0;
    const hop = moving ? Math.abs(Math.sin(this.lookT)) * 0.14 : 0;
    const nod = anim === 'sleep' || anim === 'doze' ? 0.22 : anim === 'sit' || anim === 'crouch' ? 0.08 : 0;
    b.position.y += (hop - b.position.y) * k;
    b.rotation.z += (sway - b.rotation.z) * k;
    b.rotation.x += (nod - b.rotation.x) * k;
    const breathe = moving ? 1 : 1 + Math.sin(t * 2.2 + this.ph) * 0.025;
    b.scale.set(2 - breathe, breathe, 2 - breathe);
  }

  // 앉기 · 쪼그려 앉기 · 졸기 · 자기: animate 뒤에 다리 · 고개를 덮어쓰고, 몸을 내릴 높이를 돌려줌
  applyPose(anim, dt) {
    const J = this.av.joints, target = POSES[anim];
    if (target) this.poseCur = target;
    this.poseW += ((target ? 1 : 0) - this.poseW) * Math.min(1, dt * 5);
    if (this.poseW < 0.001 || !this.poseCur || !J?.legL) return 0;
    if (this.hip === null) { const v = J.legL.getWorldPosition(this.av.root.position.clone()); this.hip = Math.max(0, v.y - this.av.root.position.y); }
    const P = this.poseCur, w = this.poseW;
    for (const leg of [J.legL, J.legR]) leg.rotation.x = mix(leg.rotation.x, P.legs, w);
    for (const knee of [J.kneeL, J.kneeR]) if (knee) knee.rotation.x = mix(knee.rotation.x, P.knee, w);
    if (J.head) J.head.rotation.x = mix(J.head.rotation.x, P.head, w);
    return P.drop * this.hip * w;
  }

  command(m) { return this.walker.command(m); }

  // 미니 놀이 입구 옆 (입구 말 걸기 창이 대신 받음 — 같은 자리에 말 걸기가 둘 뜨지 않게)
  atPost() {
    const p = this.post;
    return !!p && Math.hypot(p.x - this.walker.x, p.z - this.walker.z) < (p.r || 1.7) + 1.8;
  }

  update(dt, t, p) {
    const w = this.walker;
    w.update(dt);
    this.x = w.x; this.z = w.z;
    this.av.root.visible = !w.riding && !this.demoHidden; // 차에 같이 타고 있으면 안 보임 · demoHidden: 시연 연출(배 · 차)이 대신 그리는 동안
    if (this.it) this.it.hidden = w.riding || this.atPost();
    // 정해 둔 자리(무대 위)에 있으면 그 높이, 떠나면(같이 가자 등) 땅 높이
    const onStand = this.standY !== null && Math.hypot(w.x - this.home.x, w.z - this.home.z) < 0.6;
    const baseY = onStand ? this.standY : this.gy(w.x, w.z);
    this.av.root.position.set(w.x, baseY, w.z);
    if (this.it) { this.it.x = w.x; this.it.z = w.z; }
    const near = p && Math.hypot(p.x - w.x, p.z - w.z) < 6;
    const by = w.held && w.holdBy ? this.whereIs?.(w.holdBy) : null; // 멈춤: 말 건 사람 쪽을 봄
    const anim = w.anim, still = !!anim && anim !== 'stand';
    const yaw = w.heading ?? (by ? Math.atan2(by.x - w.x, by.z - w.z) : near && (!still || w.held) ? Math.atan2(p.x - w.x, p.z - w.z) : w.mode === 'home' ? this.face : this.av.root.rotation.y);
    const close = p && Math.hypot(p.x - w.x, p.z - w.z) < 3;
    if (onStand && this.dance && !w.moving && !this.lookBody) { this.dance(this.av, dt, t + this.ph, { face: this.face, y: baseY }); return; } // 무대 위 제자리 춤
    this.av.animate(dt, t + this.ph, { yaw, moving: w.moving, wave: w.waving || (!w.moving && !still && close && Math.sin(t * 0.9 + this.ph) > 0.55), fidget: !w.moving && !still });
    if (this.lookBody) { this.animateLookBody(dt, t, w.moving, w.moving ? null : anim); this.av.root.position.y = baseY; return; }
    this.av.root.position.y = baseY - this.applyPose(w.moving ? null : anim, dt);
  }
}

// 처음 설 자리: offset 이 있으면 시작 지점 둘레, 없으면 그 주민 집 지점 (world.json spots 와 같은 near — 걸을 수 있는 칸으로 붙임)
export function startSpot(world, def) {
  if (def.offset) return { x: world.spawn.x + def.offset[0], z: world.spawn.z + def.offset[1] };
  return lifeSpot(world, def.home, new Map(), { [def.home]: { near: def.near } }) || { x: world.spawn.x, z: world.spawn.z };
}

// 시작 지점(world.spawn) 둘레에 세우고 말 걸기 자리를 만듦 → Map(code → { def, npc, it }). whereIs(섬 주민 id) → 그 주민 자리 (따라가기)
// life(code) → 하루 계획표 자리 (npcLife.js NpcLife.pose) — 계획표를 받기 전 · 못 받으면 제자리
export function buildLlmNpcs(world, { whereIs = () => null, life = null } = {}) {
  const out = new Map();
  for (const def of LLM_NPCS) {
    const { x, z } = startSpot(world, def);
    const face = Math.atan2(world.spawn.x - x, world.spawn.z - z);
    const npc = new WalkingNpc(world, def, x, z, face, { whereIs, life });
    world.villagers.push(npc);
    const it = { x, z, r: 1.8, label: `${def.name}에게 말 걸기`, kind: 'dialog', name: def.name, tag: def.tag, lines: def.lines, llm: def.code };
    world.interactables.push(it);
    npc.it = it;
    out.set(def.code, { def, npc, it });
  }
  return out;
}

// 미니 놀이 주인 → 걸어 다니는 주민 (8단계): 서버 주민 목록(계획표의 people)에 있는 code 만. 서 있던 그림 · 충돌체를 치우고 같은 자리에 걷는 주민을 세움.
// 미니 놀이 입구는 그대로 (입구 말 걸기 창에 [이야기하기] 가 붙음, engine openDialog). 반환 { def, npc, it } | null (그런 주인이 없음)
export function adoptHostResident(world, code, person, { whereIs = () => null } = {}) {
  const post = world.interactables.find((i) => i.kind === 'minigame' && hostCode(i) === code && i.villager);
  if (!post?.host || post.resident) return null;
  const v = post.villager, def = residentDef(code, post.host, person);
  v.dispose();
  const at = world.villagers.indexOf(v);
  if (at >= 0) world.villagers.splice(at, 1);
  if (v.collider) world.removeCollider(v.collider);
  // A minigame host is a required entrance affordance. Keep it at its host spot
  // instead of letting the daily-life schedule leave the game entrance empty.
  // 자리를 정해 둔 주인(hostAt: 이태원 무대 위 라온)은 그 높이 · 춤 · 소품을 그대로 (땅 높이로 내려 무대에 묻히지 않게)
  const stand = post.hostAt ? { y: v.y, dance: post.hostAt.dance || null, dress: post.hostAt.dress || null } : null;
  const npc = new WalkingNpc(world, def, v.x, v.z, v.face, { whereIs, life: null, stand });
  npc.post = post;
  world.villagers.push(npc);
  const it = { x: v.x, z: v.z, r: 1.8, label: `${def.name}에게 말 걸기`, kind: 'dialog', name: def.name, tag: def.tag, lines: def.lines, llm: code, hidden: true };
  world.interactables.push(it);
  npc.it = it;
  post.villager = npc; post.resident = code;
  return { def, npc, it };
}

// 한 NPC 와 나누는 대화: 최근 몇 줄을 들고 있다가 서버에 같이 보냄
export class NpcTalk {
  // onBond(code, stage): 대답에 온 친밀도 단계 (지나가며 인사가 이름을 부를지)
  constructor(def, { member, onBond = null }) {
    this.def = def; this.member = member; this.onBond = onBond;
    this.history = []; // { who: 'player' | 'npc', text }
    this.busy = false;
    this.miss = 0;
    this.turns = 0; // 이번 대화창에서 한 말 수 (GA4 npc_turn · 대화 한 번에 몇 마디)
    this.mode = null; // talk(대화 모드) · rest(쉬는 모드) · null(아직 모름)
    this.status = null; // 버튼 미리 상태 { mode, now, buttons: { go_walk: { state, until, when, doing, speech } … }, promise } (없으면 같이 하기 버튼은 회색 자리만)
    this.asking = false;
  }

  // 대화창을 열 때마다: 말 수를 다시 세고, 지금 모드 · 버튼 상태를 물어 둔다 (지난 대화 줄은 그대로 들고 있음). 알면 onMode
  begin(onMode) {
    this.turns = 0;
    this.status = null;
    if (!this.member()) { this.mode = 'rest'; return; }
    this.refresh(onMode);
  }

  // 버튼 상태 다시 묻기 (버튼 행동 뒤 · 모드가 바뀜 · 풀리는 시각이 지남)
  refresh(done) {
    if (!this.member() || this.asking) return;
    this.asking = true;
    npcApi.mode(this.def.code).then((r) => {
      this.mode = r?.mode === 'talk' ? 'talk' : 'rest';
      this.status = r?.buttons ? r : null;
    }, () => { this.mode = 'rest'; }).finally(() => { this.asking = false; done?.(); });
  }

  // GA4 npc_turn: 말 한 번마다. mode llm(대화 모드) · notes(쉬는 모드, 노트) · limited(말 수 제한) · fallback(고정 대사) · action 칸은 의도
  track(mode, action) {
    this.turns++;
    gaEvent('npc_turn', { npc_code: this.def.code, mode, turn: this.turns, action: action || 'none' });
  }

  // 말 한 마디 → { speech, emotion, intent, place, buttons, end } (실패해도 고정 대사로 대답을 돌려줌). 말로는 움직이지 않음
  // clock: 섬 시계 "HH:mm"
  async say(text, clock) {
    const message = text.trim().slice(0, 80);
    if (!message) return null;
    // 버튼 행동이 끝나기를 잠깐 기다렸다가 보냄 (말을 버리지 않음 · 최대 SAY_WAIT_MS)
    for (const until = Date.now() + SAY_WAIT_MS; this.busy && Date.now() < until;) await new Promise((r) => setTimeout(r, 100));
    if (this.busy) return { speech: npcFallback(this.miss++), emotion: 'neutral' };
    if (!this.member()) return { speech: this.def.guest, emotion: 'sad' };
    this.busy = true;
    try {
      const r = await npcApi.chat(this.def.code, message, this.history.slice(-HISTORY), clock);
      this.history.push({ who: 'player', text: message }, { who: 'npc', text: r.speech });
      this.history = this.history.slice(-HISTORY);
      const mode = r.mode === 'rest' ? 'rest' : 'talk';
      if (mode !== this.mode) this.stale = true; // 대화 중에 모드가 바뀜 → 버튼 상태를 다시 물음 (회색 · 다시 됨)
      this.mode = mode;
      this.track(r.mode === 'rest' ? 'notes' : 'llm', r.intent);
      if (r.bond) this.onBond?.(this.def.code, r.bond);
      return r;
    } catch (e) {
      // 어떤 실패든 대화는 이어진다: 바쁨 · 줄 · 쉬는 중 · "다시 말해 주세요" 를 말하지 않고 짧은 존댓말 맞장구로 대답 (원인은 개발자 콘솔에)
      console.warn('NPC 대화 실패', e?.code || e);
      this.track(e?.code === 'RATE_LIMITED' ? 'limited' : 'fallback');
      const speech = npcFallback(this.miss++);
      this.history.push({ who: 'player', text: message }, { who: 'npc', text: speech });
      this.history = this.history.slice(-HISTORY);
      return { speech, emotion: 'neutral' };
    } finally {
      this.busy = false;
    }
  }

  // 버튼 행동 { action, place, game } → { ok, walk, place, followId, seq, speech, emotion, buttons, end } (GA4 npc_action)
  // 거절(ok=false)도 주민 대사로 옴. 서버에 못 보내면 주민다운 말로 대신 (움직이지 않음)
  async act({ action, place = '', game = '' }, clock) {
    if (this.busy) return null;
    gaEvent('npc_action', { npc_code: this.def.code, action, place: place || game || '' });
    if (!this.member()) return { ok: false, speech: this.def.guest, emotion: 'sad' };
    this.busy = true;
    try {
      return await npcApi.act(this.def.code, { action, place, game, clock });
    } catch (e) {
      if (e?.code === 'RATE_LIMITED') return { ok: false, speech: this.def.busy, emotion: 'sad' };
      console.warn('NPC 버튼 행동 실패', e?.code || e);
      return { ok: false, speech: this.def.stuck, emotion: 'neutral', end: action === 'end' };
    } finally {
      this.busy = false;
    }
  }

  // [🙋 부탁 있어?] (설계 14-2 11단계) → { state, speech, emotion, label, bells, coinBalance, gift }. 냥은 서버가 정함
  async request() {
    if (this.busy) return null;
    gaEvent('npc_action', { npc_code: this.def.code, action: 'request', place: '' });
    if (!this.member()) return { state: 'none', speech: this.def.guest, emotion: 'sad' };
    this.busy = true;
    try {
      return await npcApi.request(this.def.code);
    } catch (e) {
      if (e?.code === 'RATE_LIMITED') return { state: 'none', speech: this.def.busy, emotion: 'sad' };
      console.warn('NPC 부탁 실패', e?.code || e);
      return { state: 'none', speech: this.def.stuck, emotion: 'neutral' };
    } finally {
      this.busy = false;
    }
  }

  // [🚩 신고] 주민 대답 하나 (설계 14-2 11단계) → true 면 저장됨. reply: { speech, mode, note }
  async report(reply, reason = '') {
    if (!this.member() || !reply?.speech) return false;
    gaEvent('npc_action', { npc_code: this.def.code, action: 'report', place: '' });
    try {
      await npcApi.report(this.def.code, { speech: reply.speech.slice(0, 200), mode: reply.mode === 'rest' ? 'rest' : 'talk', note: reply.note || null, reason: reason || null });
      return true;
    } catch (e) {
      console.warn('NPC 신고 실패', e?.code || e);
      return false;
    }
  }

  // [🤙 약속 잡기 ▸ 장소] (설계 14-2 9단계) → { ok, speech, emotion, at, when }. 그 시각에 섬에 있으면 주민이 먼저 말 걸고 같이 감 (내 화면만)
  async promise(place) {
    if (this.busy) return null;
    gaEvent('npc_action', { npc_code: this.def.code, action: 'promise', place });
    if (!this.member()) return { ok: false, speech: this.def.guest, emotion: 'sad' };
    this.busy = true;
    try {
      return { ok: true, ...(await npcApi.promise(this.def.code, { action: 'go_walk', place })) };
    } catch (e) {
      if (e?.code === 'RATE_LIMITED') return { ok: false, speech: this.def.busy, emotion: 'sad' };
      if (e?.code !== 'NPC_NO_PROMISE') console.warn('NPC 약속 실패', e?.code || e);
      return { ok: false, speech: this.def.stuck, emotion: 'neutral' };
    } finally {
      this.busy = false;
    }
  }
}
