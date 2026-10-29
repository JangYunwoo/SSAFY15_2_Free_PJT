// 화면 좌표의 글자 영역을 비교한다. 중요한 이름부터 배치하고 겹치는 이름은 확대 후에 보여 준다.
export function layoutMinimapLabels(labels, width, height, reserved = []) {
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const occupied = [...reserved], visible = [];
  for (const label of [...labels].sort((a, b) => (b.priority || 0) - (a.priority || 0))) {
    const box = label.bounds;
    if (box.left < 0 || box.top < 0 || box.right > width || box.bottom > height) continue;
    if (occupied.some((other) => overlaps(box, other))) continue;
    occupied.push(box); visible.push(label);
  }
  return visible;
}

// 차도 선 위에 놓인 이름(구 이름 · 주민 이름)은 위 · 아래 · 옆 중 차도에 안 걸리는 가장 가까운 자리로 옮긴다 (2026-10-30 2차 지도: 곧게 편 율곡로 위 '동대문구' · '안내원 별이')
//  onRoad(x, y): 화면 점이 차도 선 위인지 · 다 걸리면 그대로 둠
export function nudgeOffRoads(label, onRoad) {
  const hits = (b) => {
    const cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
    return [[b.left, b.top], [cx, b.top], [b.right, b.top], [b.left, cy], [cx, cy], [b.right, cy], [b.left, b.bottom], [cx, b.bottom], [b.right, b.bottom]].some(([x, y]) => onRoad(x, y));
  };
  const box = label.bounds;
  if (!hits(box)) return label;
  const h = box.bottom - box.top, w = box.right - box.left;
  for (const [dx, dy] of [[0, -h * 0.7], [0, h * 0.7], [0, -h * 1.3], [0, h * 1.3], [w * 0.6, 0], [-w * 0.6, 0]]) {
    const moved = { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
    if (!hits(moved)) return { ...label, x: label.x + dx, y: label.y + dy, bounds: moved };
  }
  return label;
}
