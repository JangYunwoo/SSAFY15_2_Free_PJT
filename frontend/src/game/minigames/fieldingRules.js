import { FIELDING_BASES, FIELDING_HOME_Z } from './gocheokInterior.js';

export const THROW_TARGETS = [...FIELDING_BASES, [0, FIELDING_HOME_Z]];
export const FIELDING_SITUATIONS = [
  { id: 'hit-first', title: '안타 · 주자 1루 · 3루 진루를 막아요!', kind: 'ground', target: 1, targetName: '3루', route: [FIELDING_BASES[0], FIELDING_BASES[2], FIELDING_BASES[1]], speed: 1.85 },
  { id: 'hit-second', title: '안타 · 주자 2루 · 홈 송구로 실점 방지!', kind: 'ground', target: 3, targetName: '홈', route: [FIELDING_BASES[2], FIELDING_BASES[1], [0, FIELDING_HOME_Z]], speed: 1.85 },
  { id: 'batter-double', title: '안타 · 주자 없음 · 타자의 2루 진루를 막아요!', kind: 'ground', batterRunner: true, target: 2, targetName: '2루', route: [[0, FIELDING_HOME_Z], FIELDING_BASES[0], FIELDING_BASES[2]], speed: 1.9 },
  { id: 'batter-triple', title: '장타 · 주자 없음 · 타자의 3루 진루를 막아요!', kind: 'ground', batterRunner: true, target: 1, targetName: '3루', route: [[0, FIELDING_HOME_Z], FIELDING_BASES[0], FIELDING_BASES[2], FIELDING_BASES[1]], speed: 2.5 },
  { id: 'fly-home', title: '뜬공 · 주자 3루 · 잡은 뒤 홈 송구!', kind: 'pop', tagUp: true, target: 3, targetName: '홈', route: [FIELDING_BASES[1], [0, FIELDING_HOME_Z]], speed: 1.6 },
  { id: 'fly-third', title: '뜬공 · 주자 2루 · 잡은 뒤 3루 송구!', kind: 'pop', tagUp: true, target: 1, targetName: '3루', route: [FIELDING_BASES[2], FIELDING_BASES[1]], speed: 1.4 },
];

export function chooseFieldingSituation(random = Math.random) {
  return FIELDING_SITUATIONS[Math.min(FIELDING_SITUATIONS.length - 1, Math.floor(random() * FIELDING_SITUATIONS.length))];
}

export function judgeFieldingThrow(value) {
  const error = Math.abs(value - 0.5);
  return error <= 0.04 + 1e-9 ? 'PERFECT' : error <= 0.12 + 1e-9 ? 'GOOD' : 'MISS';
}

export function runnerPosition(situation, seconds) {
  let remaining = Math.max(0, seconds) * situation.speed;
  const route = situation.route;
  for (let i = 1; i < route.length; i++) {
    const [ax, az] = route[i - 1], [bx, bz] = route[i], distance = Math.hypot(bx - ax, bz - az);
    if (remaining < distance) {
      const t = remaining / distance;
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, arrived: false };
    }
    remaining -= distance;
  }
  const [x, z] = route.at(-1);
  return { x, z, arrived: true };
}

export function throwBeatsRunner(situation, seconds, grade) {
  return grade !== 'MISS' && !runnerPosition(situation, seconds).arrived;
}
