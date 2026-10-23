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
