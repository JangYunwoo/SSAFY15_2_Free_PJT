import * as THREE from 'three';
import { CHASSIS, makeChassisBody } from '../../../game/vehicleChassis.js';
import type { CarSpec } from '../catalog/specs';
import type { VehicleConfig } from '../VehicleConfig';
import { PrimitiveCarVisual } from '../VehicleVisual';

/** 레이싱 차체 → 섬 차체 종류: GT4 = 통통한 경차 · GT3 = 낮은 스포츠카 · F1 = 열린 카트 (운전석에 캐릭터가 앉음). */
const ISLAND_BODY: Record<string, keyof typeof CHASSIS> = { gt4: 'KEI', gt3: 'SPORTS', f1: 'OPEN', kart: 'OPEN' };

/**
 * 동글스울 그림체 레이스(islandLook)의 GT4 · GT3 · F1 겉모습: 섬 상점 차체(game/vehicleChassis.js)를 그 차 크기로 키워 쓴다.
 * 보이는 모델만 바뀜 — 물리 · 충돌 크기 · 바퀴 자리는 그 차 그대로 (바퀴는 레이싱 바퀴를 크림색 휠 · 고무색으로).
 * 길이 · 폭은 그 차에 맞추고 높이는 둘의 평균 배율 (납작해지지 않고 장난감처럼 통통하게).
 * 차체색 = 그 차 색 (AI 끼리도 색으로 구분) · 보조색 = 그 차 강조색. 섬 재질 캐시는 복제해서 씀 (섬 차 색을 바꾸지 않게).
 */
export class IslandCarVisual extends PrimitiveCarVisual {
  readonly seatPoint?: THREE.Vector3;

  constructor(config: VehicleConfig, spec: CarSpec, color = spec.color, accent = spec.accent ?? 0x1c1c1c) {
    super(config, { width: 0.26, segments: 20, tyreColor: 0x3a3437, rimColor: 0xfff6e2, rimRatio: 0.62, spokes: 5 });
    const cls = ISLAND_BODY[spec.body] ?? 'SPORTS';
    const look = CHASSIS[cls].look;
    const [L, W] = spec.dims;
    const r = config.wheelRadius;
    const sag = (config.mass * 9.81) / 4 / config.suspensionStiffness;
    const ground = config.wheels[0].position.y - (config.suspensionRestLength - sag) - r;
    const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    const body = makeChassisBody(cls, css(color), { secondary: css(accent) }) as THREE.Object3D;
    const sx = W / look.width, sz = L / look.length;
    body.rotation.y = Math.PI; // 섬 앞 +Z → 레이싱 앞 -Z
    body.scale.set(sx, (sx + sz) / 2, sz);
    body.position.y = ground;
    body.updateMatrixWorld(true);
    const clones = new Map<THREE.Material, THREE.Material>();
    const own = (m: THREE.Material): THREE.Material => {
      let c = clones.get(m);
      if (!c) { c = this.track(m.clone()); clones.set(m, c); }
      return c;
    };
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
      const part = this.mesh(g, Array.isArray(mesh.material) ? own(mesh.material[0]) : own(mesh.material), mesh.castShadow);
      part.userData.meshTag = mesh.userData.meshTag;
    });
    // 열린 카트(F1 자리)만 운전석: 섬 운전석 [섬 앞 +Z] → 레이싱 좌표 · 닫힌 차체는 유리가 불투명이라 앉히지 않음
    if (cls === 'OPEN') {
      const [, y, z] = CHASSIS.OPEN.seat;
      this.seatPoint = new THREE.Vector3(0, ground + (y - 0.06) * ((sx + sz) / 2), -z * sz);
    }
  }
}
