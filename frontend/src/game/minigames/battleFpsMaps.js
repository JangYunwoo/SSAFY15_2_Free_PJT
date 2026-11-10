export const BATTLE_FPS_MAPS = Object.freeze({
  garden: '동글스울 골목 정원',
  aurora: '동글 오로라 연구정원',
  classic: '동글스울 옛 경기장',
});
export const BATTLE_MAP_CHOICES = BATTLE_FPS_MAPS;

export function practiceMapPicker(game) {
  const label=document.createElement('label'), select=document.createElement('select');
  label.textContent='연습할 경기장 ';select.name='practiceMap';
  for(const [id,name] of Object.entries(BATTLE_FPS_MAPS)){const opt=document.createElement('option');opt.value=id;opt.textContent=name;select.append(opt);}
  select.value=game.fpsMap||'garden';select.onchange=()=>{game.fpsMap=select.value;};
  label.append(select);return label;
}

export function battleFpsOptions(mapId) {
  return Object.hasOwn(BATTLE_FPS_MAPS, mapId) ? { combatEngine: 'fps', mapId } : {};
}
