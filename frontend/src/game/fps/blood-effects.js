import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Vector3(0, 0, 0);

function randomFor(id) {
  if (id == null) return Math.random;
  let seed = 2166136261;
  for (const char of String(id)) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function makePool(scene, geometry, capacity) {
  geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float instanceAlpha; varying float vAlpha; varying vec3 vColor;
      void main() { vAlpha = instanceAlpha; vColor = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying float vAlpha; varying vec3 vColor;
      void main() { gl_FragColor = vec4(vColor, vAlpha); }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  dummy.scale.setScalar(0);
  dummy.updateMatrix();
  for (let i = 0; i < capacity; i++) {
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, new THREE.Color('#478b36'));
  }
  scene.add(mesh);
  return { mesh, slots: Array(capacity).fill(null), next: 0 };
}

export class GreenHitEffects {
  constructor(scene, { reducedMotion = false } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.droplets = makePool(scene, new THREE.SphereGeometry(1, 7, 5), 96);
    this.splats = makePool(scene, new THREE.CircleGeometry(1, 9), 24);
    this.dummy = new THREE.Object3D();
    this.disposed = false;
  }

  emit(hit) {
    if (this.disposed || !hit || !['target', 'player'].includes(hit.targetType) ||
        ![hit.x, hit.y, hit.z, hit.dx, hit.dy, hit.dz].every(Number.isFinite)) return false;
    const incoming = new THREE.Vector3(hit.dx, hit.dy, hit.dz);
    if (incoming.lengthSq() < 1e-12) return false;
    incoming.normalize();
    const normal = [hit.nx, hit.ny, hit.nz].every(Number.isFinite)
      ? new THREE.Vector3(hit.nx, hit.ny, hit.nz) : incoming.clone().negate();
    if (normal.lengthSq() < 1e-12) normal.copy(incoming).negate();
    normal.normalize();
    const random = randomFor(hit.eventId);
    const origin = new THREE.Vector3(hit.x, hit.y, hit.z);
    const count = this.reducedMotion ? 0 : 12 + Math.floor(random() * 11);
    for (let i = 0; i < count; i++) {
      const direction = incoming.clone().negate().multiplyScalar(0.8 + random() * 0.8)
        .add(new THREE.Vector3(random() - 0.5, random() - 0.35, random() - 0.5)).normalize();
      this.add(this.droplets, {
        position: origin.clone(), velocity: direction.multiplyScalar(1.2 + random() * 3.5),
        age: 0, lifetime: 0.55 + random() * 0.35, size: 0.012 + random() * 0.024,
        color: new THREE.Color().setHSL(0.29 + random() * 0.14, 0.75, 0.22 + random() * 0.16),
      });
    }
    const splats = this.reducedMotion ? 3 : 2;
    for (let i = 0; i < splats; i++) {
      const tangent = new THREE.Vector3().crossVectors(normal, Math.abs(normal.y) < 0.9 ? UP : FORWARD).normalize();
      const bitangent = new THREE.Vector3().crossVectors(normal, tangent);
      const position = origin.clone().addScaledVector(normal, 0.005 + i * 0.001)
        .addScaledVector(tangent, (random() - 0.5) * 0.09).addScaledVector(bitangent, (random() - 0.5) * 0.09);
      this.add(this.splats, { position, normal: normal.clone(), age: 0,
        lifetime: this.reducedMotion ? 0.4 : 0.8 + random() * 0.5,
        size: 0.025 + random() * 0.045,
        color: new THREE.Color().setHSL(0.29 + random() * 0.12, 0.8, 0.2 + random() * 0.13) });
    }
    this.render();
    return true;
  }

  add(pool, particle) {
    const index = pool.next;
    pool.next = (index + 1) % pool.slots.length;
    pool.slots[index] = particle;
    pool.mesh.setColorAt(index, particle.color);
  }

  update(dt) {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    for (const pool of [this.droplets, this.splats]) {
      for (let i = 0; i < pool.slots.length; i++) {
        const particle = pool.slots[i];
        if (!particle) continue;
        particle.age += dt;
        if (particle.age >= particle.lifetime) { pool.slots[i] = null; continue; }
        if (particle.velocity) {
          const step = Math.min(dt, 0.1);
          particle.velocity.y -= 9.8 * step;
          particle.velocity.multiplyScalar(Math.exp(-1.4 * step));
          particle.position.addScaledVector(particle.velocity, step);
        }
      }
    }
    this.render();
  }

  render() {
    for (const pool of [this.droplets, this.splats]) {
      const alpha = pool.mesh.geometry.getAttribute('instanceAlpha');
      pool.slots.forEach((particle, i) => {
        if (!particle) {
          this.dummy.position.copy(ZERO);
          this.dummy.scale.setScalar(0);
          alpha.setX(i, 0);
        } else {
          this.dummy.position.copy(particle.position);
          if (particle.velocity) {
            this.dummy.quaternion.setFromUnitVectors(UP, particle.velocity.clone().normalize());
            this.dummy.scale.set(particle.size, particle.size * (1.4 + Math.min(particle.velocity.length(), 4) * 0.35), particle.size);
          } else {
            this.dummy.quaternion.setFromUnitVectors(FORWARD, particle.normal);
            this.dummy.scale.set(particle.size, particle.size * 0.65, 1);
          }
          alpha.setX(i, Math.min(1, (1 - particle.age / particle.lifetime) * 2));
        }
        this.dummy.updateMatrix();
        pool.mesh.setMatrixAt(i, this.dummy.matrix);
      });
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
      alpha.needsUpdate = true;
    }
  }

  inspect() {
    const snapshot = (pool) => pool.slots.filter(Boolean).map(({ position, age }) => ({ position: position.toArray(), age }));
    return { droplets: snapshot(this.droplets), splats: snapshot(this.splats) };
  }

  clear() {
    for (const pool of [this.droplets, this.splats]) { pool.slots.fill(null); pool.next = 0; }
    if (!this.disposed) this.render();
  }

  dispose() {
    if (this.disposed) return;
    this.clear();
    for (const pool of [this.droplets, this.splats]) {
      this.scene.remove(pool.mesh);
      pool.mesh.geometry.dispose();
      pool.mesh.material.dispose();
      pool.mesh.dispose();
    }
    this.disposed = true;
  }
}
