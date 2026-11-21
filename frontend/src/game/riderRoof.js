// ============================================================
//  뚜껑 있는 차에 탄 사람은 숨긴다 (정수리가 지붕을 뚫고 나와 보여서)
//  - 차체 몸통에 붙은 차종으로 본다: makeChassisBody · 동글 세단(userData.chassis.bodyClass) · AI 차(GLB 는 붙일 때 userData.rideClass)
//  - 오픈카(OPEN) · 스포츠카(SPORTS) · 차종 표시가 없는 차(기본 카트 · 그린 탈것 모양)는 지금처럼 보인다
//  - '내 모습 보이기' 설정(riderVisibility.js)과 따로: 뚜껑 있는 차면 설정과 상관없이 숨김 (내 화면 · 다른 주민 화면 모두)
// ============================================================

/** 지붕이 있어 사람을 숨기는 차종 */
export const ROOFED_CLASSES = new Set(['KEI', 'SEDAN', 'SUV', 'DONGLE']);

const memo = new WeakMap();   // 차체 → 차종 (몸통은 바뀔 때 통째로 갈리므로 몸통마다 한 번만 찾음)

/** 차체(Object3D) 안에서 처음 만나는 차종 표시. 없으면 null */
export function bodyClassOf(body) {
  if (!body || typeof body !== 'object') return null;
  if (memo.has(body)) return memo.get(body);
  let cls = null;
  const visit = (o) => {
    const c = o?.userData?.chassis?.bodyClass ?? o?.userData?.rideClass;
    if (typeof c === 'string') { cls = c.toUpperCase(); return; }
    for (const child of o?.children ?? []) { visit(child); if (cls) return; }
  };
  visit(body);
  memo.set(body, cls);
  return cls;
}

/** 이 차체가 뚜껑 있는 차인가 */
export const roofedBody = (body) => ROOFED_CLASSES.has(bodyClassOf(body));

/** GLB 차(AI 생성)처럼 차종 표시가 없는 몸통에 차종을 붙인다 (서버가 인정한 성능 모델의 차종 · userData.chassis 는 섀시 몸통 표시라 따로 둠) */
export function markBodyClass(body, bodyClass) {
  if (!body || typeof bodyClass !== 'string') return body;
  body.userData.rideClass = bodyClass;
  memo.delete(body);
  return body;
}
