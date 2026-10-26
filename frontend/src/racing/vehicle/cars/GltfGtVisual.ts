import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';

/**
 * 레이싱 리그 GT4 · GT3 차체 (1025 #5): public/racing/models/gt/<glb>.glb
 * (scripts/build-racing-gt.mjs 가 Sketchfab CC-BY 모델에서 만든 것 · 출처 public/racing/CREDITS.md).
 *
 * GLB 는 레이싱 차 좌표(앞 −z, 바닥 y = 0, 원점 = 앞뒤 바퀴 가운데)의 차체만, 칠할 자리별 메시
 * (body · secondary · trim · glass · light-head · light-tail)와 멀리용 <자리>_far. 바퀴는 없다:
 * 바퀴 · 타이어 · 조향은 PrimitiveCarVisual 의 레이싱 바퀴를 그대로 쓰고, 빌드가 휠하우스를 물리 바퀴 자리에 맞춰 둔다.
 * 지오메트리는 모델마다 하나를 모든 차가 같이 쓰고, 재질(색)만 차마다 새로.
 * 아직 안 받았거나 못 받았으면 cars/index.ts 가 코드로 만든 모양(ParametricCarVisual)을 쓴다.
 */

const SLOTS = ['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail'] as const;
type Slot = (typeof SLOTS)[number];

/** 모델 작가 (in-game 출처 줄). 실제 차 이름은 게임에 쓰지 않고 CREDITS.md 에만 적는다. */
export const GT_MODEL_AUTHORS: Record<string, string> = {
  'gt4-strada': 'ddiaz-design',
  'gt4-media': 'kaleemullah550',
  'gt4-gran': 'supercarmodels',
  'gt3-corsa': 'ddiaz-design',
  'gt3-centro': 'ddiaz-design',
  'gt3-boxer': 'ddiaz-design',
};

/** 출처 줄: 달리는 GT GLB 차의 모델 작가들 (Sketchfab, CC-BY-4.0). */
export function gtModelCredit(models: Iterable<string>): string {
  const authors = [...new Set([...models].map((m) => GT_MODEL_AUTHORS[m]).filter(Boolean))];
  return authors.length ? `GT cars: models by ${authors.join(', ')} (Sketchfab, CC-BY-4.0)` : '';
}

interface Template {
  near: Map<Slot, THREE.BufferGeometry>;
  far: Map<Slot, THREE.BufferGeometry>;
}

const templates = new Map<string, Template>();
const loading = new Map<string, Promise<void>>();

/** GLB 장면 → 자리별 지오메트리 (테스트는 파일을 읽어 GLTFLoader.parse 로 넣는다). */
export function addGtModel(name: string, scene: THREE.Object3D): void {
  const t: Template = { near: new Map(), far: new Map() };
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const far = o.name.endsWith('_far');
    const slot = o.name.replace(/_far$/, '') as Slot;
    if (!SLOTS.includes(slot)) return;
    const g = o.geometry as THREE.BufferGeometry;
    g.applyMatrix4(o.matrixWorld);
    (far ? t.far : t.near).set(slot, g);
  });
  if (!t.near.has('body')) throw new Error(`GT model ${name}: no body`);
  templates.set(name, t);
}

/** 레이스에 들어갈 때 한 번만 받는다 (섬에서는 받지 않음). 실패한 모델은 코드로 만든 모양으로 달린다. */
export function loadGtModels(baseUrl: string, names: Iterable<string>): Promise<void> {
  const loader = new GLTFLoader();
  return Promise.all(
    [...new Set(names)].map((name) => {
      let p = loading.get(name);
      if (!p) {
        p = loader
          .loadAsync(`${baseUrl}models/gt/${name}.glb`)
          .then((gltf) => addGtModel(name, gltf.scene))
          .catch((e) => {
            loading.delete(name); // 다음 레이스에서 다시 시도
            console.warn(`GT model ${name} failed`, e);
          });
        loading.set(name, p);
      }
      return p;
    }),
  ).then(() => undefined);
}

export function gtModelReady(name: string | undefined): boolean {
  return !!name && templates.has(name);
}

export class GltfGtVisual extends PrimitiveCarVisual {
  private readonly lods: { near: THREE.Object3D[]; far: THREE.Object3D[] } = { near: [], far: [] };
  private nearDetail = true;
  /** 운전석 (차 좌표, 엉덩이 높이): 왼쪽 운전석 · 차 가운데보다 조금 뒤 (6단계: 섬 주민 AI 운전자가 앉음). */
  readonly seatPoint: THREE.Vector3;
  /** 지붕 높이 (차 좌표 y): 앉힌 운전자 머리가 뚫지 않게 (RacingSession 이 맞춤). */
  readonly roofY: number;

  constructor(config: VehicleConfig, spec: CarSpec, readonly glb: string, color = spec.color, accent = spec.accent ?? 0x1c1c1c) {
    super(config, { width: 0.33, segments: 28, tyreColor: 0x121212, rimColor: 0x2a2d31, rimRatio: 0.7, spokes: 10 });
    const t = templates.get(glb);
    if (!t) throw new Error(`GT model ${glb} not loaded`);
    const mats: Record<Slot, THREE.Material> = {
      body: this.paint(color),
      secondary: this.paint(accent, 0.3, 0.35),
      trim: this.carbon(),
      // 운전자가 보이게 조금 비치는 유리 (6단계)
      glass: this.seeThroughGlass(),
      'light-head': this.material({ color: 0xffffff, emissive: 0xfff4d6, emissiveIntensity: 0.7, roughness: 0.1 }),
      'light-tail': this.material({ color: 0x400000, emissive: 0xff1a00, emissiveIntensity: 1.3, roughness: 0.2 }),
    };
    // 바닥(타이어 아래)을 물리 바퀴가 쉬는 높이에 (ParametricCarVisual 과 같은 계산)
    const wc = config.wheels[0];
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const body = new THREE.Group();
    body.position.y = wc.position.y - (config.suspensionRestLength - sag) - config.wheelRadius;
    for (const far of [false, true]) {
      for (const [slot, geo] of far ? t.far : t.near) {
        // 지오메트리는 모델 템플릿 것 (차마다 복사하지 않음 · dispose 하지 않음)
        const mesh = new THREE.Mesh(geo, mats[slot]);
        mesh.castShadow = slot !== 'glass' && !slot.startsWith('light');
        mesh.visible = !far;
        body.add(mesh);
        (far ? this.lods.far : this.lods.near).push(mesh);
      }
    }
    // optimize() 는 root 바로 아래 메시만 합치므로 차체(그룹 안)는 공유 지오메트리 그대로 남는다
    this.root.add(body);
    // 운전석 · 지붕: 모델 높이 기준 (차 폭 W · 길이 L 은 스펙)
    const box = new THREE.Box3();
    for (const [, geo] of t.near) { geo.computeBoundingBox(); box.union(geo.boundingBox!); }
    const [L, W] = spec.dims;
    const floor = body.position.y;
    this.roofY = floor + box.max.y;
    this.seatPoint = new THREE.Vector3(-W * 0.2, floor + Math.max(0.22, box.max.y * 0.22), L * 0.06);
  }

  private seeThroughGlass(): THREE.MeshPhysicalMaterial {
    return this.track(new THREE.MeshPhysicalMaterial({ color: 0x1a2430, metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.45, depthWrite: false }));
  }

  setDetail(near: boolean): void {
    super.setDetail(near);
    if (near === this.nearDetail) return;
    this.nearDetail = near;
    for (const m of this.lods.near) m.visible = near;
    for (const m of this.lods.far) m.visible = !near;
  }
}
