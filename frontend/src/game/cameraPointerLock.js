// Keyboard-initiated mouse look. The browser also releases pointer lock on Escape.
export function createCameraPointerLock({ canvas, doc = document, canLock, onMove, onError = () => {} }) {
  const locked = () => doc.pointerLockElement === canvas;
  const release = () => { if (locked()) doc.exitPointerLock?.(); };
  const move = (event) => {
    if (locked() && canLock()) onMove(event.movementX || 0, event.movementY || 0);
    else if (locked()) release();
  };
  doc.addEventListener('mousemove', move);
  return {
    get locked() { return locked(); },
    async toggle() {
      if (locked()) { release(); return; }
      if (!canLock()) return;
      try {
        if (!canvas.requestPointerLock) throw new Error('Pointer Lock unavailable');
        await canvas.requestPointerLock();
        if (locked() && !canLock()) release();
      } catch (error) { onError(error); }
    },
    release,
    dispose() { release(); doc.removeEventListener('mousemove', move); },
  };
}
