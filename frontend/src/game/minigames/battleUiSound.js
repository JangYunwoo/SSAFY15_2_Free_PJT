export function listenBattleUiSound(root) {
  const onClick = event => {
    const button = event.target.closest?.('button');
    if (!button || button.disabled) return;
    const sound = ['open-browser', 'open-create'].includes(button.dataset.request) ? 'streak' : 'bead';
    try { new Audio(`/battle-assets/audio/ui-${sound}.wav`).play().catch(() => {}); } catch {}
  };
  root.addEventListener('click', onClick, { capture: true });
  return () => root.removeEventListener('click', onClick, { capture: true });
}
