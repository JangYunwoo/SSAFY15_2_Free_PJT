import { BATTLE_WEAPON_IDS, WEAPON_IDS, getWeapon } from './weapons.js';

export function practiceLoadout(value, initial = 'rifle') {
  if (!Array.isArray(value)) {
    const id = BATTLE_WEAPON_IDS.includes(initial) ? initial : 'rifle';
    value = getWeapon(id).attackType === 'melee' ? [null,null,id] : [id,null,null];
  }
  return Array.from({length:3}, (_, slot) => {
    const id=value[slot];
    return BATTLE_WEAPON_IDS.includes(id) && (getWeapon(id).attackType === 'melee') === (slot === 2) ? id : null;
  });
}

export function assignPracticeWeapon(slots, slot, id) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 2) return slots;
  if (id !== null && (!BATTLE_WEAPON_IDS.includes(id) || (getWeapon(id).attackType === 'melee') !== (slot === 2))) return slots;
  const next=practiceLoadout(slots);next[slot]=id;return next;
}

export function togglePracticeWeapon(slots, slot, id) {
  return assignPracticeWeapon(slots,slot,slots[slot]?null:id);
}

export function cyclePracticeSlot(current, direction) {
  if (!Number.isInteger(current) || current < 0 || current > 3 || !Number.isFinite(direction) || !direction) return current;
  return (current + Math.sign(direction) + 4) % 4;
}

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
