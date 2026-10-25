import * as THREE from 'three';
import { ArcadeItems, ARCADE, boxLayout, ITEM_ICON, ITEM_NAME, type CarView, type ItemEvent } from '../race/ArcadeItems';
import type { RaceManager } from '../race/RaceManager';
import type { VehicleInput } from '../input/VehicleInput';
import type { Track } from '../world/Track';

/** 스핀 중 입력: 액셀 · 핸들 없음. */
const SPIN: VehicleInput = { throttle: 0, brake: 0.3, steer: 0, handbrake: 0 };
const SPIN_YAW = 7;

/**
 * 실버 아케이드 아이템전을 세션에 붙이는 곳 (레이싱 리그 7단계): 상자 · 미사일 그리기, 아이템 칸(클릭 · 터치로도 씀),
 * 부스터 가속 · 맞았을 때 감속 + 스핀. 규칙은 `race/ArcadeItems` (순수).
 */
export class ArcadeMode {
  readonly items: ArcadeItems;
  private readonly group = new THREE.Group();
  private readonly boxMeshes: THREE.Mesh[] = [];
  private readonly missileMeshes = new Map<number, THREE.Mesh>();
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly boxMat = new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xff8a00, emissiveIntensity: 0.6, transparent: true, opacity: 0.85 });
  private readonly missileGeo = new THREE.SphereGeometry(0.45, 12, 8);
  private readonly missileMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff3b30, emissiveIntensity: 1 });
  private readonly shieldGeo = new THREE.SphereGeometry(2.1, 16, 12);
  private readonly shieldMat = new THREE.MeshBasicMaterial({ color: 0x5fb4ff, transparent: true, opacity: 0.25, depthWrite: false });
  private readonly shields: THREE.Mesh[] = [];
  private readonly slot: HTMLButtonElement;
  private readonly views: CarView[];
  private readonly playerIndex: number;
  private readonly _fwd = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  /** 테스트 · 스모크용 집계. */
  readonly stats = { pickups: 0, uses: 0, hits: 0, blocked: 0 };

  constructor(
    private readonly scene: THREE.Scene,
    root: HTMLElement,
    track: Track,
    private readonly race: RaceManager,
    private readonly toast: (text: string) => void,
    seed = 1,
  ) {
    this.items = new ArcadeItems(boxLayout(track.getCenterline(), track.halfWidth), race.racers.length, seed);
    this.playerIndex = Math.max(0, race.racers.findIndex((r) => r.isPlayer));
    this.views = race.racers.map((r) => ({ x: 0, z: 0, ai: !!r.ai, place: 1 }));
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
    slot.title = '아이템 쓰기 (E · Shift)';
    slot.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.use();
    });
    root.append(slot);
    this.renderSlot();
  }

  /** 스핀 중인 차는 입력 대신 SPIN. */
  inputFor(index: number, input: VehicleInput): VehicleInput {
    return this.items.cars[index]?.spin > 0 ? SPIN : input;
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
    this.shieldGeo.dispose();
    this.shieldMat.dispose();
    this.slot.remove();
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
      } else if (e.t === 'hit') {
        this.stats.hits++;
        const body = this.race.racers[e.car].vehicle.physics.body;
        const lv = body.linvel();
        body.setLinvel({ x: lv.x * ARCADE.hitKeep, y: lv.y, z: lv.z * ARCADE.hitKeep }, true);
        body.setAngvel({ x: 0, y: SPIN_YAW, z: 0 }, true);
        if (e.car === me) this.toast('💥 미사일에 맞았어요!');
        else if (e.by === me) this.toast('🎯 명중!');
      } else if (e.t === 'blocked') {
        this.stats.blocked++;
        if (e.car === me) this.toast('🛡️ 실드가 미사일을 막았어요');
      }
    }
  }

  private renderSlot(): void {
    const s = this.items.cars[this.playerIndex];
    const text = s.item ? ITEM_ICON[s.item] : '';
    if (this.slot.textContent !== text) this.slot.textContent = text;
    this.slot.classList.toggle('empty', !s.item);
    this.slot.classList.toggle('boost', s.boost > 0);
  }
}
