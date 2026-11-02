/**
 * 레이싱 입장 트레일러 (docs/1101todo리스트.md #13) — 그리지 않는 계산만 (테스트 대상).
 * - 레이싱 센터에 들어갈 때마다 무조건 재생. 끄는 길은 센터 안 레이스 설정의 '입장 영상 · 끔' 하나 (이 브라우저 저장소, 기본 켬).
 *   예전 키(seoulisland.racing.trailer)에 남은 '끔'은 따르지 않는다 — 다시 켠 상태에서 시작 (v2).
 *   저장소가 막혀도(시크릿 창 등) 오류 없이 기본값(켬)으로 지나간다.
 * - 약 3초: 카메라가 앞 → 옆 → 뒤 위로 돌며 우리 섬 주민 F1 레이서들을 따라간다.
 */

export const TRAILER_SECONDS = 3.2;
/** 입장 영상 켬 · 끔 (그래픽 품질처럼 이 브라우저 localStorage 에 기억). '0' = 끔, 그 밖 = 켬. */
export const TRAILER_SETTING_KEY = 'seoulisland.racing.trailer.v2';
/** 차들이 달리는 빠르기 (m/s) — 3초 남짓이면 약 190 m. */
export const TRAILER_SPEED = 62;

type StorageLike = Pick<Storage, 'getItem' | 'setItem'> | null | undefined;

function defaultStorage(): StorageLike {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** 입장 영상을 틀지 (기본 켬). 저장소를 못 읽으면 켬. */
export function trailerEnabled(storage: StorageLike = defaultStorage()): boolean {
  try {
    return storage?.getItem(TRAILER_SETTING_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setTrailerEnabled(on: boolean, storage: StorageLike = defaultStorage()): void {
  try { storage?.setItem(TRAILER_SETTING_KEY, on ? '1' : '0'); } catch { /* 저장 못 해도 이번 화면엔 적용 */ }
}

export interface Vec3 { x: number; y: number; z: number }

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });

/** 카메라 자리 (선두 차 기준, 차 앞 = -Z). 앞에서 낮게 → 옆 → 뒤 위. */
export const CAMERA_KEYS: readonly { t: number; pos: Vec3; look: Vec3 }[] = [
  { t: 0, pos: { x: -3.2, y: 0.55, z: -16 }, look: { x: 0, y: 0.6, z: 0 } },
  { t: 1.3, pos: { x: 6.5, y: 1.1, z: -1 }, look: { x: 0, y: 0.5, z: 1.5 } },
  { t: 2.4, pos: { x: 2.5, y: 2.6, z: 9 }, look: { x: 0, y: 0.4, z: -6 } },
  { t: TRAILER_SECONDS, pos: { x: 0, y: 4.2, z: 15 }, look: { x: 0, y: 0.3, z: -14 } },
];

/** t 초의 카메라 자리 · 보는 곳 (선두 차 기준 상대 좌표). 키 사이는 부드럽게 (smoothstep). */
export function trailerCamera(t: number): { pos: Vec3; look: Vec3 } {
  const keys = CAMERA_KEYS;
  if (t <= keys[0].t) return { pos: { ...keys[0].pos }, look: { ...keys[0].look } };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (t <= b.t) {
      const k = smooth((t - a.t) / (b.t - a.t));
      return { pos: lerpV(a.pos, b.pos, k), look: lerpV(a.look, b.look, k) };
    }
  }
  const last = keys[keys.length - 1];
  return { pos: { ...last.pos }, look: { ...last.look } };
}

/**
 * 차 n 대의 자리 (선두 기준 x · z). 0번 = 내 차 — 맨 뒤 가운데에서 두 줄 사이를 뚫고 선두로 올라선다 (추월 장면).
 * 나머지는 양쪽 두 줄 (x ±2.2) 지그재그 간격.
 */
export function trailerGrid(n: number, t: number): { x: number; z: number }[] {
  const k = smooth((t - 0.5) / 1.8);
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    if (i === 0) return { x: 0, z: lerp(4 + n * 2.6, -4, k) };
    const row = i - 1;
    return { x: row % 2 === 0 ? -2.2 : 2.2, z: row * 2.6 + Math.sin(t * 2 + i) * 0.25 };
  });
}

/** 제목 글자 보이기 (0..1): 1.5초부터 서서히, 끝 0.25초는 사라짐. */
export function titleOpacity(t: number): number {
  return Math.min(smooth((t - 1.5) / 0.4), 1 - smooth((t - (TRAILER_SECONDS - 0.25)) / 0.25));
}
