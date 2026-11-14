export function createFilmingPerformanceSampler(intervalMs = 250) {
  let startedAt = null;
  let frames = 0;
  return {
    sample(now, render) {
      if (startedAt === null) startedAt = now;
      else frames++;
      const elapsed = now - startedAt;
      if (elapsed < intervalMs) return null;
      const result = {
        fps: Math.round(frames * 1000 / elapsed),
        triangles: render.triangles,
        draws: render.calls,
      };
      startedAt = now;
      frames = 0;
      return result;
    },
    reset() { startedAt = null; frames = 0; },
  };
}

export function filmingPerformanceRows(performance) {
  return [
    ['FPS', performance?.fps ?? '—'],
    ['Triangles', performance ? performance.triangles.toLocaleString() : '—'],
    ['Draw calls', performance ? performance.draws.toLocaleString() : '—'],
  ];
}

export function filmingDistanceLimitLabel(enabled) {
  return `거리 제한: ${enabled === false ? '꺼짐' : '80 적용'}`;
}

export function filmingRecordingOverlay(filming, mode) {
  if (mode !== 'world' || filming?.panel !== 'performance') return null;
  return { performance: filming.performance, distanceLimitEnabled: filming.distanceLimitEnabled };
}
