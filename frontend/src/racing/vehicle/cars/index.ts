import { IslandKartVisual } from './IslandKartVisual';
import { IslandCarVisual } from './IslandCarVisual';
import { islandLook } from '../../islandLook';
import type { EngineSoundProfile } from '../../audio/EngineSound';
import { buildGearbox, buildPhysics, buildSound } from '../catalog/build';
import { carInfo, resolveCarId, type CarInfo } from '../catalog';
import { ParametricCarVisual } from '../catalog/ParametricCarVisual';
import { CAR_SPECS, SAFETY_CAR, type CarSpec } from '../catalog/specs';
import type { GearboxConfig } from '../Gearbox';
import type { VehicleConfig } from '../VehicleConfig';
import type { VehicleVisual } from '../VehicleVisual';
import { FormulaCarVisual } from './CarVisuals';
import { drawnF1Livery, liveryFor, type Livery as F1Livery } from './F1Livery';
import { KartVisual } from './KartVisual';
import { DrawnBodyVisual } from './DrawnBodyVisual';
import type * as THREE from 'three';
import { applyLook, type Livery } from './Livery';
import { statMods, type Stats } from '../../stats';
import { tierForBody } from '../../tiers';
import { f1ModelReady, GltfF1Visual } from './GltfF1Visual';
import { GltfGtVisual, gtModelReady } from './GltfGtVisual';

/** Everything that makes one selectable car. Swap any part independently. */
export interface CarDefinition extends CarInfo {
  physics: VehicleConfig;
  gearbox: GearboxConfig;
  engine: EngineSoundProfile;
  /**
   * Builds the car body; `color` overrides the default paint, `driver` (0/1) picks the race number.
   * `seated`: my own character sits in it (kart · drawn car leave the seat empty and report `seatPoint`).
   */
  createVisual(color?: number, driver?: number, seated?: boolean): VehicleVisual;
}

const boxKart = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get('kart') === 'box';

function visualFor(spec: CarSpec, physics: VehicleConfig, color?: number, driver = 0, accent = spec.accent, f1?: F1Livery, seated = false): VehicleVisual {
  // 동글스울 그림체 레이스: GT4 · GT3 · F1 도 섬 차체 (보이는 모델만 · 물리 그대로)
  if (islandLook.on && (spec.body === 'gt4' || spec.body === 'gt3' || spec.body === 'f1')) {
    const paint = spec.body === 'f1' ? (f1 ?? liveryFor(spec.id, color ?? spec.color, accent ?? 0xf2f2f2)).primary : color ?? spec.color; // F1 = 팀 색
    return new IslandCarVisual(physics, spec, paint, accent).optimize();
  }
  if (spec.body === 'f1' && f1ModelReady()) return new GltfF1Visual(physics, f1 ?? liveryFor(spec.id, color ?? spec.color, accent ?? 0xf2f2f2), driver);
  if (spec.cls === 'formula') {
    const [, width, , wheelbase] = spec.dims;
    // The modelled body is an F1 car (wheelbase 3.5 m, wheels at ±0.81 m): scale it to this car.
    const scale: [number, number, number] = [(width / 2 - 0.15) / 0.81, Math.min(1, 0.9 + width * 0.05), wheelbase / 3.5];
    return new FormulaCarVisual(physics, color ?? spec.color, accent ?? 0xf2f2f2, { scale, aeroscreen: spec.body === 'indy' }).optimize();
  }
  // Z 카트 = 섬의 실제 기본 카트 차체 (IslandKartVisual, 운전자는 앉히는 캐릭터). 예전 상자 카트(KartVisual)는 ?kart=box 로만
  if (spec.body === 'kart') return (boxKart() ? new KartVisual(physics, spec, color ?? spec.color, accent, !seated) : new IslandKartVisual(physics, spec, color ?? spec.color, accent)).optimize();
  // 리그 GT4 · GT3: 오픈소스 모델 차체 (아직 안 받았으면 아래 코드 모양)
  if (spec.glb && gtModelReady(spec.glb)) return new GltfGtVisual(physics, spec, spec.glb, color ?? spec.color, accent).optimize();
  return new ParametricCarVisual(physics, spec, color ?? spec.color, accent).optimize();
}

function define(spec: CarSpec): CarDefinition {
  const physics = buildPhysics(spec);
  return {
    ...carInfo(spec),
    physics,
    gearbox: buildGearbox(spec),
    engine: buildSound(spec),
    createVisual: (color, driver, seated) => visualFor(spec, physics, color, driver, spec.accent, undefined, seated),
  };
}

export const CARS: CarDefinition[] = CAR_SPECS.map(define);

/**
 * 레이싱 리그 2b: 내 차 = 티어 차 + 스탯 200 분배(물리 배율) + 그린 차.
 * `body` 가 있으면 그린 차 몸통을 그대로 (DrawnBodyVisual), 없으면 색 · 무늬만 틀에 입힌다. 충돌 · 무게는 틀 그대로.
 * id 는 그대로라 상대 고르기 · 기록 키는 원래 차와 같다.
 */
export function customCar(base: CarDefinition, stats?: Stats | null, livery?: Livery | null, body?: (() => THREE.Object3D) | null): CarDefinition {
  if (!stats && !livery && !body) return base;
  const spec = base.spec;
  const mods = stats ? statMods(stats, tierForBody(spec.body).id) : undefined;
  const physics = mods ? buildPhysics(spec, mods) : base.physics;
  return {
    ...base,
    physics,
    gearbox: mods ? buildGearbox(spec, mods) : base.gearbox,
    createVisual: (color, driver, seated) => {
      // 그린 몸통은 나만 (같은 차 AI 팀메이트는 driver 1 → 틀 + 색)
      if (body && !driver) return new DrawnBodyVisual(physics, spec, body());
      const paint = color ?? livery?.color ?? spec.color;
      // F1 기본 차량의 단색 변경은 팀 디테일을 유지한다. 그린 차 무늬·그림만 별도 리버리로 만든다.
      const f1 = livery && spec.body === 'f1'
        ? livery.pattern || livery.art
          ? drawnF1Livery(paint, livery.accent ?? spec.accent ?? 0xf2f2f2, livery.art ?? null)
          : { ...liveryFor(spec.id, spec.color, spec.accent ?? 0xf2f2f2), primary: paint, noseTip: paint, flap: paint }
        : undefined;
      const v = visualFor(spec, physics, paint, driver, livery?.accent ?? spec.accent, f1, seated);
      if (livery && spec.body !== 'f1') applyLook(v.root, paint, livery);
      return v;
    },
  };
}

/** The safety car (not in the car list). */
export const SAFETY_CAR_DEF: CarDefinition = define(SAFETY_CAR);

export function findCar(id: string | null | undefined): CarDefinition {
  const key = resolveCarId(id);
  return CARS.find((c) => c.id === key)!;
}

/**
 * Opponents for a race, like a real grid: the player's teammate first, then
 * every other team with both of its cars (10 teams = 20 cars incl. player).
 */
export function opponentsFor(car: CarDefinition, count: number): CarDefinition[] {
  // Same class and body (the practice car is a 'sports' class car but not a league sports car).
  const others = CARS.filter((c) => c.cls === car.cls && c.spec.body === car.spec.body && c.id !== car.id);
  const grid = [car, ...others.flatMap((c) => [c, c])];
  return Array.from({ length: count }, (_, i) => grid[i % grid.length]);
}
