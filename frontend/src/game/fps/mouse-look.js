import { battleRadiansPerCount } from '../minigames/battleControls.js';
import { lookSensitivity } from './weapons.js';

export function fpsMouseLook(yaw, pitch, motion, aiming, rifle, controls) {
  const gain = controls ? battleRadiansPerCount(controls) * (aiming ? controls.ads : 1) : lookSensitivity(rifle, aiming);
  return {
    yaw: yaw - motion.movementX * gain,
    pitch: Math.max(-1.48, Math.min(1.48, pitch - motion.movementY * gain * (controls?.invertY ? -1 : 1))),
  };
}
