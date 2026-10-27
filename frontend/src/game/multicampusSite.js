export const MULTICAMPUS_SITE = Object.freeze({
  id: 'multicampus',
  name: '멀티캠퍼스',
  x: 55,
  z: 102,
  width: 5.6,
  depth: 5.6,
  entranceX: 58.1,
  entranceZ: 102,
});

export function overlapsMulticampusLot(lot, padding = 0.45) {
  const site = MULTICAMPUS_SITE;
  return Math.abs(lot.x - site.x) < (lot.w + site.width) / 2 + padding
    && Math.abs(lot.z - site.z) < (lot.d + site.depth) / 2 + padding;
}
