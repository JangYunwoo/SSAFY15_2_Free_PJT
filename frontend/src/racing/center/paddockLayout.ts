/**
 * 레이싱 센터 패독(준비 공간) 배치 — 순수 함수 (렌더러 없음, 테스트에서 안전 규칙 검사).
 *
 * 좌표: +X 오른쪽, +Y 위, +Z 카메라 쪽. 차고(피트 박스) 줄이 z = GARAGE_Z 에 +Z 를 보고 서 있고,
 * 그 앞 출발 그리드 칸(z = 0)에 차가 코를 +Z(카메라 쪽)로 두고 선다. 차 앞쪽 z > LANE.zMin 은 피트 레인(차가 지나는 길)이다.
 * 사람(드라이버 · 정비사)은 차 옆 · 차고 앞에만 — 피트 레인 · 차 몸통 · 카메라와 고른 차 사이에는 두지 않는다.
 */
export type CrewPose = 'check' | 'wait' | 'talk';

export interface PaddockSlot { x: number; z: number; rotY: number; hero: boolean }
export interface CrewSpot { x: number; z: number; rotY: number; pose: CrewPose; slot: number }
export interface PaddockLayout {
  cars: PaddockSlot[];
  crew: CrewSpot[];
  camera: { pos: [number, number, number]; target: [number, number, number] };
  /** 피트 레인 (사람 금지 띠, z 범위). */
  lane: { zMin: number; zMax: number };
  /** 차고 앞면 z. */
  garageZ: number;
  /** 차 칸 간격 (차고 한 칸 너비). */
  pitch: number;
}

/** 차 크기 [길이, 폭, 높이, 축간] (specs.ts dims). */
export type Dims = readonly [number, number, number, number];

/** 사람과 차 몸통 사이 최소 거리 (m). */
export const CREW_CLEARANCE = 0.45;

/**
 * count 대(고른 차 = 가운데 칸 0번) 배치. 칸은 0, +1, −1, +2, −2 … 순서로 채운다.
 * crewPerCar: 차마다 옆·차고 뒤에 서는 사람 수 (0~3), 저사양이면 줄인다.
 */
export function paddockLayout(dims: Dims, count: number, crewPerCar = 1): PaddockLayout {
  const [L, W] = dims;
  const pitch = Math.max(W + 3.2, 4.6); // 차 폭 + 양옆 사람 자리
  const garageZ = -(L / 2 + 2.6);
  const cars: PaddockSlot[] = [];
  const n = Math.max(1, Math.min(6, Math.round(count)));
  for (let i = 0; i < n; i++) {
    const k = i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2);
    // 고른 차는 카메라 쪽으로 살짝 돌려 3/4 모습, 나머지는 칸에 반듯이
    cars.push({ x: k * pitch, z: 0, rotY: i === 0 ? 0.42 : 0, hero: i === 0 });
  }
  const lane = { zMin: L / 2 + 0.9, zMax: L / 2 + 6.5 };
  // 카메라: 고른 차 앞 오른쪽 · 눈높이 조금 위 (차 길이에 맞춰 거리)
  const d = Math.max(L * 1.45, 4.6);
  const camera = { pos: [d * 0.6, Math.max(2.1, dims[2] * 1.9), d * 1.1 + L / 2] as [number, number, number], target: [-0.35, dims[2] * 0.5, -0.2] as [number, number, number] };
  const crew: CrewSpot[] = [];
  const per = Math.max(0, Math.min(3, Math.round(crewPerCar)));
  cars.forEach((c, slot) => {
    if (!per) return;
    // 고른 차: 카메라 반대쪽(−X) 옆에서 차를 살핌. 다른 차: 바깥쪽 옆
    const side = c.hero ? -1 : Math.sign(c.x) || 1;
    // 차 좌표(돌아간 차도 그 옆)에서 옆 자리 → 세계 좌표
    const [wx, wz] = toWorld(c, side * (W / 2 + CREW_CLEARANCE + 0.55), -L * 0.12);
    // 고른 차 옆 드라이버는 카메라 쪽을 보며 손짓(얼굴 · 눈이 보이게), 다른 차 옆은 차를 살핌
    const toCamera = Math.atan2(camera.pos[0] - wx, camera.pos[2] - wz);
    crew.push(c.hero ? { x: wx, z: wz, rotY: toCamera - 0.35, pose: 'talk', slot }
      : { x: wx, z: wz, rotY: c.rotY + (side > 0 ? -Math.PI / 2 : Math.PI / 2), pose: 'check', slot });
    if (per > 1) crew.push({ x: c.x - side * (W / 2 + 0.2), z: garageZ + 0.9, rotY: 0.25 * side, pose: slot % 2 ? 'talk' : 'wait', slot });
    if (per > 2) crew.push({ x: c.x + side * (W / 2 + 0.75), z: garageZ + 1.2, rotY: -0.2 * side, pose: 'wait', slot });
  });
  return { cars, crew, camera, lane, garageZ, pitch };
}

/** 사람이 서면 안 되는 곳인지: 피트 레인 · 차 몸통(+여유) · 카메라→고른 차 시선 (테스트 · 배치 검사). */
export function crewViolations(layout: PaddockLayout, dims: Dims): string[] {
  const [L, W] = dims;
  const out: string[] = [];
  const hero = layout.cars.find((c) => c.hero)!;
  const [cx, , cz] = layout.camera.pos;
  for (const [i, p] of layout.crew.entries()) {
    if (p.z >= layout.lane.zMin && p.z <= layout.lane.zMax) out.push(`crew ${i} in pit lane`);
    for (const c of layout.cars) {
      // 차 좌표로 돌려 차 몸통 상자(+여유) 안인지
      const [lx, lz] = toLocal(c, p.x, p.z);
      if (Math.abs(lx) < W / 2 + CREW_CLEARANCE && Math.abs(lz) < L / 2 + CREW_CLEARANCE) out.push(`crew ${i} overlaps car at x=${c.x}`);
    }
    // 카메라 → 고른 차 선분에서 1 m 안이면 가림
    const ax = cx - hero.x, az = cz - hero.z;
    const t = Math.max(0, Math.min(1, ((p.x - hero.x) * ax + (p.z - hero.z) * az) / (ax * ax + az * az)));
    const dx = p.x - (hero.x + ax * t), dz = p.z - (hero.z + az * t);
    if (Math.hypot(dx, dz) < 1 && t > 0.15) out.push(`crew ${i} blocks camera`);
  }
  return out;
}

/** 차 좌표(lx 오른쪽, lz 뒤) → 세계 (Y 축 rotY 회전, three.js 와 같은 방향). */
function toWorld(c: PaddockSlot, lx: number, lz: number): [number, number] {
  const cos = Math.cos(c.rotY), sin = Math.sin(c.rotY);
  return [c.x + lx * cos + lz * sin, c.z - lx * sin + lz * cos];
}
function toLocal(c: PaddockSlot, x: number, z: number): [number, number] {
  const dx = x - c.x, dz = z - c.z, cos = Math.cos(c.rotY), sin = Math.sin(c.rotY);
  return [dx * cos - dz * sin, dx * sin + dz * cos];
}
