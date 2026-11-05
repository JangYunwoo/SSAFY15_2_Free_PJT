// 큰 지도 클릭으로 목적지 고르기: 화면 좌표 ↔ 월드 좌표, 탭/드래그 구분

// view: { k, cx, cz } — 지도 canvas 픽셀당 배율과 화면 가운데의 월드 좌표 (drawMinimap과 같은 식)
export function mapToWorld(view, size, rect, clientX, clientY) {
  const sx = (clientX - rect.left) * (size.width / rect.width), sy = (clientY - rect.top) * (size.height / rect.height);
  return { x: view.cx + (sx - size.width / 2) / view.k, z: view.cz + (sy - size.height / 2) / view.k };
}

export function worldToMap(view, size, x, z) {
  return { x: size.width / 2 + (x - view.cx) * view.k, y: size.height / 2 + (z - view.cz) * view.k };
}

// 손가락은 마우스보다 흔들리니 더 넉넉하게 탭으로 봐 준다. 두 손가락(핀치)은 탭이 아님.
export function createTapTracker({ mouseSlop = 5, touchSlop = 10, maxMs = 700, now = () => performance.now() } = {}) {
  let press = null;
  // 입력이 들어온 시각으로 재야 프레임이 밀려도(느린 기기) 짧은 탭이 길게 잡히지 않음
  const at = (e) => (Number.isFinite(e.timeStamp) && e.timeStamp > 0 ? e.timeStamp : now());
  const move = (e) => {
    if (!press || e.pointerId !== press.id) return null;
    const dx = e.clientX - press.lx, dy = e.clientY - press.ly;
    press.lx = e.clientX; press.ly = e.clientY;
    press.moved = Math.max(press.moved, Math.hypot(e.clientX - press.x, e.clientY - press.y));
    return { dx, dy };
  };
  return {
    get active() { return !!press; },
    down(e) {
      if (press) { press.multi = true; return false; }
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: 0, t: at(e), slop: e.pointerType === 'mouse' ? mouseSlop : touchSlop, multi: false };
      return true;
    },
    // 지난 이벤트 이후 움직인 양 (지도 끌어 옮기기에 씀)
    move,
    up(e) {
      if (!press || e.pointerId !== press.id) return null;
      move(e);
      const p = press; press = null;
      return { tap: !p.multi && p.moved < p.slop && at(e) - p.t <= maxMs, x: e.clientX, y: e.clientY };
    },
    cancel() { press = null; },
  };
}

// 작은 지도 탭 = 큰 지도 열기만, 큰 지도 탭 = 목적지 후보, 드래그 = 아무것도 안 함
export function mapTapAction(big, release) {
  if (!release?.tap) return null;
  return big ? 'pick' : 'open';
}

// 지도에서 누른 자리가 바다 한가운데인지: 둘레에 걸을 땅이 없고(spot 없음) 배가 다닐 수 있는 물이면 배로 가는 목적지
export function isSeaPick(canSail, at, spot) {
  return !spot && !!at && typeof canSail === 'function' && !!canSail(at.x, at.z);
}
