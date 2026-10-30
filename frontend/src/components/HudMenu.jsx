import { useEffect, useRef } from 'react';
import { useUi } from '../game/ui.js';
import { closeHudMenu, focusGame } from '../game/inputFocus.js';

export default function HudMenu({ children, menuRef, onToggle }) {
  const localRef = useRef(null);
  const ref = menuRef || localRef;
  const mode = useUi((s) => s.mode);
  const panelOpen = useUi((s) => !!(s.dialog || s.phone || s.bag || s.questLog || s.npcBook || s.shop || s.garage || s.storyDoodle || s.homeInvite || s.guestbook || s.mapBig || s.propertyPanel || s.npcLook || s.exitConfirm));
  useEffect(() => {
    if (panelOpen || !['world', 'interior'].includes(mode)) closeHudMenu(ref.current, document.getElementById('view'));
  }, [panelOpen, mode]);
  useEffect(() => {
    const outside = (event) => {
      const menu = ref.current;
      if (menu && !menu.contains(event.target)) closeHudMenu(menu, document.getElementById('view'), false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return <details className="hud-menu" ref={ref} onToggle={(event) => {
    onToggle?.(event);
    const menu = event.currentTarget;
    if (!menu.open && menu.contains(document.activeElement)) focusGame(document.getElementById('view'));
  }} onKeyDown={(event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation();
    closeHudMenu(event.currentTarget, document.getElementById('view'));
  }}>{children}</details>;
}
