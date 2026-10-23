import RULES from '../../../../shared/battle-rules.json' with { type: 'json' };
export { RULES as BATTLE_RULES };
export const battleCategory = (id) => RULES.categories[id] || null;
export function battleWalkable(x, z) {
  return Math.abs(x) <= 109.5 && Math.abs(z) <= 109.5 && !RULES.map.covers.some((c) => Math.abs(x - c.x) < c.width / 2 + .4 && Math.abs(z - c.z) < c.depth / 2 + .4);
}
export function moveBattle(position, input, dt = .05) {
  const { x = 0, z = 0, yaw = 0 } = input, len = Math.max(1, Math.hypot(x, z)), step = 5.2 * Math.min(.05, Math.max(0, dt));
  const nx = position.x + (x * Math.cos(yaw) - z * Math.sin(yaw)) / len * step;
  const nz = position.z + (x * Math.sin(yaw) + z * Math.cos(yaw)) / len * step;
  const out = { ...position };
  if (battleWalkable(nx, out.z)) out.x = nx;
  if (battleWalkable(out.x, nz)) out.z = nz;
  return out;
}
export function reconcileBattle(authoritative, pending) {
  return pending.filter((p) => p.seq > authoritative.ack).reduce((pos, cmd) => moveBattle(pos, cmd.input, cmd.dt), { x: authoritative.x, z: authoritative.z });
}
export function nearestBattleLoot(room, me) {
  if (!me?.alive) return null;
  return (room?.loot || []).filter((i) => Math.hypot(i.x - me.x, i.z - me.z) <= 2.6)
    .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0] || null;
}
export function battleUpgradeLabel(kind, gun) {
  const level = gun?.mods?.[kind] || 0;
  const name = { power: '위력', reload: '장전', stable: '안정' }[kind] || kind;
  return name + ' ' + level + ' → ' + (level + 1) + ' · ' + ({ power: '피해 +', reload: '장전 시간 -', stable: '최대 퍼짐 -' }[kind] || '') + ((level + 1) * 10) + '%';
}
