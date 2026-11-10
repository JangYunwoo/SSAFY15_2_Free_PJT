export function interactionProximity(item, position) {
  if (item.area) {
    const { x0, x1, z0, z1 } = item.area;
    return position.x >= x0 && position.x <= x1 && position.z >= z0 && position.z <= z1 ? 0 : Infinity;
  }
  const entranceDistance = Math.hypot(item.x - position.x, item.z - position.z);
  const hostDistance = item.hostSpot ? Math.hypot(item.hostSpot.x - position.x, item.hostSpot.z - position.z) : Infinity;
  const distance = item.interactionAlsoAtHost
    ? Math.min(entranceDistance, hostDistance)
    : item.interactionAtHost && item.hostSpot ? hostDistance : entranceDistance;
  return distance < item.r ? distance : Infinity;
}
