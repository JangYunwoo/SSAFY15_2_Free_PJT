import * as CANNON from 'cannon-es';

const FIXED_STEP = 1 / 120;
const MAX_SUBSTEPS = 12;
const ACCUMULATOR_EPSILON = 1e-12;

export class HomerunPhysics {
  constructor() {
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -18, 0) });
    const leather = new CANNON.Material('baseball'), turf = new CANNON.Material('turf'), padding = new CANNON.Material('fence');
    this.world.addContactMaterial(new CANNON.ContactMaterial(leather, turf, { friction: 0.28, restitution: 0.38 }));
    this.world.addContactMaterial(new CANNON.ContactMaterial(leather, padding, { friction: 0.25, restitution: 0.55 }));
    this.body = new CANNON.Body({ mass: 0.145, shape: new CANNON.Sphere(0.15), material: leather,
      linearDamping: 0.04, angularDamping: 0.08 });
    this.world.addBody(this.body);
    this.ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: turf });
    this.ground.position.y = 0.11; this.ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(this.ground);
    // Match the oval outfield wall in homerunStadium.js, including its height.
    for (let i = 0; i < 96; i++) {
      const a = (i + 0.5) * Math.PI / 48;
      const width = Math.hypot(22.5 * Math.sin(a), 24 * Math.cos(a)) * Math.PI / 48 + 0.08;
      const fence = new CANNON.Body({ mass: 0, material: padding,
        shape: new CANNON.Box(new CANNON.Vec3(width / 2, 0.75, 0.125)) });
      fence.position.set(Math.cos(a) * 22.5, 0.75, -8 + Math.sin(a) * 24);
      fence.quaternion.setFromEuler(0, -Math.atan2(24 * Math.cos(a), -22.5 * Math.sin(a)), 0);
      this.world.addBody(fence);
    }
    this.body.addEventListener('collide', ({ body }) => {
      if (body === this.ground && this.distance === null && this.active) {
        this.distance = Math.round(Math.hypot(this.body.position.x - this.origin.x, this.body.position.z - this.origin.z) * 3);
      }
    });
    this.reset();
  }

  reset() {
    this.active = false; this.distance = null; this.origin = { x: 0, z: 0 };
    this.body.position.set(0, 1, 0); this.body.previousPosition.copy(this.body.position);
    this.body.interpolatedPosition.copy(this.body.position);
    this.body.velocity.setZero(); this.body.angularVelocity.setZero();
    this.body.force.setZero(); this.body.torque.setZero(); this.body.quaternion.set(0, 0, 0, 1);
    this.body.aabbNeedsUpdate = true; this.world.accumulator = 0;
  }

  launch(from, kind, timing, random = Math.random) {
    this.reset(); this.active = true; this.origin = { x: from.x, z: from.z };
    const side = timing < 0 ? -1 : 1;
    this.body.position.set(from.x, from.y, from.z);
    this.body.previousPosition.copy(this.body.position); this.body.interpolatedPosition.copy(this.body.position);
    if (kind === 'hr') this.body.velocity.set(side * (1 + random() * 2.5), 18 + random(), -21 - random() * 2);
    else if (kind === 'hit') this.body.velocity.set(side * (3 + random() * 3), 8, -14 - random() * 4);
    else this.body.velocity.set(side * (14 + random() * 3), 7, -3 - random() * 3);
    this.body.angularVelocity.set(18, side * 5, side * 10);
    this.body.aabbNeedsUpdate = true;
  }

  step(dt) {
    if (this.active) {
      this.world.accumulator += Math.min(Math.max(dt, 0), 0.1);
      const available = Math.floor((this.world.accumulator + ACCUMULATOR_EPSILON) / FIXED_STEP);
      const substeps = Math.min(available, MAX_SUBSTEPS);
      for (let i = 0; i < substeps; i++) this.world.step(FIXED_STEP);
      this.world.accumulator -= substeps * FIXED_STEP;
      if (substeps === MAX_SUBSTEPS && this.world.accumulator >= FIXED_STEP) {
        this.world.accumulator %= FIXED_STEP;
      }
      if (Math.abs(this.world.accumulator) < ACCUMULATOR_EPSILON) this.world.accumulator = 0;
    }
    return { position: this.body.position, quaternion: this.body.quaternion, distance: this.distance };
  }
}
