// ============================================================
//  그림판 페인트 통 (영역 채우기)
//  - 누른 칸과 비슷한 색으로 이어진 곳을 한 번에 칠한다 (4방향 · 스캔라인)
//  - 선 가장자리는 안티앨리어싱으로 살짝 섞인 색이라, 채운 뒤 1px 더 번지게 해 흰 테두리 틈을 없앤다
//  - 닫히지 않은 모양이면 바깥까지 번진다 (일반 그림판과 같음 · 뒤로 가기로 되돌림)
//  - data 는 ImageData.data (RGBA) 를 그대로 고친다. 칠했으면 true
// ============================================================

const TOLERANCE = 48;   // 채널마다 이만큼까지 같은 색으로 본다 (안티앨리어싱 · 흰색 근처)

export function hexToRgb(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function floodFill(data, width, height, x, y, hex) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (!(x0 >= 0 && y0 >= 0 && x0 < width && y0 < height)) return false;
  const [fr, fg, fb] = hexToRgb(hex);
  const i0 = (y0 * width + x0) * 4;
  const tr = data[i0], tg = data[i0 + 1], tb = data[i0 + 2];
  if (tr === fr && tg === fg && tb === fb) return false;   // 이미 그 색
  const same = (k) => {
    const i = k * 4;
    return Math.abs(data[i] - tr) <= TOLERANCE && Math.abs(data[i + 1] - tg) <= TOLERANCE && Math.abs(data[i + 2] - tb) <= TOLERANCE;
  };
  const filled = new Uint8Array(width * height);
  const stack = [y0 * width + x0];
  while (stack.length) {
    const k = stack.pop();
    if (filled[k] || !same(k)) continue;
    // 이 줄에서 왼쪽 · 오른쪽 끝까지 한 번에
    const row = k - (k % width);
    let l = k, r = k;
    while (l > row && !filled[l - 1] && same(l - 1)) l--;
    while (r < row + width - 1 && !filled[r + 1] && same(r + 1)) r++;
    for (let c = l; c <= r; c++) {
      filled[c] = 1;
      if (c >= width && !filled[c - width]) stack.push(c - width);
      if (c < width * (height - 1) && !filled[c + width]) stack.push(c + width);
    }
  }
  // 1px 번지기: 채운 칸 옆의 안 채운 칸(선 가장자리)도 칠한다
  const paint = (k) => { const i = k * 4; data[i] = fr; data[i + 1] = fg; data[i + 2] = fb; data[i + 3] = 255; };
  for (let k = 0; k < filled.length; k++) {
    if (filled[k]) { paint(k); continue; }
    const col = k % width;
    if ((col > 0 && filled[k - 1]) || (col < width - 1 && filled[k + 1])
      || (k >= width && filled[k - width]) || (k < width * (height - 1) && filled[k + width])) paint(k);
  }
  return true;
}
