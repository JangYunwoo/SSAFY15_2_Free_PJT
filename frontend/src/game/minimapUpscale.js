// 미니맵 원본(1px = 1타일)을 선명하게 키운 그림
//  그냥 늘이면 흐릿하거나(부드럽게) 계단이 커서(픽셀 그대로) 큰 지도에서 화질이 깨져 보임
//  → Scale2x(EPX)를 여러 번: 색은 원본 그대로 두고 대각선 경계만 매끈하게 2배씩 키움
function scale2x(src, w, h) {
  const out = new Uint32Array(w * h * 4), W = w * 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = src[y * w + x];
      const a = y > 0 ? src[(y - 1) * w + x] : p, d = y < h - 1 ? src[(y + 1) * w + x] : p;
      const c = x > 0 ? src[y * w + x - 1] : p, b = x < w - 1 ? src[y * w + x + 1] : p;
      const o = y * 2 * W + x * 2;
      out[o] = c === a && c !== d && a !== b ? a : p;
      out[o + 1] = a === b && a !== c && b !== d ? b : p;
      out[o + W] = d === c && d !== b && c !== a ? c : p;
      out[o + W + 1] = b === d && b !== a && d !== c ? d : p;
    }
  }
  return out;
}

// canvas 를 2^passes 배로 키운 새 canvas
export function upscaleMinimap(canvas, passes = 3) {
  let w = canvas.width, h = canvas.height;
  let px = new Uint32Array(canvas.getContext('2d').getImageData(0, 0, w, h).data.buffer);
  for (let i = 0; i < passes; i++) { px = scale2x(px, w, h); w *= 2; h *= 2; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
  return c;
}
