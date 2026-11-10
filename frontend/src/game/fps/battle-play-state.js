export function battleAllies(room, viewer, other) {
  return room?.gameMode === 'team' && (viewer?.team === 1 || viewer?.team === 2) &&
    viewer.team === other.team && viewer.id !== other.id;
}

export function battleSpectators(room, viewer) {
  if (!viewer || viewer.hp > 0 || room?.phase !== 'playing') return [];
  const living = room.players.filter(p => p.id !== viewer.id && p.hp > 0 && !p.left);
  const allies = living.filter(p => battleAllies(room, viewer, p));
  return allies.length ? allies : living;
}

export function cycleBattleChoice(ids, selected, direction = 0) {
  if (!ids.length) return undefined;
  const index = Math.max(0, ids.indexOf(selected));
  return ids[(index + Math.sign(direction) + ids.length) % ids.length];
}

export function closestBattleLoot(items, pose) {
  if (!pose) return null;
  let closest = null, distance = 2.6;
  for (const item of items || []) {
    const meters = Math.hypot(pose.x - item.x, pose.y - (item.y || 0), pose.z - item.z);
    if (meters <= distance) { closest = item; distance = meters; }
  }
  return closest;
}
import { getWeapon } from './weapons.js';

export function battlePickupTarget(slots, selected, weaponId) {
  const melee=getWeapon(weaponId).attackType==='melee';
  const slot=melee?2:selected<2&&!slots[selected]?selected:1;
  return {slot,message:melee&&slots[2]===weaponId?'동일한 무기입니다.':null};
}

export function battleWeaponSlots(ids = []) {
  if(ids.length===3&&ids.some(id=>id==null))return [...ids];
  const guns = ids.filter(id => getWeapon(id)?.attackType !== 'melee');
  return [guns[0], guns[1], ids.find(id => getWeapon(id)?.attackType === 'melee')];
}
