// 모바일 조이스틱: 손가락이 가운데서 벗어난 만큼 → { x: 오른쪽, y: 앞(화면 위) } (길이 0~1, 바깥은 1로 자름)
//  가운데 dead 안쪽은 0 (살짝 닿기만 해도 움직이지 않게)
export function stickFrom(dx, dy, radius, dead = 0.12) {
  const len = Math.hypot(dx, dy) / radius;
  if (len <= dead) return { x: 0, y: 0 };
  const k = Math.min(1, (len - dead) / (1 - dead)) / len; // 데드존 뒤로 0부터 다시 늘어나게
  return { x: (dx / radius) * k, y: (-dy / radius) * k };
}

// 조이스틱을 차 키로: 앞뒤 = 가속/브레이크, 좌우 = 핸들 (키보드를 같이 눌러도 됨)
export function stickKeys(keys, stick, dead = 0.35) {
  if (!stick) return keys;
  const out = new Set(keys);
  if (stick.y > dead) out.add('KeyW'); else if (stick.y < -dead) out.add('KeyS');
  if (stick.x > dead) out.add('KeyD'); else if (stick.x < -dead) out.add('KeyA');
  return out;
}
