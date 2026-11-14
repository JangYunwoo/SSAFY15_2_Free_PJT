import { FP_LOOK } from './firstPerson.js';

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);
const LOOK_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

export const isFreeCameraMoveKey = (code) => MOVE_KEYS.has(code);
export const isFreeCameraLookKey = (code) => LOOK_KEYS.has(code);

export function freeCameraLookSpeedRadians(value) {
  if (String(value).trim() === '') return 80 * Math.PI / 180;
  const degreesPerSecond = Number(value);
  if (!Number.isFinite(degreesPerSecond)) return 80 * Math.PI / 180;
  return Math.max(0, Math.min(360, degreesPerSecond)) * Math.PI / 180;
}

export function freeCameraLookStep(look, pressed, dt, speed = 1.4) {
  const turn = Number(pressed.has('ArrowLeft')) - Number(pressed.has('ArrowRight'));
  const tilt = Number(pressed.has('ArrowDown')) - Number(pressed.has('ArrowUp'));
  if ((!turn && !tilt) || dt <= 0) return look;
  return {
    yaw: look.yaw + turn * speed * dt,
    pitch: Math.max(FP_LOOK.min, Math.min(FP_LOOK.max, look.pitch + tilt * speed * dt)),
  };
}

// A short, frame-rate-independent coast after releasing an arrow key.
function lookAxis(value, velocity, positive, negative, dt, speed, min = -Infinity, max = Infinity) {
  if (positive && negative) return { value, velocity: 0 };
  const direction = Number(positive) - Number(negative);
  let nextVelocity;
  let movement;
  if (direction) {
    nextVelocity = direction * speed;
    movement = nextVelocity * dt;
  } else if (velocity) {
    const coast = Math.min(0.09, 0.12 / Math.max(speed, 0.001));
    const decay = Math.exp(-dt / coast);
    movement = velocity * coast * (1 - decay);
    nextVelocity = Math.abs(velocity * decay) < 0.004 ? 0 : velocity * decay;
  } else {
    return { value, velocity: 0 };
  }
  const next = Math.max(min, Math.min(max, value + movement));
  return { value: next, velocity: next === value + movement ? nextVelocity : 0 };
}

export function freeCameraLookGlideStep(look, velocity, pressed, dt, speed = 1.4) {
  if (dt <= 0) return { look, velocity };
  const yaw = lookAxis(look.yaw, velocity.yaw, pressed.has('ArrowLeft'), pressed.has('ArrowRight'), dt, speed);
  const pitch = lookAxis(look.pitch, velocity.pitch, pressed.has('ArrowDown'), pressed.has('ArrowUp'), dt, speed, FP_LOOK.min, FP_LOOK.max);
  return {
    look: { yaw: yaw.value, pitch: pitch.value },
    velocity: { yaw: yaw.velocity, pitch: pitch.velocity },
  };
}

// In Three.js Y is height; forward follows the game's camera yaw convention.
export function freeCameraStep(position, yaw, pressed, dt, speed = 12) {
  const forward = Number(pressed.has('KeyW')) - Number(pressed.has('KeyS'));
  const sideways = Number(pressed.has('KeyD')) - Number(pressed.has('KeyA'));
  const vertical = Number(pressed.has('Space')) - Number(pressed.has('ShiftLeft') || pressed.has('ShiftRight'));
  const length = Math.hypot(forward, sideways, vertical);
  if (!length || dt <= 0) return position;
  const distance = speed * dt / length;
  return {
    x: position.x + (-Math.sin(yaw) * forward + Math.cos(yaw) * sideways) * distance,
    y: position.y + vertical * distance,
    z: position.z + (-Math.cos(yaw) * forward - Math.sin(yaw) * sideways) * distance,
  };
}
