// ============================================================
//  🎬 신규 가입자 첫 튜토리얼 (서버 player_tutorial · backend tutorial/TutorialService)
//   ARRIVAL: 열차가 서울섬역(시청 트램 정류장)에 서고 내림 → 김싸피가 다가와 인사       (컷신)
//   TALK   : 플레이어가 직접 걸어가 김싸피에게 말 걸기                                 (조작)
//   TOUR   : 미니맵 별 · 낚시 · 농사 · 팔기 · 꾸미기 · 은행 로또 · 집 · 수상택시 · 폰 택시 · 친구와 사진 → 다시 역 (컷신)
//  미리 녹화한 영상이 아니라 게임 장면 안에서 카메라만 움직임. 내 캐릭터는 지금 모습 그대로 (Avatar(S.look))
//  컷신 속 낚시 · 판매 · 구매는 보여 주기만: 서버 · 냥 · 아이템은 바뀌지 않음
//  김싸피는 섬의 모두가 같이 보는 주민이라, 튜토리얼 동안은 같은 모델로 만든 내 화면 전용 김싸피를 씀
// ============================================================
import * as THREE from 'three';
import { Avatar, npcLook } from './character.js';
import { RANGI } from './llmNpc.js';
import { makeTramCar, setTramDoors } from './tramLook.js';
import { carSide } from './railway.js';
import { makeTaxiBoat } from './watertaxi.js';
import { fishingGear } from './worldSeaFishing.js';
import { plotModel } from './farm.js';
import { makeSeaFishModel } from './seaFishModel.js';
import { buildCaughtFish, animateCaughtFish } from './caughtFishMesh.js';
import { nearestSeaFishingShore, seaFishingSpot } from './seaFishingShore.js';
import { FARM_ISLAND, FARM_SHOW_FIELD, FARM_SHOW_CAMERA } from './farmIsland.js';
import { CAR_GAP } from './tramLine.js';
import { PERSON, T as TILE, LANDMARKS } from './seoulMap.js';
import { plazaLayout } from './gwanghwamunPlaza.js';
import LINE from '../../../shared/tram-line.json' with { type: 'json' };
import { openSide } from './firstTutorialScript.js';
import { advanceDialogChars } from './dialogTyping.js';

export { SPEAKER, STATION_NAME, SKIP_NOTE, TALK_GOAL, ARRIVAL_SHOTS, TOUR_SHOTS, STEPS, shotsSeconds, tutorialScript } from './firstTutorialScript.js';

const ease = (k) => k * k * (3 - 2 * k);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const yawTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);
export const HELLO_GAP = 1.4; // 말 건 직후 장면에서 나와 김싸피 사이 거리 (어디서 말을 걸든 같음)
// 사진 장면 대역 친구 둘 (하늘색 셔츠 · 분홍 셔츠)
const FRIEND_LOOKS = [npcLook({ shirt: '#7ec8e3', pants: '#2f4b7c', hair: '#5b3a1e' }), npcLook({ shirt: '#f4a7c0', pants: '#4a4060', hair: '#1f1a17', skin: '#f6d2b3' })];

// 느낌표 말풍선 (말 걸 수 있는 김싸피 머리 위)
function bangSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffd166'; g.strokeStyle = '#fff'; g.lineWidth = 5;
  g.beginPath(); g.arc(32, 30, 24, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#3b3561'; g.font = 'bold 38px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 32, 32);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.setScalar(0.42); s.renderOrder = 10;
  return s;
}

export class TutorialDirector {
  // env: { world, camera, look: () => 지금 내 모습 }
  constructor(env) {
    this.env = env;
    this.world = env.world;
    this.camera = env.camera;
    this.focus = new THREE.Vector3();
    this.props = new THREE.Group(); this.world.scene.add(this.props);
    this.actor = this.makeAvatar(env.look());
    this.guide = this.makeAvatar(RANGI.look);
    this.bang = bangSprite(); this.bang.visible = false; this.props.add(this.bang);
    this.shots = []; this.i = 0; this.t = 0; this.lineShown = 0; this.cur = null;
    this.st = this.stationInfo();
    this.actorAnim = {}; this.guideAnim = {};
  }

  makeAvatar(look) {
    const av = new Avatar(look, { height: 1.7 });
    av.root.scale.setScalar(PERSON);
    this.world.scene.add(av.root);
    return av;
  }
  setActorLook(look) {
    const old = this.actor, p = old.root.position.clone(), ry = old.root.rotation.y, vis = old.root.visible;
    old.dispose(); old.root.removeFromParent();
    this.actor = this.makeAvatar(look);
    this.actor.root.position.copy(p); this.actor.root.rotation.y = ry; this.actor.root.visible = vis;
  }
  ground(x, z) { return this.world.groundY(x, z); }
  put(av, x, z, yaw) { av.root.position.set(x, this.ground(x, z), z); if (yaw !== undefined) av.root.rotation.y = yaw; av.root.visible = true; }

  // 서울섬역 = 시청 트램 정류장: 승강장 가운데 · 내리는 곳(출구) · 선로 방향 · 바깥(출구 쪽) 방향 · 열차가 서는 자리
  stationInfo() {
    const w = this.world, s = w.stations.find((q) => q.id === 'cityhall') || w.stations[0];
    const rail = w.railway, d = LINE.stations.find((q) => q.id === s.id)?.d ?? 0;
    const a = rail ? rail.at(d - CAR_GAP) : { x: s.x, z: s.z }, b = rail ? rail.at(d - CAR_GAP + 1) : { x: s.x + 1, z: s.z };
    const along = new THREE.Vector2(b.x - a.x, b.z - a.z).normalize();
    const exit = s.exit ? { x: s.exit[0], z: s.exit[1] } : { x: s.x, z: s.z + 1 };
    let out = new THREE.Vector2(exit.x - s.x, exit.z - s.z);
    out = out.lengthSq() > 1e-4 ? out.normalize() : new THREE.Vector2(-along.y, along.x);
    return { x: s.x, z: s.z, exit, along: { x: along.x, z: along.y }, out: { x: out.x, z: out.y }, head: d };
  }
  // 출구에서 바깥으로 o칸 · 선로 방향으로 l칸 (걸을 수 없으면 가까운 걸을 수 있는 점)
  near(o, l = 0) {
    const s = this.st, x = s.exit.x + s.out.x * o + s.along.x * l, z = s.exit.z + s.out.z * o + s.along.z * l;
    if (this.world.canWalk(x, z, 0.3)) return { x, z };
    for (let r = 0.4; r < 3; r += 0.4) for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      if (this.world.canWalk(px, pz, 0.3)) return { x: px, z: pz };
    }
    return { x, z };
  }
  get talkSpot() { return this.near(4.2, 1.2); }

  begin(shots) { this.shots = shots; this.i = 0; this.t = 0; this.setup(); }
  get shot() { return this.shots[this.i] || null; }
  get progress() { return this.cur ? clamp01(this.t / this.cur.secs) : 0; }
  get ready() { return !!this.cur && this.t >= this.cur.secs; }
  get textReady() { return !!this.cur && this.lineShown >= this.cur.line.length; }
  revealLine() { if (this.cur) this.lineShown = this.cur.line.length; }
  advance() {
    if (!this.textReady) return false;
    this.i++;
    if (this.i >= this.shots.length) { this.cur = null; return true; }
    this.setup();
    return false;
  }

  clearProps() {
    // 컷신 열차는 섬 열차 · 건물과 같은 공유 상자 모양(world.js rbox)을 쓰므로 버리지 않고 떼어 두었다가 다시 씀
    for (const o of [...this.props.children]) if (o !== this.bang) { o.removeFromParent(); if (!this.trainCars?.includes(o)) o.traverse?.((m) => { m.geometry?.dispose?.(); }); }
    if (this.world.railway) this.world.railway.hidden = false; // 도착 장면이 끝나면 섬 열차를 다시 보임
    this.actor.root.scale.setScalar(PERSON);
    this.cars = null; this.boat = null; this.rod = null; this.sparkles = null; this.handProp?.removeFromParent(); this.handProp = null;
    this.fishLine = null; this.fishArm = null; this.fishPull = 0; this.splashFx = null; this.caught = false; this.fishProp = null; // 낚시 컷 (줄 · 팔 자세 · 물보라)
  }
  holdInHand(obj) { this.handProp?.removeFromParent(); this.handProp = obj; obj.position.set(0, -1.3 * this.actor.s, 0); this.actor.joints.handR.add(obj); }

  // 가게 문(상호작용 자리) 앞 장면: 내가 문 앞에서 문을 보고, 카메라는 바깥에서 비스듬히
  doorShot(it, { side = 1, dist = 5.8, h = 2.5, face = 'door' } = {}) {
    const o = openSide((x, z) => this.world.canWalk(x, z, 0.3), it.x, it.z);
    const ax = it.x + o.x * 1.3 - o.z * side * 0.7, az = it.z + o.z * 1.3 + o.x * side * 0.7;
    const toDoor = Math.atan2(-o.x, -o.z);
    this.put(this.actor, ax, az, face === 'camera' ? toDoor + Math.PI * 0.85 : toDoor);
    const px = -o.z * side, pz = o.x * side; // 옆
    const gy = this.ground(it.x, it.z);
    const look = v3(it.x + o.x * 0.6, gy + 1.0, it.z + o.z * 0.6);
    return {
      p0: v3(it.x + o.x * dist + px * 2.2, gy + h + 0.4, it.z + o.z * dist + pz * 2.2), l0: look.clone(),
      p1: v3(it.x + o.x * (dist - 0.8) + px * 1.2, gy + h, it.z + o.z * (dist - 0.8) + pz * 1.2), l1: look.clone().setY(gy + 1.1),
    };
  }
  find(pred) { return this.world.interactables.find(pred); }

  setup() {
    const s = this.shot;
    this.cur = s; this.t = 0; this.lineShown = 0;
    if (!s) return;
    this.actorAnim = {}; this.guideAnim = {};
    this.clearProps(); this.clearFriends();
    this.bang.visible = false;
    // 성수 장면에서 잠깐 입혀 본 옷 · 머리는 그 장면이 끝나면 원래 모습으로 (컷신 전용 몸이라 저장 · 보유와 무관)
    if (this.restyle?.revert && this.restyle.done) { this.setActorLook(this.env.look()); this.restyle = null; }
    if (s.cut) this.guide.root.visible = false;
    const S = this.st, W = this.world;
    const fn = this[`shot_${s.id}`];
    this.cam = fn ? fn.call(this, s) : null;
    if (!this.cam) this.cam = this.twoShot();
  }

  // ---------- 장면들 ----------
  shot_arrive() {
    const S = this.st, rail = this.world.railway;
    this.trainCars ||= [0, 1, 2].map((i) => makeTramCar(i === 0, rail?.win || new THREE.MeshBasicMaterial({ color: '#d4eef6' }), { cutoutDoor: i === 1 }));
    this.cars = this.trainCars; for (const c of this.cars) { setTramDoors(c, 0, 0); this.props.add(c); }
    // 섬 열차(서버 · 혼자 돌리는 tramSim)는 컷신과 따로 계속 돌아서, 마침 시청역에 서 있거나 지나가면 컷신 열차와 같은 자리에 겹쳐
    //  두 겹으로 깜빡이다가(같은 면이 겹쳐 차체가 비쳐 보임) 섬 열차만 먼저 떠났음 → 이 장면 동안은 내 화면에서 숨김
    if (rail) rail.hidden = true;
    this.actor.root.visible = false; this.guide.root.visible = false;
    const exit = this.near(0.2), gy = this.ground(exit.x, exit.z);
    this.exitAt = exit;
    const look = v3(S.x, gy + 1.0, S.z);
    return {
      p0: v3(S.exit.x + S.out.x * 7 - S.along.x * 5, gy + 3.4, S.exit.z + S.out.z * 7 - S.along.z * 5), l0: look.clone().addScaledVector(v3(S.along.x, 0, S.along.z), -3),
      p1: v3(S.exit.x + S.out.x * 5.2 + S.along.x * 1.5, gy + 2.2, S.exit.z + S.out.z * 5.2 + S.along.z * 1.5), l1: look,
    };
  }
  tick_arrive(u, t) {
    const S = this.st, rail = this.world.railway, secs = this.cur.secs, k = u * secs;
    const stop = S.head;
    const inT = 3.0, head = stop - 26 * Math.pow(1 - clamp01(k / inT), 2);
    if (rail && this.cars) rail.placeCars(this.cars, head);
    // 열차가 서면 가운데 칸 문이 열리고, 원래 크기의 캐릭터가 차체의 문 구멍을 통해 보이며 밖으로 내려온다.
    const e = this.exitAt, open = clamp01((k - inT) / 0.45);
    if (this.cars) for (const c of this.cars) setTramDoors(c, open, carSide(c, e.x, e.z));
    const k0 = inT + 0.3, IN = 0.5, WALK = 0.9;
    if (k > k0 && rail) {
      const m = rail.midCar(stop), d = rail.doorFront(m, e.x, e.z);
      const v = clamp01((k - k0) / IN), w = clamp01((k - k0 - IN) / WALK);
      if (w <= 0) {
        this.put(this.actor, m.x + (d.x - m.x) * v, m.z + (d.z - m.z) * v, yawTo(m, d));
        this.actor.root.position.y = m.h + 0.39; // 열차 바닥(차체 바닥 0.35 + 차체 배치 0.04)
      } else {
        this.put(this.actor, d.x + (e.x - d.x) * w, d.z + (e.z - d.z) * w, yawTo(d, e));
        this.actor.root.position.y = m.h + 0.39 + (this.ground(e.x, e.z) - m.h - 0.39) * w;
      }
      this.actorAnim = { moving: w < 1 };
      if (w >= 1) this.actorAnim = { yaw: yawTo(d, e) + Math.sin((k - k0 - IN - WALK) * 2.6) * 0.9 }; // 두리번
    } else if (!rail && k > inT) { this.put(this.actor, this.exitAt.x, this.exitAt.z); }
  }

  shot_greet() {
    const a = this.exitAt || this.near(0.2);
    this.put(this.actor, a.x, a.z);
    const from = this.near(9, 3), to = this.talkSpot;
    this.guideFrom = from; this.guideTo = to;
    this.put(this.guide, from.x, from.z, yawTo(from, to));
    const gy = this.ground(a.x, a.z), dir = new THREE.Vector2(to.x - a.x, to.z - a.z).normalize();
    this.actor.root.rotation.y = Math.atan2(dir.x, dir.y);
    // 둘을 옆에서: 승강장(선로) 반대쪽 옆에 서서 나와 다가오는 김싸피를 한 화면에
    const mx = (a.x + to.x) / 2, mz = (a.z + to.z) / 2;
    let px = -dir.y, pz = dir.x;
    if (Math.hypot(mx + px * 5 - this.st.x, mz + pz * 5 - this.st.z) < Math.hypot(mx - px * 5 - this.st.x, mz - pz * 5 - this.st.z)) { px = -px; pz = -pz; }
    return {
      p0: v3(mx + px * 6.2 - dir.x * 1.2, gy + 2.4, mz + pz * 6.2 - dir.y * 1.2), l0: v3(mx, gy + 0.9, mz),
      p1: v3(mx + px * 5.4, gy + 2.1, mz + pz * 5.4), l1: v3(mx + dir.x * 0.4, gy + 0.9, mz + dir.y * 0.4),
    };
  }
  tick_greet(u, t) {
    const k = u * this.cur.secs, w = ease(clamp01(k / 2.6)), f = this.guideFrom, g = this.guideTo;
    const x = f.x + (g.x - f.x) * w, z = f.z + (g.z - f.z) * w;
    this.put(this.guide, x, z);
    const a = this.actor.root.position;
    this.guideAnim = w < 1 ? { moving: true, yaw: yawTo(f, g) } : { wave: true, yaw: yawTo(g, a) };
    this.actorAnim = { yaw: yawTo(a, { x, z }) };
  }

  // TALK 다음 첫 장면: 내가 다가온 쪽에서 둘이 마주 봄 · 거리는 늘 HELLO_GAP
  //  (바짝 붙어 말을 걸면 내 자리를 그대로 써서 둘이 겹쳐 입 맞추는 것처럼 보였음)
  shot_hello() {
    const p = this.env.playerPos?.() || this.near(3), g = this.talkSpot;
    let dx = p.x - g.x, dz = p.z - g.z, d = Math.hypot(dx, dz);
    if (d < 0.3) { const r = this.guide.root.rotation.y; dx = Math.sin(r); dz = Math.cos(r); d = 1; } // 거의 겹침 → 김싸피가 보던 쪽
    const ax = g.x + (dx / d) * HELLO_GAP, az = g.z + (dz / d) * HELLO_GAP;
    this.put(this.actor, ax, az, yawTo({ x: ax, z: az }, g));
    this.put(this.guide, g.x, g.z, yawTo(g, { x: ax, z: az }));
    this.guideAnim = { wave: true };
    return this.twoShot();
  }
  twoShot() {
    const a = this.actor.root.position, g = this.guide.root.visible ? this.guide.root.position : a.clone().add(v3(1, 0, 1));
    const mx = (a.x + g.x) / 2, mz = (a.z + g.z) / 2, dx = g.x - a.x, dz = g.z - a.z, d = Math.hypot(dx, dz) || 1;
    const px = -dz / d, pz = dx / d, gy = this.ground(mx, mz);
    return { p0: v3(mx + px * 4.8, gy + 2.0, mz + pz * 4.8), l0: v3(mx, gy + 0.9, mz), p1: v3(mx + px * 4.0, gy + 1.8, mz + pz * 4.0), l1: v3(mx, gy + 0.9, mz) };
  }
  tick_hello(u) { if (u > 0.5) this.guideAnim = { yaw: this.guide.root.rotation.y }; }

  shot_map() {
    const a = this.actor.root.position, ry = this.actor.root.rotation.y, gy = this.ground(a.x, a.z);
    const bx = -Math.sin(ry), bz = -Math.cos(ry);
    // 위에서 내려다보며 천천히 올라감 (가로등 · 나무에 가리지 않게) · 화면 오른쪽엔 미니맵 카드
    return { p0: v3(a.x + bx * 4.5 + bz * 2, gy + 6, a.z + bz * 4.5 - bx * 2), l0: v3(a.x, gy + 0.6, a.z), p1: v3(a.x + bx * 5.5 + bz * 2.6, gy + 8.5, a.z + bz * 5.5 - bx * 2.6), l1: v3(a.x - bx * 1.2, gy + 0.3, a.z - bz * 1.2) };
  }

  shot_fish() {
    const map = this.world.map, cw = (x, z) => this.world.canWalk(x, z, 0.3);
    const start = { x: FARM_ISLAND.x + FARM_ISLAND.rx * 0.6, z: FARM_ISLAND.z };
    const spot = nearestSeaFishingShore(map, start.x, start.z, cw, 120) || nearestSeaFishingShore(map, this.st.x, this.st.z, cw, 400);
    if (!spot) return null;
    const sea = seaFishingSpot(map, spot.x, spot.z) || { dx: 1, dz: 0 };
    this.put(this.actor, spot.x, spot.z, Math.atan2(sea.dx, sea.dz));
    const gear = fishingGear();
    this.holdInHand(gear.rod); this.rod = gear;
    const by = -0.42, bob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshToonMaterial({ color: '#ff5a4f' }));
    bob.position.set(spot.x + sea.dx * 3.2, by, spot.z + sea.dz * 3.2); this.props.add(bob); this.bobber = bob;
    this.bobberHome = bob.position.clone();
    // 하얀 낚싯줄: 1px 선은 거의 안 보여서 가는 원기둥을 낚싯대 끝 → 찌(물고기 입)까지 매 프레임 늘여 놓음
    const line = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 6, 1, true), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.props.add(line); this.fishLine = line;
    const gy = this.ground(spot.x, spot.z), px = -sea.dz, pz = sea.dx;
    this.actorAnim = { yaw: Math.atan2(sea.dx, sea.dz) };
    return {
      p0: v3(spot.x + px * 3.4 - sea.dx * 1.6, gy + 1.7, spot.z + pz * 3.4 - sea.dz * 1.6), l0: v3(spot.x + sea.dx * 1.6, gy + 0.6, spot.z + sea.dz * 1.6),
      p1: v3(spot.x + px * 2.7 - sea.dx * 1.0, gy + 1.5, spot.z + pz * 2.7 - sea.dz * 1.0), l1: v3(spot.x + sea.dx * 1.8, gy + 0.5, spot.z + sea.dz * 1.8),
    };
  }
  // 낚시 한 컷 (4초): 기다림 → 입질(찌가 콕콕) → 챔질(낚싯대를 확 들어 올림) → 물고기가 포물선을 그리며 물 밖으로 → 줄 끝에 매달려 파닥
  tick_fish(u, t) {
    const ease = (a, b) => { const k = clamp01((u - a) / (b - a)); return k * k * (3 - 2 * k); };
    const bite = u > 0.42 && u < 0.6, pull = ease(0.58, 0.8);
    // 오른팔: 낚싯대를 앞으로 비스듬히 든 자세(-0.9) → 입질에 살짝 떨림 → 챔질로 머리 위까지(-2.2) · 매단 뒤 살짝 내림(-1.9)
    this.fishArm = -0.9 - (bite ? 0.15 + Math.sin(t * 26) * 0.06 : 0) - pull * 1.3 + ease(0.85, 1) * 0.3;
    if (!this.rod || !this.bobber) return;
    if (u < 0.6) {
      // 찌: 물결에 둥실 · 입질 때 콕콕 잠김
      this.bobber.position.copy(this.bobberHome);
      this.bobber.position.y = this.bobberHome.y + Math.sin(t * 3) * 0.04 - (bite ? Math.abs(Math.sin(t * 11)) * 0.09 : 0);
    } else if (!this.caught) {
      this.caught = true; this.bobber.visible = false;
      const fish = buildCaughtFish({ shape: 'stream', color: '#9fb0bd', lengthCm: 26 }); this.props.add(fish); this.fishProp = fish;
      this.splash(this.bobberHome);
    }
    this.fishPull = pull;
    this.actorAnim = { yaw: this.actor.root.rotation.y };
  }
  // 팔 자세를 정한 뒤(animate) 낚싯대 끝 기준으로 물고기 · 줄을 놓음 (먼저 놓으면 줄이 한 프레임 전 낚싯대 끝에 남음)
  followRod(t) {
    if (!this.rod || !this.bobber) return;
    const tip = this.rod.tip.getWorldPosition(new THREE.Vector3());
    let end = this.bobber.position;
    if (this.fishProp) {
      // 물 위 찌 자리 → 낚싯대 끝 아래 (줄 길이 0.75) 로 포물선 · 다 올라오면 줄 끝에서 흔들림
      const k = this.fishPull || 0, hang = tip.clone(); hang.y -= 0.75;
      this.fishProp.position.lerpVectors(this.bobberHome, hang, k);
      this.fishProp.position.y += Math.sin(k * Math.PI) * 1.1;
      if (k >= 1) { this.fishProp.position.x += Math.sin(t * 2.2) * 0.06; this.fishProp.position.z += Math.cos(t * 1.7) * 0.04; }
      animateCaughtFish(this.fishProp, t * (k < 1 ? 2.2 : 1));
      if (k < 1) this.fishProp.rotation.z += Math.sin(t * 20) * 0.35; // 끌려 나오며 파닥파닥
      end = this.fishProp.position;
    }
    this.stretchLine(tip, end);
  }
  stretchLine(a, b) {
    const L = this.fishLine; if (!L) return;
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    L.position.copy(a).addScaledVector(d, 0.5);
    L.scale.set(1, Math.max(0.001, len), 1);
    L.quaternion.setFromUnitVectors(UP, d.normalize());
  }
  // 물고기가 나올 때 물보라 (흰 방울 몇 개가 튀었다 사라짐 — tick 에서 같이 움직임)
  splash(at) {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true });
    for (let i = 0; i < 8; i++) { const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), m); d.userData.v = new THREE.Vector3(Math.cos(i * 0.8) * 0.9, 1.6 + (i % 3) * 0.35, Math.sin(i * 0.8) * 0.9); g.add(d); }
    g.position.copy(at); g.userData.age = 0; this.props.add(g); this.splashFx = g;
  }

  shot_farm() {
    this.caught = false; this.fishProp = null;
    const c = FARM_SHOW_FIELD, k = FARM_SHOW_CAMERA; // 이 둘레는 맵에서 나무를 비워 둠 (farmIslandScene.js)
    const crops = ['TOMATO', 'LETTUCE', 'TOMATO', 'LETTUCE', 'TOMATO', 'LETTUCE'];
    crops.forEach((code, i) => {
      const cx = c.x + (i % 3) * 1.15 - 1.15, cz = c.z + Math.floor(i / 3) * 1.15;
      const ripe = i % 2 === 0;
      const m = plotModel({ cropCode: code, stages: 3, stage: ripe ? 2 : 1, harvestable: ripe, needsWater: !ripe }, { x: cx, z: cz, y: this.ground(cx, cz), w: 1, d: 1 });
      this.props.add(m.group);
    });
    const ax = c.x, az = c.z - 1.0;
    this.put(this.actor, ax, az, 0);
    this.actorAnim = { work: true, yaw: 0 };
    const gy = this.ground(c.x, c.z), look = v3(c.x, gy + 0.6, c.z);
    return { p0: v3(k.x, gy + 2.4, k.z), l0: look, p1: v3(c.x + (k.x - c.x) * 0.75, gy + 2.0, c.z + (k.z - c.z) * 0.85), l1: look };
  }

  shot_sellFish() {
    const it = this.find((i) => i.kind === 'shop' && i.shop === 'noryangjin');
    if (!it) return null;
    const cam = this.doorShot(it);
    const fish = makeSeaFishModel('JACK_MACKEREL'); fish.scale.setScalar(0.45); this.holdInHand(fish);
    return cam;
  }
  shot_sellCrop() { const it = this.find((i) => i.kind === 'shop' && i.shop === 'farmshop'); return it ? this.doorShot(it, { side: -1 }) : null; }
  shot_market() {
    const it = this.find((i) => i.kind === 'marketBooth' && /채소/.test(i.label)) || this.find((i) => i.kind === 'marketBooth');
    return it ? this.doorShot(it, { dist: 4.2 }) : null;
  }
  shot_salon() {
    const it = this.find((i) => i.kind === 'shop' && i.shop === 'salon');
    if (!it) return null;
    const cam = this.doorShot(it, { face: 'camera' });
    this.restyle = { at: 0.4, look: { ...this.env.look(), hair: '#f28dbb', hairStyle: this.env.look().hairStyle || 'short' } };
    return cam;
  }
  // 성수 옷가게 앞: 정면으로 잡고 → 반짝! 하며 새우튀김옷(기존 상점 아이템 costume_shrimp)으로 짜잔
  shot_boutique() {
    const it = this.find((i) => i.kind === 'shop' && i.shop === 'boutique');
    if (!it) return null;
    const o = openSide((x, z) => this.world.canWalk(x, z, 0.3), it.x, it.z);
    const ax = it.x + o.x * 1.6, az = it.z + o.z * 1.6, gy = this.ground(ax, az);
    this.put(this.actor, ax, az, Math.atan2(o.x, o.z)); // 가게를 등지고 카메라를 봄
    const base = this.restyle?.look || this.env.look();
    this.restyle = { at: 0.25, look: { ...base, onepiece: 'costume_shrimp' }, revert: true, sparkle: true };
    const look = v3(ax, gy + 0.75, az);
    return {
      p0: v3(ax + o.x * 4.2, gy + 1.5, az + o.z * 4.2), l0: look,
      p1: v3(ax + o.x * 3.1, gy + 1.25, az + o.z * 3.1), l1: look.clone().setY(gy + 0.7),
    };
  }
  // 옷이 바뀌는 순간 몸 둘레에서 터져 퍼지는 반짝이 (금 · 흰 별가루)
  sparkleBurst(at) {
    const tex = (this.sparkTex ||= (() => {
      const c = document.createElement('canvas'); c.width = c.height = 32;
      const g = c.getContext('2d'), grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      grd.addColorStop(0, 'rgba(255,255,240,1)'); grd.addColorStop(0.3, 'rgba(255,200,40,1)'); grd.addColorStop(1, 'rgba(255,150,0,0.6)');
      g.fillStyle = grd; g.beginPath(); g.moveTo(16, 0); g.lineTo(20, 12); g.lineTo(32, 16); g.lineTo(20, 20); g.lineTo(16, 32); g.lineTo(12, 20); g.lineTo(0, 16); g.lineTo(12, 12); g.closePath(); g.fill();
      return new THREE.CanvasTexture(c);
    })());
    const group = new THREE.Group(); group.position.copy(at); this.props.add(group);
    const parts = [];
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, color: ['#ffd23f', '#ffb000', '#ff7eb6'][i % 3] }));
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.3, up = 0.2 + Math.random() * 1.2, sp = 0.9 + Math.random() * 0.9;
      s.position.set(Math.cos(a) * 0.25, 0.3 + Math.random() * 0.9, Math.sin(a) * 0.25); s.scale.setScalar(0.2 + Math.random() * 0.14);
      group.add(s); parts.push({ s, v: new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp), base: s.scale.x });
    }
    this.sparkles = { group, parts, t: 0 };
  }
  tickSparkles(dt) {
    const k = this.sparkles; if (!k) return;
    k.t += dt;
    const life = 1.1, f = Math.min(1, k.t / life);
    for (const p of k.parts) { p.s.position.addScaledVector(p.v, dt); p.v.y -= dt * 0.6; p.s.material.opacity = 1 - f; p.s.scale.setScalar(p.base * (1 + Math.sin(k.t * 14 + p.base * 40) * 0.25)); }
    if (f >= 1) { k.group.removeFromParent(); for (const p of k.parts) p.s.material.dispose(); this.sparkles = null; }
  }
  tick_restyle(u) {
    if (this.restyle && u >= this.restyle.at) {
      this.setActorLook(this.restyle.look); this.restyle.done = this.restyle.look; this.restyle.at = Infinity;
      if (this.restyle.sparkle) this.sparkleBurst(this.actor.root.position);
    }
    this.actorAnim = { yaw: this.actor.root.rotation.y, clap: u > 0.45 && u < 0.8 };
  }
  tick_salon(u) { this.tick_restyle(u); }
  tick_boutique(u, t) { this.tick_restyle(u); this.tickSparkles(this.lastDt || 0); }
  shot_lotto() { const it = this.find((i) => i.kind === 'shop' && i.shop === 'bank'); return it ? this.doorShot(it, { dist: 5.2, h: 2.6 }) : null; }
  shot_realty() { const it = this.find((i) => i.kind === 'shop' && i.shop === 'realty'); return it ? this.doorShot(it, { side: -1 }) : null; }
  shot_loan() {
    const it = this.find((i) => i.kind === 'shop' && i.shop === 'home');
    if (!it) return null;
    const cam = this.doorShot(it, { face: 'camera', dist: 6, h: 2.8 });
    this.actorAnim = { yaw: this.actor.root.rotation.y, armsUp: true };
    return cam;
  }

  shot_taxi() {
    const W = this.world, map = W.map, pier = W.piers.find((p) => p.id === 'ichon') || W.piers[0];
    if (!pier || !map) return null;
    const water = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && map.tile[map.i(tx, tz)] === TILE.WATER; };
    // 선착장에서 가장 가까운 물 → 물길 방향(물이 더 길게 이어지는 쪽)으로 달림
    let wpt = null;
    for (let r = 1; r < 8 && !wpt; r += 0.5) for (let k = 0; k < 16 && !wpt; k++) { const a = (k / 16) * Math.PI * 2, x = pier.x + Math.sin(a) * r, z = pier.z + Math.cos(a) * r; if (water(x, z) && water(x + Math.sin(a) * 1.5, z + Math.cos(a) * 1.5)) wpt = { x: x + Math.sin(a) * 1.2, z: z + Math.cos(a) * 1.2, a }; }
    if (!wpt) return null;
    let dir = null, best = -1;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2; let n = 0;
      for (let r = 1; r <= 14; r++) { if (water(wpt.x + Math.sin(a) * r, wpt.z + Math.cos(a) * r)) n++; else break; }
      if (n > best) { best = n; dir = { x: Math.sin(a), z: Math.cos(a) }; }
    }
    const len = Math.min(12, Math.max(4, best - 1));
    this.boat = makeTaxiBoat(); this.boat.scale.setScalar(0.9); this.props.add(this.boat);
    this.boatPath = { from: wpt, dir, len };
    const mid = { x: wpt.x + dir.x * len * 0.5, z: wpt.z + dir.z * len * 0.5 };
    // 카메라는 물이 더 넓게 트인 옆쪽에서 (둑 · 선착장에 가리지 않게)
    const wide = (sx) => { let n = 0; for (let r = 1; r <= 8; r++) if (water(mid.x - dir.z * sx * r, mid.z + dir.x * sx * r)) n++; return n; };
    const sd = wide(1) >= wide(-1) ? 1 : -1, px = -dir.z * sd, pz = dir.x * sd;
    return {
      p0: v3(mid.x + px * 6.5 - dir.x * 3, 3.6, mid.z + pz * 6.5 - dir.z * 3), l0: v3(wpt.x, 0.2, wpt.z),
      p1: v3(mid.x + px * 6 + dir.x * 2.5, 3.2, mid.z + pz * 6 + dir.z * 2.5), l1: v3(wpt.x + dir.x * len, 0.2, wpt.z + dir.z * len),
    };
  }
  tick_taxi(u, t) {
    const b = this.boatPath; if (!b || !this.boat) return;
    const k = ease(u), x = b.from.x + b.dir.x * b.len * k, z = b.from.z + b.dir.z * b.len * k, yaw = Math.atan2(b.dir.x, b.dir.z);
    this.boat.position.set(x, -0.42 + Math.sin(t * 4) * 0.03, z); this.boat.rotation.set(Math.sin(t * 3) * 0.03, yaw, 0);
    this.actor.root.position.set(x + b.dir.x * 0.55, -0.12, z + b.dir.z * 0.55); this.actor.root.rotation.y = yaw; this.actor.root.visible = true; // 뱃머리 (선실 지붕에 묻히지 않게)
    this.actorAnim = { yaw };
  }

  // 폰 택시: 역 앞에서 폰을 들고 화면을 봄 (폰 화면 · 택시 앱은 FirstTutorial.jsx 카드) · 카메라는 어깨 너머 옆에서 천천히 다가감
  shot_cab() {
    const a = this.near(2.2, -1.5), gy = this.ground(a.x, a.z), S = this.st;
    const yaw = Math.atan2(S.along.x, S.along.z);
    this.put(this.actor, a.x, a.z, yaw);
    const phone = new THREE.Group();
    phone.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.2, 0.025), new THREE.MeshToonMaterial({ color: '#2c2740' })));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.17), new THREE.MeshBasicMaterial({ color: '#ffe28a' }));
    screen.position.z = 0.014; phone.add(screen);
    phone.rotation.x = -0.5;
    this.holdInHand(phone);
    this.actorAnim = { yaw };
    const fx = Math.sin(yaw), fz = Math.cos(yaw), sx = fz, sz = -fx; // 앞 · 오른쪽
    const look = v3(a.x + fx * 0.3, gy + 0.85, a.z + fz * 0.3);
    return {
      p0: v3(a.x + fx * 3.2 + sx * 2.4, gy + 1.7, a.z + fz * 3.2 + sz * 2.4), l0: look.clone(),
      p1: v3(a.x + fx * 2.3 + sx * 1.6, gy + 1.45, a.z + fz * 2.3 + sz * 1.6), l1: look.clone(),
    };
  }
  tick_cab() { this.actorAnim = { yaw: this.actor.root.rotation.y }; }

  // 추억: 광화문광장 분수 앞에서 나 · 김싸피 · 친구 둘이 나란히 → 찰칵 (그 순간 화면을 찍어 폴라로이드 카드로) → 다 같이 만세
  //  친구 둘은 이 장면 전용 대역 (새 플레이어는 아직 친구가 없음) · 사진은 화면에만 보여 주고 저장하지 않음
  shot_photo() {
    const L = LANDMARKS.find((l) => l.id === 'gwanghwamun');
    if (!L) return null;
    const [, fz] = plazaLayout(L.hd).fountain;
    const cx = L.x, cz = L.z + fz + 3.0, gy = this.ground(cx, cz);
    // 왼쪽부터 친구 · 김싸피 · 나 · 친구 (모두 남쪽 = 카메라를 봄)
    this.put(this.guide, cx - 0.5, cz, 0);
    this.put(this.actor, cx + 0.5, cz, 0);
    this.friends = FRIEND_LOOKS.map((look, i) => {
      const av = this.makeAvatar(look);
      this.put(av, cx + (i ? 1.45 : -1.45), cz - 0.25, i ? -0.25 : 0.25);
      return av;
    });
    this.snap = null; this.snapped = false;
    const look = v3(cx, gy + 0.8, cz);
    return { p0: v3(cx + 0.9, gy + 1.5, cz + 5.4), l0: look.clone().setX(cx + 0.9), p1: v3(cx + 0.9, gy + 1.3, cz + 4.6), l1: look.clone().setX(cx + 0.9) }; // 넷을 화면 왼쪽으로 (오른쪽엔 폴라로이드 카드)
  }
  tick_photo(u) {
    const after = u >= 0.5;
    this.guideAnim = after ? { yaw: 0, armsUp: true } : { yaw: 0, wave: true };
    this.actorAnim = after ? { yaw: 0, armsUp: true } : { yaw: 0, clap: u > 0.2 };
    this.friendAnim = after ? [{ armsUp: true }, { armsUp: true }] : [{ wave: true }, { clap: true }];
    if (after && !this.snapped) { this.snapped = true; this.snap = this.env.capture?.() || null; } // 찰칵 (FirstTutorial.jsx 가 하얗게 번쩍 + 폴라로이드)
  }
  clearFriends() {
    for (const av of this.friends || []) { av.dispose(); av.root.removeFromParent(); }
    this.friends = null; this.friendAnim = null; this.snap = null;
  }

  shot_back() {
    if (this.restyle?.done) this.setActorLook(this.env.look()); // 꾸미기 장면에서 바꿔 본 모습 → 원래 모습
    this.restyle = null;
    const a = this.near(1.0), g = this.near(2.8, 0.6);
    this.put(this.actor, a.x, a.z, yawTo(a, g));
    this.put(this.guide, g.x, g.z, yawTo(g, a));
    this.endAt = a;
    const gy = this.ground(a.x, a.z), dx = g.x - a.x, dz = g.z - a.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    // 처음엔 둘을 옆에서 · 끝엔 플레이어 뒤(조작 카메라 자리)로
    return {
      p0: v3((a.x + g.x) / 2 - uz * 3.4, gy + 1.6, (a.z + g.z) / 2 + ux * 3.4), l0: v3((a.x + g.x) / 2, gy + 0.95, (a.z + g.z) / 2),
      p1: v3(a.x - ux * 4.4, gy + 3.0, a.z - uz * 4.4), l1: v3(a.x + ux * 1.0, gy + 1.1, a.z + uz * 1.0),
    };
  }
  tick_back(u) { this.guideAnim = { wave: u < 0.35 }; this.actorAnim = {}; }

  // ---------- 매 프레임 ----------
  // 카메라 이동이 끝나면 마지막 구도를 유지하고, 대화 입력으로만 다음 장면으로 넘어간다.
  update(dt, t) {
    const s = this.cur;
    if (!s) return true;
    const moving = !this.ready;
    this.t = Math.min(s.secs, this.t + dt); this.lastDt = dt;
    this.lineShown = advanceDialogChars(this.lineShown, dt, s.line.length);
    const u = clamp01(this.t / s.secs);
    if (moving) this[`tick_${s.id}`]?.(u, t);
    else if (this.sparkles) this.tickSparkles(dt);
    const c = this.cam, k = ease(u);
    if (c) {
      this.camera.position.copy(c.p0).lerp(c.p1, k);
      this.focus.copy(c.l0).lerp(c.l1, k);
      // 세로로 좁은 화면(휴대폰): 같은 방향으로 더 뒤에서 (좌우가 잘리지 않게)
      const back = Math.min(1.7, Math.max(1, 0.95 / (this.camera.aspect || 1)));
      if (back > 1) this.camera.position.sub(this.focus).multiplyScalar(back).add(this.focus);
      this.camera.lookAt(this.focus);
    }
    this.animate(dt, t);
    return false;
  }
  animate(dt, t) {
    if (this.actor.root.visible) this.actor.animate(dt, t, { yaw: this.actor.root.rotation.y, ...this.actorAnim });
    // 낚시 컷: 낚싯대 든 오른팔은 컷 시간에 맞춘 자세로 (섬 낚시 worldSeaFishing 과 같은 관절 · 부드럽게 따라감)
    if (this.fishArm != null && this.rod) {
      const arm = this.actor.joints.armR;
      this.armNow = this.armNow == null ? this.fishArm : this.armNow + (this.fishArm - this.armNow) * Math.min(1, dt * 14);
      arm.rotation.x = this.armNow; arm.rotation.z = 0.05;
      this.followRod(t);
    } else this.armNow = null;
    if (this.splashFx) {
      const fx = this.splashFx; fx.userData.age += dt;
      for (const d of fx.children) { d.position.addScaledVector(d.userData.v, dt); d.userData.v.y -= 6 * dt; }
      fx.children[0].material.opacity = Math.max(0, 1 - fx.userData.age / 0.7);
      if (fx.userData.age > 0.7) { fx.removeFromParent(); fx.traverse((o) => o.geometry?.dispose()); fx.children[0]?.material.dispose(); this.splashFx = null; }
    }
    if (this.guide.root.visible) this.guide.animate(dt, t, { yaw: this.guide.root.rotation.y, fidget: !this.guideAnim.moving && !this.guideAnim.wave, ...this.guideAnim });
    (this.friends || []).forEach((av, i) => av.animate(dt, t, { yaw: av.root.rotation.y, ...(this.friendAnim?.[i] || { fidget: true }) }));
    if (this.bang.visible) { const g = this.guide.root.position; this.bang.position.set(g.x, g.y + 1.62 + Math.sin(t * 4) * 0.06, g.z); }
  }

  // 조작 단계: 김싸피는 말 걸 자리에 서서 나를 봄 (머리 위 !) · 내 몸은 진짜 플레이어가 대신
  stageTalk() {
    this.clearProps();
    this.actor.root.visible = false;
    const g = this.talkSpot;
    this.put(this.guide, g.x, g.z);
    this.bang.visible = true;
    this.guideAnim = {};
    return g;
  }
  tickTalk(dt, t, me) {
    const g = this.guide.root.position, d = Math.hypot(me.x - g.x, me.z - g.z);
    this.guideAnim = { yaw: yawTo(g, me), wave: d > 3 && Math.floor(t / 2.5) % 2 === 0 };
    this.animate(dt, t);
  }

  dispose() {
    this.clearProps(); this.clearFriends();
    this.props.removeFromParent();
    for (const av of [this.actor, this.guide]) { av.dispose(); av.root.removeFromParent(); }
    this.bang.material.map?.dispose(); this.bang.material.dispose();
  }
}
