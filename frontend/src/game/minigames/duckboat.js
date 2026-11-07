import * as THREE from 'three';
import { toonMat } from '../toon.js';
import { box } from '../world.js';
import { Avatar } from '../character.js';
import { waterTexture, rng } from '../textures.js';
import { sfx } from '../sfx.js';
import { miniHud, countdown } from '../ui.js';
import { MiniGame } from './base.js';
import { i18n } from '../../i18n.js';
import { vcMat } from '../city.js';
import { duckBoatGeometry } from '../animalModels.js';
import { CamControl } from './camctl.js';
import { npcSkin, HAIRS, TONES } from './npc.js';
import { RULES, L, HW, SPEED, MAX_V } from './duckboatPedal.js';
import { createRace, advance, tap, steer, liveRanks, useItem } from './duckboatRace.js';
import { centerX, courseSlope, shipX, itemX, ITEM_NAMES } from './duckboatCourse.js';
import { recordBest, rankCall } from './duckboatRecords.js';
import { laneBuoys, riverBank, bankTrees, cullChunks, skyline, placeSkyline, sparkleLayer, makeItem, balloonArch, finishBanner, checkerStrip, bunting, crowd, animateCrowd, makeWake, currentZone, weir, signSprite, cruiseShip, bananaPeel, pigeonFlock, rescueBoat } from './duckboatScenery.js';

const $ = (id) => document.getElementById(id);
const BOATS = [
  { id: 'yellow', body: '#ffd23f', dark: '#e0a91e' }, { id: 'white', body: '#f6f3ea', dark: '#cfc8b8' },
  { id: 'pink', body: '#ff9ec4', dark: '#e0709a' }, { id: 'sky', body: '#7fc8f0', dark: '#4f98c8' },
  { id: 'lime', body: '#a5e07f', dark: '#6fb04a' }, { id: 'purple', body: '#c39bf0', dark: '#9367c8' },
];
// 봇 이름 (번역 키) — i 는 아무 정수나 돼요 (음수도 돌려서 씀)
export const RIVAL_KEYS = ['miniDuckboatRival1', 'miniDuckboatRival2', 'miniDuckboatRival3', 'miniDuckboatRival4', 'miniDuckboatRival5'];
export const rivalName = (i) => i18n.t(RIVAL_KEYS[((i % RIVAL_KEYS.length) + RIVAL_KEYS.length) % RIVAL_KEYS.length]);
// 둔치 물가 z: 출발선 바로 뒤 · 결승선 너머 (골인한 배가 미끄러져도 닿지 않을 만큼 — 최고 속도 / 결승 뒤 저항 ≈ 10m)
const START_BANK = 5, FAR_BANK = -L - 12;
// 아이템 이름표 (duckboatCourse.ITEM_NAMES 순서와 같은 이름으로)
const ITEM_UI = {
  cannon: ['💦', 'miniDuckboatItemCannon'], dive: ['🫧', 'miniDuckboatItemDive'], rocket: ['🚀', 'miniDuckboatItemRocket'], banana: ['🍌', 'miniDuckboatItemBanana'],
  pigeon: ['🍞', 'miniDuckboatItemPigeon'], giant: ['🦆', 'miniDuckboatItemGiant'], curse: ['👻', 'miniDuckboatItemCurse'],
};
export const itemLabel = (code) => { const u = ITEM_UI[ITEM_NAMES[code - 1]]; return u ? `${u[0]} ${i18n.t(u[1])}` : ''; };
// 같은 말풍선이 너무 자주 뜨지 않게 (초)
const SAY_GAP = { edge: 2.5, wake: 2, current: 1 };

// 오리배: 둥근 배 + S자 목 + 동글 머리 (animalModels.js). 머리가 -z, 가운데 좌석에 사람이 앉음
function makeDuckBoat(c) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(duckBoatGeometry(c.body, c.dark), vcMat()); m.castShadow = true; g.add(m);
  g.userData.wake = makeWake(); g.add(g.userData.wake); // 배 뒤 V 자 물결 자국
  return g;
}

// 나무 좌석에 앉힘 (animalModels duckBoatGeometry: 좌석 윗면 y 0.17 · z 0.42): 엉덩이(다리 관절)를 좌석 위에, 배 머리(-z)를 봄
//  다리는 매 프레임 seatPose 로 앞으로 접음 — 페달은 배만 움직이고 몸은 가만히 앉아 있음
const SEAT = { y: 0.17, z: 0.42 };
export function seatRider(boat, av) {
  av.root.position.set(0, 0, SEAT.z); av.root.rotation.y = Math.PI;
  const leg = av.joints?.legL;
  if (!leg) { av.root.position.y = -0.15; return; }
  boat.updateMatrixWorld(true);
  av.root.position.y = SEAT.y - boat.worldToLocal(leg.getWorldPosition(new THREE.Vector3())).y;
}

// 오리배 레이스: Space/W 연타로 페달, A/D로 방향, F 로 아이템 — 최대 6척
//  굽은 물길 · 연어 구간(물살 거슬러 오르기) · 순풍 물살 · 유람선 · 떠다니는 통나무 · ? 아이템 상자
export class DuckBoatGame extends MiniGame {
  static meta = {
    id: 'duckboat', title: '오리배 레이스', duration: RULES.duration, resultTitle: '레이스 끝!', fov: 50, sky: '#9fd8f5',
    hint: 'Q · E 번갈아 = 왼발 · 오른발 페달 (고른 박자면 리듬 부스트!) · Space 연타도 OK · A/D = 방향 (굽은 길은 안쪽으로!) · F = 아이템 — ? 상자를 먹고, 연어 구간은 잔잔한 쪽으로!',
  };

  build() {
    this.camCtl = new CamControl(this, {
      hint: i18n.t('miniDuckboatCamHint'),
      onEvent: (type, h) => { if (type === 'stroke') this.paddle(h); },
    });
    this.splashes = [];
    const s = this.scene;
    s.fog = new THREE.Fog('#9fd8f5', 40, 95); this.fog0 = s.fog.color.clone();
    this.lights({ pos: [-8, 20, 6], size: 20 });
    this.sunTarget = new THREE.Object3D(); s.add(this.sunTarget); this.sun.target = this.sunTarget;
    // 한강을 가로질러 건넘: 이쪽 둔치에서 출발 → 굽은 물길 → 결승 너머 건너편 둔치 (강물은 옆으로 흐름 · scenery)
    const wt = waterTexture(); wt.repeat.set(200, 128); this.waterTex = wt;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(400, L + 100), toonMat({ map: wt }));
    water.rotation.x = -Math.PI / 2; water.position.set(0, -0.15, -L / 2); water.receiveShadow = true; s.add(water);
    this.sparkle = sparkleLayer(400, L + 100); this.sparkle.t.repeat.set(100, 64);
    this.sparkle.m.position.set(0, -0.12, -L / 2); s.add(this.sparkle.m);
    this.sky = skyline(s); // 건너편 서울 실루엣
    riverBank(s, { z: START_BANK, dir: 1 });
    riverBank(s, { z: FAR_BANK, dir: -1 });
    this.trees = bankTrees(s, rng(33), { z0: FAR_BANK - 8, z1: FAR_BANK - 26, x0: -70, x1: 70 });
    laneBuoys(s, L, HW);
    // 출발선 / 결승선: 풍선 아치 + 체크무늬 띠 (출발 아치엔 현수막 없음 — 화면을 가려서)
    const gate = (z, colors, banner) => {
      const g = balloonArch(HW, colors, { banner, size: banner ? 0.42 : 0.18 }); g.position.z = z;
      g.add(checkerStrip(2 * HW));
      s.add(g);
    };
    gate(0.5, ['#ffd23f', '#ffffff', '#ff9ec4']);
    gate(-L, ['#7fd14f', '#ffffff', '#ffd23f'], finishBanner());
    // 건너편 둔치 산책로: 깃발 줄 + 강 쪽(+z)을 보고 손 흔드는 관중, 출발 둔치에도 조금
    const poles = [];
    for (let x = -24; x <= 24; x += 8) poles.push(new THREE.Vector3(x, 2.6, FAR_BANK - 3.6));
    for (const p of poles) box(0.12, 2.6, 0.12, '#f4ead8', p.x, 1.3, p.z, s).castShadow = false;
    s.add(bunting(poles, ['#ff6b6b', '#ffd23f', '#7fd14f', '#7fc8f0', '#c39bf0']));
    const fz = FAR_BANK - 4.8, sz = START_BANK + 4.5;
    this.crowd = crowd(s, [[-15, fz, 0], [-7.5, fz, 0], [0, fz, 0], [7.5, fz, 0], [15, fz, 0], [-HW - 5, sz, Math.PI], [HW + 5, sz, Math.PI]]);
    // 유람선 (시드마다 지나가는 시각 · 방향이 다름 — reset 에서 race.ships 를 따라감)
    this.shipMeshes = RULES.cruise.at.map(() => { const g = cruiseShip(RULES.cruise.halfLength, RULES.cruise.halfWidth); g.visible = false; s.add(g); return g; });
    this.peels = [];
    this.deco = []; // 판마다 바뀌는 것 (물살 띠 · 표지판)
    this.items = [];
    this.boats = [];
    this.makeBoats(6);
    this.camera.position.set(0, 6, 9);
  }

  // 참가 인원 고르기 (2~6척) → 그다음에 카운트다운
  start() {
    if (!this.chosen) { super.start(); return; } // 설명 화면 먼저 (base.showIntro → 고르면 다시 여기로)
    this.meta = this.constructor.meta;
    this.state = 'setup';
    $('miniOverlay').innerHTML = '';
    this.setupHud();
    miniHud({ showTimer: false });
    miniHud({ score: 0, combo: '' });
    this.layout(this.n || 6);
    const pick = document.createElement('div');
    pick.className = 'panel duck-pick';
    pick.innerHTML = `<h3>${i18n.t('miniDuckboatPickTitle')}</h3><div class="btn-row">${[2, 3, 4, 5, 6].map((n) => `<button class="btn${n === (this.n || 6) ? ' green' : ''}" data-n="${n}">${i18n.t('miniDuckboatPickBoats', { count: n })}</button>`).join('')}</div><p>${i18n.t('miniDuckboatPickHelp')}</p>`;
    pick.onclick = (e) => {
      const n = +e.target.dataset?.n; if (n) this.begin(n);
    };
    $('miniOverlay').appendChild(pick);
  }
  // 설명 화면: 혼자 하기(키보드·손) 옆에 '같이 하기' — 누르면 engine 이 오리배 멀티로 바꿔 줌
  showIntro() {
    super.showIntro();
    const buttons = document.querySelector('#miniOverlay .gi-ctrl + .btn-row');
    if (!buttons || !this.ctx.duckboatMultiplayer || this.constructor !== DuckBoatGame) return;
    const multi = document.createElement('button'); multi.type = 'button'; multi.className = 'btn big';
    multi.textContent = i18n.t('miniDuckboatPlayTogether'); multi.onclick = () => this.ctx.duckboatMultiplayer(); buttons.append(multi);
  }
  // 게임 중 조작을 바꾸면 인원 고르기는 건너뛰고 바로 다시 시작
  restart() { this.state = 'setup'; this.begin(this.n || 6); }
  begin(n) {
    if (this.state !== 'setup') return;
    sfx.click();
    this.n = n; this.chosen = true;
    super.start();
  }
  keyDown(code) {
    if (this.state === 'setup') { const m = /^Digit([2-6])$/.exec(code); if (m) this.begin(+m[1]); if (code === 'Enter' || code === 'Space') this.begin(this.n || 6); return; }
    if (this.state !== 'play' || this.me.done) return;
    if (code === 'KeyF' || code === 'ShiftLeft' || code === 'ShiftRight') { this.fire(); return; }
    const foot = code === 'KeyQ' ? 1 : code === 'KeyE' ? 2 : 0;
    if (foot || code === 'Space' || code === 'KeyW' || code === 'ArrowUp') this.pedal(foot);
  }
  // 페달 한 번: 최근 1초 연타 빠르기로 목표 속도 + 누른 순간 툭 (duckboatRace.tap · 꾹 누르기는 engine 이 repeat 로 걸러 줌)
  //  foot 1 · 2 = 왼발 · 오른발 (번갈아 고른 박자면 리듬 콤보), 0 = 한 키
  pedal(foot = 0) {
    if (this.state !== 'play' || this.me.done) return;
    if (tap(this.race, this.myBoat, foot)) this.tapped(foot);
    this.me.pedal = 0.25;
    if (Math.random() < 0.3) sfx.step();
  }
  // 아이템 쓰기 (들고 있을 때만 · 물대포 · 잠수 · 로켓 · 바나나 · 빵가루 · 대왕 오리)
  fire() {
    if (this.state !== 'play' || this.me.done) return;
    if (useItem(this.race, this.myBoat)) this.used();
  }
  // 손으로 첨벙: 손 하나 내릴 때마다 키 한 번만큼 + 그쪽 뱃전에 물보라
  paddle(h) {
    if (this.state !== 'play' || this.me.done) return;
    const side = h.x < 0.5 ? -1 : 1; // 화면 왼쪽 손 → 배 왼쪽
    this.pedal(side < 0 ? 1 : 2); // 두 손을 번갈아 첨벙이면 리듬 콤보
    sfx.drum('kick');
    this.me.slap = { side, t: 0.3 };
    const p = this.me.g.position;
    for (let i = 0; i < 10; i++) {
      const m = box(0.18, 0.18, 0.18, '#e8f8ff', p.x + side * (0.7 + Math.random() * 0.3), 0.15, p.z - 0.2 + (Math.random() - 0.5) * 0.8, this.scene);
      m.castShadow = false;
      this.splashes.push({ m, vx: side * (0.5 + Math.random()), vy: 2.5 + Math.random() * 1.5, vz: (Math.random() - 0.5), t: 0 });
    }
  }
  // 터치 · 클릭: 화면 왼쪽 = 왼발, 오른쪽 = 오른발 (번갈아 누르면 리듬) · 아이템 버튼은 따로
  pointerDown(e, w) {
    if (e?.target?.closest?.('.duck-cannon')) return;
    if (this.state !== 'play') { this.keyDown('Space'); return; }
    this.pedal(e && w ? (e.clientX < w / 2 ? 1 : 2) : 0);
  }
  // 페달이 먹힌 뒤 · 방향을 정한 뒤 · 아이템을 쓴 뒤 (멀티는 서버에도 보냄)
  tapped() {}
  steered() {}
  used() {}
  // 내 배 번호 (혼자 하기는 늘 0번 · 멀티는 서버가 정해 줌)
  get myBoat() { return this.me?.i ?? 0; }

  makeBoats(n) {
    for (let i = 0; i < n; i++) {
      const g = makeDuckBoat(BOATS[i]);
      this.scene.add(g);
      const b = { g, i, color: BOATS[i], x: 0, z: 0, v: 0, steer: 0, done: false, rank: 0, finishT: 0, bump: 0, boost: 0, pedal: 0, user: i === 0 };
      // 비둘기 떼 · 구조대 보트 (평소엔 숨김)
      b.flock = pigeonFlock(); this.scene.add(b.flock);
      b.rescue = rescueBoat(); this.scene.add(b.rescue);
      if (!b.user) {
        const av = new Avatar(npcSkin({ shirt: ['#3f7fe0', '#e04a3a', '#3fbf6a', '#f28c28', '#9b5de5'][i - 1], pants: '#3a3f4a', hair: HAIRS[i % HAIRS.length], skin: TONES[i % TONES.length] }), { height: 1.4 });
        g.add(av.root); seatRider(g, av);
        b.av = av; b.name = rivalName(i - 1);
      }
      this.boats.push(b);
    }
    this.me = this.boats[0];
  }
  onAvatar() {
    // 이전 판의 내 아바타는 배에 붙어 있으므로 직접 떼어냄
    for (const c of [...this.me.g.children]) if (c.userData.rider) this.me.g.remove(c);
    this.player.userData.rider = true;
    this.player.scale.setScalar(1.4 / 1.6);
    this.me.g.add(this.player);
    seatRider(this.me.g, this.avatar);
    this.me.av = this.avatar;
  }
  // 배 n척을 출발선에 (계산은 duckboatRace — 0번 배가 나, 가운데 레인)
  layout(n) {
    this.race = createRace({ seed: this.seed ?? 0, boats: n, humans: this.humans ?? 1 }); // 멀티는 사람 수만큼 앞 번호가 사람 배
    this.boats.forEach((b, i) => {
      b.g.visible = i < n;
      b.flock.visible = false; b.rescue.visible = false;
      if (i >= n) return;
      b.pedal = 0; b.slap = null;
      this.syncBoat(b, this.race.boats[i]);
      b.g.position.set(centerX(b.z) + b.x, 0, b.z); b.g.rotation.set(0, 0, 0); b.g.scale.setScalar(1);
    });
    this.racers = this.boats.slice(0, n);
    this.cam(1);
  }
  // 계산 결과 → 화면 배 (다른 코드가 b.x·b.v·b.done 등을 그대로 읽음 · x 는 코스 좌표, 그릴 땐 centerX 를 더함)
  syncBoat(b, s) { b.x = s.x; b.z = s.z; b.v = s.v; b.steer = s.steer; b.done = s.done; b.rank = s.rank; b.finishT = s.finishT; b.bump = s.bump; b.boost = s.boost; }

  reset() {
    for (const it of this.items) this.scene.remove(it.m);
    for (const d of this.deco) { this.scene.remove(d); if (!d.isSprite) d.geometry?.dispose(); if (d.material && d.material !== vcMat()) { d.material.map?.dispose(); d.material.dispose(); } }
    this.items = []; this.deco = []; this.currentFx = [];
    // 부표·통나무(감속), 초록 물살(가속), 아이템 상자, 물살 구간, 유람선: 시드 하나로 배치 (멀티에서는 서버가 준 시드)
    this.seed = this.nextSeed ?? ((Math.random() * 1e6) | 0); this.nextSeed = null;
    this.layout(this.n);
    for (const it of this.race.items) {
      const m = makeItem(it.look);
      m.rotation.y = it.rot - Math.atan(courseSlope(it.z)); m.position.set(centerX(it.z) + it.x, 0, it.z); this.scene.add(m);
      this.items.push({ ...it, m });
    }
    // 물살 구간 띠 + 표지판 · 거슬러 오르는 구간 꼭대기엔 보(작은 둑)
    for (const c of this.race.currents) {
      const fx = currentZone(c, HW); this.scene.add(fx.m); this.deco.push(fx.m); this.currentFx.push(fx);
      const sign = signSprite(fx.up ? i18n.t('miniDuckboatSignSalmon') : i18n.t('miniDuckboatSignTailwind'), fx.up ? '#2f7bd8' : '#1f9f7a');
      sign.position.set(centerX(c.z0) + c.side * (HW + 3.2), 2.4, c.z0); this.scene.add(sign); this.deco.push(sign);
      if (fx.up) { const w = weir(c.z1, HW); this.scene.add(w); this.deco.push(w); }
    }
    for (const p of this.peels) p.visible = false;
    this.endT = 0; this.myRank = 0; this.lastRank = 0; this.rankCallAt = 0; this.finale = false; this.fovKick = 0; this.saidAt = {};
    this.itemButton(0);
  }
  // 아이템 버튼 (터치용 · 들고 있을 때만 보임 · 이름이 바뀌면 다시 씀)
  itemButton(code) {
    const host = $('miniOverlay');
    if (!code) { this.cannonBtn?.remove(); this.cannonBtn = null; this.btnCode = 0; return; }
    if (this.cannonBtn?.isConnected && this.btnCode === code) return;
    if (!host) return;
    if (!this.cannonBtn?.isConnected) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'btn duck-cannon';
      b.style.cssText = 'position:absolute;right:16px;bottom:96px;z-index:5;font-size:16px;padding:10px 16px;pointer-events:auto';
      b.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); this.fire(); };
      host.appendChild(b); this.cannonBtn = b;
    }
    this.cannonBtn.textContent = `${itemLabel(code)} (F)`; this.btnCode = code;
  }
  cannonButton(on) { if (!on) this.itemButton(0); } // 예전 이름 (멀티가 끝날 때 부름)

  cam(snap = 0) {
    const p = this.me.g.position;
    const z = Math.max(p.z, -L + 1.5); // 결승선을 지나면 카메라는 결승 아치 앞에 멈춤 (아치 풍선 속으로 안 들어가게)
    const lx = this.me.x || 0; // 코스 좌표 (굽은 물길을 따라 뒤에서 봄)
    const want = new THREE.Vector3(centerX(z + 8.5) + lx * 0.6, 5.5, z + 8.5);
    this.camera.position.lerp(want, snap || 0.12);
    // 물살 · 리듬 부스트 · 마지막 스퍼트: 화각을 살짝 넓혀 속도감
    const fov = this.constructor.meta.fov + (this.me.boost > 0 ? 5 : 0) + (this.finale ? 3 : 0) + (this.fovKick || 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) { this.camera.fov += (fov - this.camera.fov) * (snap || 0.1); this.camera.updateProjectionMatrix(); }
    this.camera.lookAt(centerX(z - 7) + lx * 0.8, 0.5, z - 7);
    this.sun.position.set(p.x - 8, 20, p.z + 6); this.sunTarget.position.set(p.x, 0, p.z);
    cullChunks(this.trees, this.camera.position.z);
    placeSkyline(this.sky, this.camera, this.scene.fog.color, this.fog0);
  }
  // 물·아이템·유람선·관중 움직임 (idle·step 공통)
  scenery(t) {
    const rt = this.race?.t ?? 0;
    this.waterTex.offset.x = (t * 0.03) % 1; // 강물은 레인을 가로질러 옆으로 흐름
    this.sparkle.t.offset.set((t * 0.02) % 1, (t * 0.008) % 1);
    for (const it of this.items) {
      it.m.position.y = Math.sin(t * 2 + it.z) * 0.06;
      if (it.kind === 'boost') it.m.scale.setScalar(1 + Math.sin(t * 6 + it.z) * 0.08);
      else if (it.kind === 'whirl') { it.m.rotation.y = -t * 2.2; it.m.position.y = -0.02; }
      else if (it.kind === 'box' || it.kind === 'fake') { it.m.userData.spin.rotation.y = t * 1.8; it.m.userData.spin.position.y = Math.sin(t * 3 + it.z) * 0.12; }
      else if (it.look === 'log') { it.m.position.x = centerX(it.z) + itemX(it, rt); it.m.rotation.z = Math.sin(t * 1.6 + it.z) * 0.06; }
      else it.m.rotation.z = Math.sin(t * 1.6 + it.z) * 0.06;
    }
    // 물살 띠: 거슬러 오르는 곳은 뒤(+z)로, 순풍은 앞으로 흐름
    for (const fx of this.currentFx || []) fx.tex.offset.y = ((fx.up ? 1 : -1) * t * 0.9) % 1;
    (this.race?.ships || []).forEach((s, k) => {
      const g = this.shipMeshes[k]; if (!g) return;
      const x = shipX(s, rt);
      g.visible = Math.abs(x) < HW + 30;
      g.position.set(centerX(s.z) + x, Math.sin(t * 1.3 + k) * 0.05, s.z);
      g.rotation.y = s.dir > 0 ? 0 : Math.PI;
    });
    animateCrowd(this.crowd, t, this.state === 'done' || (this.me && this.me.z < -L + 40));
  }

  idle(dt, t) {
    this.scenery(t);
    for (const b of this.racers || []) {
      b.g.position.y = Math.sin(t * 2.4 + b.i) * 0.05;
      b.g.rotation.z = Math.sin(t * 1.7 + b.i) * 0.03;
      b.av?.animate(dt, t, { wave: this.state === 'done' && b.done && b.rank === 1 });
      b.av?.seatPose(dt, true);
    }
    if (this.me) this.cam();
  }

  step(dt, t) {
    this.scenery(t);
    let dir = (this.keysRef.has('KeyA') || this.keysRef.has('ArrowLeft') ? -1 : 0) + (this.keysRef.has('KeyD') || this.keysRef.has('ArrowRight') ? 1 : 0);
    // 손으로 하기: 두 손(가운데)을 왼쪽/오른쪽으로 옮기면 방향
    const hc = this.camCtl.on && this.camCtl.hands.center();
    if (hc && !dir) dir = hc.x < 0.38 ? -1 : hc.x > 0.62 ? 1 : 0;
    this.me.steer = dir;
    // 물보라
    for (let i = this.splashes.length - 1; i >= 0; i--) {
      const sp = this.splashes[i]; sp.t += dt; sp.vy -= 12 * dt;
      sp.m.position.x += sp.vx * dt; sp.m.position.y += sp.vy * dt; sp.m.position.z += sp.vz * dt - this.me.v * dt * 0.3;
      if (sp.t > 0.6 || sp.m.position.y < -0.1) { this.scene.remove(sp.m); sp.m.geometry.dispose(); this.splashes.splice(i, 1); }
    }
    steer(this.race, this.myBoat, dir);
    this.steered(dir);
    advance(this.race, dt);
    // 혼자 하기 시계는 레이스 시계를 따름 (프레임이 끊겨도 구조대 마감보다 먼저 끝나지 않게)
    if (this.constructor.meta.duration) this.time = Math.max(0, RULES.duration - this.race.t);
    for (const e of this.race.events) this.raceEvent(e, 'local');
    this.race.events.length = 0;
    for (const b of this.racers) {
      const s = this.race.boats[b.i];
      this.syncBoat(b, s);
      b.pedal = Math.max(0, b.pedal - dt);
      const cx = centerX(b.z), heading = -Math.atan(courseSlope(b.z));
      const sink = s.dive > 0 ? -0.85 : 0; // 잠수: 오리 머리만 물 위로
      b.g.position.set(cx + b.x, Math.sin(t * 2.4 + b.i) * 0.05 + sink, b.z);
      b.g.rotation.y = heading - b.steer * 0.25 + (s.spin > 0 ? s.spin * 14 : 0) + (s.curse > 0 ? Math.sin(t * 9) * 0.15 : 0);
      b.g.rotation.z = Math.sin(t * 1.7 + b.i) * 0.03 + b.steer * 0.05;
      b.g.rotation.x = Math.min(0.08, b.v * 0.008);
      const big = s.giant > 0 ? 1.9 : 1; b.g.scale.setScalar(b.g.scale.x + (big - b.g.scale.x) * Math.min(1, dt * 6));
      const wake = b.g.userData.wake; wake.material.opacity = s.dive > 0 ? 0 : Math.min(0.85, b.v / (7 * SPEED)); wake.scale.set(1, 1, 0.5 + b.v / MAX_V);
      if (s.dive > 0 && Math.random() < dt * 12) this.bubble(b);
      // 비둘기 떼: 배 위를 빙글빙글
      b.flock.visible = s.peck > 0 && b.g.visible;
      if (b.flock.visible) {
        b.flock.position.set(cx + b.x, 2.6 * b.g.scale.x, b.z);
        b.flock.children.forEach((p, k) => { const a = t * 4 + k * Math.PI / 2; p.position.set(Math.cos(a) * 1.1, Math.sin(t * 9 + k) * 0.2, Math.sin(a) * 1.1); p.rotation.y = -a; });
      }
      // 한강 구조대 보트: 골인할 때까지 앞에서 끌어 줌
      b.rescue.visible = s.tow && !s.done && b.g.visible;
      if (b.rescue.visible) { b.rescue.position.set(centerX(b.z - 4) + b.x, Math.sin(t * 3) * 0.05, b.z - 4); b.rescue.rotation.y = heading; }
      b.av?.animate(dt, t, { armsUp: b.done && b.rank <= 3 }); // 걷기·뛰기 없이 앉은 채 (배가 움직임)
      b.av?.seatPose(dt, true);
      // 손으로 할 때 내 캐릭터도 두 팔을 내밀고 첨벙첨벙 (뒤에서 보므로 화면 왼쪽 팔 = armR)
      if (b.user && b.av && this.camCtl.on && !b.done) {
        const J = b.av.joints, sl = b.slap; if (sl) { sl.t -= dt; if (sl.t <= 0) b.slap = null; }
        const arm = (j, side) => { j.rotation.x = -1.5 + (b.slap?.side === side ? 0.9 * (b.slap.t / 0.3) : -0.15); j.rotation.z = 0; };
        arm(J.armR, -1); arm(J.armL, 1);
      }
    }
    this.syncPeels(t);
    this.fovKick = Math.max(0, (this.fovKick || 0) - dt * 6);
    const mine = this.race.boats[this.myBoat];
    this.itemButton(mine && !this.me.done ? mine.item : 0);
    this.drama(t);
    this.cam();
    if (this.endT > 0) { this.endT -= dt; if (this.endT <= 0) this.finish(); }
  }
  // 바나나 껍질: race.drops 만큼 보이기 (메시는 모자라면 더 만듦)
  syncPeels(t) {
    const drops = this.race.drops;
    while (this.peels.length < drops.length) { const m = bananaPeel(); this.scene.add(m); this.peels.push(m); }
    this.peels.forEach((m, k) => {
      const d = drops[k]; m.visible = !!d; if (!d) return;
      m.position.set(centerX(d.z) + d.x, Math.sin(t * 2 + k) * 0.03, d.z); m.rotation.y = d.z;
    });
  }
  bubble(b) {
    const p = b.g.position;
    const m = box(0.14, 0.14, 0.14, '#dff6ff', p.x + (Math.random() - 0.5) * 1.2, 0.1, p.z + (Math.random() - 0.5) * 1.4, this.scene); m.castShadow = false;
    this.splashes.push({ m, vx: 0, vy: 1.5 + Math.random(), vz: 0, t: 0.2 });
  }
  // 레이스 소식 → 말풍선 · 소리 (src: 'local' = 이 화면 계산, 'server' = 멀티 서버 소식 — 멀티가 고름)
  raceEvent(e) {
    if (e.type === 'splash') { this.splashEvent(e); return; }
    const me = this.myBoat, b = this.racers[e.i]; if (!b) return;
    const above = (x, h = 2.2) => x.g.position.clone().add(new THREE.Vector3(0, h * x.g.scale.x, 0));
    const shake = () => { const v = $('view'); if (v) { v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake'); } };
    if (e.type === 'pigeon') {
      const tg = e.target >= 0 ? this.racers[e.target] : null;
      if (e.i === me) { sfx.click(); this.say(above(b), tg ? i18n.t('miniDuckboatPigeonHit') : i18n.t('miniDuckboatPigeonMiss'), 'gold'); }
      else if (e.target === me && tg) { sfx.hurt(); this.say(above(tg), i18n.t('miniDuckboatPigeonVictim'), 'bad'); shake(); }
      return;
    }
    if (e.type === 'squash') {
      const tg = this.racers[e.target];
      if (e.i === me) { sfx.drum('kick'); this.say(above(b), i18n.t('miniDuckboatSquashQuack'), 'gold'); }
      else if (e.target === me && tg) { sfx.hurt(); this.say(above(tg), i18n.t('miniDuckboatSquashed'), 'bad'); shake(); }
      return;
    }
    if (e.i !== me) return;
    const head = above(b, e.type === 'finish' ? 2.4 : 2);
    switch (e.type) {
      case 'bump': sfx.hurt(); this.say(head, i18n.t('miniDuckboatBump'), 'bad'); shake(); break;
      case 'boost': sfx.catch(8); this.say(head, i18n.t('miniDuckboatBoost'), 'gold'); break;
      case 'rhythm': sfx.catch(10); this.say(head, i18n.t('miniDuckboatRhythmBoost'), 'gold'); this.fovKick = 4; break;
      case 'whirl': sfx.hurt(); this.say(head, i18n.t('miniDuckboatWhirl'), 'bad'); break;
      case 'pickup': sfx.click(); this.say(head, i18n.t('miniDuckboatPickup', { item: itemLabel(e.item) }), 'gold'); break;
      case 'curse': sfx.miss(); this.say(head, i18n.t('miniDuckboatCursed'), 'bad'); break;
      case 'fake': sfx.hurt(); this.say(head, i18n.t('miniDuckboatFakeBox'), 'bad'); shake(); break;
      case 'dive': sfx.drum('kick'); this.say(head, i18n.t('miniDuckboatDive'), 'gold'); break;
      case 'rocket': sfx.catch(12); this.say(head, i18n.t('miniDuckboatRocket'), 'gold'); this.fovKick = 6; break;
      case 'banana': sfx.click(); this.say(head, i18n.t('miniDuckboatBananaThrow'), 'gold'); break;
      case 'slip': sfx.hurt(); this.say(head, i18n.t('miniDuckboatSlip'), 'bad'); shake(); break;
      case 'giant': sfx.gold(); this.say(head, i18n.t('miniDuckboatGiant'), 'gold'); break;
      case 'ship': sfx.hurt(); this.say(head, i18n.t('miniDuckboatShipCrash'), 'bad'); shake(); break;
      case 'wake': this.say(head, i18n.t('miniDuckboatWake'), 'bad', 'wake'); break;
      case 'current': sfx.tick(); this.say(head, e.up ? i18n.t('miniDuckboatSalmonCurrent') : i18n.t('miniDuckboatSignTailwind'), e.up ? 'bad' : 'gold', 'current'); break;
      case 'edge': this.say(head, i18n.t('miniDuckboatEdge'), 'bad', 'edge'); break;
      case 'tow': sfx.gold(); this.say(head, i18n.t('miniDuckboatTow'), 'gold'); break;
      case 'finish': this.myRank = e.rank; sfx.gold(); this.say(head, i18n.t('miniDuckboatFinishRank', { rank: e.rank }), 'gold'); this.endT = 1.6; break;
      default: break;
    }
  }
  // 말풍선 (key 가 있으면 SAY_GAP 초 안에 같은 말은 다시 안 띄움)
  say(pos, text, cls, key) {
    const now = this.race?.t ?? 0;
    if (key) { if (now - (this.saidAt[key] ?? -99) < SAY_GAP[key]) return; this.saidAt[key] = now; }
    this.float(pos, text, cls);
  }
  // 추월 · 역전 · 마지막 스퍼트 알림
  drama(t) {
    if (this.me.done) return;
    const head = () => this.me.g.position.clone().add(new THREE.Vector3(0, 2.4, 0));
    const final = this.me.z < -L * 0.85;
    if (final && !this.finale) { this.finale = true; sfx.gold(); this.float(head(), i18n.t('miniDuckboatFinalSpurt'), 'gold'); }
    const rank = this.liveRank();
    if (this.lastRank && t - this.rankCallAt > 0.8) {
      const call = rankCall(this.lastRank, rank, final);
      if (call) { this.rankCallAt = t; sfx.catch(6); this.float(head(), call, 'gold'); this.fovKick = Math.max(this.fovKick, 2); }
    }
    if (!this.lastRank || t - this.rankCallAt > 0.8) this.lastRank = rank;
  }
  // 물대포: 내가 쏨 → 맞은 배 위에 '명중!' / 헛방 · 내가 맞음 → 물벼락 + 화면 흔들
  splashEvent(e) {
    const me = this.myBoat, shooter = this.racers[e.i], target = e.target >= 0 ? this.racers[e.target] : null;
    const above = (b) => b.g.position.clone().add(new THREE.Vector3(0, 2.2, 0));
    if (shooter) this.spray(shooter, target);
    if (e.i === me && shooter) { sfx.drum('kick'); if (target) this.float(above(target), i18n.t('miniDuckboatCannonHit'), 'gold'); else this.float(above(shooter), i18n.t('miniDuckboatCannonMiss'), 'bad'); }
    else if (e.target === me && target) {
      sfx.hurt(); this.float(above(target), i18n.t('miniDuckboatSoaked'), 'bad');
      const v = $('view'); if (v) { v.classList.remove('shake'); void v.offsetWidth; v.classList.add('shake'); }
    }
  }
  // 물줄기 (물보라 조각을 쏜 배 → 맞은 배 / 앞쪽으로)
  spray(from, to) {
    const a = from.g.position, b = to ? to.g.position : a.clone().add(new THREE.Vector3(0, 0, -8));
    for (let i = 0; i < 12; i++) {
      const m = box(0.16, 0.16, 0.16, '#bfeaff', a.x, 1, a.z - 0.6, this.scene); m.castShadow = false;
      this.splashes.push({ m, vx: (b.x - a.x) * 1.6, vy: 2.5 + Math.random() * 1.5, vz: (b.z - a.z) * 1.6, t: 0 });
    }
  }
  update(dt, t, keys) { this.keysRef = keys; super.update(dt, t, keys); }

  liveRank() { return liveRanks(this.race)[this.myBoat]; }
  extraText() { return this.state === 'setup' ? '' : `${i18n.t('miniDuckboatExtra', { rank: this.liveRank(), boats: this.racers.length, meters: Math.max(0, Math.ceil((L + this.me.z) * 4)) })}${this.boatExtras()}`; }
  // 리듬 콤보 · 들고 있는 아이템 표시
  boatExtras() {
    const b = this.race?.boats[this.myBoat]; if (!b || b.done) return '';
    const combo = b.rhythm?.combo || 0;
    return `${combo > 1 ? ` · 🎵 ${combo}/${RULES.rhythm.combo}` : ''}${b.item ? ` · ${itemLabel(b.item)}(F)` : ''}${b.curse > 0 ? i18n.t('miniDuckboatExtraCursed') : ''}`;
  }

  finish() {
    if (this.state === 'done') return;
    const n = this.racers.length;
    this.place = this.me.done ? this.me.rank : this.liveRank();
    const PTS = [100, 70, 50, 35, 25, 15];
    const scale = 0.5 + 0.5 * ((n - 1) / 5);       // 상대가 많을수록 보상 큼
    this.placePts = Math.round(PTS[this.place - 1] * scale * (this.me.done ? 1 : 0.4));
    this.timeBonus = this.me.done ? Math.ceil(this.time) : 0;
    this.record = this.me.done ? recordBest(n, this.me.finishT) : null;
    this.itemButton(0);
    for (const b of this.boats) { b.flock.visible = false; b.rescue.visible = false; }
    this.score = this.placePts + this.timeBonus;
    this.meta = { ...this.meta, resultTitle: !this.me.done ? i18n.t('miniResultDuckboatTimeout') : this.place === 1 ? i18n.t('miniResultDuckboatFirst') : i18n.t('miniResultDuckboatPlace', { place: this.place }) };
    super.finish();
  }
  resultRows() {
    const rows = [[i18n.t('miniDuckboatRowRank'), `${i18n.t('miniDuckboatRowRankValue', { place: this.place, boats: this.racers.length })}${this.me.done ? '' : i18n.t('miniDuckboatRowDnf')}`], [i18n.t('miniDuckboatRowRankPts'), `+${this.placePts}`]];
    if (this.timeBonus) rows.push([i18n.t('miniDuckboatRowTimeBonus'), `+${this.timeBonus}`]);
    if (this.me.done) rows.push([i18n.t('miniDuckboatRowRecord'), `${i18n.t('miniDuckboatRowSeconds', { seconds: this.me.finishT.toFixed(1) })}${this.record?.isNew && this.record.prev != null ? i18n.t('miniDuckboatRowNewRecord') : ''}`]);
    if (this.record?.best != null) rows.push([i18n.t('miniDuckboatRowBest', { boats: this.racers.length }), i18n.t('miniDuckboatRowSeconds', { seconds: this.record.best.toFixed(1) })]);
    return rows;
  }
}
