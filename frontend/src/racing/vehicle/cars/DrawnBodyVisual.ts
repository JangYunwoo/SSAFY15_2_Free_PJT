import * as THREE from 'three';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';
import { disposeVehicleAppearance } from '../../../game/vehicleAppearance.js';

/** 그린 몸통 높이 상한 = 이 클래스 차 높이 + 이만큼 (앞모습 캐릭터처럼 앞뒤가 짧은 몸이 길이에 맞춰 커지지 않게) */
export const DRAWN_HEIGHT_MARGIN = 0.15;
/** 운전자가 몸통 위로 내미는 비율 (앉은 캐릭터 높이 대비): 머리만 보이게 */
export const HEAD_OUT = 0.4;
/** 보이는 몸통 최소 높이 (m): 앉은 운전자 키(1.1)쯤 — 카트 틀(0.65 m)에 맞추면 캐릭터 그림이 인형처럼 작아 보여서 */
export const DRAWN_MIN_HEIGHT = 1.2;
/** 최소 높이로 키울 때 길이 · 폭 상한 = 클래스 차의 이 배 (보이는 것만 · 충돌 틀은 그대로) */
export const DRAWN_GROW_CAP = 1.4;
/** Maximum visible height of a custom Z kart body in metres. */
export const KART_DRAWN_MAX_HEIGHT = 1.6;
/** 바퀴 없는 그린 몸통 바닥과 땅 사이 (m) */
export const DRAWN_GROUND_GAP = 0.04;

/**
 * 내가 그린 차를 그대로 타기: 섬에서 쓰는 그린 탈것 몸통(drawing3d mountBody)을 클래스 차 크기 안에 맞춰 얹고,
 * 바퀴는 그리지 않는다 (그린 몸통만 · 물리 바퀴 자리는 PrimitiveCarVisual 그대로 계산). 충돌 · 무게는 클래스 틀 그대로.
 * Z kart bodies scale until their shorter road-plane axis reaches the matching kart axis, or their height reaches 1.6 m.
 * The longer road-plane axis may exceed the kart body; other classes retain their existing fit.
 *  (예전엔 길이만 맞춰서 앞뒤가 짧은 캐릭터가 세단 틀에서 4 m 넘게 커졌다)
 * 운전자는 몸통 안에 묻혀 머리만 나온다 (headOnly · 몸통 가운데 윗면).
 * 그린 몸통은 앞이 +Z, 레이싱 차는 앞이 -Z 라 반 바퀴 돌린다. 몸통 Mesh 는 센터가 가진 모델과 공유하므로 여기서 버리지 않는다.
 */
export class DrawnBodyVisual extends PrimitiveCarVisual {
  private readonly mountedBody: THREE.Object3D;
  /** 내 캐릭터 자리: 그린 몸통 가운데 윗면. headOnly 라 이 높이 아래로 묻혀 머리만 나온다. */
  readonly seatPoint: THREE.Vector3;
  readonly headOnly = true;

  constructor(config: VehicleConfig, spec: CarSpec, body: THREE.Object3D) {
    super(config, { width: 0.22, segments: 20, tyreColor: 0x121212, rimColor: 0xc9ced4, rimRatio: 0.6, spokes: 5 });
    this.mountedBody = body;
    const [L, W, H] = spec.dims;
    const r = config.wheelRadius;
    const wc = config.wheels[0];
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const ground = wc.position.y - (config.suspensionRestLength - sag) - r;

    const holder = new THREE.Group();
    holder.name = 'drawn-body';
    holder.rotation.y = Math.PI;
    holder.add(body);
    const raw = new THREE.Box3().setFromObject(holder);
    const size = raw.getSize(new THREE.Vector3()).max(new THREE.Vector3(0.1, 0.1, 0.1));
    holder.scale.setScalar(drawnScale(size, L, W, H, spec.cls === 'kart'));
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(holder);
    // 바퀴가 없으니 몸통 바닥을 땅 가까이 (살짝 띄워 바닥 깜빡임 방지)
    holder.position.set(-(box.min.x + box.max.x) / 2, ground + DRAWN_GROUND_GAP - box.min.y, -(box.min.z + box.max.z) / 2);
    holder.traverse((o) => {
      if (o instanceof THREE.Mesh) o.castShadow = true;
    });
    this.root.add(holder);
    // GLB 차체만 저장된 모델은 클래스 바퀴를 쓴다. 그림 차와 바퀴 포함 GLB는 기존처럼 숨긴다.
    let templateWheels = false;
    body.traverse((o) => { if (o.userData?.seoulislandVehicle?.wheels === 'template') templateWheels = true; });
    if (!templateWheels) this.hideWheels();
    this.root.updateMatrixWorld(true);
    this.seatPoint = new THREE.Vector3(0, topAtCentre(holder) ?? new THREE.Box3().setFromObject(holder).max.y, 0);
  }

  override dispose(): void {
    disposeVehicleAppearance(this.mountedBody);
    super.dispose();
  }
}

/** Visible custom-body scale. Z karts match the shorter road-plane axis or stop at the height cap.
 * Other classes retain the minimum-height rule and the capped road-plane growth. Visual size only; physics is unchanged. */
export function drawnScale(size: THREE.Vector3, L: number, W: number, H: number, kart = false): number {
  if (kart) {
    // X and Z lie on the road. Match whichever original edge is shorter, keeping proportions.
    const floorScale = size.x <= size.z ? W / size.x : L / size.z;
    return Math.min(floorScale, KART_DRAWN_MAX_HEIGHT / size.y);
  }
  const fit = Math.min((L * 1.08) / size.z, W / size.x, (H + DRAWN_HEIGHT_MARGIN) / size.y);
  const grow = Math.min(DRAWN_MIN_HEIGHT / size.y, (L * DRAWN_GROW_CAP) / size.z, (W * DRAWN_GROW_CAP) / size.x);
  return Math.max(fit, grow);
}

/** 몸통 가운데(x 0 · z 0)를 위에서 내려다본 윗면 높이 (귀 끝 같은 곳이 아니라 머리가 나올 자리). 차 root 좌표 */
function topAtCentre(obj: THREE.Object3D): number | null {
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 50, 0), new THREE.Vector3(0, -1, 0));
  const hit = ray.intersectObject(obj, true)[0];
  return hit ? hit.point.y : null;
}
