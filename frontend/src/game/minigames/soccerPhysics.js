import * as CANNON from 'cannon-es';
import rules from '../../../../shared/soccer-multiplayer.json' with { type: 'json' };

export const BALL_RADIUS = rules.ballRadius;
export const PITCH = Object.freeze(rules.pitch);

// A separate physics world for this minigame; the island keeps its own movement rules.
export class SoccerPhysics {
  constructor() {
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0) });
    this.world.solver.iterations = 12;
    const ball = new CANNON.Material('soccer-ball'), turf = new CANNON.Material('turf');
    const frame = new CANNON.Material('goal-frame'), net = new CANNON.Material('net');
    this.world.addContactMaterial(new CANNON.ContactMaterial(ball, turf, { friction: 0.22, restitution: 0.45 }));
    this.world.addContactMaterial(new CANNON.ContactMaterial(ball, frame, { friction: 0.08, restitution: 0.7 }));
    this.world.addContactMaterial(new CANNON.ContactMaterial(ball, net, { friction: 0.5, restitution: 0.12 }));
    this.frameMaterial = frame;
    this.ball = new CANNON.Body({ mass: 0.43, shape: new CANNON.Sphere(BALL_RADIUS), material: ball,
      linearDamping: 0.55, angularDamping: 0.45, collisionFilterGroup: 1, collisionFilterMask: 6 });
    this.world.addBody(this.ball);
    const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: turf, collisionFilterGroup: 4 });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0); this.world.addBody(ground);
    const solid = (w, h, d, x, y, z, material = frame) => {
      const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)),
        material, collisionFilterGroup: 4 });
      body.position.set(x, y, z); this.world.addBody(body);
    };
    const { halfLength: fx, halfWidth: fz, goalHalfWidth: mouth, goalDepth: depth, goalHeight: height } = PITCH;
    for (const side of [-1, 1]) {
      solid(2 * (fx + depth + 0.3), 5, 0.2, 0, 2.5, side * (fz + 0.1));
      for (const edge of [-1, 1]) {
        solid(0.14, height, 0.14, side * fx, height / 2, edge * mouth);
        solid(0.2, 5, fz - mouth, side * (fx + 0.1), 2.5, edge * (mouth + (fz - mouth) / 2));
        solid(depth, height, 0.08, side * (fx + depth / 2), height / 2, edge * mouth, net);
      }
      solid(0.14, 0.14, 2 * mouth + 0.14, side * fx, height, 0);
      // Keep high shots in play, matching the game's existing arcade boundaries.
      solid(0.2, 4, 2 * mouth, side * (fx + 0.1), height + 2.25, 0);
      solid(0.08, height, 2 * mouth, side * (fx + depth), height / 2, 0, net);
      solid(depth, 0.08, 2 * mouth, side * (fx + depth / 2), height, 0, net);
    }
    this.players = [];
    this.reset();
  }

  reset(position = { x: 0, z: 0 }) {
    this.ball.position.set(position.x, BALL_RADIUS, position.z);
    this.ball.previousPosition.copy(this.ball.position); this.ball.interpolatedPosition.copy(this.ball.position);
    this.ball.velocity.setZero(); this.ball.angularVelocity.setZero(); this.ball.force.setZero(); this.ball.torque.setZero();
    this.ball.quaternion.set(0, 0, 0, 1); this.world.accumulator = 0;
    this.ball.aabbNeedsUpdate = true;
  }

  syncPlayers(players) {
    while (this.players.length < players.length) {
      const body = new CANNON.Body({ type: CANNON.Body.KINEMATIC, mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(0.24, 0.65, 0.24)), material: this.frameMaterial,
        collisionFilterGroup: 2, collisionFilterMask: 1 });
      this.players.push(body); this.world.addBody(body);
    }
    this.players.forEach((body, i) => {
      const p = players[i]; body.collisionFilterMask = p && p.cd <= 0 ? 1 : 0;
      if (!p) return;
      body.position.set(p.root.position.x, 0.65, p.root.position.z);
      body.quaternion.setFromEuler(0, p.root.rotation.y, 0); body.aabbNeedsUpdate = true;
    });
  }

  step(dt, state, players = []) {
    const body = this.ball;
    body.position.set(state.position.x, BALL_RADIUS + Math.max(0, state.height), state.position.z);
    body.velocity.set(state.velocity.x, state.verticalVelocity, state.velocity.z);
    body.aabbNeedsUpdate = true;
    this.syncPlayers(players);
    this.world.step(1 / 120, Math.min(dt, 0.1), 12);
    return { x: body.position.x, z: body.position.z, height: Math.max(0, body.position.y - BALL_RADIUS),
      vx: body.velocity.x, vz: body.velocity.z, vy: body.velocity.y, quaternion: body.quaternion };
  }
}
