// ============================================================
//  다른 주민 움직임 보간 (others.js 가 씀 · 무거운 three 모듈 없이 테스트할 수 있게 따로)
//  - 서버가 보내 준 위치를 조금 늦게(DELAY) 따라가며 점 사이를 이어 그린다
//  - 거리로 거르기 (서버 다듬기 S5): 80m 밖 ~ 200m 는 0.5초 간격(hz:2) → 더 늦게(SLOW_DELAY) 따라가 다음 점을 기다리지 않음.
//    지연이 바뀔 때는 1초에 DELAY_RATE 만큼만 (가까워지면 살짝 빨리 감기 · 멀어지면 살짝 느리게 → 튀지 않음)
//  - roster(5초마다)에 있는 주민은 "멂": 위치 갱신이 끊긴 사람 → 사람은 숨기고 대강 자리에 세워 둠 (퇴장 아님)
// ============================================================
// 지연은 보내는 간격 + 여유. 여유가 모자라면 다음 점이 조금만 늦게 와도(실제 네트워크 흔들림 · 서버 tick 한 번 건너뜀)
// 점이 바닥나 그 자리에 멈췄다가 다시 가서 "버벅"인다. 150ms(여유 50ms)일 때 운영에서 그렇게 보였다
export const DELAY = 250;        // ms: 이만큼 지난 위치를 보여 줌 (0.1초 간격 + 여유 0.15초)
export const SLOW_DELAY = 750;   // ms: 중간 거리(0.5초 간격) 주민 (+ 여유 0.25초)
const DELAY_RATE = 0.4;          // 보간 지연 변화: 실제 1초에 0.4초까지
const SNAP = 12;                 // m: 한 번에 이만큼 넘게 움직이면 순간이동(택시·지하철)으로 보고 바로 옮김 (0.5초 간격이면 5배)
const CAR_SNAP = 12;             // m: 차도 같음

/** 방향 a → b 를 짧은 쪽으로 k 만큼 */
export function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/** 차 자리 보간 { x, z, h, d } (방향은 짧은 쪽으로 돈다) */
export function lerpCar(a, b, k, snap = CAR_SNAP) {
  if (!a || !b || Math.hypot(b.x - a.x, b.z - a.z) > snap) return b ?? null;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, h: lerpAngle(a.h, b.h, k), d: b.d };
}

/** 서버 state 의 한 주민 p 를 r.buf 에 (now = performance.now()) */
export function pushPose(r, p, now) {
  const last = r.buf[r.buf.length - 1];
  const slow = p.hz > 0 && p.hz < 10; // 중간 거리 (0.5초 간격)
  r.far = false;
  r.slow = slow;
  if (last && Math.hypot(p.x - last.x, p.z - last.z) > SNAP * (slow ? 5 : 1)) r.buf.length = 0;
  // 한동안 가만히 있다가 움직이면, 멈춰 있던 자리에서부터 걸어가게 점 하나 더 넣음
  else if (last && now - last.t > (slow ? 900 : 300)) r.buf.push({ ...last, t: now - (slow ? 500 : 100) });
  // 차 자리 { x, z, h, d } · null 이면 차 없음 · 예전 서버처럼 car 가 아예 없으면 직전 값 그대로
  const c = 'car' in p ? p.car : (last?.c ?? null);
  r.buf.push({ t: now, x: p.x, y: p.y, z: p.z, yaw: p.yaw, c: c && [c.x, c.z, c.h].every(Number.isFinite) ? c : null });
  if (r.buf.length > 24) r.buf.splice(0, r.buf.length - 24);
  if (p.a) r.anim = p.a;
  if (p.pl) r.place = p.pl;
  if ('on' in p) r.on = p.on ?? null;
}

/** roster 의 먼 주민 p = { id, x, z, pl, c?: [x, z, h] } → 멂 표시 · 대강 자리에 세움. 받아들였으면 true */
export function markFar(r, p, now) {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p?.z)) return false;
  const last = r.buf[r.buf.length - 1];
  const c = Array.isArray(p.c) && p.c.length >= 2 && p.c.every(Number.isFinite)
    ? { x: p.c[0], z: p.c[1], h: p.c[2] ?? last?.c?.h ?? 0, d: false } : (last?.c ?? null);
  r.far = true;
  r.buf.length = 0;
  r.buf.push({ t: now, x: p.x, y: last?.y ?? 0, z: p.z, yaw: last?.yaw ?? 0, c });
  r.anim = 'idle'; // 제자리 걷기 하지 않게
  if (typeof p.pl === 'string') r.place = p.pl;
  return true;
}

/** 지금(now) 보여 줄 자세 (dt = 지난 프레임 초, 보간 지연을 천천히 바꿈). 점이 없으면 null */
export function samplePose(r, now, dt = 0) {
  const want = r.slow ? SLOW_DELAY : DELAY;
  const step = DELAY_RATE * dt * 1000;
  r.delay = r.delay == null ? want : r.delay + Math.max(-step, Math.min(step, want - r.delay));
  const b = r.buf, rt = now - r.delay;
  if (!b.length) return null;
  if (rt <= b[0].t) return b[0];
  for (let i = 1; i < b.length; i++) {
    if (b[i].t >= rt) {
      const a = b[i - 1], c = b[i], k = (rt - a.t) / Math.max(1, c.t - a.t);
      if (i > 2) b.splice(0, i - 2);
      return { x: a.x + (c.x - a.x) * k, y: a.y + (c.y - a.y) * k, z: a.z + (c.z - a.z) * k, yaw: lerpAngle(a.yaw, c.yaw, k), c: lerpCar(a.c, c.c, k, r.slow ? CAR_SNAP * 5 : CAR_SNAP) };
    }
  }
  return b[b.length - 1];
}
