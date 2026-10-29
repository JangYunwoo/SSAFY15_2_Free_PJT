import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { islandLook } from '../islandLook';
import { ArcadeItems, ARCADE, boxLayout, ITEM_ICON, ITEM_NAME, ITEM_ROWS, type CarView, type ItemEvent } from '../race/ArcadeItems';
import type { RaceManager } from '../race/RaceManager';
import type { VehicleInput } from '../input/VehicleInput';
import type { Track } from '../world/Track';
import type { ArcadeAction } from '../net/RoomClient';

/** 스핀 중 입력: 액셀 · 핸들 없음. 펑크는 사이드 브레이크가 걸린 듯 계속 미끄러진다. */
const SPIN: VehicleInput = { throttle: 0, brake: 0.3, steer: 0, handbrake: 0 };
const SPIN_YAW = 7;

/**
 * 전 클래스 아케이드 아이템전을 세션에 붙이는 곳: 상자 줄 (약 8초마다 · ITEM_ROWS) · 미사일 · 스파이크 · 박격포,
 * 부스터 · 실드 · 펑크 수리 · 피격 스핀. 규칙은 `race/ArcadeItems` (순수).
 */
export class ArcadeMode {
  readonly items: ArcadeItems;
  private readonly group = new THREE.Group();
  private readonly boxMeshes: THREE.Mesh[] = [];
  private readonly missileMeshes = new Map<number, THREE.Mesh>();
  private readonly spikeMeshes = new Map<number, THREE.Mesh>();
  private readonly mortarMeshes = new Map<number, THREE.Mesh>();
  // 아이템 상자: 섬 그림체면 말랑한 둥근 상자 (모서리가 둥근 크림 · 분홍 빛) · 아니면 원래 노란 빛 상자
  private readonly boxGeo = islandLook.on ? new RoundedBoxGeometry(1, 1, 1, 4, 0.32) : new THREE.BoxGeometry(1, 1, 1);
  private readonly boxMat = islandLook.on
    ? new THREE.MeshToonMaterial({ color: 0xffc2d4, emissive: 0xff8fa3, emissiveIntensity: 0.35, transparent: true, opacity: 0.92, toneMapped: false })
    : new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xff8a00, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 });
  private readonly missileGeo = new THREE.SphereGeometry(0.45, 12, 8);
  private readonly missileMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff3b30, emissiveIntensity: 1 });
  private readonly spikeGeo = new THREE.ConeGeometry(0.45, 0.8, 6);
  private readonly spikeMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.8, roughness: 0.25 });
  private readonly mortarGeo = new THREE.SphereGeometry(0.65, 12, 8);
  private readonly mortarMat = new THREE.MeshStandardMaterial({ color: 0x171717, emissive: 0xff4c20, emissiveIntensity: 0.55 });
  private readonly shieldGeo = new THREE.SphereGeometry(2.1, 16, 12);
  private readonly shieldMat = new THREE.MeshBasicMaterial({ color: 0x5fb4ff, transparent: true, opacity: 0.25, depthWrite: false });
  private readonly shields: THREE.Mesh[] = [];
  private readonly slot: HTMLButtonElement;
  private readonly views: CarView[];
  private readonly playerIndex: number;
  private readonly _fwd = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private receiving = false;
  private unlisten: (() => void) | null = null;
  /** 테스트 · 스모크용 집계. */
  readonly stats = { pickups: 0, uses: 0, hits: 0, punctures: 0, repairs: 0, blocked: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    root: HTMLElement,
    track: Track,
    private readonly race: RaceManager,
    private readonly toast: (text: string) => void,
    seed = 1,
    /** 이 판 차체 (kart · gt4 · gt3 · f1) — 상자 줄 간격을 그 클래스 예상 주행 시간으로. */
    body = 'kart',
    private readonly network?: { owns(slot: number): boolean; sendArcade(slot: number, action: ArcadeAction): void; onArcade(handler: (slot: number, action: ArcadeAction) => void): () => void },
  ) {
    this.items = new ArcadeItems(boxLayout(track.getCenterline(), track.halfWidth, ITEM_ROWS.pace[body] ?? ITEM_ROWS.pace.kart), race.racers.length, seed);
    this.playerIndex = Math.max(0, race.racers.findIndex((r) => r.isPlayer));
    this.views = race.racers.map((r, i) => ({ x: 0, z: 0, ai: !!r.ai, active: !network || network.owns(i), place: 1 }));
    for (const b of this.items.boxes) {
      const m = new THREE.Mesh(this.boxGeo, this.boxMat);
      m.position.set(b.x, b.y + 1, b.z);
      this.boxMeshes.push(m);
      this.group.add(m);
    }
    for (const r of race.racers) {
      const s = new THREE.Mesh(this.shieldGeo, this.shieldMat);
      s.visible = false;
      r.vehicle.object3D.add(s);
      this.shields.push(s);
    }
    scene.add(this.group);
    const slot = (this.slot = document.createElement('button'));
    slot.type = 'button';
    slot.className = 'racing-item';
    slot.title = '아이템 쓰기 (E) · 빈손 펑크 수리 (Shift)';
    slot.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.useOrRepair();
    });
    root.append(slot);
    if (network) this.unlisten = network.onArcade((car, action) => this.remote(car, action));
    this.renderSlot();
  }

  /** 스핀 중인 차는 입력 대신 SPIN. 펑크 차는 접지력을 잃고 쉽게 미끄러진다. */
  inputFor(index: number, input: VehicleInput): VehicleInput {
    const state = this.items.cars[index];
    if (state?.spin > 0) return SPIN;
    if (state?.punctured) return { ...input, steer: input.steer * 0.45, handbrake: Math.max(input.handbrake, ARCADE.punctureSlip) };
    return input;
  }

  get playerSpinning(): boolean {
    return this.items.cars[this.playerIndex].spin > 0;
  }

  /** 내 아이템 쓰기 (키 · 아이템 칸). */
  use(): void {
    if (this.race.state !== 'racing') return;
    this.refreshViews();
    const e = this.items.use(this.playerIndex, this.views);
    if (e) this.onEvents([e]);
  }

  /** Shift/화면 칸: 든 아이템을 쓰거나, 빈손이면 터진 타이어를 즉시 수리한다. */
  useOrRepair(): void {
    if (this.race.state !== 'racing') return;
    this.refreshViews();
    const e = this.items.useOrRepair(this.playerIndex, this.views);
    if (e) this.onEvents([e]);
  }

  /** 물리 스텝 뒤: 줍기 · AI 사용 · 미사일 · 효과. */
  step(dt: number): void {
    if (this.race.state !== 'racing') return;
    this.refreshViews();
    this.onEvents(this.items.update(dt, this.views));
    this.race.racers.forEach((r, i) => {
      if (this.items.cars[i].boost <= 0) return;
      const body = r.vehicle.physics.body;
      const q = body.rotation();
      const fwd = this._fwd.set(0, 0, -1).applyQuaternion(this._quat.set(q.x, q.y, q.z, q.w));
      const m = body.mass() * ARCADE.boostAccel * dt;
      body.applyImpulse({ x: fwd.x * m, y: 0, z: fwd.z * m }, true);
    });
  }

  render(time: number): void {
    this.items.boxes.forEach((b, i) => {
      const m = this.boxMeshes[i];
      m.visible = b.cooldown <= 0;
      m.rotation.set(0.5, time * 1.6 + i, 0.3);
    });
    const alive = new Set<number>();
    for (const ms of this.items.missiles) {
      alive.add(ms.id);
      let mesh = this.missileMeshes.get(ms.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
        this.missileMeshes.set(ms.id, mesh);
        this.group.add(mesh);
      }
      const owner = this.race.racers[ms.owner].vehicle.object3D.position;
      mesh.position.set(ms.x, owner.y + 0.9, ms.z);
    }
    for (const [id, mesh] of this.missileMeshes) {
      if (alive.has(id)) continue;
      this.group.remove(mesh);
      this.missileMeshes.delete(id);
    }
    const spikes = new Set<number>();
    for (const spike of this.items.spikes) {
      spikes.add(spike.id);
      let mesh = this.spikeMeshes.get(spike.id);
      if (!mesh) { mesh = new THREE.Mesh(this.spikeGeo, this.spikeMat); this.spikeMeshes.set(spike.id, mesh); this.group.add(mesh); }
      mesh.position.set(spike.x, 0.35, spike.z);
    }
    for (const [id, mesh] of this.spikeMeshes) if (!spikes.has(id)) { this.group.remove(mesh); this.spikeMeshes.delete(id); }
    const mortars = new Set<number>();
    for (const bomb of this.items.mortars) {
      mortars.add(bomb.id);
      let mesh = this.mortarMeshes.get(bomb.id);
      if (!mesh) { mesh = new THREE.Mesh(this.mortarGeo, this.mortarMat); this.mortarMeshes.set(bomb.id, mesh); this.group.add(mesh); }
      const ground = this.race.racers[bomb.owner]?.vehicle.object3D.position.y ?? 0;
      mesh.position.set(bomb.x, ground + 0.7 + Math.max(0, bomb.delay) * 18, bomb.z);
    }
    for (const [id, mesh] of this.mortarMeshes) if (!mortars.has(id)) { this.group.remove(mesh); this.mortarMeshes.delete(id); }
    this.shields.forEach((s, i) => (s.visible = this.items.cars[i].shield > 0));
    this.renderSlot();
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const s of this.shields) s.removeFromParent();
    this.boxGeo.dispose();
    this.boxMat.dispose();
    this.missileGeo.dispose();
    this.missileMat.dispose();
    this.spikeGeo.dispose();
    this.spikeMat.dispose();
    this.mortarGeo.dispose();
    this.mortarMat.dispose();
    this.shieldGeo.dispose();
    this.shieldMat.dispose();
    this.slot.remove();
    this.unlisten?.();
  }

  private refreshViews(): void {
    const order = this.race.standings();
    this.race.racers.forEach((r, i) => {
      const v = this.views[i];
      const p = r.vehicle.object3D.position;
      v.x = p.x;
      v.z = p.z;
      v.place = order.indexOf(r) + 1;
    });
  }

  private onEvents(events: ItemEvent[]): void {
    const me = this.playerIndex;
    for (const e of events) {
      if (e.t === 'pickup') {
        this.stats.pickups++;
        if (e.car === me) this.toast(`${ITEM_ICON[e.item]} ${ITEM_NAME[e.item]}! (E · Shift · 아이템 칸)`);
      } else if (e.t === 'use') {
        this.stats.uses++;
        if (!this.receiving && this.network?.owns(e.car)) this.network.sendArcade(e.car, e.item);
      } else if (e.t === 'hit') {
        this.stats.hits++;
        const body = this.race.racers[e.car].vehicle.physics.body;
        const lv = body.linvel();
        body.setLinvel({ x: lv.x * ARCADE.hitKeep, y: lv.y, z: lv.z * ARCADE.hitKeep }, true);
        body.setAngvel({ x: 0, y: SPIN_YAW, z: 0 }, true);
        if (e.car === me) this.toast(e.weapon === 'mortar' ? '💣 박격포에 맞아 빙글빙글!' : '💥 미사일에 맞았어요!');
        else if (e.by === me) this.toast(e.weapon === 'mortar' ? '💣 박격포 명중!' : '🎯 명중!');
      } else if (e.t === 'puncture') {
        this.stats.punctures++;
        if (e.car === me) this.toast('🔩 타이어 펑크! 빈손으로 Shift를 눌러 수리하세요');
        else if (e.by === me) this.toast('🔩 상대 타이어 펑크!');
      } else if (e.t === 'repair') {
        this.stats.repairs++;
        if (!this.receiving && this.network?.owns(e.car)) this.network.sendArcade(e.car, 'repair');
        if (e.car === me) this.toast('🔧 타이어 수리 완료!');
      } else if (e.t === 'blocked') {
        this.stats.blocked++;
        if (e.car === me) this.toast('🛡️ 실드가 공격을 막았어요');
      }
    }
  }

  private remote(car: number, action: ArcadeAction): void {
    if (this.network?.owns(car) || !this.items.cars[car]) return;
    this.refreshViews();
    this.receiving = true;
    const e = action === 'repair'
      ? (this.items.cars[car].item = null, this.items.cars[car].punctured = true, this.items.useOrRepair(car, this.views))
      : (this.items.cars[car].item = action, this.items.use(car, this.views));
    if (e) this.onEvents([e]);
    this.receiving = false;
  }

  private renderSlot(): void {
    const s = this.items.cars[this.playerIndex];
    const text = s.item ? ITEM_ICON[s.item] : '';
    if (this.slot.textContent !== text) this.slot.textContent = text;
    this.slot.classList.toggle('empty', !s.item);
    this.slot.classList.toggle('boost', s.boost > 0);
    this.slot.classList.toggle('punctured', s.punctured);
    if (!s.item && s.punctured && this.slot.textContent !== '🔧') this.slot.textContent = '🔧';
  }
}
