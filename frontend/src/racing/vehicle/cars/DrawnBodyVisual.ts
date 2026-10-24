import * as THREE from 'three';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';

/**
 * 내가 그린 차를 그대로 타기: 섬에서 쓰는 그린 탈것 몸통(drawing3d mountBody)을 클래스 차 길이에 맞춰 얹고,
 * 바퀴는 이 클래스 물리 바퀴 자리에 (PrimitiveCarVisual). 충돌 · 무게는 클래스 틀 그대로.
 * 그린 몸통은 앞이 +Z, 레이싱 차는 앞이 -Z 라 반 바퀴 돌린다. 몸통 Mesh 는 센터가 가진 모델과 공유하므로 여기서 버리지 않는다.
 */
export class DrawnBodyVisual extends PrimitiveCarVisual {
  /** 내 캐릭터가 앉는 자리: 그린 몸통 위 가운데 (섬에서 그린 탈것에 올라타는 것처럼). */
  readonly seatPoint: THREE.Vector3;

  constructor(config: VehicleConfig, spec: CarSpec, body: THREE.Object3D) {
    super(config, { width: 0.22, segments: 20, tyreColor: 0x121212, rimColor: 0xc9ced4, rimRatio: 0.6, spokes: 5 });
    const [L] = spec.dims;
    const r = config.wheelRadius;
    const wc = config.wheels[0];
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const ground = wc.position.y - (config.suspensionRestLength - sag) - r;

    const holder = new THREE.Group();
    holder.name = 'drawn-body';
    holder.rotation.y = Math.PI;
    holder.add(body);
    const raw = new THREE.Box3().setFromObject(holder);
    const length = Math.max(raw.max.z - raw.min.z, 0.1);
    // 바퀴가 몸통 끝에 조금 걸치게 클래스 차보다 살짝 길게
    holder.scale.setScalar((L * 1.08) / length);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    holder.position.set(-(box.min.x + box.max.x) / 2, ground + r * 0.35 - box.min.y, -(box.min.z + box.max.z) / 2);
    this.seatPoint = new THREE.Vector3(0, ground + r * 0.35 + (box.max.y - box.min.y) - 0.02, 0);
    holder.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    this.root.add(holder);
  }
}
