export function vehicleCamYaw(camYaw, heading, speed, dt, dragging) {
  if (dragging || Math.abs(speed) <= 0.5) return camYaw;
  let d = heading + Math.PI - camYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
  return camYaw + d * (1 - Math.exp(-dt * 2.2));
}
