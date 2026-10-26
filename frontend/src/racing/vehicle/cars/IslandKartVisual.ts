import * as THREE from 'three';
import { makeChassisBody } from '../../../game/vehicleChassis.js';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';

/**
 * 레이싱 리그 Z 카트 = 섬의 실제 기본 카트 (game/vehicleChassis.js `makeChassisBody('OPEN')`, 상점 '기본 카트' open-common).
 * 섬 차체 조각을 그대로 쓰고(섬 앞 +Z → 레이싱 앞 -Z 로 돌림), 바퀴 · 서스펜션 · 조향은 레이싱 바퀴(PrimitiveCarVisual).
 * 섬 재질(toonMat 캐시)은 섬 차들이 같이 쓰므로 복제해서 쓴다 → 리버리 무늬(applyLook)가 섬 카트 색을 바꾸지 않고, 이 차를 버릴 때 복제만 정리.
 * 운전자는 없다: 내 캐릭터 · 섬 주민(AI)이 seatPoint 에 앉는다 (RacingSession seatDriver).
 */
export class IslandKartVisual extends PrimitiveCarVisual {
  readonly seatPoint: THREE.Vector3;

  constructor(config: VehicleConfig, spec: CarSpec, color = spec.color, accent = spec.accent ?? 0x1c1c1c) {
    super(config, { width: 0.2, segments: 20, tyreColor: 0x121212, rimColor: 0xc9ced4, rimRatio: 0.6, spokes: 5 });
    const [L, W] = spec.dims;
    const wc = config.wheels[0];
    const r = config.wheelRadius;
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const ground = wc.position.y - (config.suspensionRestLength - sag) - r;
    const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    const body = makeChassisBody('OPEN', css(color), { secondary: css(accent) }) as THREE.Object3D;
    // 섬 카트 외형 2.0 × 1.3 m → 이 차 크기, 앞뒤 뒤집기, 바닥(y=0)을 땅에
    body.rotation.y = Math.PI;
    body.scale.set(W / 1.3, 1, L / 2.0);
    body.position.y = ground;
    body.updateMatrixWorld(true);
    const clones = new Map<THREE.Material, THREE.Material>();
    const own = (m: THREE.Material): THREE.Material => {
      let c = clones.get(m);
      if (!c) { c = this.track(m.clone()); clones.set(m, c); }
      return c;
    };
    // 조각을 차 뿌리에 바로 (optimize 가 같은 재질끼리 합침): 섬 공용 geometry 는 복제해서 위치를 굽는다
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const part = this.mesh(g, Array.isArray(mesh.material) ? own(mesh.material[0]) : own(mesh.material), mesh.castShadow);
      part.userData.meshTag = mesh.userData.meshTag;
    });
    // 섬 운전석 (0, 0.3, -0.25)[섬 앞 +Z] → 레이싱 (0, 바닥 + 0.24, +0.25)
    this.seatPoint = new THREE.Vector3(0, ground + 0.24, 0.25 * (L / 2.0));
  }
}
