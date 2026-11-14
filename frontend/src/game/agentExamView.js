import { call } from '../api/v1.js';
import { buildEffects } from './licenseTestRun.js';

/** Each viewer selects one examiner overlay; cars remain ordinary shared world residents. */
export function createAgentExamView({ world, ui, playerPos, playerExamActive, read = () => call('GET', '/driving-exams/active') }) {
  const fx = buildEffects(world.scene);
  let items = [], selected = null, elapsed = 0, busy = false, disposed = false, age = 0, inRange = false;
  function publish() { ui.set({ agentExams: { items, selected } }); }
  async function refresh() {
    if (busy || disposed) return;
    busy = true;
    try {
      const r = await read(); if (disposed || !inRange) return;
      items = Array.isArray(r?.items) ? r.items : [];
      if (!items.some((item) => item.playerId === selected)) selected = null;
      age = 0; publish();
    } catch { if (!disposed) { items = []; selected = null; publish(); } }
    finally { busy = false; }
  }
  return {
    tick(dt, inWorld) {
      elapsed += dt; age += dt;
      const p = playerPos(), near = inWorld && Math.hypot(p.x - 44, p.z + 110) < 65;
      inRange = near;
      if (near && elapsed >= 1) { elapsed = 0; void refresh(); }
      if (!near && items.length) { items = []; selected = null; publish(); }
      const item = near && !playerExamActive() && age < 3 ? items.find((item) => item.playerId === selected) : null;
      fx.set(item?.exam?.status === 'running' ? item.exam : null);
      fx.update(dt);
    },
    select(id) { selected = items.some((item) => item.playerId === id) ? id : null; publish(); },
    dispose() { disposed = true; fx.dispose(); ui.set({ agentExams: null }); },
  };
}
