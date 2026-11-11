/** Canvas pixel coordinates, including DPR/HUD scaling. Only drawn markers are hit. */
export function pickMinimapHover(markers, point, width, height, circular = true) {
  if (!point || point.x < 0 || point.y < 0 || point.x > width || point.y > height) return [];
  if (circular && Math.hypot(point.x - width / 2, point.y - height / 2) > Math.min(width, height) / 2) return [];
  const hits = markers.filter((m) => m.name && m.x >= 0 && m.x <= width && m.y >= 0 && m.y <= height
    && Math.hypot(m.x - point.x, m.y - point.y) <= m.radius)
    .sort((a, b) => Math.hypot(a.x - point.x, a.y - point.y) - Math.hypot(b.x - point.x, b.y - point.y));
  const seen = new Set();
  return hits.filter((m) => {
    const key = `${m.kind}:${m.name}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).slice(0, 3);
}

export function attachMinimapHover(canvas) {
  const tip = canvas.ownerDocument.createElement('div');
  tip.className = 'minimap-hover'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  canvas.parentElement.appendChild(tip);
  let markers = [], circular = true, pointer = null, oldTitle = null;
  function hide() {
    tip.hidden = true;
    if (oldTitle !== null) { if (!canvas.title) canvas.title = oldTitle; oldTitle = null; }
  }
  function refresh() {
    if (!pointer) { hide(); return; }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) { hide(); return; }
    const point = { x: (pointer.x - rect.left) * canvas.width / rect.width, y: (pointer.y - rect.top) * canvas.height / rect.height };
    const hits = pickMinimapHover(markers, point, canvas.width, canvas.height, circular);
    if (!hits.length) { hide(); return; }
    const text = hits.map((m) => `${m.name} · ${m.kind}`).join('\n');
    if (tip.textContent !== text) tip.textContent = text;
    tip.hidden = false;
    if (oldTitle === null) oldTitle = canvas.title;
    canvas.title = '';
  }
  function clear() { pointer = null; hide(); }
  function move(e) {
    if (e.pointerType === 'touch' || e.buttons) { clear(); return; }
    pointer = { x: e.clientX, y: e.clientY }; refresh();
  }
  canvas.addEventListener('pointermove', move);
  for (const type of ['pointerleave', 'pointerdown', 'pointercancel']) canvas.addEventListener(type, clear);
  canvas.ownerDocument.defaultView?.addEventListener('blur', clear);
  return {
    setMarkers(next, isCircular = true) { markers = next; circular = isCircular; refresh(); },
    clear,
    dispose() {
      clear(); canvas.removeEventListener('pointermove', move);
      for (const type of ['pointerleave', 'pointerdown', 'pointercancel']) canvas.removeEventListener(type, clear);
      canvas.ownerDocument.defaultView?.removeEventListener('blur', clear); tip.remove();
    },
  };
}
