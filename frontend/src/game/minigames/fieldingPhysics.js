import * as CANNON from 'cannon-es';
import { FIELDING_HOME_Z } from './gocheokInterior.js';

export class FieldingPhysics {
  constructor() {
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -12, 0) });
    const leather = new CANNON.Material(), turf = new CANNON.Material();
    this.world.addContactMaterial(new CANNON.ContactMaterial(leather, turf, { restitution: 0.48, friction: 0.16 }));
    this.ball = new CANNON.Body({ mass: 0.145, shape: new CANNON.Sphere(0.15), material: leather, linearDamping: 0.02 });
    const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: turf });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(ground); this.world.addBody(this.ball);
    this.ball.addEventListener('collide', () => { this.hasBounced = true; });
  }
  launch(target, kind) {
    this.reset();
    const duration = kind === 'pop' ? 2 : 1.5;
    this.ball.velocity.set(target.x / duration,
      kind === 'pop' ? (0.16 - 1 + 6 * duration ** 2) / duration : -1,
      (target.z - FIELDING_HOME_Z) / duration);
  }
  reset() {
    this.hasBounced = false;
    this.ball.position.set(0, 1, FIELDING_HOME_Z);
    this.ball.previousPosition.copy(this.ball.position); this.ball.interpolatedPosition.copy(this.ball.position);
    this.ball.velocity.setZero(); this.ball.angularVelocity.set(12, 3, 8);
    this.ball.force.setZero(); this.ball.torque.setZero(); this.ball.quaternion.set(0, 0, 0, 1);
    this.ball.aabbNeedsUpdate = true; this.world.accumulator = 0;
  }
  step(dt) { this.world.step(1 / 120, Math.min(dt, 0.1), 12); return this.ball; }
}
