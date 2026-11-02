// 네 NPC가 각자 다른 작은 구역에서 2~4개 지점을 왕복한다. (한 층 작은 홀: marketNavigation.js)
//  가운데 통로(입구 → 정면 매입 코너)는 화살표 길이라 오래 서 있지 않게 옆 통로 · 입구 앞 · 뒤쪽 위주로 돈다.
export const MARKET_WALKER_ROUTES = Object.freeze([
  { id: 'west', speed: 0.7, pause: 1.2, points: [[-7.6, -0.4], [-7.5, 2.4], [-7.7, 6.4]] },
  { id: 'east', speed: 0.55, pause: 1.8, points: [[7.5, 3.6], [7.6, -0.8]] },
  { id: 'front', speed: 0.85, pause: 0.65, points: [[-5.6, 6.9], [-3.4, 6.4], [3.3, 6.6], [5.8, 7.3]] },
  { id: 'rear', speed: 0.66, pause: 1.4, points: [[-6.3, -4.4], [-4.9, -3.4], [-4.3, -4.6]] },
]);

// 수조 앞에 서서 구경하는 손님 둘
export const MARKET_STATIONARY_NPCS = Object.freeze([
  { id: 'tank-front', x: 7.9, z: 1.1, yaw: Math.PI / 2 },
  { id: 'tank-side', x: -4.6, z: 5.75, yaw: Math.PI },
]);

// 출입이 반복되는 손님. 기존 고정 인원 9명과 합쳐 최대 14명이 보인다.
export const MARKET_VISITOR_ROUTES = Object.freeze([
  { id: 'west-visitor', speed: 0.48, pause: 0.8, dwell: 17, gap: 2, points: [[-7.5, -3], [-7.6, -1.1]] },
  { id: 'front-visitor', speed: 0.72, pause: 1.1, dwell: 21, gap: 3, points: [[1.7, 4.2], [2.3, 5.4], [2.4, 2.8]] },
  { id: 'east-visitor', speed: 0.61, pause: 0.6, dwell: 26, gap: 1.5, points: [[7.5, 5.6], [7.6, 6.9], [6.1, 7.6]] },
  { id: 'rear-visitor', speed: 0.53, pause: 1.4, dwell: 19, gap: 2.5, points: [[4.3, -3.9], [5.6, -4.7], [6.6, -3.8]] },
  { id: 'west-rear-visitor', speed: 0.68, pause: 0.7, dwell: 23, gap: 4, points: [[-7.6, 3.6], [-7.4, 6.6], [-6, 7.4]] },
]);

export function advanceMarketWalker(walker, dt, t, navigation) {
  const { avatar, route } = walker;
  if (walker.wait > 0) {
    walker.wait = Math.max(0, walker.wait - dt);
    avatar.animate(dt, t, { fidget: true, yaw: avatar.root.rotation.y });
    return;
  }
  const [x, z] = route.points[walker.target];
  const dx = x - avatar.root.position.x, dz = z - avatar.root.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.06) {
    avatar.root.position.set(x, 0, z);
    if (walker.target === route.points.length - 1) walker.direction = -1;
    else if (walker.target === 0) walker.direction = 1;
    walker.target += walker.direction;
    walker.wait = route.pause;
    avatar.animate(dt, t, { fidget: true, yaw: avatar.root.rotation.y });
    return;
  }
  const step = Math.min(distance, route.speed * Math.min(dt, 0.1));
  navigation.move(avatar.root.position, dx / distance * step, dz / distance * step);
  avatar.animate(dt, t, { moving: true, yaw: Math.atan2(dx, dz) });
}
