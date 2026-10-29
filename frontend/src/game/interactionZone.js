export function interactionProximity(item, position) {
  if (item.area) {
    const { x0, x1, z0, z1 } = item.area;
    return position.x >= x0 && position.x <= x1 && position.z >= z0 && position.z <= z1 ? 0 : Infinity;
  }
  const center = item.interactionAtHost && item.hostSpot ? item.hostSpot : item;
  const distance = Math.hypot(center.x - position.x, center.z - position.z);
  return distance < item.r ? distance : Infinity;
}
