export function filmingCommand({ enabled, mode, editing, playing, hidden }, code) {
  if (!enabled || mode !== 'world' || editing) return null;
  if (code === 'KeyU') return 'toggle-ui';
  if (code === 'F9') return !playing && hidden ? 'start' : 'block';
  if (playing) return code === 'Escape' ? 'stop' : 'block';
  return null;
}
