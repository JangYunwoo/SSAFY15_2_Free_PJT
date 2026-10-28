const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const GAME_KEYS = new Set([...MOVE_KEYS, 'ShiftLeft', 'ShiftRight', 'Space', 'KeyE', 'KeyF', 'KeyG', 'KeyI', 'KeyJ', 'KeyM', 'KeyP', 'KeyQ', 'KeyR', 'KeyT', 'KeyV']);

export function isTextEntry(target) {
  return /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName) || !!target?.isContentEditable
    || !!target?.closest?.('[contenteditable="true"], [role="textbox"]');
}

export function focusGame(canvas) {
  for (const menu of canvas?.ownerDocument?.querySelectorAll('details.hud-menu[open]') || []) menu.open = false;
  canvas?.focus({ preventScroll: true });
}

export function leaveDialogOnMove(event, dialog) {
  if (!dialog || event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || isTextEntry(event.target)) return false;
  // Reserve arrow keys for dialogue choices; WASD can leave without choosing.
  return MOVE_KEYS.has(event.code) && !(dialog.choice && event.code.startsWith('Arrow'));
}

// Persistent HUD buttons must not keep consuming gameplay keys after a mouse click.
// Enter/Tab and Space in an open menu retain native keyboard button navigation.
export function reclaimHudInput(event, canvas, controls) {
  if (!controls.manual || event.defaultPrevented || !GAME_KEYS.has(event.code) || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || isTextEntry(event.target)) return false;
  if (!/^(BUTTON|SUMMARY)$/.test(event.target?.tagName) || !event.target.closest?.('#hud')) return false;
  const menu = event.target.closest('details.hud-menu');
  if (menu?.open && event.code === 'Space') return false;
  event.preventDefault();
  focusGame(canvas);
  return true;
}

export function closeHudMenu(menu, canvas, restore = true) {
  if (!menu?.open) return;
  const focused = menu.contains(menu.ownerDocument.activeElement);
  menu.open = false;
  if (restore && focused) focusGame(canvas);
}
