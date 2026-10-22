export const EYE_HEIGHT = 1.25;
export function threatDirection(source, player, yaw) {
  const bearing = Math.atan2(source.x - player.x, -(source.z - player.z)) - yaw;
  const angle = Math.atan2(Math.sin(bearing), Math.cos(bearing));
  const sector = (Math.round(angle / (Math.PI / 4)) + 8) % 8;
  return { angle, sector, label: ['정면', '오른쪽 앞', '오른쪽', '오른쪽 뒤', '뒤쪽', '왼쪽 뒤', '왼쪽', '왼쪽 앞'][sector] };
}
export function survivalClock(seconds) { const whole = Math.max(0, Math.floor(seconds)); return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`; }
export function lookFromMouse(yaw, pitch, dx, dy) {
  const next = yaw + (Number.isFinite(dx) ? dx : 0) * 0.0023;
  return { yaw: Math.atan2(Math.sin(next), Math.cos(next)), pitch: Math.max(-1.1, Math.min(1.1, pitch - (Number.isFinite(dy) ? dy : 0) * 0.0023)) };
}
export function movementFromView(x, z, yaw) {
  return { x: x * Math.cos(yaw) - z * Math.sin(yaw), z: x * Math.sin(yaw) + z * Math.cos(yaw) };
}
export function viewDirection(yaw, pitch) {
  return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
}
