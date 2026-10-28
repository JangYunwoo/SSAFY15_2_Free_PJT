// 네 NPC가 각자 다른 작은 구역에서 2~4개 지점을 왕복한다.
export const MARKET_WALKER_ROUTES = Object.freeze([
  { id: 'west', speed: 0.7, pause: 1.2, points: [[-11, 7.6], [-10.4, 6.3], [-11.2, 5.5]] },
  { id: 'east', speed: 0.55, pause: 1.8, points: [[10, 0.8], [11.3, -2.3]] },
  { id: 'front', speed: 0.85, pause: 0.65, points: [[-7.9, 11.4], [-5.6, 9.7], [-3.8, 10.8], [-1.3, 10.3]] },
  { id: 'rear', speed: 0.66, pause: 1.4, points: [[-4.8, -4.5], [-3.3, -6], [-0.8, -5.2]] },
]);

export const MARKET_STATIONARY_NPCS = Object.freeze([
  { id: 'tank-front', x: 1.8, z: 9.2, yaw: Math.PI },
  { id: 'tank-side', x: 8.35, z: 6.3, yaw: -Math.PI / 2 },
]);

// 출입이 반복되는 손님. 기존 고정 인원 9명과 합쳐 최대 14명이 보인다.
export const MARKET_VISITOR_ROUTES = Object.freeze([
  { id: 'west-visitor', speed: 0.48, pause: 0.8, dwell: 17, gap: 2, points: [[-9, 11], [-7.8, 10.9]] },
  { id: 'front-visitor', speed: 0.72, pause: 1.1, dwell: 21, gap: 3, points: [[0, 10], [2, 11], [3, 10]] },
  { id: 'east-visitor', speed: 0.61, pause: 0.6, dwell: 26, gap: 1.5, points: [[8, 3], [9, 4], [9.7, 5.4]] },
  { id: 'rear-visitor', speed: 0.53, pause: 1.4, dwell: 19, gap: 2.5, points: [[-2, -5], [0, -6], [1, -6]] },
  { id: 'west-rear-visitor', speed: 0.68, pause: 0.7, dwell: 23, gap: 4, points: [[-10.5, 7], [-9.7, 6.4], [-9.2, 5.5]] },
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
