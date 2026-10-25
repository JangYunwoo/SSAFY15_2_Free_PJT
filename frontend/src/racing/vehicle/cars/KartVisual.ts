import * as THREE from 'three';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';

/**
 * 레이싱 리그 실버 카트: 낮은 바닥판 · 사이드 포드 · 앞뒤 범퍼 · 좌석 · 운전자(헬멧) · 엔진.
 * 상자 · 원통 조각으로 만든 간단한 외형 (차 좌표: +X 오른쪽, +Y 위, -Z 앞).
 */
export class KartVisual extends PrimitiveCarVisual {
  /** 내 캐릭터가 앉는 자리 (차 좌표, 엉덩이 높이). `withDriver` 가 false 일 때 RacingSession 이 씀. */
  readonly seatPoint: THREE.Vector3;

  constructor(config: VehicleConfig, spec: CarSpec, color = spec.color, accent = spec.accent ?? 0x1c1c1c, withDriver = true) {
    super(config, { width: 0.2, segments: 20, tyreColor: 0x121212, rimColor: 0xc9ced4, rimRatio: 0.6, spokes: 5 });
    const [L, W, , WB] = spec.dims;
    const paint = this.paint(color, 0.3, 0.35);
    const accentMat = this.paint(accent, 0.3, 0.4);
    const frame = this.material({ color: 0x2a2d31, metalness: 0.7, roughness: 0.4 });
    const seat = this.material({ color: 0x15171a, roughness: 0.8 });
    const suit = this.material({ color: accent === 0xf2f2f2 ? 0x1c1c1c : 0x2b2f36, roughness: 0.7 });
    const helmet = this.paint(color, 0.2, 0.25);
    const visor = this.glass();

    const wc = config.wheels[0];
    const r = config.wheelRadius;
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const ground = wc.position.y - (config.suspensionRestLength - sag) - r;
    const floor = ground + 0.05;
    const front = -L / 2;
    const rear = L / 2;

    // Floor pan + frame rails.
    this.box(W * 0.5, 0.03, L * 0.82, frame, 0, floor, 0);
    for (const side of [-1, 1]) this.box(0.04, 0.04, L * 0.8, frame, side * W * 0.22, floor + 0.03, 0);
    // Front nose cone and bumper.
    this.box(W * 0.62, 0.12, 0.32, paint, 0, floor + 0.08, front + 0.2);
    this.box(W * 0.75, 0.05, 0.06, frame, 0, floor + 0.05, front + 0.02);
    // Side pods between the wheels.
    for (const side of [-1, 1]) this.box(0.16, 0.12, WB * 0.62, paint, side * W * 0.36, floor + 0.08, 0.02);
    // Rear bumper.
    this.box(W * 0.9, 0.06, 0.08, accentMat, 0, floor + 0.08, rear - 0.04);
    // Seat (slightly behind the middle) and engine on the right of it.
    const seatZ = WB * 0.08;
    this.box(0.42, 0.06, 0.42, seat, 0, floor + 0.06, seatZ);
    this.box(0.42, 0.36, 0.06, seat, 0, floor + 0.22, seatZ + 0.22);
    this.box(0.22, 0.24, 0.26, frame, W * 0.28, floor + 0.16, seatZ + 0.1);
    // Steering column + wheel.
    this.box(0.03, 0.03, 0.4, frame, 0, floor + 0.2, seatZ - 0.42);
    const wheel = this.part(new THREE.TorusGeometry(0.13, 0.018, 8, 20), seat, 0, floor + 0.34, seatZ - 0.3);
    wheel.rotation.x = -1.1;

    this.seatPoint = new THREE.Vector3(0, floor + 0.09, seatZ + 0.02);
    if (!withDriver) return;
    // Driver: legs forward, torso, arms, helmet.
    this.box(0.3, 0.12, 0.5, suit, 0, floor + 0.13, seatZ - 0.36);
    this.box(0.36, 0.42, 0.24, suit, 0, floor + 0.34, seatZ + 0.06);
    for (const side of [-1, 1]) this.box(0.07, 0.07, 0.34, suit, side * 0.17, floor + 0.36, seatZ - 0.14);
    this.part(new THREE.SphereGeometry(0.14, 16, 12), helmet, 0, floor + 0.7, seatZ + 0.02);
    this.box(0.2, 0.07, 0.04, visor, 0, floor + 0.71, seatZ - 0.11);
  }
}
