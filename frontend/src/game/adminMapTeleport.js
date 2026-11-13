import { nearestWalkable } from './navigation.js';
import { NX, NZ, HX, HZ } from './mapConst.js';

export const canAdminMapTeleport = ({ role, mode, blocked = false }) => role === 'ADMIN' && mode === 'world' && !blocked;

export function adminMapDestination(at, canWalk, canSail = () => false) {
  const inside = (x, z) => Number.isFinite(x) && Number.isFinite(z) && x >= -HX && x < NX - HX && z >= -HZ && z < NZ - HZ;
  if (!at || !inside(at.x, at.z)) return null;
  if (!canWalk(at.x, at.z) && canSail(at.x, at.z)) return {x:at.x,z:at.z,snapped:false,sea:true};
  return nearestWalkable((x, z) => inside(x, z) && canWalk(x, z), at.x, at.z);
}
