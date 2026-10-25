// 맵 기준 기록 (시드 풀 3a · 실제 맵 표 3b 공통): 티어 기본 차(스탯 40씩) 레이싱 라인 속도 프로필의 이상 랩타임 · 구간.
// 서버(4a)는 여기에 티어 · 스탯 계수를 곱해 최소 랩타임 · 구간 시간으로 쓴다.
import { normalizeStats } from 'racing/stats';
import { findTier, type TierId } from 'racing/tiers';
import { CARS, customCar } from 'racing/vehicle/cars';
import { sampleCenterline } from 'racing/world/Centerline';
import { RacingLine } from 'racing/world/RacingLine';
import { optimizeRacingLine } from 'racing/world/RacingLineOptimizer';
import { hashString } from 'racing/world/TrackGenerator';
import type { TrackLayout } from 'racing/world/TrackLayout';

export const SECTORS = 8;

export interface Reference {
  /** 티어 기본 차 이상 랩타임 (s). */
  refLap: number;
  /** 구간 시작점 [x, z] (레이싱 라인 위, 0.1 m). 0번 = 출발선 근처. */
  checkpoints: [number, number][];
  /** 구간마다 이상 시간 (s). */
  sectorMin: number[];
  /** 맵 점 배열 checksum (FNV-1a). */
  shape: number;
}

const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
const r2 = (x: number) => Math.round(x * 100) / 100 + 0;

export function referenceFor(layout: TrackLayout, tier: TierId): Reference {
  const t = findTier(tier);
  const car = customCar(CARS.find((c) => c.spec.body === t.body && c.cls === t.cls)!, normalizeStats({}));
  const c = sampleCenterline(layout);
  const path = optimizeRacingLine({ points: c.points, rights: c.rights, halfWidth: layout.roadWidth / 2 });
  const line = new RacingLine(path, car.physics, { profileOnly: true });
  const n = line.points.length;
  const total = Array.from({ length: n }, (_, i) => line.segmentLength(i)).reduce((a, b) => a + b, 0);
  const checkpoints: [number, number][] = [];
  const sectorMin: number[] = new Array(SECTORS).fill(0);
  let d = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.min(SECTORS - 1, Math.floor((d / total) * SECTORS));
    if (checkpoints.length === k) checkpoints.push([r1(line.points[i].x), r1(line.points[i].z)]);
    sectorMin[k] += line.segmentLength(i) / Math.max(line.speeds[i], 1);
    d += line.segmentLength(i);
  }
  return { refLap: r2(line.idealLapTime), checkpoints, sectorMin: sectorMin.map(r2), shape: hashString(JSON.stringify(layout.points)) };
}
