import { ART_W, ART_H, scopeDimensions, validateScope, buildPixelRelief } from './drawnBlaster.js';

// 지정한 스코프가 있는 가로 띠를 찾는다. 얇은 받침대 아래의 총 몸체는 제외한다.
export function scopeProfile(art) {
  const source = art.scope?.integrated ? art.pixels : (art.scope?.bodyPixels || defaultScopeBody());
  const anchor = art.scope?.integrated ? art.scope.anchor : { x: 0.5, y: 0.48 };
  const ax = Math.max(0, Math.min(ART_W - 1, Math.floor((anchor?.x ?? 0.5) * ART_W)));
  let ay = Math.max(0, Math.min(ART_H - 1, Math.floor((anchor?.y ?? 0.2) * ART_H)));
  const painted = (x, y) => x >= 0 && y >= 0 && x < ART_W && y < ART_H && source[(y * ART_W + x) * 4 + 3] > 64;
  let left = ax, right = ax;
  while (painted(left - 1, ay)) left--;
  while (painted(right + 1, ay)) right++;
  // 받침대를 찍었으면 연결된 위쪽 몸통을 찾아 총 색이 섞이지 않게 한다.
  if (right - left + 1 < 5) {
    const searchTop = Math.max(0, ay - 8);
    for (let y = ay - 1; y >= searchTop && painted(ax, y); y--) {
      let l = ax, r = ax;
      while (painted(l - 1, y)) l--; while (painted(r + 1, y)) r++;
      if (r - l > right - left) { left = l; right = r; ay = y; }
    }
  }
  const width = right - left + 1;
  const substantial = (y) => { let n = 0; for (let x = left; x <= right; x++) if (painted(x, y)) n++; return n >= Math.max(1, width * 0.45); };
  let top = ay, bottom = ay;
  while (top > 0 && substantial(top - 1)) top--;
  while (bottom < ART_H - 1 && substantial(bottom + 1)) bottom++;
  return { source, left, right, top, bottom };
}

export function scopeZoomPixels(art, size = 256) {
  const profile = scopeProfile(art), { source, left, right, top, bottom } = profile;
  const cx = (left + right + 1) / 2, cy = (top + bottom + 1) / 2;
  const hw = (right - left + 1) / 2, hh = (bottom - top + 1) / 2;
  const rays = Array.from({ length: 720 }, (_, n) => {
    const a = n / 720 * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let radius = 0.5, color = [65, 79, 103];
    for (let r = 0; r <= 1.42; r += 0.008) {
      const x = Math.floor(cx + dx * r * hw), y = Math.floor(cy + dy * r * hh);
      if (x < left || x > right || y < top || y > bottom) continue;
      const i = (y * ART_W + x) * 4;
      if (source[i + 3] > 64) { radius = r; color = source.slice(i, i + 3); }
    }
    return { radius, color };
  });
  const result = new Uint8ClampedArray(size * size * 4), scope = art.scope;
  const [rw, rh] = scopeDimensions(scope);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (x + 0.5 - size / 2) / (size * 0.34), ny = (y + 0.5 - size / 2) / (size * 0.34);
    const angle = (Math.atan2(ny, nx) + Math.PI * 2) % (Math.PI * 2), ray = rays[Math.floor(angle / (Math.PI * 2) * 720)];
    const r = Math.hypot(nx, ny), i = (y * size + x) * 4;
    if (r > ray.radius) result.set([5, 12, 23, 245], i);
    else if (r >= ray.radius * 0.82) result.set([...ray.color, 255], i);
    else {
      // 바깥 테두리는 외형의 색을 사용하고 기존 조준선은 중앙만 겹친다.
      const ux = nx * 0.5 + 0.5, uy = ny * 0.5 + 0.5;
      if (Math.hypot(nx, ny) < 0.74 && ux >= 0 && ux < 1 && uy >= 0 && uy < 1) {
        const j = (Math.floor(uy * rh) * rw + Math.floor(ux * rw)) * 4;
        result.set(scope.pixels.slice(j, j + 4), i);
      }
    }
  }
  return result;
}

export function scopeZoomCanvas(art) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d'), image = ctx.createImageData(256, 256);
  image.data.set(scopeZoomPixels(art)); ctx.putImageData(image, 0, 0); return canvas;
}

export function defaultScopeBody() {
  const pixels = Array(ART_W * ART_H * 4).fill(0);
  const rect = (x, y, w, h, color) => { for (let dy = y; dy < y + h; dy++) for (let dx = x; dx < x + w; dx++) pixels.splice((dy * ART_W + dx) * 4, 4, ...color, 255); };
  rect(9, 14, 44, 12, [62, 78, 109]); rect(6, 11, 10, 18, [104, 91, 170]);
  rect(49, 9, 10, 22, [104, 91, 170]); rect(56, 12, 3, 16, [108, 221, 239]);
  rect(28, 6, 8, 8, [104, 91, 170]); rect(23, 26, 5, 9, [62, 78, 109]); rect(40, 26, 5, 9, [62, 78, 109]);
  rect(18, 16, 28, 3, [147, 167, 206]); return pixels;
}

export function buildScopeBody(scope) {
  const error = validateScope(scope); if (error) throw new Error(error);
  const pixels = scope?.bodyPixels || defaultScopeBody();
  let minX = ART_W, minY = ART_H, maxX = -1, maxY = -1;
  for (let y = 0; y < ART_H; y++) for (let x = 0; x < ART_W; x++) if (pixels[(y * ART_W + x) * 4 + 3] > 64) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const width = Math.max(1, maxX - minX + 1);
  // 그림의 바닥을 장착 위치에 맞추고 실제 칠한 영역을 기준으로 크기를 맞춘다.
  const scale = Math.min(0.7 / width, 0.42 / Math.max(1, maxY - minY + 1));
  return buildPixelRelief(pixels, { x: (minX + maxX + 1) / 2 / ART_W, y: (maxY + 1) / ART_H }, scale * ART_W, 0.22);
}

export function attachDrawnScope(weapon, scope) {
  if (!scope?.enabled || scope.integrated || validateScope(scope)) return null;
  const body = buildScopeBody(scope);
  weapon.mesh.geometry.computeBoundingBox(); const bounds = weapon.mesh.geometry.boundingBox;
  body.mesh.position.set(0, bounds.max.y + 0.015, (bounds.min.z + bounds.max.z) / 2);
  weapon.mesh.add(body.mesh);
  return { group: body.mesh, dispose: body.dispose };
}

// 이전의 별도 스코프를 총 그림으로 합쳐 한 캔버스에서 계속 편집한다.
export function combineScopeDrawing(art) {
  if (!art.scope || art.scope.integrated) return art;
  const body = art.scope.bodyPixels || (art.scope.enabled ? defaultScopeBody() : null);
  const scope = { ...art.scope, integrated: true, anchor: null }; delete scope.bodyPixels;
  if (!body) return { ...art, scope };
  const ink = (pixels) => { const cells = []; for (let y = 0; y < ART_H; y++) for (let x = 0; x < ART_W; x++) { const i = (y * ART_W + x) * 4; if (pixels[i + 3] > 64) cells.push({ x, y, color: pixels.slice(i, i + 4) }); } return cells; };
  const gunCells = ink(art.pixels), bodyCells = ink(body);
  if (!gunCells.length || !bodyCells.length) return { ...art, scope: { ...scope, enabled: false } };
  const bounds = (cells) => ({ minX: Math.min(...cells.map((p) => p.x)), maxX: Math.max(...cells.map((p) => p.x)), minY: Math.min(...cells.map((p) => p.y)), maxY: Math.max(...cells.map((p) => p.y)) });
  const gb = bounds(gunCells), sb = bounds(bodyCells), unit = 1.35 / ART_W;
  const ratio = Math.min(0.7 / (sb.maxX - sb.minX + 1), 0.42 / (sb.maxY - sb.minY + 1)) / unit;
  const centerX = (gb.minX + gb.maxX + 1) / 2, bodyCenter = (sb.minX + sb.maxX + 1) / 2;
  const mappedBody = bodyCells.map((p) => ({ ...p, x: centerX + (p.x + 0.5 - bodyCenter) * ratio, y: gb.minY - 0.015 / unit - (sb.maxY + 0.5 - p.y) * ratio }));
  const all = [...gunCells.map((p) => ({ ...p, x: p.x + 0.5, y: p.y + 0.5 })), ...mappedBody];
  const minX = Math.min(0, ...all.map((p) => p.x - 0.5)), minY = Math.min(0, ...all.map((p) => p.y - 0.5));
  const maxX = Math.max(ART_W, ...all.map((p) => p.x + 0.5)), maxY = Math.max(ART_H, ...all.map((p) => p.y + 0.5));
  const scale = Math.min((ART_W - 2) / (maxX - minX), (ART_H - 2) / (maxY - minY));
  const ox = (ART_W - (maxX - minX) * scale) / 2, oy = (ART_H - (maxY - minY) * scale) / 2;
  const map = (x, y) => ({ x: (ox + (x - minX) * scale) / ART_W, y: (oy + (y - minY) * scale) / ART_H });
  const pixels = Array(ART_W * ART_H * 4).fill(0);
  for (const p of all) { const at = map(p.x, p.y); pixels.splice((Math.floor(at.y * ART_H) * ART_W + Math.floor(at.x * ART_W)) * 4, 4, ...p.color); }
  const centerY = (Math.min(...mappedBody.map((p) => p.y)) + Math.max(...mappedBody.map((p) => p.y))) / 2;
  const distance = (p) => (p.x - centerX) ** 2 + (p.y - centerY) ** 2;
  const chosen = mappedBody.reduce((a, b) => distance(a) < distance(b) ? a : b);
  const anchor = map(chosen.x, chosen.y);
  return { ...art, pixels, grip: map(art.grip.x * ART_W, art.grip.y * ART_H), muzzle: map(art.muzzle.x * ART_W, art.muzzle.y * ART_H), scope: { ...scope, anchor } };
}
