import * as THREE from 'three';
import { SEA_FISH } from './seaFishCatalog.js';
import { fishingWaterAt, isSeaFishingWater, nearPier, PIER_NO_FISHING_MESSAGE } from './seaFishingShore.js';

// 기존 낚시의 힘 모으기 → 던지기 → 입질 → 끌어올리기를 월드 장면에서 진행한다.
// 서버 미니게임 입장이나 냥 보상은 사용하지 않는다.
const MINNOW = SEA_FISH[0];
export const WATER_Y = -0.48;
const REEL_BAR_HEIGHT = 0.30;
const REEL_TAP_STEP = 0.08;
const REEL_FALL_SPEED = 0.22;
const REEL_FISH_SPEED = 0.22;
const REEL_PROGRESS_TIME_SCALE = 1.5;
const REEL_PROGRESS_GAIN = 0.3 / REEL_PROGRESS_TIME_SCALE;
const REEL_PROGRESS_LOSS = 0.22 / REEL_PROGRESS_TIME_SCALE;
const TURN_SPEED = 1.5;

export const reelBarAfterPress = (position) => Math.min(1 - REEL_BAR_HEIGHT, position + REEL_TAP_STEP);
export const reelBarAfterTick = (position, dt, held) => held ? position : Math.max(0, position - REEL_FALL_SPEED * dt);
export const reelFishAfterTick = (position, target, dt) => position + THREE.MathUtils.clamp(target - position, -REEL_FISH_SPEED * dt, REEL_FISH_SPEED * dt);
export const reelProgressAfterTick = (progress, fishInBar, dt) => progress + (fishInBar ? REEL_PROGRESS_GAIN : -REEL_PROGRESS_LOSS) * dt;
// The fishing camera faces the player from behind: screen-right is decreasing world yaw.
// 낚은 결과 한 줄: 이름 · 길이 · 등급 · 판매가 · 도감 새 등록
export const catchText = (caught, total) => `${caught.grade ? `[${caught.grade}] ` : ''}${caught.name} ${caught.lengthCm}cm 낚았다! · 지금까지 ${total}마리`
  + `${caught.salePrice ? ` · 판매가 ${caught.salePrice}냥` : ''}${caught.collection?.newSpecies ? ' · 📖 도감 새 등록!' : ''}`;
// 서버가 정한 입질까지 남은 시간 (초). 응답을 기다린 시간만큼 뺀다
export const waitAfterServerBite = (biteInMs, elapsed) => Math.max(0, biteInMs / 1000 - (elapsed || 0));
export const fishingTurnInput = (keys) => Number(keys.has('KeyA')) - Number(keys.has('KeyD'));

function part(w, h, d, color, x, y, z, parent) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color }));
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// 낚싯대(손에 쥠 · tip = 줄이 나가는 끝) · 찌 · 낚싯줄 — 내 낚시와 다른 주민의 낚시 모습(others.js)이 같이 씀
export function fishingGear() {
  const rod = new THREE.Group();
  part(0.035, 0.035, 1.7, '#8a5428', 0, 0, 0.75, rod);
  part(0.07, 0.07, 0.25, '#3b2416', 0, 0, -0.08, rod);
  part(0.08, 0.08, 0.08, '#a5a5b5', 0.05, 0, 0.12, rod);
  const tip = new THREE.Object3D();
  tip.position.z = 1.65;
  rod.add(tip);
  const bobber = new THREE.Group();
  part(0.13, 0.1, 0.13, '#ffffff', 0, 0, 0, bobber);
  part(0.13, 0.1, 0.13, '#e8413a', 0, 0.1, 0, bobber);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#f6f0e0' }));
  bobber.visible = line.visible = false;
  return { rod, tip, bobber, line };
}

export class WorldSeaFishing {
  // piers: () => 선착장 목록 (찌가 선착장 둘레에 떨어지면 낚시하지 않음)
  constructor(scene, hudParent, onCatch, onCast, map, piers = () => []) {
    this.scene = scene;
    this.piers = piers;
    this.onCatch = onCatch;
    this.onCast = onCast;
    this.map = map;
    Object.assign(this, fishingGear());
    this.scene.add(this.bobber, this.line);

    this.hud = document.createElement('div');
    this.hud.className = 'sea-fishing-hud';
    this.hud.hidden = true;
    this.hud.innerHTML = '<div class="sea-fishing-message"></div><div class="sea-fishing-meter"><i></i></div><div class="sea-fishing-reel" hidden><div class="sea-fishing-track"><i class="sea-fishing-bar"></i><b class="sea-fishing-fish">🐟</b></div><div class="sea-fishing-progress"><i></i></div></div>';
    hudParent.appendChild(this.hud);
    this.messageEl = this.hud.querySelector('.sea-fishing-message');
    this.meterEl = this.hud.querySelector('.sea-fishing-meter');
    this.fillEl = this.meterEl.querySelector('i');
    this.reelEl = this.hud.querySelector('.sea-fishing-reel');
    this.barEl = this.reelEl.querySelector('.sea-fishing-bar');
    this.barEl.style.height = `${REEL_BAR_HEIGHT * 100}%`;
    this.fishEl = this.reelEl.querySelector('.sea-fishing-fish');
    this.progressEl = this.reelEl.querySelector('.sea-fishing-progress i');
    this.phase = 'off';
    this.caught = 0;
    this.armX = -0.9;
    this.arm = -0.9;
    this.tmp = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
  }

  get active() { return this.phase !== 'off'; }

  message(text) { this.messageEl.textContent = text; }
  meter(value) {
    this.meterEl.hidden = value == null;
    if (value != null) this.fillEl.style.width = `${Math.round(THREE.MathUtils.clamp(value, 0, 1) * 100)}%`;
  }

  start(player, avatar, spot) {
    if (this.active) this.stop();
    this.player = player;
    this.avatar = avatar;
    this.spot = spot;
    this.phase = 'ready';
    this.castToken = (this.castToken || 0) + 1;
    this.fish = null;
    this.pendingResult = null;
    this.held = false;
    this.caught = 0;
    this.arm = this.armX = -0.9;
    this.rod.position.set(0, -1.3 * avatar.s, 0);
    avatar.joints.handR.add(this.rod);
    this.bobber.visible = this.line.visible = true;
    this.hud.hidden = false;
    this.reelEl.hidden = true;
    this.fishEl.removeAttribute('title');
    this.meter(null);
    this.message('A/D 방향 · Space/클릭 길게 눌렀다 떼어 던지기 · E 종료');
  }

  stop() {
    this.phase = 'off';
    this.castToken = (this.castToken || 0) + 1;
    this.pendingResult = null;
    this.held = false;
    this.rod.removeFromParent();
    this.bobber.visible = this.line.visible = false;
    this.hud.hidden = true;
    this.reelEl.hidden = true;
    this.player = this.avatar = this.spot = null;
  }

  turn(direction, dt) {
    if (!direction || !this.spot || !['ready', 'charge'].includes(this.phase)) return;
    const delta = direction * TURN_SPEED * dt;
    const yaw = Math.atan2(this.spot.dx, this.spot.dz) + delta;
    this.spot.dx = Math.sin(yaw);
    this.spot.dz = Math.cos(yaw);
    return delta;
  }

  press() {
    if (!this.active || this.held) return;
    this.held = true;
    if (this.phase === 'ready') {
      this.phase = 'charge'; this.chargeT = 0; this.meter(0);
      this.message('던질 힘을 모으는 중…');
    } else if (this.phase === 'wait') {
      if (this.waitT <= 0 && !this.fish) { this.message('입질 정보를 확인하는 중…'); return; }
      this.message('너무 빨리 당겼어요. 다시 던져 보세요');
      this.retrieve();
    } else if (this.phase === 'bite') {
      this.phase = 'reel'; this.progress = 0.3; this.barPos = 0.2;
      this.fishPos = 0.3; this.fishTarget = 0.5; this.fishT = 0;
      this.meter(null);
      this.reelEl.hidden = false;
      this.message('Space·클릭 한 번에 초록 바 ↑ · 떼면 ↓ · 🐟와 겹치면 오른쪽 막대가 차요');
    } else if (this.phase === 'reel') {
      this.barPos = reelBarAfterPress(this.barPos);
      this.barEl.style.bottom = `${this.barPos * 100}%`;
    }
  }

  release() {
    this.held = false;
    if (this.phase !== 'charge') return;
    this.phase = 'fly'; this.flyT = 0;
    this.castToken = (this.castToken || 0) + 1;
    this.fish = null;
    this.pendingResult = null;
    this.meter(null);
    this.from.copy(this.tip.getWorldPosition(this.tmp));
    const distance = (2.2 + this.power * 4) * 3;
    this.to.set(this.player.position.x + this.spot.dx * distance, WATER_Y,
      this.player.position.z + this.spot.dz * distance);
    this.armX = -0.5;
    this.message('찌를 던졌어요');
  }

  retrieve() {
    this.phase = 'retrieve';
    this.retT = 0;
    this.from.copy(this.bobber.position);
    this.meter(null);
    this.reelEl.hidden = true;
  }

  update(dt, t) {
    if (!this.active) return;
    const b = this.bobber;
    if (this.phase === 'charge') {
      this.chargeT += dt;
      this.power = (1 - Math.cos(this.chargeT * 3.2)) / 2;
      this.armX = -1.4 - this.power * 1.3;
      this.meter(this.power);
    } else if (this.phase === 'fly') {
      this.flyT += dt / 0.6;
      const k = Math.min(1, this.flyT);
      b.position.lerpVectors(this.from, this.to, k);
      b.position.y += Math.sin(k * Math.PI) * 1.2;
      if (k >= 1) {
        if (!isSeaFishingWater(this.map, this.to.x, this.to.z)) {
          this.pendingResult = { caught: false, text: '찌가 물에 닿지 않았어요. 다시 던져 보세요.' };
          this.retrieve();
        } else if (nearPier(this.piers?.(), this.to.x, this.to.z)) {
          this.pendingResult = { caught: false, text: `${PIER_NO_FISHING_MESSAGE}. 다른 쪽으로 던져 보세요.` };
          this.retrieve();
        } else {
          this.phase = 'wait'; this.waitT = 1.3 + Math.random() * 3; this.waitElapsed = 0;
          this.armX = -1; this.message('입질을 기다리는 중…');
          const token = this.castToken;
          const spot = { x: this.to.x, z: this.to.z, water: fishingWaterAt(this.map, this.to.x, this.to.z) };
          Promise.resolve().then(() => this.onCast?.(spot) || MINNOW).then((fish) => {
            if (token !== this.castToken || !this.active) return;
            this.fish = fish;
            // 낚시 v2: 입질 시각은 서버가 정한다 (그보다 빨리 낚으면 서버가 거절)
            if (Number.isFinite(fish?.biteInMs)) this.waitT = waitAfterServerBite(fish.biteInMs, this.waitElapsed);
          }).catch((error) => {
            if (token !== this.castToken || !this.active) return;
            this.message(error?.message || '낚시 기록을 시작하지 못했어요');
            this.retrieve();
          });
        }
      }
    } else if (this.phase === 'wait') {
      this.waitT -= dt;
      this.waitElapsed += dt;
      b.position.y = WATER_Y + Math.sin(t * 3) * 0.03;
      if (this.waitT <= 0 && this.fish) {
        this.phase = 'bite'; this.biteT = 0.85 - this.fish.difficulty * 0.3;
        this.message('입질! 지금 Space 또는 마우스를 누르세요!');
      }
    } else if (this.phase === 'bite') {
      this.biteT -= dt;
      b.position.y = WATER_Y - 0.12 + Math.sin(t * 30) * 0.04;
      if (this.biteT <= 0) { this.message('놓쳤어요. 다시 던져 보세요'); this.retrieve(); }
    } else if (this.phase === 'reel') {
      this.barPos = reelBarAfterTick(this.barPos, dt, this.held);
      const difficulty = this.fish?.difficulty || MINNOW.difficulty;
      this.fishT -= dt;
      if (this.fishT <= 0) { this.fishTarget = Math.random(); this.fishT = (0.9 + Math.random() * 1.2) / (1 + difficulty * 0.75); }
      this.fishPos = reelFishAfterTick(this.fishPos, this.fishTarget, dt * (1 + difficulty * 0.8));
      this.progress = reelProgressAfterTick(this.progress, this.fishPos >= this.barPos && this.fishPos <= this.barPos + REEL_BAR_HEIGHT, dt);
      this.barEl.style.bottom = `${this.barPos * 100}%`;
      this.fishEl.style.bottom = `${this.fishPos * 100}%`;
      this.progressEl.style.height = `${THREE.MathUtils.clamp(this.progress, 0, 1) * 100}%`;
      b.position.y = WATER_Y - 0.05 + Math.sin(t * 18) * 0.05;
      this.armX = -1.2 + Math.sin(t * 20) * 0.08;
      if (this.progress >= 1) {
        this.phase = 'claim';
        this.reelEl.hidden = true;
        this.message('생선을 끌어올리는 중…');
        const token = this.castToken;
        Promise.resolve().then(() => this.onCatch?.(this.fish)).then((caught) => {
          if (token !== this.castToken || !this.active) return;
          if (!caught?.name || !Number.isInteger(caught.lengthCm)) throw new Error('어획 기록을 확인하지 못했어요');
          this.pendingResult = { caught: true, text: catchText(caught, this.caught + 1) };
          this.retrieve();
        }).catch((error) => {
          if (token !== this.castToken || !this.active) return;
          this.pendingResult = { caught: false, text: error?.message || '생선 획득 기록을 저장하지 못했어요' };
          this.retrieve();
        });
      } else if (this.progress <= 0) { this.message('물고기가 도망갔어요'); this.retrieve(); }
    } else if (this.phase === 'caught') {
      this.caughtT -= dt;
      if (this.caughtT <= 0) { this.phase = 'ready'; this.armX = -0.9; this.message('A/D 방향 · Space/클릭 길게 눌렀다 떼어 던지기 · E 종료'); }
    } else if (this.phase === 'retrieve') {
      this.retT += dt / 0.45;
      const k = Math.min(1, this.retT);
      b.position.lerpVectors(this.from, this.tip.getWorldPosition(this.tmp), k);
      b.position.y += Math.sin(k * Math.PI) * 0.6;
      if (k >= 1) {
        this.armX = -0.9;
        if (this.pendingResult) {
          const result = this.pendingResult;
          this.pendingResult = null;
          if (result.caught) this.caught++;
          this.phase = 'caught'; this.caughtT = 1.8;
          this.message(result.text);
        } else {
          this.phase = 'ready'; this.message('A/D 방향 · Space/클릭 길게 눌렀다 떼어 던지기 · E 종료');
        }
      }
    }

    this.arm += (this.armX - this.arm) * Math.min(1, dt * (this.phase === 'fly' ? 25 : 12));
    this.avatar.joints.armR.rotation.x = this.arm;
    this.avatar.joints.armR.rotation.z = 0.05;
    this.tip.getWorldPosition(this.tmp);
    if (this.phase === 'ready' || this.phase === 'charge') b.position.set(this.tmp.x, this.tmp.y - 0.55, this.tmp.z);
    const pos = this.line.geometry.attributes.position;
    pos.setXYZ(0, this.tmp.x, this.tmp.y, this.tmp.z);
    pos.setXYZ(1, b.position.x, b.position.y + 0.15, b.position.z);
    pos.needsUpdate = true;
  }

  dispose() {
    this.stop();
    this.scene.remove(this.bobber, this.line);
    this.hud.remove();
    this.rod.traverse((obj) => { obj.geometry?.dispose(); obj.material?.dispose(); });
    this.bobber.traverse((obj) => { obj.geometry?.dispose(); obj.material?.dispose(); });
    this.line.geometry.dispose(); this.line.material.dispose();
  }
}
