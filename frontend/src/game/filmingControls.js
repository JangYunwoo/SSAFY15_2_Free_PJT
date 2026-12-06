export function filmingCommand({ enabled, mode, editing, playing, hidden }, code) {
  if (!enabled || mode !== 'world' || editing) return null;
  if (code === 'F2') return 'toggle-panel';
  if (code === 'KeyU') return 'toggle-ui';
  if (code === 'F4') return 'toggle-recording';
  if (code === 'F9') return !playing && hidden ? 'start' : 'block';
  if (playing) return code === 'Escape' ? 'stop' : 'block';
  return null;
}

export function nextFilmingPanel(panel) {
  if (panel === 'filming') return 'performance';
  if (panel === 'performance') return 'none';
  return 'filming';
}
