import type { VehicleConfig } from './VehicleConfig';

/** Suspension travel at rest before the physics loop produces its first wheel state. */
export function staticSuspensionLength(config: VehicleConfig): number {
  const wheelCount = Math.max(1, config.wheels.length);
  const sag = (config.mass * 9.81) / wheelCount / config.suspensionStiffness;
  return Math.max(0, config.suspensionRestLength - sag);
}
