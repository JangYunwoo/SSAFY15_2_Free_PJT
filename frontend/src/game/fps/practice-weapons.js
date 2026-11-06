import { BATTLE_WEAPON_IDS, WEAPON_IDS, getWeapon } from './weapons.js';

export function selectPracticeSlot(guns, melee, selected, id) {
  if (getWeapon(id).attackType === 'melee') return {guns, melee:id};
  if (guns.includes(id)) return {guns, melee};
  const next=[...guns];
  if (next.length < 2) next.push(id);
  else {const index=next.indexOf(selected);next[index<0?0:index]=id;}
  return {guns:next, melee};
}

export function practiceWeapons(params) {
  const battle = params.get('entry') === 'battle';
  const allowed = battle ? BATTLE_WEAPON_IDS : WEAPON_IDS;
  const requested = params.get('weapon');
  return { battle, allowed, initial: allowed.includes(requested) ? requested : 'rifle' };
}
export function cyclePracticeWeapon(allowed, current, direction) {
  const index=allowed.indexOf(current);
  if(index<0 || !Number.isFinite(direction) || !direction)return undefined;
  return allowed[(index+Math.sign(direction)+allowed.length)%allowed.length];
}
export function equipPracticeWeapon(simulation, id) {
  const state=simulation.checkpoint();
  state.arsenal.activeId=id;
  simulation.restore(state);
}
