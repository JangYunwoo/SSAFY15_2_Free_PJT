import * as THREE from 'three';
import { projectLocalEmission } from './firearm-effects.js';

const CAPACITIES = { flames: 160, sparks: 32, smoke: 48, contacts: 24 };
const PENDING_CAPACITY = 64;
const finitePoint = p => p && [p.x, p.y, p.z].every(Number.isFinite);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const BURN_CAPACITY = 32;
const FLAMES_PER_BURN = 8;

function makePool(scene, name, capacity) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('instancePhase', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthWrite: false,
    blending: name === 'smoke' || name === 'contacts' ? THREE.NormalBlending : THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `attribute float instanceAlpha; attribute float instancePhase; varying float vPhase; varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        vPhase = instancePhase; vAlpha = instanceAlpha; vColor = instanceColor; vUv = uv;
        ${name === 'contacts' ? `gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);` : `vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 axis = (modelViewMatrix * instanceMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        vec2 along = length(axis.xy) > 0.001 ? normalize(axis.xy) : vec2(0.0, 1.0);
        vec2 across = vec2(along.y, -along.x);
        center.xy += across * position.x * length(instanceMatrix[0].xyz) + along * position.y * length(instanceMatrix[1].xyz);
        gl_Position = projectionMatrix * center;`}
      }`,
    fragmentShader: `varying float vPhase; varying float vAlpha; varying vec3 vColor; varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        ${name === 'flames' || name === 'burning' ? `float bend = 0.22 * sin(p.y * 7.0 + vPhase) + 0.1 * sin(p.y * 15.0 - vPhase * 1.7);
        float width = (0.52 + 0.24 * sin(p.y * 5.0 + vPhase)) * (1.0 - 0.55 * max(p.y, 0.0));
        float mask = (1.0 - smoothstep(width * 0.45, width, abs(p.x - bend))) * (1.0 - smoothstep(0.55, 1.0, abs(p.y)));
        float core = 1.0 - smoothstep(0.0, width * 0.7, abs(p.x - bend));
        gl_FragColor = vec4(mix(vColor, min(vec3(1.0), vColor * 1.1 + vec3(0.05)), core * 0.3), vAlpha * mask);`
    : `float radius = length(p); float mask = pow(max(0.0, 1.0 - radius), ${name === 'smoke' ? '1.5' : '2.0'});
        gl_FragColor = vec4(vColor, vAlpha * mask);`}
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = `fps-flame-${name}`;
  mesh.frustumCulled = false;
  mesh.count = 0;
  for (let i = 0; i < capacity; i++) mesh.setColorAt(i, new THREE.Color(1, 1, 1));
  scene.add(mesh);
  return { mesh, particles: [], next: 0, capacity };
}

export class BurningEffects {
  constructor(scene, { reducedMotion = false } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.entries = [];
    this.pool = null;
    this.time = 0;
    this.dummy = new THREE.Object3D();
    this.disposed = false;
  }

  sync(entries = []) {
    if (this.disposed) return;
    this.entries = entries.filter(entry => entry.alive !== false && entry.burn?.remainingSeconds > 0 && finitePoint(entry)
      && Number.isFinite(entry.height) && entry.height > 0 && Number.isFinite(entry.radius) && entry.radius > 0).slice(0, BURN_CAPACITY)
      .map(entry => ({ ...entry, burn: { ...entry.burn } }));
    if (this.entries.length && !this.pool) this.pool = makePool(this.scene, 'burning', BURN_CAPACITY * FLAMES_PER_BURN);
    this.update(0);
  }

  update(dt) {
    if (this.disposed || !this.pool) return;
    if (!this.reducedMotion && Number.isFinite(dt) && dt > 0) this.time += dt;
    const { mesh } = this.pool;
    const alpha = mesh.geometry.getAttribute('instanceAlpha'), phase = mesh.geometry.getAttribute('instancePhase');
    mesh.count = this.entries.length * FLAMES_PER_BURN;
    this.entries.forEach((entry, index) => {
      for (let flame = 0; flame < FLAMES_PER_BURN; flame++) {
        const slot = index * FLAMES_PER_BURN + flame;
        const angle = flame * Math.PI * 2 / FLAMES_PER_BURN;
        const rise = this.reducedMotion ? .35 : (this.time * .7 + flame * .19) % .8;
        this.dummy.position.set(entry.x + Math.cos(angle) * entry.radius, entry.y + entry.height * (.12 + rise), entry.z + Math.sin(angle) * entry.radius);
        this.dummy.scale.set(entry.radius * 1.5, entry.height * .52, 1);
        this.dummy.updateMatrix();
        mesh.setMatrixAt(slot, this.dummy.matrix);
        mesh.setColorAt(slot, new THREE.Color(1, flame % 2 ? .22 : .48, .025));
        alpha.setX(slot, (this.reducedMotion ? .36 : .65) * Math.min(1, entry.burn.remainingSeconds / .3));
        phase.setX(slot, angle + this.time * 7);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    alpha.needsUpdate = true;
    phase.needsUpdate = true;
  }

  inspect() {
    return this.entries.map(({ id, generation, x, y, z, height, burn }) => ({ id, generation, position: [x, y, z], height, remainingSeconds: burn.remainingSeconds }));
  }

  clear() {
    this.entries = [];
    this.time = 0;
    if (!this.pool) return;
    this.scene.remove(this.pool.mesh);
    this.pool.mesh.geometry.dispose();
    this.pool.mesh.material.dispose();
    this.pool.mesh.dispose();
    this.pool = null;
  }

  dispose() {
    this.clear();
    this.disposed = true;
  }
}

export class FlameEffects {
  constructor(scene, { reducedMotion = false } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.pools = null;
    this.pending = [];
    this.dummy = new THREE.Object3D();
    this.disposed = false;
  }

  emit(event, source) {
    if (this.disposed || !event || event.weaponId !== 'flamethrower' ||
        ![event.x, event.y, event.z, event.dx, event.dy, event.dz, event.distance].every(Number.isFinite) ||
        event.distance <= 0.4 || !Number.isFinite(new THREE.Vector3(event.dx, event.dy, event.dz).lengthSq()) || new THREE.Vector3(event.dx, event.dy, event.dz).lengthSq() < 1e-12) return false;
    if (source) {
      if (this.pending.length === PENDING_CAPACITY) this.pending.shift();
      this.pending.push({ event: { ...event, contact: event.contact && { ...event.contact } }, source });
    } else this.spawn(event, null, {});
    return true;
  }

  spawn(event, source, { camera, weaponCamera }) {
    const direction = new THREE.Vector3(event.dx, event.dy, event.dz).normalize();
    const eye = new THREE.Vector3(event.x, event.y, event.z);
    const distance = Math.min(event.distance, 8);
    const end = eye.clone().addScaledVector(direction, distance);
    const forward = Math.min(1, distance * .35);
    const right = new THREE.Vector3(-direction.z, 0, direction.x).normalize();
    let origin = eye.clone().addScaledVector(direction, forward).addScaledVector(right, .2 * forward);
    origin.y -= .18 * forward;
    const pose = source?.view?.emissionPose?.(event.weaponId);
    const muzzle = source?.kind === 'local' ? projectLocalEmission(pose?.muzzle, weaponCamera, camera)
      : finitePoint(pose?.muzzle) && pose.muzzle.distanceTo(eye) <= 2 ? pose.muzzle.clone() : null;
    const bridgeLimit = source?.kind === 'remote' ? distance - .15 : Math.min(.8, distance / 2) - .01;
    if (!event.blockedByMuzzle && distance > .8 && finitePoint(muzzle) && muzzle.clone().sub(eye).dot(direction) < bridgeLimit) origin = muzzle;
    const contactNormal = event.distance <= 8 && event.contact?.kind === 'surface' && new THREE.Vector3(event.contact.nx, event.contact.ny, event.contact.nz);
    const normalLength = contactNormal && contactNormal.lengthSq();
    const surfaceNormal = contactNormal && finitePoint(contactNormal) && Number.isFinite(normalLength) && normalLength > 1e-12 ? contactNormal.normalize() : null;
    if (surfaceNormal && surfaceNormal.dot(direction) > 0) surfaceNormal.negate();
    const reach = origin.distanceTo(end);
    if (reach < 1e-6) return;
    const axis = end.clone().sub(origin).normalize();
    if (!this.pools) this.pools = Object.fromEntries(Object.entries(CAPACITIES).map(([name, capacity]) => [name, makePool(this.scene, name, capacity)]));
    const add = (name, particle) => {
      const pool = this.pools[name];
      pool.particles[pool.next] = { origin: origin.clone(), direction: axis.clone(), boundDirection: surfaceNormal ? surfaceNormal.clone().negate() : direction.clone(), end: end.clone(), reach, age: 0, phase: Math.random() * Math.PI * 2, ...particle };
      pool.next = (pool.next + 1) % pool.capacity;
    };
    const count = this.reducedMotion ? 3 : 10;
    for (let i = 0; i < count; i++) {
      const fraction = (i + .5) / count;
      const nozzle = fraction < .24;
      add('flames', { fraction, lifetime: this.reducedMotion ? .3 : .25 + Math.random() * .2,
        width: this.reducedMotion ? .08 : .055 + fraction * .2, length: this.reducedMotion ? .12 : .22 + fraction * .42,
        offset: this.reducedMotion ? 0 : (Math.random() - .5) * fraction * .5,
        color: nozzle ? new THREE.Color().setRGB(.08, .36, 1) : new THREE.Color().setRGB(1, .26 + (1 - fraction) * .42, .025 + (1 - fraction) * .08) });
    }
    if (!this.reducedMotion) {
      for (let i = 0; i < 4; i++) add('sparks', { fraction: .25 + Math.random() * .55, lifetime: .25 + Math.random() * .2,
        width: .025, length: .07, offset: (Math.random() - .5) * .2, color: new THREE.Color(1, .55, .12) });
      for (let i = 0; i < 2; i++) add('smoke', { fraction: .65 + Math.random() * .15, lifetime: .6 + Math.random() * .3,
        width: .22, length: .25, offset: (Math.random() - .5) * .15, color: new THREE.Color(.24, .21, .18) });
    }
    if (surfaceNormal) add('contacts', { normal: surfaceNormal, fraction: 1, lifetime: .55,
      width: .18, length: .18, offset: 0, color: new THREE.Color(.15, .09, .055) });
    this.render();
  }

  update(dt, cameras = {}) {
    if (this.disposed) return;
    const pending = this.pending.splice(0);
    for (const { event, source } of pending) this.spawn(event, source, cameras || {});
    if (!this.pools || !Number.isFinite(dt) || dt <= 0) return;
    for (const pool of Object.values(this.pools)) pool.particles = pool.particles.map(p => p && p.age + dt < p.lifetime ? { ...p, age: p.age + dt } : null);
    this.render();
  }

  visual(p, name) {
    const progress = p.age / p.lifetime;
    if (name === 'contacts') return { position: p.end.clone().addScaledVector(p.normal, .005), width: p.width, length: p.length, radius: Math.hypot(p.width, p.length) / 2 };
    const travel = p.reach * p.fraction * (this.reducedMotion || name === 'contacts' || name === 'smoke' ? 1 : .45 + .55 * progress);
    const position = p.origin.clone().addScaledVector(p.direction, travel);
    const sideways = new THREE.Vector3(-p.direction.z, 0, p.direction.x).normalize();
    position.addScaledVector(sideways, p.offset);
    if (name === 'smoke') { position.y += progress * .22; position.addScaledVector(sideways, Math.sin(progress * 5 + p.phase) * progress * .09); }
    const width = p.width * (name === 'smoke' ? 1 + progress * .5 : 1);
    const length = p.length * (name === 'smoke' ? 1 + progress * .5 : 1);
    const radius = Math.hypot(width, length) / 2;
    let remaining = p.end.clone().sub(position).dot(p.boundDirection);
    if (remaining < 0) {
      position.addScaledVector(p.boundDirection, remaining);
      remaining = 0;
    }
    const scale = Math.max(0, Math.min(1, remaining / radius));
    return { position, width: width * scale, length: length * scale, radius: radius * scale };
  }

  render() {
    for (const [name, pool] of Object.entries(this.pools)) {
      const alpha = pool.mesh.geometry.getAttribute('instanceAlpha');
      const phase = pool.mesh.geometry.getAttribute('instancePhase');
      pool.mesh.count = pool.particles.length;
      pool.particles.forEach((p, i) => {
        if (!p) { this.dummy.scale.setScalar(0); alpha.setX(i, 0); }
        else {
          const visual = this.visual(p, name);
          this.dummy.position.copy(visual.position);
          this.dummy.quaternion.setFromUnitVectors(name === 'contacts' ? Z : Y, name === 'contacts' ? p.normal : p.direction);
          phase.setX(i, p.phase + (this.reducedMotion ? 0 : p.age * 9));
          this.dummy.scale.set(visual.width, visual.length, 1);
          alpha.setX(i, (this.reducedMotion ? .25 : name === 'smoke' ? .17 : name === 'contacts' ? .35 : .12) * (1 - p.age / p.lifetime));
          pool.mesh.setColorAt(i, p.color);
        }
        this.dummy.updateMatrix();
        pool.mesh.setMatrixAt(i, this.dummy.matrix);
      });
      pool.mesh.instanceMatrix.needsUpdate = true;
      pool.mesh.instanceColor.needsUpdate = true;
      alpha.needsUpdate = true;
      phase.needsUpdate = true;
    }
  }

  inspect() {
    const snapshot = name => this.pools?.[name].particles.filter(Boolean).map(p => {
      const visual = this.visual(p, name);
      return { position: visual.position.toArray(), radius: visual.radius, origin: p.origin.toArray(), end: p.end.toArray(), age: p.age, lifetime: p.lifetime };
    }) || [];
    return { flames: snapshot('flames'), sparks: snapshot('sparks'), smoke: snapshot('smoke'), contacts: snapshot('contacts'), pending: this.pending.length };
  }

  clear() {
    this.pending.length = 0;
    if (!this.pools) return;
    for (const pool of Object.values(this.pools)) {
      this.scene.remove(pool.mesh);
      pool.mesh.geometry.dispose();
      pool.mesh.material.dispose();
      pool.mesh.dispose();
    }
    this.pools = null;
  }

  dispose() {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
  }
}
