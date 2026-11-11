export function createFishingPointerInput({ canvas, context, press, release, cancel }) {
  let pointerId = null;
  const reset = () => {
    const id = pointerId; pointerId = null;
    try { if (id !== null && canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id); } catch { /* already released */ }
  };
  return {
    down(event) {
      const state = context();
      if (!state.active || state.blocked || event.button !== 0 || event.isPrimary === false || pointerId !== null) return false;
      pointerId = event.pointerId;
      try { canvas.setPointerCapture(pointerId); } catch { /* window capture still handles release */ }
      press(); return true;
    },
    up(event) {
      if (pointerId === null || event.pointerId !== pointerId || event.button !== 0) return false;
      reset();
      const state = context();
      if (state.active) { if (state.blocked) cancel(); else release(); }
      return true;
    },
    cancel(event) {
      if (pointerId === null || (event?.pointerId !== undefined && event.pointerId !== pointerId)) return false;
      reset(); if (context().active) cancel(); return true;
    },
    reset,
  };
}
