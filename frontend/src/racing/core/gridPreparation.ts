import type { VehicleInput } from '../input/VehicleInput';
import type { Vehicle } from '../vehicle/Vehicle';

/** Simulated time to let cars land before revealing the grid. */
export const GRID_SETTLE_STEPS = 90;

/** Advance only vehicle physics while the loading screen hides the grid. */
export function settleGrid(
  driven: readonly Pick<Vehicle, 'fixedUpdate'>[],
  vehicles: readonly Pick<Vehicle, 'snapshot' | 'render'>[],
  step: () => void,
  hold: Readonly<VehicleInput>,
  dt: number,
  steps = GRID_SETTLE_STEPS,
): void {
  for (let i = 0; i < steps; i++) {
    for (const vehicle of driven) vehicle.fixedUpdate(hold, dt);
    step();
    for (const vehicle of vehicles) vehicle.snapshot();
  }
  // Keep both interpolation endpoints at the settled pose on the first visible frame.
  for (const vehicle of vehicles) { vehicle.snapshot(); vehicle.render(1); }
}
