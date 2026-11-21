import { applySeat, registerSeatAvatar } from './seatEdit.js';
// ============================================================
//  다른 주민들 (멀티플레이)
//  - 서버가 0.1초마다 보내 주는 위치를 0.25초 늦게 따라가며 부드럽게 보여 줌 (보간)
//  - 머리 위 이름표 · 채팅 말풍선은 DOM(#nameTags)으로 그림 (글씨가 또렷하게)
//    휘는 지평선 셰이더와 같은 식으로 화면 위치를 계산해서 캐릭터 머리에 딱 붙음
//  - 가게 안 · 미니게임 · 열차 안에 있는 주민은 섬에서 안 보임 (주민 목록엔 나옴)
//  - 주민의 차(서버가 확인한 AI 차 또는 기본 차)도 같은 식으로 따라감. 주인이 가게에 들어가도 세워 둔 차는 섬에 보임
//    주민이 나가면(leave · 연결 끊김 · 다시 접속) 차도 같이 지움 → 유령 차가 남지 않음
//  - 주민이 그린 탈것을 소환 중이면(dv) 그 몸통으로 그림 (RemoteCar.setDrawn)
//  - 친구 차에 동승 중인 주민(on = 운전자 id)은 숨기고, 운전자 이름표를 "🚗 운전자 · 동승자" 로 합침 (rideAlong.js)
//  - 로그인 주민은 vk(안정 identity = player:<uuid> · 협동 공사장에서 생김새 찾기)를 가짐
//  - id 는 공개 번호: 다시 붙어도 같음 (서버 다듬기 S1). 탭을 숨긴 주민(aw · away)은 이름표 앞에 💤
//  - 거리로 거르기 (S5): 서버는 80m 안은 0.1초마다, 200m 안은 0.5초마다(hz:2 → 보간을 늦춰 끊김 없이), 그 밖은 안 보낸다.
//    5초마다 오는 roster 에 있는 주민은 "멂" → 사람은 숨기고 대강 자리로 미니맵 · 목록만 (퇴장 알림 없음). 다시 state 가 오면 보임
//  - 같은 차 빠른 길 (실시간 동기화 S2): 내가 탄 차 운전자의 rc 는 r.fast 에 따로 (120ms 지연). 동승 카메라(carOf)와
//    내 화면의 그 차 모습이 같은 값을 쓰게 한 프레임 안에서는 한 번 잰 값을 같이 씀. 다른 주민 화면은 예전 tick 길 그대로
// ============================================================
import * as THREE from 'three';
import { FishShowcase, fishShowPlace } from './fishShowcase.js';
import { Avatar } from './character.js';
import { createAvatarLodProxy } from './avatarLodProxy.js';
import { makeTaxiBoat } from './watertaxi.js';
import { fishingGear, setBobberGlow, showcaseHeading, WATER_Y } from './worldSeaFishing.js';
import { remoteBoatPose } from './boatFishing.js';
import { remoteFishingPose } from './remoteFishingMotion.js';
import { animateCaughtFish, buildCaughtFish, disposeCaughtFish } from './caughtFishMesh.js';
import { ACTOR, PERSON } from './seoulMap.js';
import { U } from './toon.js';
import { ui } from './ui.js';
import { ModelCache, RemoteCar } from './remoteCars.js';
import { pushPose, samplePose, markFar, pushFastCar, sampleFastCar } from './remoteMotion.js';
import { nameTagTitle, withStatus } from './titleSync.js';
import { visibleGameActivity } from './visibleGameActivity.js';
const FISHING_ACTIVITY_ICON = new URL('../assets/fishing-activity.svg', import.meta.url).href;
import { bindReport } from './reportTarget.js';
import { passengerSeat, seatOf } from './rideAlong.js';
import { roofedBody } from './riderRoof.js';
import { bodyTop, hipOf, seatScale, sizeOf } from './driverSeat.js';
import { applyLie, lieTransform } from './lieSeat.js';
import { applySwim, swimTransform, waterAt } from './swim.js';
import { MULTICAMPUS_CHAIR, STUDY_KNEE } from './multicampusLayout.js';
import { HOME_SEAT_H } from './furnitureMount.js';
import { friendNicknameSet, isMapFriend } from './friendMap.js';
import { CAR_SCALE } from './car.js';
import { BETTING_STATIONS } from './casinoRouletteInstallation.js';
import { SEEN_ON_ISLAND } from './islandPresence.js';
import { EMOTES, emoteBubbleIsEmoji, emoteSecs, emoteNow } from './emotes.js';
import { REMOTE_LOD, remoteAnimationInterval, remoteCrowdLod, remoteCrowdPlan, remoteLodAt, remoteTransformInterval } from './remoteLod.js';
import { NameTagOcclusion, nameTagOcclusionEnabled } from './nameTagOcclusion.js';

const NAME_FAR = 42, BUBBLE_FAR = 70, HIDE_FAR = 130;
const OCCLUDE_EVERY = 120, OCCLUDED_OPACITY = '0.2'; // 이름표 가림 검사 간격(ms) · 건물 · 나무 뒤 이름표 진하기 (nameTagOcclusion.js)
const camPos = new THREE.Vector3();
const BUBBLE_SECS = 6, NPC_BUBBLE_SECS = 8; // 감정 표현 말풍선 시간은 emotes.js secs
export { EMOTES } from './emotes.js'; // 감정 표현 목록 (ChatBox 버튼 · 서버 Island.EMOTES 와 같은 id)
const BENCH_SEAT_R = 0.3; // 받은 자리(0.02칸 단위)에서 이만큼 안의 벤치 자리에 앉은 것으로 봄

const v3 = new THREE.Vector3();
const handL = new THREE.Vector3();
// 낚아 든 물고기를 양손으로 앞에 들어 보이는 자세: 두 팔 앞으로(x) · 살짝 안쪽으로(z, 왼팔 + 오른팔 -) · 두 손 가운데서 조금 앞
const HOLD_ARM_X = -1.3, HOLD_ARM_Z = 0.3, HOLD_AHEAD = 0.1;
const disposeTree = (o) => o.traverse((m) => { m.geometry?.dispose(); m.material?.dispose(); });
export class Others {
  // where(place, x, z): 주민 목록에 보여 줄 "어디에 있는지" 글자
  constructor(world, layer, { where }) {
    this.world = world; this.layer = layer; this.where = where;
    this.list = new Map();
    this.riderNames = new Map(); // 매 프레임 재사용: 동승자 수만큼 Map/문자열만 갱신
    this.me = { id: null, name: '', tag: null };
    this.friends = new Set(); // 서버가 확인한 친구 닉네임 (회원 프로필 m 과 대조)
    this.bestFriends = new Set(); // 베스트프렌드 닉네임 → 이름표 옆 💗 (나와 그 친구 화면에만)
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
    const r = { id: p.id, name: p.name, member: p.m || null, vk: p.vk || null, look: p.look, buf: [], anim: 'idle', place: 'world', emote: null, boat: null, away: !!p.aw, riderHidden: !!p.rh };
    r.av = this.makeAvatar(p.look);
    r.tag = this.makeTag(p.name);
    r.tag.occlude = true; // 건물 · 나무 뒤면 이름표를 흐리게 (내 이름표는 안 함)
    if (r.member) { // 🚨 회원의 말풍선: 오른쪽 클릭 · 길게 누르기 → 신고
      r.tag.el.classList.add('reportable');
      bindReport(r.tag.bubble, () => (r.tag.bubble.textContent ? { id: r.id, name: r.name } : null));
    }
    r.car = new RemoteCar(this.world.scene, this.models);
    r.car.setVehicle(p.v ?? null);
    r.car.setDrawn(p.dv ?? null);
    r.status = p.st ?? null;
    r.car.setRental(!!p.rt);
    this.list.set(p.id, r);
    this.crowdPlanAt = 0;
    this.push(r, p);
    this.publish(true);
  }
  remove(id) {
    const r = this.list.get(id);
    if (!r) return;
    this.dropRod(r);
    r.showcase?.clear();
    this.dropCatch(r);
    r.av.lodProxy?.removeFromParent();
    r.av.dispose(); r.tag.el.remove(); r.car.dispose();
    if (r.boat) this.world.scene.remove(r.boat);
    if (r.fish) { this.world.scene.remove(r.fish.bobber, r.fish.line); disposeTree(r.fish.rod); disposeTree(r.fish.bobber); disposeTree(r.fish.line); }
    this.list.delete(id);
    this.crowdPlanAt = 0;
    this.publish(true);
  }
  state(ps) { for (const p of ps) { const r = this.list.get(p.id); if (r) this.push(r, p); } }
  // 같은 차 빠른 길 rc { id, ts, x, z, h }: 내가 탄 차 운전자의 차 자세 (서버가 tick 없이 바로)
  rideCar(m) { const r = this.list.get(m?.id); if (r) pushFastCar(r, m, performance.now()); }
  // 먼 주민 { id, x, z, pl, c?: [x, z, h] } (서버 다듬기 S5): 위치 갱신이 끊긴 사람 — 사람은 숨기고 대강 자리에 세워 둠
  roster(ps) {
    if (!Array.isArray(ps)) return;
    const now = performance.now();
    for (const p of ps) { const r = this.list.get(p?.id); if (r) markFar(r, p, now); }
    this.publish(false);
  }
  look(id, look) {
    const r = this.list.get(id);
    if (!r) return;
    const { position, rotation } = r.av.root;
    const pos = position.clone(), ry = rotation.y;
    this.dropRod(r); // 낚싯대는 옛 몸과 같이 버리지 않음 (다음 프레임에 새 손에 다시 쥠)
    r.av.lodProxy?.removeFromParent();
    r.av.dispose();
    r.look = look; r.av = this.makeAvatar(look);
    r.av.root.position.copy(pos); r.av.root.rotation.y = ry;
    r.lodUpdateAt = 0;
  }
  // 닉네임 변경 (net 'name'): 이름표는 매 프레임 r.name · this.me.name 으로 다시 그림 · member 는 친구 찾기 · 칭호가 씀
  rename(id, name, member) {
    if (id === this.me.id) { this.me.name = name; return; }
    const r = this.list.get(id);
    if (!r) return;
    r.name = name;
    if (member && r.member) r.member = member;
    this.publish(true);
  }
  // 자리 비움 💤 (그 주민 탭이 뒤로 감). 모르는 주민이면 무시
  away(id, on) { const r = this.list.get(id); if (r) { r.away = !!on; this.publish(true); } }
  riderVisibility(id, hidden) {
    const r = this.list.get(id);
    if (r) { r.riderHidden = !!hidden; r.lodUpdateAt = 0; }
  }
  // 주민이 탈 차를 바꿈 (v: { id, glb, tpl } 또는 null = 기본 차). 모르는 주민이면 무시
  vehicle(id, v) { this.list.get(id)?.car.setVehicle(v ?? null); }
  // 주민이 그린 탈것을 소환 · 내림 · 꾸밈 (dv: { id, r } 또는 null). 모르는 주민이면 무시
  drawn(id, dv) { this.list.get(id)?.car.setDrawn(dv ?? null); }
  // 머리 위 상태 (운전면허 진행 등). 모르는 주민이면 무시
  status(id, s) { const r = this.list.get(id); if (r) r.status = s ?? null; }
  // 주민이 면허시험 노란 연습차를 타거나 반납함. 모르는 주민이면 무시
  rental(id, on) { this.list.get(id)?.car.setRental(on); }
  // 주민 차 외형만 바뀜 { residentId, vehicleAssetId, app }. 그 주민이 지금 그 차를 탈 때 · 더 새 리비전일 때만 (RemoteCar.setAppearance)
  appearance(m) { return this.list.get(m?.residentId)?.car.setAppearance(m.vehicleAssetId, m.app) ?? false; }
  chat(id, text) { this.bubble(id, text, BUBBLE_SECS, false); }
  emote(id, e) {
    this.bubble(id, EMOTES[e] || '❗', emoteSecs(e), emoteBubbleIsEmoji(e));
    const r = this.list.get(id);
    if (r && EMOTES[e]) r.emote = { id: e, at: performance.now() }; // 몸 동작 (character.js emotePose · 서 있을 때만)
  }
  fishShowcase(message) {
    const r = this.list.get(message?.id);
    if (!r) return;
    r.showcase ||= new FishShowcase(this.world.scene);
    r.showcasePlace = fishShowPlace(r.place);
    if (r.showcasePlace && r.showcase.show(message.fish)) this.chat(r.id, message.fish.name + ' ' + message.fish.lengthCm + 'cm!');
  }
  fishing(id, phase, fish) {
    const r = this.list.get(id);
    if (!r || typeof phase !== 'string') return;
    if (r.fishPhase !== phase) { r.fishPhase = phase; r.fishPhaseAt = performance.now(); }
    // 낚아 든 물고기: 같은 물고기면 그대로, 바뀌거나 내려놓으면 치움 (fishFor 가 만들어 매닮)
    const look = phase === 'caught' && fish && typeof fish === 'object' ? fish : null;
    const key = look ? JSON.stringify(look) : null;
    if (key !== (r.catchKey ?? null)) { this.dropCatch(r); r.catchLook = look; r.catchKey = key; }
  }
  dropCatch(r) {
    if (r.catchMesh) disposeCaughtFish(r.catchMesh);
    r.catchMesh = null;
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
    registerSeatAvatar(av);
    av.root.visible = false;
    av.root.scale.setScalar(PERSON); // 내 캐릭터와 같은 크기
    av.lodParts = [...av.root.children];
    av.lodPartVisibility = av.lodParts.map((part) => part.visible);
    av.lodProxy = createAvatarLodProxy(look);
    this.world.scene.add(av.root, av.lodProxy);
    return av;
  }

  setAvatarLod(r, lod, syncTransform = true) {
    const av = r.av, proxy = av.lodProxy;
    if (!proxy) return;
    const far = lod === REMOTE_LOD.FAR && !r.on && av.root.visible;
    proxy.visible = far && !av.riderHidden;
    if (syncTransform) {
      proxy.position.copy(av.root.position);
      proxy.scale.copy(av.root.scale);
    }
    av.lodParts.forEach((part, i) => { part.visible = far ? false : (!r.on && !av.riderHidden && av.lodPartVisibility[i]); });
    const shadows = lod === REMOTE_LOD.NEAR;
    if (r.lodShadow === shadows) return;
    r.lodShadow = shadows;
    av.lodParts.forEach((part) => part.traverse((o) => {
      if (!o.isMesh) return;
      o.userData.lodCastShadow ??= o.castShadow;
      o.userData.shadowSet = true;
      o.castShadow = shadows && o.userData.lodCastShadow;
    }));
  }
  makeTag(name, mine = false) {
    const el = document.createElement('div');
    el.className = `ntag${mine ? ' mine' : ''}`;
    const bubble = document.createElement('div'); bubble.className = 'nbubble';
    const label = document.createElement('div'); label.className = 'nname'; label.textContent = name;
    // 자리 비움: 머리 위로 z 가 하나씩 둥실 떠오름 (CSS .nzzz)
    const zzz = document.createElement('div'); zzz.className = 'nzzz'; zzz.hidden = true; zzz.ariaHidden = 'true';
    for (const z of ['z', 'z', 'Z']) { const i = document.createElement('i'); i.textContent = z; zzz.append(i); }
    el.append(zzz, bubble, label);
    if (mine) label.hidden = true;
    this.layer?.appendChild(el);
    return { el, bubble, label, zzz, until: 0 };
  }
  // LLM NPC 대사를 그 NPC 머리 위 말풍선으로 (다른 주민이 말을 걸었을 때 근처에서 보임). pos() → 지금 NPC 자리
  npcSay(code, text, pos) {
    const n = this.npcTag(code, pos);
    n.tag.bubble.textContent = text;
    n.tag.bubble.classList.remove('emoji', 'pop'); void n.tag.bubble.offsetWidth; n.tag.bubble.classList.add('pop');
    n.tag.until = performance.now() + NPC_BUBBLE_SECS * 1000;
  }
  npcTag(code, pos) {
    let n = this.npcTags.get(code);
    if (!n) { n = { tag: this.makeTag('', true), pos }; n.tag.occlude = true; this.npcTags.set(code, n); }
    n.pos = pos;
    return n;
  }
  // NPC 머리 위 상태 줄 (S5): 대화 멈춤(hold) 동안 "💬 철수와 이야기 중", text 가 없으면 지움. 매 프레임 불러도 바뀔 때만 DOM 을 건드림
  npcTalk(code, text, pos) {
    if (!text && !this.npcTags.has(code)) return;
    const { tag } = this.npcTag(code, pos);
    if (text) {
      if (!tag.label.isConnected) tag.el.append(tag.label);
      if (tag.label.textContent !== text) tag.label.textContent = text;
    } else if (tag.label.isConnected) tag.label.remove();
  }
  bubble(id, text, secs, emoji) {
    const resident = this.list.get(id);
    // 동승자는 별도 이름표가 없으므로 운전자 차량 위의 말풍선을 함께 쓴다.
    const tag = id === this.me.id ? this.me.tag : (resident?.on ? this.list.get(resident.on)?.tag : resident?.tag);
    if (!tag) return;
    tag.bubble.textContent = text;
    tag.bubble.classList.toggle('emoji', emoji);
    tag.bubble.classList.remove('pop'); void tag.bubble.offsetWidth; tag.bubble.classList.add('pop');
    tag.until = performance.now() + secs * 1000;
  }

  push(r, p) { pushPose(r, p, performance.now()); }
  sample(r, now, dt = 0) { return samplePose(r, now, dt); }

  // show: 섬 화면일 때만 true · me: 내 위치(내 말풍선용)
  //  room: 같이 들어가는 방 안 (그 장소 주민만 방 좌표 그대로 · 몸 크기 1) — 부동산 방문 space:<id> · 카지노 shop:casino
  update(dt, t, camera, { show, me, meVisible = true, localCar = null, localRiderHidden = false, fps = 60, space = null, room = space ? `space:${space}` : null, scene = this.world.scene, seatHAt = null }) {
    const now = performance.now();
    this.layer?.classList.toggle('hidden', !show);
    camera.updateMatrixWorld();
    this.occlusionOn ??= nameTagOcclusionEnabled(); // 끄기: localStorage nameTagOcclusion=0 (새로 고침 뒤)
    if (this.world?.cgrid && this.occlusionOn) { this.occlusion ||= new NameTagOcclusion(this.world); this.occlusion.frame(now); } else this.occlusion = null;
    const riders = this.riderNames; // 운전자 id → 동승자 이름들
    riders.clear();
    for (const r of this.list.values()) if (r.on) riders.set(r.on, riders.has(r.on) ? `${riders.get(r.on)}, ${r.name}` : r.name);
    const hasRiders = riders.size > 0;
    let crowdPlan = null;
    if (!room && me) {
      if (!this.crowdPlan || now >= (this.crowdPlanAt || 0)) {
        this.crowdPlan = remoteCrowdPlan([...this.list.values()]
          .filter((r) => SEEN_ON_ISLAND.has(r.place) && !r.far)
          .map((r) => ({ id: r.id, distance: Math.hypot(r.av.root.position.x - me.x, r.av.root.position.z - me.z) })), fps);
        this.crowdPlanAt = now + 1000;
      }
      crowdPlan = this.crowdPlan;
    }
    // 동승자가 있을 때만 모든 차를 먼저 같은 시각으로 샘플링한다. 주민별 임시 객체/Map은 만들지 않는다.
    if (hasRiders) {
      for (const r of this.list.values()) {
        r.framePose = this.sample(r, now, dt);
        r.carNow = r.framePose?.c ?? null;
        r.frameCar = (r.fast && this.fastCar(r, now)) || r.framePose?.c;
      }
    }
    for (const r of this.list.values()) {
      const root = r.av.root;
      const previousDistance = me ? Math.hypot(root.position.x - me.x, root.position.z - me.z) : Infinity;
      const updateLod = remoteCrowdLod(room ? REMOTE_LOD.NEAR : remoteLodAt(previousDistance, fps), crowdPlan?.get(r.id)?.detailed);
      const transformInterval = remoteTransformInterval(updateLod);
      const stateChanged = r.renderAnim !== r.anim || r.renderPlace !== r.place || r.renderShow !== show
        || r.renderAway !== r.away || r.renderEmoteAt !== r.emote?.at || r.renderRiderHidden !== r.riderHidden;
      const urgent = !!room || hasRiders || !!r.on || r.anim === 'fish' || previousDistance <= 8;
      const transformNow = urgent || !transformInterval || !r.renderPose || stateChanged || now >= (r.lodUpdateAt || 0);
      let s = hasRiders ? r.framePose : r.renderPose;
      if (!hasRiders && transformNow) {
        s = this.sample(r, now, transformInterval && r.renderPose ? transformInterval : dt);
        r.renderPose = s;
        r.renderAnim = r.anim;
        r.renderPlace = r.place;
        r.renderShow = show;
        r.renderAway = r.away;
        r.renderEmoteAt = r.emote?.at;
        r.renderRiderHidden = r.riderHidden;
        r.lodUpdateAt = transformInterval ? now + transformInterval * 1000 : now;
      }
      if (!hasRiders) r.carNow = s?.c ?? null;
      const shownCar = hasRiders ? r.frameCar : (r.fast && this.fastCar(r, now)) || s?.c;
      if (root.parent !== scene) scene.add(root);
      if (r.av.lodProxy.parent !== scene) scene.add(r.av.lodProxy);
      root.scale.setScalar(room ? 1 : r.place === 'boat' ? ACTOR : PERSON); // 수상택시 안은 지붕 아래로 (내 캐릭터와 같게)
      const onIsland = room ? r.place === room : SEEN_ON_ISLAND.has(r.place);
      // 수상택시: 배 자리를 먼저 정하고 몸 높이를 배에 맞춤 (받은 y 는 0.25m 단위 · 배낚시는 앞갑판)
      const boat = r.place === 'boat' && s ? remoteBoatPose(s, r.anim === 'fish', r.boatSail) : null;
      if (s && r.place === 'boat' && r.anim !== 'fish') r.boatSail = boat; // 앉아 가던 마지막 배 자리 (배낚시 중에 씀)
      if (s && (hasRiders || transformNow)) root.position.set(s.x, boat ? boat.riderY : s.y, s.z);
      // 동승자가 받는 빠른 차 자세(rc)는 일반 state보다 먼저 움직인다. 운전자 몸도 같은 자세를 써야
      // 차와 동승자만 앞서고 원래 운전자가 뒤따라오는 것처럼 보이지 않는다.
      const drivingCar = !r.on && shownCar?.d ? shownCar : null;
      // 몸만 숨긴다. root 는 이름표·미니맵 좌표로 유지하고 차는 계속 렌더링한다.
      //  뚜껑 있는 차(경차 · 세단 · SUV · 동글 세단)는 그 주민의 '내 모습 보이기' 설정과 상관없이 숨김 (정수리가 지붕 위로 보임 · riderRoof.js)
      const riderHidden = r.riderHidden || roofedBody(r.car.body);
      r.av.setRiderHidden(!!r.on || (!!drivingCar && riderHidden));
      if (drivingCar) {
        const y = this.world.levelY ? this.world.levelY(drivingCar.x, drivingCar.z, root.position.y) : this.world.groundY(drivingCar.x, drivingCar.z);
        root.position.set(drivingCar.x, y, drivingCar.z);
      }
      this.carFor(r, show && !room, shownCar, me);
      const driver = r.on ? this.list.get(r.on) : null;
      const ownDriverCar = r.on === this.me.id ? localCar : null;
      const driverCar = ownDriverCar || driver?.frameCar;
      if (driverCar) {
        const [px, pz] = passengerSeat(driverCar, r.st || 1, driver?.car?.drawn ? 1 : 3); // 서버가 정한 좌석 (그린 탈것은 1자리)
        root.position.set(px, ownDriverCar?.y ?? driver?.framePose?.y ?? driver.av.root.position.y, pz);
      }
      const distance = me ? Math.hypot(root.position.x - me.x, root.position.z - me.z) : Infinity;
      const far = distance > HIDE_FAR;
      root.visible = show && onIsland && !!s && !far && !r.far && !this.localHidden?.has(r.id); // r.far: roster 가 멀다고 함 (위치 갱신이 끊긴 사람) · localHidden: 내 화면 시연 연출이 대신 그리는 주민
      const lod = remoteCrowdLod(room ? REMOTE_LOD.NEAR : remoteLodAt(distance, fps), crowdPlan?.get(r.id)?.detailed);
      const animationInterval = remoteAnimationInterval(lod);
      const animateNow = root.visible && (stateChanged || !animationInterval || !r.lodAnimateAt || now >= r.lodAnimateAt);
      const animationDt = animateNow ? Math.min(0.15, animationInterval && r.lodAnimateAt ? animationInterval : dt) : 0;
      if (animateNow) r.lodAnimateAt = animationInterval ? now + animationInterval * 1000 : now;
      // 차에 탄 주민은 그 차 지붕에 맞춰 줄임 (주인 화면과 같은 계산 · 자리 높이는 보내 온 값)
      const seatCar = s?.c?.d ? r.car : ownDriverCar || driver?.car;
      if (r.anim === 'sit' && seatCar?.body) {
        const { top, hip } = sizeOf(r.av);
        const k = seatScale({ headTop: top, hip, carTop: bodyTop(seatCar.body), seatY: (seatCar.tpl?.attachment?.seat?.[1] ?? 0.3) * CAR_SCALE, base: PERSON }); // 주인 화면과 같은 좌석 높이 (차 템플릿)
        root.scale.setScalar(k);
      } else if (r.anim !== 'sit') hipOf(r.av, true); // 서 있을 때 엉덩이 높이를 재 둠
      this.setAvatarLod(r, lod, hasRiders || transformNow);
      if (root.visible && lod !== REMOTE_LOD.FAR) {
        // 자리 비움: 탭이 숨기 직전 동작이 걷기 · 점프여도 제자리 걷기 대신 그 자리에 앉아 졺
        const moving = !r.away && (r.anim === 'walk' || r.anim === 'run');
        const study = r.anim === 'study';
        // 감정 표현 몸 동작: 서 있을 때만 (걷기 · 점프 · 앉기 · 낚시 · 배 · 자리 비움이면 말풍선만)
        const standing = !moving && !r.away && (r.anim === 'idle' || !r.anim) && r.place !== 'boat';
        const em = standing ? emoteNow(r.emote, now) : null;
        if (!em) r.emote = null;
        // 수영장 · 온탕 물 안: 'walk' · 'run' 이면 헤엄 · 'bench' 면 물에 담가 앉음 (서버 자세 이름이 꽉 차 물 안 자리로 앎 · swim.js)
        const water = !room && !r.away && ['walk', 'run', 'bench', 'idle'].includes(r.anim) ? waterAt(this.poolList(), s.x, s.z) : null, swimNow = !!water && moving;
        if (animateNow) r.av.animate(animationDt, t, { moving: moving && !water, run: moving && r.anim === 'run', air: !r.away && r.anim === 'air', yaw: drivingCar?.h ?? s.yaw, wave: em?.id === 'wave', work: r.anim === 'work', fidget: !study && !r.away && !em && r.anim !== 'work', dozing: r.away }); // work: 시연 NPC 현민 농사 동작
        const casinoSeat = r.anim === 'bench' && room === 'shop:casino'
          && BETTING_STATIONS.find((seat) => Math.hypot(seat.x - s.x, seat.z + 1.45 - s.z) < .5);
        const seat = r.anim === 'bench' && !room && this.benchSeatAt(s.x, s.z), lying = !!seat?.lie; // 선베드: 서버엔 bench 로 오고 자리로 눕기를 앎
        const sw = animateNow ? r.av.seatPose(animationDt || dt, (r.anim === 'bench' && !lying) || r.anim === 'sit' || study || (!!water && !swimNow), study ? STUDY_KNEE : casinoSeat ? 1.4 : undefined) : (r.av.seatW || 0); // 벤치 · 차 좌석 · 학습 의자에 앉은 주민
        if (casinoSeat) { r.av.casinoSeatDrop ??= r.av.seatDrop(); root.position.y = (.89 - r.av.casinoSeatDrop) * sw; }
        // 학습 의자: 받은 y 는 0.25칸 단위라 주인 화면과 같은 계산으로 좌석 위에 · 손은 책상 위
        if (study) { r.av.studyDrop ??= r.av.seatDrop(); root.position.y = (MULTICAMPUS_CHAIR.seatTop - r.av.studyDrop) * sw; r.av.deskPose(t, sw, true); }
        // 벤치: 받은 y 는 0.25칸 단위로 뭉개져 와서(서버 state) 판보다 낮게 · 높게 앉음 → 그 자리 판 높이로 주인 화면과 같은 계산 (engine 벤치 앉기)
        if (lying) applyLie(root, lieTransform({ ...seat, groundY: this.world.groundY(seat.x, seat.z) }, sizeOf(r.av).top, root.scale.x));
        else applyLie(root, null);
        if (seat && !lying) root.position.y = this.world.groundY(seat.x, seat.z) + (seat.seatH + 0.03 - hipOf(r.av) * root.scale.x) * sw;
        const swimW = animateNow ? r.av.swimPose(animationDt || dt, t, swimNow) : (r.av.swimW || 0); // 물 밖으로 나오면 팔다리 · 발밑 그림자가 돌아오게 늘 부름
        if (water) { // 물에 담근 높이 (주인 화면과 같은 계산) · 헤엄치면 앞으로 엎드려 수면 바로 아래
          const seatY = this.world.groundY(s.x, s.z) + (water.seatH + 0.03 - hipOf(r.av) * root.scale.x) * sw;
          if (swimW > 0.001) applySwim(root, swimTransform({ x: s.x, z: s.z, yaw: root.rotation.y, surfaceY: water.surfaceY, seatY }, sizeOf(r.av).top, root.scale.x, swimW));
          else root.position.set(s.x, seatY, s.z);
        }
        // 내 집 소파 · 의자 · 벤치 (방 안): 받은 y 는 0.25칸 단위라 주인 화면과 같은 계산으로 좌석 위에
        //  seatHAt: 그 자리에서 가장 가까운 내 집 좌석 높이 (해바라기 방석처럼 낮은 좌석) · 모르면 소파 · 의자 높이
        else if (r.anim === 'bench' && room) { r.av.homeDrop ??= r.av.seatDrop(); root.position.y = ((seatHAt?.(s.x, s.z) ?? HOME_SEAT_H) - r.av.homeDrop) * sw; }
        // 자리 비움 졸기: 서 있었으면 털썩 주저앉고, 이미 앉아 있으면(벤치 · 소파 · 의자 · 차 · 배 · 낚시) 고개와 눈만
        if (drivingCar && !r.on && r.car.modelId) { const { top, hip } = sizeOf(r.av); applySeat(r.av, r.car, r.car.app?.appearance?.seat, { hip, height: top }); }
        const seated = r.anim === 'bench' || r.anim === 'sit' || study || r.anim === 'fish' || r.place === 'boat';
        if (animateNow) {
          root.position.y -= r.av.dozePose(animationDt || dt, t, r.away, seated ? 'seat' : 'ground') * root.scale.x;
          root.position.y += r.av.emotePose(animationDt || dt, t, em) * root.scale.x;
        }
      }
      // FAR skips full avatar animation, but its proxy still needs the same visual driver anchor.
      if (root.visible && lod === REMOTE_LOD.FAR && drivingCar && !r.on && r.car.modelId) {
        const { top, hip } = sizeOf(r.av);
        applySeat(r.av, r.car, r.car.app?.appearance?.seat, { hip, height: top });
      }
      r.tag.zzz.hidden = !r.away;
      this.fishFor(r, root.visible && r.anim === 'fish' && !drivingCar && !r.on, s, t, now);
      const showPlace = fishShowPlace(r.place); // 섬 · 배 · 집 안 (집에서 나가거나 들어가면 내림)
      r.showcase?.update(r.av, dt, t, root.visible && !!showPlace, !showPlace || showPlace !== r.showcasePlace);
      this.boatFor(r, root.visible && !!boat, boat);
      const { text: baseTitle, style: racingTitle } = nameTagTitle(r.member); // 내 이름표와 같은 계산
      const activity = visibleGameActivity({ place: r.place, anim: r.anim, status: r.status });
      const title = activity ? baseTitle : withStatus(baseTitle, r.status);
      const heart = isMapFriend(r.member, this.bestFriends) ? '💗 ' : '';
      // 이름: 회원은 서버가 준 전체 닉네임(m) — 공개 이름(name)은 8자로 잘려 와서 내 화면의 내 이름표와 달라 보였다
      const fullName = r.member || r.name;
      const shownName = heart + (riders.has(r.id) ? `🚗 ${fullName} · ${riders.get(r.id)}` : fullName);
      this.renderNameTag(r.tag.label, title, shownName, !!racingTitle?.custom, activity);
      this.styleTitle(r.tag.label, racingTitle);
      // 숨긴 운전자의 이름·대화는 차량 지붕 중앙에. 동승자 이름과 대화도 이 이름표에 합쳐진다.
      const carTag = !!drivingCar && riderHidden && r.car.root.visible;
      const tagPos = carTag ? r.car.root.position : root.position;
      const tagHeight = carTag ? Math.max(1.5, bodyTop(r.car.body) + 0.25) : undefined;
      this.placeTag(r.tag, tagPos, camera, root.visible && !r.on, now, me, !!room, tagHeight);
    }
    if (this.me.tag) {
      const { text: ownTitle, style: ownStyle } = nameTagTitle(this.me.name);
      const activity = visibleGameActivity(me);
      this.renderNameTag(this.me.tag.label, ownTitle, this.me.name, !!ownStyle?.custom, activity);
      this.me.tag.label.hidden = !localRiderHidden && !(ownTitle || ownStyle?.custom || activity);
      this.styleTitle(this.me.tag.label, ownStyle);
      this.me.tag.zzz.hidden = !this.me.away; // 개발 서버 F8 졸기 미리 보기 (engine)
      this.placeTag(this.me.tag, localRiderHidden ? localCar : me, camera, show && (meVisible || localRiderHidden), now, me, !!room,
        localRiderHidden ? Math.max(1.5, bodyTop(localCar.body) + 0.25) : undefined);
    }
    for (const n of this.npcTags.values()) this.placeTag(n.tag, n.pos(), camera, show && !room, now, me);
    this.listT -= dt;
    if (this.listT <= 0) { this.listT = 0.5; this.publish(false, room && me ? { ...me, place: room } : me); }
  }

  styleTitle(label, title) {
    const tinted = !!(title?.custom || title?.chosen); // 대표 칭호(게임 숙련 · 시즌)도 관리자 칭호처럼 서버가 준 색으로
    label.classList.toggle('racing-title', !!title && !tinted);
    label.classList.toggle('custom-title', tinted);
    label.classList.toggle('title-effect-shine', tinted && title.effect === 'SHINE');
    if (tinted && title.color) label.style.setProperty?.('--title-color', title.color);
    else label.style.removeProperty?.('--title-color');
    label.dataset.colorTarget = tinted ? title.colorTarget || 'TITLE' : '';
    label.dataset.effect = tinted ? title.effect || 'NONE' : '';
  }

  renderNameTag(label, title, name, custom = false, activity = '') {
    const key = `${title}\0${name}\0${custom}\0${activity}`;
    if (label.dataset.contentKey === key) return;
    label.dataset.contentKey = key;
    label.classList.toggle('has-activity', !!activity);
    const namePart = document.createElement('span'); namePart.className = 'n-player-name'; namePart.textContent = name;
    if (!title && !activity) {
      if (custom) label.replaceChildren(namePart);
      else label.textContent = name;
      return;
    }
    const titlePart = document.createElement('span'); titlePart.className = 'n-title'; titlePart.textContent = title;
    const separator = document.createElement('span'); separator.textContent = ' · ';
    const parts = title ? [titlePart, separator, namePart] : [namePart];
    if (activity) {
      const statusPart = document.createElement('span'); statusPart.className = 'n-game-activity'; statusPart.textContent = activity;
      if (activity.startsWith('🎣 ')) {
        const icon = document.createElement('img'); icon.className = 'n-activity-icon'; icon.src = FISHING_ACTIVITY_ICON; icon.alt = ''; icon.width = 18; icon.height = 18;
        const caption = document.createElement('span'); caption.textContent = activity.slice(3);
        statusPart.replaceChildren(icon, caption);
      }
      parts.unshift(statusPart);
    }
    label.replaceChildren(...parts);
  }

  // 수영장 · 온탕 (물가 E 자리 · water 영역) 목록 — 섬 소품이 다 놓인 뒤 처음 쓸 때 모음 (benchSeatAt 과 같음)
  poolList() {
    if (!this.pools?.length) this.pools = (this.world.interactables || []).filter((it) => it.kind === 'pool' && it.water?.inside);
    return this.pools;
  }

  // (x, z) 에 있는 벤치 자리 { x, z, seatH } (BENCH_SEAT_R 안 · 없으면 null). 벤치 목록은 섬 소품(world.interactables)이 다 놓인 뒤 처음 쓸 때 모음
  benchSeatAt(x, z) {
    if (!this.benches?.length) this.benches = (this.world.interactables || []).filter((it) => it.kind === 'bench');
    let best = null, bd = BENCH_SEAT_R;
    for (const b of this.benches) {
      if (Math.abs(b.x - x) > 2 || Math.abs(b.z - z) > 2) continue;
      for (const [sx, sz] of b.seats) { const d = Math.hypot(sx - x, sz - z); if (d < bd) { bd = d; best = { x: sx, z: sz, seatH: b.seatH, lie: !!b.lie, yaw: b.ry }; } }
    }
    return best;
  }

  // 시연 (companionBoat 등): 내 화면에서만 이 주민 몸을 숨김 — 연출이 같은 주민을 따로 그리는 동안 둘로 보이지 않게
  hideLocally(id, on) {
    if (!id) return;
    this.localHidden ??= new Set();
    if (on) this.localHidden.add(id); else this.localHidden.delete(id);
  }
  // 시연 4단계: 이 주민(AI 주민)이 기본 차로 다니면 내 화면에서만 사람들이 만든 차(createdCars.js)로 그림.
  //  서버가 진짜 차 카드를 보내면 그 차가 이김 (render 가 key 를 바꿈). car=null 이면 원래 차로 되돌림
  usesDefaultCar(id) { const c = this.list.get(id)?.car; return !!c && c.key === 'default' && !c.drawn && !c.rental; }
  useCreatedCar(id, car) {
    const c = this.list.get(id)?.car;
    if (!c) return false;
    if (!car) { if (String(c.key).startsWith('demo:')) { c.key = null; c.render(c.lastV); } return true; }
    if (c.key === `demo:${car.listingId}`) return true;
    try {
      if (car.drawn) c.useDrawn(car.model); else c.useModel(car.model, `listing:${car.listingId}`);
      c.key = `demo:${car.listingId}`;
      return true;
    } catch (e) { console.warn('제작 차를 입히지 못했어요', e); c.key = null; c.render(c.lastV); return false; }
  }
  createdCarIds() { return [...this.list.values()].map((r) => r.car?.key).filter((k) => String(k).startsWith('demo:')).map((k) => k.slice(5)); }
  boatFor(r, on, b) {
    if (on && !r.boat) { r.boat = makeTaxiBoat(); this.world.scene.add(r.boat); }
    if (!r.boat) return;
    r.boat.visible = on;
    if (on) {
      r.boat.position.set(b.x, b.y, b.z);
      r.boat.rotation.set(0, b.heading, 0);
    }
  }

  // 바다 낚시 중인 주민: 손에 낚싯대 · 바라보는 쪽 물 위에 찌 (worldSeaFishing.js 와 같은 모양)
  fishFor(r, on, s, t, now) {
    if (!on) { this.dropRod(r); return; }
    if (!r.fish) { r.fish = fishingGear(); this.world.scene.add(r.fish.bobber, r.fish.line); }
    const g = r.fish, J = r.av.joints;
    const holding = r.fishPhase === 'caught' && r.catchLook;
    if (holding) {
      // 낚아 든 물고기: 낚싯대는 잠깐 내려놓고 양손으로 앞에 들어 보임 (옆으로 눕혀 몸통이 다 보이게)
      g.rod.removeFromParent();
      g.bobber.visible = g.line.visible = false;
      if (!r.catchMesh) {
        r.catchMesh = buildCaughtFish(r.catchLook, { lite: true, natural: true });
        const inner = r.catchMesh.userData?.inner;
        if (inner) { inner.rotation.z = 0; inner.position.y = 0; } // 매달린 자세(머리 위) → 옆으로 누운 자세
        this.world.scene.add(r.catchMesh);
      }
      J.armL.rotation.x = J.armR.rotation.x = HOLD_ARM_X; J.armL.rotation.z = HOLD_ARM_Z; J.armR.rotation.z = -HOLD_ARM_Z;
      r.av.root.updateMatrixWorld(true);
      J.handL.getWorldPosition(handL); J.handR.getWorldPosition(v3);
      const dx = Math.sin(s.yaw), dz = Math.cos(s.yaw);
      r.catchMesh.position.set((handL.x + v3.x) / 2 + dx * HOLD_AHEAD, (handL.y + v3.y) / 2 + 0.05, (handL.z + v3.z) / 2 + dz * HOLD_AHEAD);
      animateCaughtFish(r.catchMesh, t);
      r.catchMesh.rotation.set(0, showcaseHeading(dx, dz), 0);
      return;
    }
    if (r.catchMesh) this.dropCatch(r);
    if (g.rod.parent !== J.handR) { g.rod.position.set(0, -1.3 * r.av.s, 0); J.handR.add(g.rod); }
    const pose = remoteFishingPose(r.fishPhase || 'wait', (now - (r.fishPhaseAt ?? now)) / 1000, t);
    J.armR.rotation.x = pose.arm; J.armR.rotation.z = 0.05;
    const showingCatch = !!r.showcase?.fish;
    g.rod.visible = !showingCatch;
    // 멀어서 간략 모형(lodProxy)으로 그릴 때는 몸과 함께 낚싯대도 숨겨짐 → 줄 · 찌만 허공에 떠 보였음. 같이 숨김
    const bodyShown = !r.av.lodProxy?.visible && !r.av.riderHidden;
    g.bobber.visible = g.line.visible = !showingCatch && bodyShown;
    if (!g.bobber.visible) return;
    // 밤엔 내 찌처럼 케미가 형광 (engine 이 others.night 를 넣어 줌 · 바뀔 때만 칠함)
    const glow = Math.round((this.night || 0) * 20) / 20;
    if (g.glow !== glow) { g.glow = glow; setBobberGlow(g.bobber, glow); }
    r.av.root.updateMatrixWorld(true);
    g.tip.getWorldPosition(v3);
    if (pose.distance === 0) g.bobber.position.set(v3.x, v3.y - 0.55, v3.z);
    else g.bobber.position.set(s.x + Math.sin(s.yaw) * pose.distance, WATER_Y + pose.lift + Math.sin(t * 2.2) * 0.03, s.z + Math.cos(s.yaw) * pose.distance);
    const pos = g.line.geometry.attributes.position;
    pos.setXYZ(0, v3.x, v3.y, v3.z);
    pos.setXYZ(1, g.bobber.position.x, g.bobber.position.y + 0.15, g.bobber.position.z);
    pos.needsUpdate = true;
  }
  dropRod(r) {
    this.dropCatch(r);
    if (!r.fish) return;
    r.fish.rod.removeFromParent();
    r.fish.bobber.visible = r.fish.line.visible = false;
  }

  // 세워 둔 차 · 타고 가는 차: 땅 높이에 맞춰 그 방향으로
  carFor(r, show, c, me) {
    const car = r.car;
    car.root.visible = !!(show && c && me && Math.hypot(c.x - me.x, c.z - me.z) <= HIDE_FAR);
    if (car.root.visible) car.place(c.x, this.world.levelY ? this.world.levelY(c.x, c.z, car.root.position.y) : this.world.groundY(c.x, c.z), c.z, c.h); // 고가 진입로 밑·위 (city.js levelY)
  }

  // 같이 타기 (rideAlong.js): 지금 보이는 차 자리 { x, z, h } · 타기 후보 목록
  //  빠른 길(rc)이 살아 있으면 그 값 (동승 카메라용)
  carOf(id) {
    const r = this.list.get(id);
    if (!r) return null;
    return (r.fast && this.fastCar(r, performance.now())) || r.carNow || null;
  }
  // 빠른 길 차 자리: 10ms 안에 다시 물으면 같은 값 (같은 프레임의 동승 카메라 · 차 모습이 어긋나지 않게)
  fastCar(r, now) {
    const k = r.fastNow;
    if (k && Math.abs(now - k.at) < 10) return k.c;
    const c = sampleFastCar(r, now);
    r.fastNow = { at: now, c };
    return c;
  }
  // ride 알림 { driver, riders, seats } → 탄 주민마다 좌석 번호 (바이너리 state 에는 좌석 칸이 없어 이것으로)
  seats(m) {
    if (!Array.isArray(m?.riders)) return;
    for (const id of m.riders) { const r = this.list.get(id); if (r) r.st = seatOf(m, id); }
  }
  rideCandidates() {
    return [...this.list.values()].map((r) => ({ id: r.id, name: r.name, member: r.member, place: r.place, car: r.carNow, riding: !!r.on }));
  }

  // 친구 목록은 소셜 API가 정본이다. 공개 표시 이름(name)은 잘릴 수 있어 전체 회원 닉네임(member)으로 구분한다.
  setFriends(names = []) { this.friends = friendNicknameSet(names); }
  setBestFriends(names = []) { this.bestFriends = friendNicknameSet(names); }

  // 장소 라벨의 "근처 주민 수" — 섬에 보이는 주민만
  countNear(x, z, hw, hd) {
    let n = 0;
    for (const r of this.list.values()) {
      const p = r.av.root.position;
      if (r.av.root.visible && Math.abs(p.x - x) < hw && Math.abs(p.z - z) < hd) n++;
    }
    return n;
  }

  placeTag(tag, pos, camera, visible, now, me, inside = false, height = 2.0 * (inside ? 1 : PERSON)) {
    const talking = now < tag.until;
    const d = me && pos ? Math.hypot(pos.x - me.x, pos.z - me.z) : 0;
    const showName = visible && tag.label.isConnected && d < NAME_FAR;
    const showBubble = visible && talking && d < BUBBLE_FAR;
    if (!showName && !showBubble) { tag.el.style.display = 'none'; return; }
    // 건물 · 나무 뒤면 이름표만 흐리게 (말풍선은 그대로) — 섬에서만 · 주민마다 OCCLUDE_EVERY 마다 한 번 검사
    if (showName && tag.occlude && !inside && this.occlusion) {
      if (!(now < tag.occAt)) {
        camPos.setFromMatrixPosition(camera.matrixWorld);
        tag.occluded = this.occlusion.occluded(camPos, pos.x, pos.y + height, pos.z, now);
        tag.occAt = now + OCCLUDE_EVERY * (0.75 + Math.random() * 0.5); // 주민마다 검사 때를 흩어 한 프레임에 몰리지 않게
      }
    } else tag.occluded = false;
    const dim = tag.occluded ? OCCLUDED_OPACITY : '';
    if (tag.label.style.opacity !== dim) tag.label.style.opacity = dim;
    // 휘는 지평선 셰이더와 같은 계산 (toon.js: mvPosition.y -= z² · uCurve)
    v3.set(pos.x, pos.y + height, pos.z).applyMatrix4(camera.matrixWorldInverse);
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
      rows.push({ id: r.id, name: r.name, member: r.member, vk: r.vk, where: r.away ? '💤 자리 비움' : this.where(r.place, p.x, p.z), shirt: r.look?.shirt, look: r.look });
    }
    const key = JSON.stringify(rows);
    if (!force && key === this.listKey) return;
    this.listKey = key;
    ui.set({ residents: rows });
    ui.merge('net', { count: rows.length });
  }

  // 미니맵 점
  dots() {
    const out = [];
    for (const r of this.list.values()) if (r.av.root.visible || (SEEN_ON_ISLAND.has(r.place) && r.buf.length)) out.push({
      x: r.av.root.position.x, z: r.av.root.position.z, name: r.name, member: r.member,
      friend: isMapFriend(r.member, this.friends),
    });
    return out;
  }
}
