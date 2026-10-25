// ============================================================
//  🐞 버그 신고 스크린샷 표시 (1025 TODO 10번)
//  캡처한 화면 위에 펜 · 동그라미 · 체크 · 화살표를 그려 한 장으로 합친다.
//  표시 하나 = { tool, color, width, points: [[x, y], ...] } — 좌표는 원본 이미지 픽셀
//  펜은 지나간 점 전부, 나머지는 [시작점, 끝점] 두 개만 쓴다
// ============================================================

export const MARK_TOOLS = [['pen', '✏️ 펜'], ['circle', '⭕ 동그라미'], ['check', '✔️ 체크'], ['arrow', '➡️ 화살표']];
export const MARK_COLORS = ['#FF3B30', '#FFCC00', '#34C759'];

/** 선 굵기: 이미지 긴 변의 0.6% (1280px → 약 8px), 최소 3px */
export const markWidth = (w, h) => Math.max(3, Math.round(Math.max(w, h) * 0.006));

/** 드래그 두 점 → 그 상자에 맞는 타원 (너무 작으면 지름 24px 원) */
export function circleOf([a, b]) {
  const rx = Math.max(12, Math.abs(b[0] - a[0]) / 2);
  const ry = Math.max(12, Math.abs(b[1] - a[1]) / 2);
  return { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, rx, ry };
}

/** 드래그 두 점 → 체크 표시 꺾은선 세 점 (상자 왼쪽 가운데 → 아래 1/3 → 오른쪽 위). 그냥 누르면 40px 체크 */
export function checkOf([a, b]) {
  let x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]);
  let y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  if (x1 - x0 < 16 && y1 - y0 < 16) { x0 = a[0] - 20; x1 = a[0] + 20; y0 = a[1] - 20; y1 = a[1] + 20; }
  const w = x1 - x0, h = y1 - y0;
  return [[x0, y0 + h * 0.55], [x0 + w * 0.38, y1], [x1, y0]];
}

/** 화살표 머리 두 날개 끝 (끝점에서 뒤로 size, ±28°) */
export function arrowHead([a, b], size) {
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return [-1, 1].map((s) => [b[0] - size * Math.cos(ang + s * 0.49), b[1] - size * Math.sin(ang + s * 0.49)]);
}

/** 표시 하나를 2D 컨텍스트에 그린다 */
export function drawMark(ctx, m) {
  const p = m.points;
  if (!p.length) return;
  ctx.save();
  ctx.strokeStyle = m.color;
  ctx.lineWidth = m.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (m.tool === 'pen') {
    ctx.moveTo(p[0][0], p[0][1]);
    if (p.length === 1) ctx.lineTo(p[0][0] + 0.1, p[0][1]);
    for (const q of p.slice(1)) ctx.lineTo(q[0], q[1]);
  } else {
    const ends = [p[0], p[p.length - 1]];
    if (m.tool === 'circle') {
      const c = circleOf(ends);
      ctx.ellipse(c.cx, c.cy, c.rx, c.ry, 0, 0, Math.PI * 2);
    } else if (m.tool === 'check') {
      const [s, mid, e] = checkOf(ends);
      ctx.moveTo(s[0], s[1]); ctx.lineTo(mid[0], mid[1]); ctx.lineTo(e[0], e[1]);
    } else if (m.tool === 'arrow') {
      const [a, b] = ends;
      ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]);
      for (const w of arrowHead(ends, m.width * 4)) { ctx.moveTo(b[0], b[1]); ctx.lineTo(w[0], w[1]); }
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** 원본 이미지 + 표시 전부 */
export function drawAll(ctx, img, marks) {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (img) ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const m of marks) drawMark(ctx, m);
}

/** 화면 좌표(포인터) → 캔버스 픽셀 좌표 (CSS 로 줄여 보여 줘도 원본 픽셀로) */
export function toCanvas(rect, size, clientX, clientY) {
  return [
    Math.round(((clientX - rect.left) / rect.width) * size.width),
    Math.round(((clientY - rect.top) / rect.height) * size.height),
  ];
}
