import COOP from '../../../../shared/survival-arena.json' with { type: 'json' };
import { COVER, ARENA_HALF } from './survivalModel.js';
export function survivalArenaLayout(multiplayer = false) {
  return multiplayer ? { half: COOP.half, scale: COOP.half / ARENA_HALF, covers: COOP.covers.map(([x,z]) => ({x,z,r:1.05})) } : {half:ARENA_HALF,scale:1,covers:COVER};
}
