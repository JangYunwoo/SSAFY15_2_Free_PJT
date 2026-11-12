// 내 자세 move 보내기: 0.1초마다 JSON 을 만들어 지난번과 비교하던 것을 값 비교로 (보낼 때만 JSON).
// 같다/다르다 판정은 JSON.stringify({ t:'move', ...pose, pl }) 문자열 비교와 같다 (test/move-pose.test.mjs 가 대조).
const same = (a, b) => a === b || (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b));
const CAR_KEYS = ['x', 'z', 'h', 'd'];

/** 지난번 보낸 자세(last)와 이번 자세가 보낼 내용이 같은가. last 는 snapshot() 결과 */
export function sameMove(last, pose, pl) {
  if (!last || last.pl !== pl) return false;
  for (const k of ['x', 'y', 'z', 'yaw', 'a']) if (!same(last[k], pose[k])) return false;
  const hasCar = Object.hasOwn(pose, 'car') && pose.car !== undefined;
  if (hasCar !== last.hasCar) return false;
  if (!hasCar) return true;
  if (pose.car === null || last.car === null) return pose.car === last.car;
  for (const k of CAR_KEYS) if (!same(last.car[k], pose.car[k])) return false;
  return Object.keys(pose.car).length === last.carKeys;
}

/** 보낸 자세를 기억 (다음 비교용 · pose 를 그대로 잡아 두지 않게 값만) */
export function snapshot(pose, pl) {
  const hasCar = Object.hasOwn(pose, 'car') && pose.car !== undefined;
  return { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, a: pose.a, pl, hasCar,
    car: hasCar ? (pose.car === null ? null : { x: pose.car.x, z: pose.car.z, h: pose.car.h, d: pose.car.d }) : undefined,
    carKeys: hasCar && pose.car ? Object.keys(pose.car).length : 0 };
}
