import { YARD_ARENA } from './yard-map.js';
import { FPS_ARENA } from './arena.js';
import { GARDEN_ARENA, GARDEN_SMALL_ARENA } from './garden-map.js';
import { AURORA_ARENA, AURORA_SMALL_ARENA } from './aurora-map.js';

export const FPS_MAPS = Object.freeze({
  alley: { ...FPS_ARENA, id:'alley', label:'느티나무 골목', duelSpawns:[FPS_ARENA.spawn,{x:0,y:0,z:-13,yaw:Math.PI}] },
  classic:YARD_ARENA,
  garden:GARDEN_ARENA,
  'garden-small':GARDEN_SMALL_ARENA,
  aurora:AURORA_ARENA,
  'aurora-small':AURORA_SMALL_ARENA,
});
export function getFpsMap(id = 'alley') { return Object.hasOwn(FPS_MAPS,id) ? FPS_MAPS[id] : null; }
export const mapChoices = (selected='alley') => `<label class="fps-map-choice">경기장<select name="mapId" data-map-choice>${Object.values(FPS_MAPS).map(map=>`<option value="${map.id}"${map.id===selected?' selected':''}>${map.label}${map.id==='garden'||map.id==='aurora'?' · 311 m':''}</option>`).join('')}</select></label>`;
