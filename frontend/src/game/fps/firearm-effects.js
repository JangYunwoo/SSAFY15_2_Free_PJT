import * as THREE from 'three';
import { getWeapon } from './weapons.js';
import { getFirearmAppearance } from './firearm-appearance.js';

const CAPACITIES = Object.freeze({ pending: 64, tracers: 128, casings: 64, smoke: 128, impacts: 128, beams: 96, energyImpacts: 64 });
const CONTINUOUS_CAPACITY = 32;
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const finitePoint = point => point && [point.x, point.y, point.z].every(Number.isFinite);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function projectLocalEmission(point, weaponCamera, camera) {
  if (!finitePoint(point) || !weaponCamera || !camera) return null;
  weaponCamera.updateWorldMatrix(true, true);
  camera.updateWorldMatrix(true, false);
  const local = point.clone().applyMatrix4(weaponCamera.matrixWorldInverse);
  if (!finitePoint(local) || local.z >= -.001) return null;
  const screen = point.clone().project(weaponCamera);
  if (!finitePoint(screen)) return null;
  const eye = camera.getWorldPosition(new THREE.Vector3());
  const direction = new THREE.Vector3(screen.x, screen.y, .5).unproject(camera).sub(eye).normalize();
  const forward = camera.getWorldDirection(new THREE.Vector3());
  const depth = direction.dot(forward);
  if (!Number.isFinite(depth) || depth <= 1e-5) return null;
  return eye.addScaledVector(direction, .35 / depth);
}

export function resolveShotPath(ray, { muzzle = null, blockedByMuzzle = false } = {}) {
  if (!ray || ![ray.x, ray.y, ray.z, ray.dx, ray.dy, ray.dz, ray.distance].every(Number.isFinite) || ray.distance < 0) return null;
  const direction = new THREE.Vector3(ray.dx, ray.dy, ray.dz);
  if (!Number.isFinite(direction.lengthSq()) || direction.lengthSq() < 1e-12) return null;
  const origin = new THREE.Vector3(ray.x, ray.y, ray.z);
  const endpoint = origin.clone().addScaledVector(direction, ray.distance);
  if (!finitePoint(endpoint)) return null;
  const joinDistance = Math.min(.8, ray.distance / 2);
  const muzzleDepth = finitePoint(muzzle) ? muzzle.clone().sub(origin).dot(direction) / direction.lengthSq() : Infinity;
  const bridged = !blockedByMuzzle && !ray.blockedByMuzzle && ray.distance > .8 && finitePoint(muzzle) && muzzleDepth < joinDistance - .01;
  const join = bridged ? origin.clone().addScaledVector(direction, Math.min(.8, ray.distance / 2)) : null;
  const points = bridged ? [muzzle.clone(), join, endpoint] : [origin, endpoint];
  const lengths = points.slice(1).map((point, i) => point.distanceTo(points[i]));
  return { origin, endpoint, join, points, lengths, length: lengths.reduce((sum, length) => sum + length, 0), bridged: Boolean(bridged) };
}

function pointAt(path, distance) {
  let remaining = clamp(distance, 0, path.length);
  for (let i = 0; i < path.lengths.length; i++) {
    const length = path.lengths[i];
    if (remaining <= length || i === path.lengths.length - 1) return path.points[i].clone().lerp(path.points[i + 1], length > 1e-9 ? remaining / length : 1);
    remaining -= length;
  }
  return path.endpoint.clone();
}

function streakRange(particle) {
  const { path, age, duration } = particle;
  const launchTime = path.bridged ? Math.min(.035, duration * .65) : 0;
  const travel = launchTime && age < launchTime ? path.lengths[0] * age / launchTime
    : launchTime ? path.lengths[0] + (path.length - path.lengths[0]) * (age - launchTime) / (duration - launchTime)
    : path.length * age / duration;
  const head = Math.min(path.length, Math.max(Math.min(.08, path.length), travel));
  return { head, tail: Math.max(0, head - particle.streak) };
}

function localEmissionScale(point, weaponCamera, camera) {
  const depth = -point.clone().applyMatrix4(weaponCamera.matrixWorldInverse).z;
  return .35 / depth * weaponCamera.projectionMatrix.elements[5] / camera.projectionMatrix.elements[5];
}

function seededRandom(event) {
  let seed = 2166136261;
  for (const char of `${event.actorId || ''}/${event.attackId || 0}/${event.weaponId}`) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
}

function makePool(scene, name, capacity) {
  const slots = name === 'beams' ? capacity * 4 : name === 'tracers' ? capacity * 2 : capacity;
  const billboard = name === 'smoke' || name === 'continuousWisps';
  const geometry = name === 'beams' ? new THREE.CylinderGeometry(.5, .5, 1, 12, 1, true) : name === 'tracers' ? new THREE.CapsuleGeometry(.5, 1, 2, 6)
    : name === 'casings' ? new THREE.CylinderGeometry(.5, .5, 1, 8) : name === 'continuousSparks' ? new THREE.CapsuleGeometry(.5, 1, 2, 6) : new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(slots), 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float instanceAlpha;
      varying float vAlpha; varying vec3 vColor; varying vec2 vUv; varying vec3 vLocal; varying float vLight; varying float vFacing;
      void main() {
        vAlpha = instanceAlpha; vColor = instanceColor; vUv = uv; vLocal = position;
        vec3 viewNormal = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        ${name === 'beams' ? `vec3 viewAxis = normalize(mat3(modelViewMatrix * instanceMatrix) * vec3(0.0, 1.0, 0.0));
        vec3 eyeDirection = normalize(-(modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz);
        vec3 radialEye = eyeDirection - viewAxis * dot(eyeDirection, viewAxis);
        vFacing = length(radialEye) > 0.0001 ? abs(dot(viewNormal, normalize(radialEye))) : 1.0;` : 'vFacing = abs(viewNormal.z);'}
        vLight = 0.65 + 0.35 * max(0.0, dot(normalize(mat3(modelMatrix * instanceMatrix) * normal), normalize(vec3(-0.4, 0.8, 0.5))));
        ${billboard ? `vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        center.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * center;` : 'gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);'}
      }`,
    fragmentShader: `varying float vAlpha; varying vec3 vColor; varying vec2 vUv; varying vec3 vLocal; varying float vLight; varying float vFacing;
      void main() {
        ${name === 'beams' ? `float feather = smoothstep(0.0, 0.85, vFacing);
        gl_FragColor = vec4(vColor, vAlpha * feather);` : name === 'tracers' ? `float head = smoothstep(-0.9, 0.65, vLocal.y);
        gl_FragColor = vec4(mix(vColor, vec3(1.0, 0.96, 0.79), head), vAlpha * head);`
    : name === 'casings' ? `vec3 color = vLocal.y < -0.3 ? vec3(0.78, 0.59, 0.31) : vColor;
        gl_FragColor = vec4(color * vLight, vAlpha);`
    : name === 'continuousHotspots' ? `float radius = length(vUv - vec2(0.5)) * 2.0;
        float edge = 1.0 - smoothstep(0.76, 1.0, radius);
        vec3 burn = mix(vec3(0.035, 0.022, 0.017), vec3(1.0, 0.25, 0.015), 1.0 - smoothstep(0.2, 0.65, radius));
        burn = mix(burn, vec3(1.0, 0.9, 0.65), 1.0 - smoothstep(0.03, 0.22, radius));
        gl_FragColor = vec4(burn * vColor, vAlpha * edge);`
    : name === 'continuousSparks' ? `gl_FragColor = vec4(mix(vColor, vec3(1.0, 0.9, 0.65), smoothstep(0.0, 0.7, vLocal.y)), vAlpha);`
    : name === 'energyImpacts' ? `float radius = length(vUv - vec2(0.5)) * 2.0;
        float core = 1.0 - smoothstep(0.03, 0.28, radius);
        float rays = pow(max(abs(vUv.x - 0.5), abs(vUv.y - 0.5)) * 2.0, 0.7);
        float star = (1.0 - smoothstep(0.0, 0.065, min(abs(vUv.x - 0.5), abs(vUv.y - 0.5)))) * (1.0 - smoothstep(0.08, 0.9, rays));
        gl_FragColor = vec4(mix(vColor, vec3(1.0), core), vAlpha * max(core, star * 0.65));`
    : `float radius = length(vUv - vec2(0.5)) * 2.0;
        float irregular = 0.08 * sin(vUv.x * 23.0 + vUv.y * 13.0) * sin(vUv.y * 19.0 - vUv.x * 7.0);
        float softness = pow(max(0.0, 1.0 - radius + irregular), ${name === 'smoke' || name === 'continuousWisps' ? '2.2' : '1.35'});
        gl_FragColor = vec4(vColor, vAlpha * softness);`}
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, slots);
  mesh.name = `fps-firearm-${name}`;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < slots; i++) mesh.setColorAt(i, new THREE.Color(1, 1, 1));
  scene.add(mesh);
  return { mesh, particles: [], capacity };
}

export class FirearmEffects {
  constructor(scene, { reducedMotion = false } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.pending = [];
    this.pools = null;
    this.continuousBeams = new Map();
    this.continuousPool = null;
    this.impactPools = null;
    this.effectTime = 0;
    this.serial = 0;
    this.disposed = false;
    this.dummy = new THREE.Object3D();
  }

  emit(event, source = { kind: 'remote', view: null }) {
    if (this.disposed || !event || event.type !== 'shot' || !getFirearmAppearance(event.weaponId)) return false;
    if (getWeapon(event.weaponId)?.beamMode === 'continuous') return false;
    const count = getWeapon(event.weaponId)?.pelletCount || 1;
    const rays = (event.rays ?? [event]).slice(0, count).filter(ray => resolveShotPath(ray)).map(ray => ({
      x: ray.x, y: ray.y, z: ray.z, dx: ray.dx, dy: ray.dy, dz: ray.dz, distance: ray.distance,
      blockedByMuzzle: Boolean(event.blockedByMuzzle || ray.blockedByMuzzle), contact: ray.contact ? { ...ray.contact } : null,
    }));
    if (!rays.length) return false;
    if (this.pending.length === CAPACITIES.pending) this.pending.shift();
    this.pending.push({ event: { weaponId: event.weaponId, actorId: event.actorId, attackId: event.attackId, eventId: event.id ?? event.eventId, blockedByMuzzle: event.blockedByMuzzle, rays }, source: { kind: source.kind, view: source.view } });
    return true;
  }

  setBeams(entries = []) {
    if (this.disposed) return;
    const present = new Set();
    if (this.continuousPool) this.continuousPool.mesh.count = 0;
    if (this.impactPools) for (const pool of Object.values(this.impactPools)) pool.mesh.count = 0;
    for (const record of this.continuousBeams.values()) record.impact = null;
    for (const { actorId, beam, source = { kind: 'remote', view: null } } of entries || []) {
      if (!actorId || !beam || getWeapon(beam.weaponId)?.beamMode !== 'continuous' || !resolveShotPath(beam)) continue;
      if (!present.has(actorId) && present.size >= CONTINUOUS_CAPACITY) continue;
      present.add(actorId);
      const profile = getFirearmAppearance(beam.weaponId);
      const record = this.continuousBeams.get(actorId) || { actorId };
      Object.assign(record, { beam, weaponId: beam.weaponId, source: source.kind, sourceView: source.view, width: profile.width, color: new THREE.Color(profile.color), age: 0, lifetime: Infinity });
      this.continuousBeams.set(actorId, record);
    }
    for (const id of this.continuousBeams.keys()) if (!present.has(id)) this.continuousBeams.delete(id);
    if (!this.continuousBeams.size && this.continuousPool) { this.continuousPool.particles = []; this.continuousPool.mesh.count = 0; }
  }

  add(name, particle) {
    if (!this.pools) this.pools = Object.fromEntries(Object.entries(CAPACITIES).filter(([key]) => key !== 'pending').map(([key, capacity]) => [key, makePool(this.scene, key, capacity)]));
    const pool = this.pools[name];
    let index = pool.particles.findIndex(p => p === null);
    if (index < 0 && pool.particles.length < pool.capacity) index = pool.particles.length;
    if (index < 0) index = pool.particles.reduce((oldest, p, i, all) => p.serial < all[oldest].serial ? i : oldest, 0);
    pool.particles[index] = { ...particle, age: 0, serial: ++this.serial };
  }

  emission(source, event, { camera, weaponCamera }) {
    const pose = source.view?.emissionPose(event.weaponId);
    const energy = getFirearmAppearance(event.weaponId)?.kind === 'pulse-beam';
    if (!pose || !finitePoint(pose.muzzle)) return null;
    if (source.kind === 'local') {
      const muzzle = projectLocalEmission(pose.muzzle, weaponCamera, camera);
      const eject = energy ? null : projectLocalEmission(pose.eject, weaponCamera, camera);
      if (!muzzle || (!energy && !eject) || !pose.rotation?.toArray().every(Number.isFinite)) return null;
      const rotation = camera.getWorldQuaternion(new THREE.Quaternion()).multiply(weaponCamera.getWorldQuaternion(new THREE.Quaternion()).invert()).multiply(pose.rotation);
      return { muzzle, bridgeMuzzle: muzzle, eject, rotation, muzzleScale: localEmissionScale(pose.muzzle, weaponCamera, camera), ejectScale: energy ? 1 : localEmissionScale(pose.eject, weaponCamera, camera) };
    }
    const ray = event.rays[0];
    if ((!energy && !finitePoint(pose.eject)) || !pose.rotation?.toArray().every(Number.isFinite)) return null;
    const muzzle = pose.muzzle.clone();
    const bridgeMuzzle = muzzle.distanceTo(new THREE.Vector3(ray.x, ray.y, ray.z)) <= 1 ? muzzle : null;
    return { muzzle, bridgeMuzzle, eject: energy ? null : pose.eject.clone(), rotation: pose.rotation.clone(), muzzleScale: 1, ejectScale: 1 };
  }

  spawn({ event, source }, cameras) {
    const profile = getFirearmAppearance(event.weaponId);
    const energy = profile.kind === 'pulse-beam';
    const emission = this.reducedMotion && !energy ? null : this.emission(source, event, cameras);
    const random = seededRandom(event);
    const identity = { weaponId: event.weaponId, actorId: event.actorId, attackId: event.attackId, eventId: event.eventId, source: source.kind };
    for (const ray of event.rays) {
      const path = resolveShotPath(ray, { muzzle: emission?.bridgeMuzzle, blockedByMuzzle: event.blockedByMuzzle });
      if (energy) {
        if (path.length > 1e-6) this.add('beams', { path, lifetime: profile.lifetime, width: profile.width, color: new THREE.Color(profile.color), ...identity });
        if (ray.contact?.kind === 'surface') {
          const normal = new THREE.Vector3(ray.contact.nx, ray.contact.ny, ray.contact.nz);
          if (finitePoint(normal) && normal.lengthSq() > 1e-12) {
            normal.normalize();
            this.add('energyImpacts', { kind: 'energy', origin: path.endpoint.clone().addScaledVector(normal, .003), normal, rotation: new THREE.Quaternion().setFromUnitVectors(Z, normal), lifetime: profile.impactLifetime, size: .13, width: profile.width, path, color: new THREE.Color(profile.color), contact: ray.contact, ...identity });
          }
        }
        continue;
      }
      if (!this.reducedMotion && path.length > 1e-6) this.add('tracers', {
        path, duration: clamp(path.length / 220, .045, .18), streak: profile.streak, width: profile.width,
        color: new THREE.Color('#e6ad70'), ...identity, contact: ray.contact,
      });
      if (ray.contact?.kind !== 'surface') continue;
      const normal = new THREE.Vector3(ray.contact.nx, ray.contact.ny, ray.contact.nz);
      if (!finitePoint(normal) || normal.lengthSq() < 1e-12) continue;
      normal.normalize();
      const origin = path.endpoint.clone().addScaledVector(normal, .003);
      const rotation = new THREE.Quaternion().setFromUnitVectors(Z, normal);
      const ground = ray.contact.solidKind === 'ground';
      this.add('impacts', { kind: 'mark', origin, normal, rotation, lifetime: .65, size: ground ? .16 : .095,
        color: new THREE.Color(ground ? '#b5a385' : '#89684f'), contact: ray.contact, ...identity });
      if (!this.reducedMotion) for (let i = 0; i < 3; i++) {
        const velocity = new THREE.Vector3((random() - .5) * .5, (random() - .5) * .5, .3 + random() * .45).applyQuaternion(rotation);
        this.add('impacts', { kind: i === 0 ? 'chip' : 'dust', origin: origin.clone(), normal, rotation, velocity: velocity.multiplyScalar(i === 0 ? 2 : 1), lifetime: .19 + random() * .13,
          size: i === 0 ? .025 : .055 + random() * .045, color: new THREE.Color(i === 0 ? '#ad9273' : ground ? '#ddceb0' : '#d8b58e'), contact: ray.contact, ...identity });
      }
    }
    if (energy || !emission || this.reducedMotion) return;
    if (profile.casing) this.add('casings', { origin: emission.eject, rotation: emission.rotation, velocity: new THREE.Vector3(1.05 + random() * .3, .65 + random() * .25, .2 + random() * .2).multiplyScalar(emission.ejectScale).applyQuaternion(emission.rotation),
      spin: new THREE.Vector3(8 + random() * 5, 4 + random() * 5, 8 + random() * 4), lifetime: .55, size: profile.casing.map(size => size * emission.ejectScale), gravity: 2.8 * emission.ejectScale,
      color: new THREE.Color(profile.casingColor), ...identity });
    if (event.blockedByMuzzle || event.rays.some(ray => ray.blockedByMuzzle)) return;
    for (let i = 0; i < 3; i++) this.add('smoke', { origin: emission.muzzle.clone(), velocity: new THREE.Vector3((random() - .5) * .08, .12 + random() * .08, -.12 - random() * .06).multiplyScalar(emission.muzzleScale).applyQuaternion(emission.rotation),
      lifetime: (.22 + random() * .13) * (event.weaponId === 'sniper' ? 1.3 : 1), size: (.055 + i * .018) * profile.smoke * emission.muzzleScale,
      color: new THREE.Color('#ded6bf'), ...identity });
  }

  update(dt, cameras = {}) {
    if (this.disposed) return;
    if (Number.isFinite(dt) && dt > 0) this.effectTime = Math.min(Number.MAX_SAFE_INTEGER, this.effectTime + dt);
    if (Number.isFinite(dt) && dt > 0 && this.pools) for (const [name, pool] of Object.entries(this.pools)) {
      pool.particles = pool.particles.map(p => {
        if (!p) return null;
        if (name === 'tracers') {
          if (p.terminal) return null;
          p.age = Math.min(p.duration, p.age + dt);
          p.terminal = p.age === p.duration;
          return p;
        }
        p.age += dt;
        return p.age < p.lifetime ? p : null;
      });
    }
    const pending = this.pending.splice(0);
    for (const shot of pending) this.spawn(shot, cameras);
    if (this.continuousBeams.size && !this.continuousPool) {
      this.continuousPool = makePool(this.scene, 'beams', CONTINUOUS_CAPACITY);
      this.continuousPool.mesh.name = 'fps-firearm-continuous-beams';
    }
    for (const record of this.continuousBeams.values()) {
      const emission = this.emission({ kind: record.source, view: record.sourceView }, { ...record.beam, rays: [record.beam] }, cameras);
      record.path = resolveShotPath(record.beam, { muzzle: emission?.bridgeMuzzle });
      const contact = record.beam.contact;
      const normal = new THREE.Vector3(contact?.nx, contact?.ny, contact?.nz);
      record.impact = null;
      if (record.path && ['surface', 'victim'].includes(contact?.kind) && [contact.nx, contact.ny, contact.nz].every(Number.isFinite) && finitePoint(normal) && Number.isFinite(normal.lengthSq()) && normal.lengthSq() > 1e-12) {
        normal.normalize();
        record.impact = { kind: contact.kind, contact: { ...contact }, normal, position: record.path.endpoint.clone().addScaledVector(normal, .003), rotation: new THREE.Quaternion().setFromUnitVectors(Z, normal), hotspotSize: contact.kind === 'surface' ? .14 : .095 };
      }
    }
    if (this.continuousPool) this.continuousPool.particles = [...this.continuousBeams.values()];
    this.render(cameras.camera);
    this.renderContinuousImpacts(cameras.camera);
  }

  renderContinuousImpacts(camera) {
    const records = [...this.continuousBeams.values()].filter(record => record.impact);
    if (records.length && !this.impactPools) {
      this.impactPools = Object.fromEntries([
        ['hotspots', makePool(this.scene, 'continuousHotspots', 32)],
        ['sparks', makePool(this.scene, 'continuousSparks', 192)],
        ['wisps', makePool(this.scene, 'continuousWisps', 64)],
      ]);
      this.impactPools.hotspots.mesh.renderOrder = 1;
      this.impactPools.sparks.mesh.renderOrder = 2;
      this.impactPools.wisps.mesh.renderOrder = 3;
    }
    if (!this.impactPools) return;
    const indices = { hotspots: 0, sparks: 0, wisps: 0 };
    const write = (name, position, rotation, scale, color, opacity) => {
      const pool = this.impactPools[name], index = indices[name]++;
      this.dummy.position.copy(position); this.dummy.quaternion.copy(rotation); this.dummy.scale.copy(scale); this.dummy.updateMatrix();
      pool.mesh.setMatrixAt(index, this.dummy.matrix); pool.mesh.setColorAt(index, color);
      pool.mesh.geometry.getAttribute('instanceAlpha').setX(index, opacity);
    };
    const white = new THREE.Color('#ffffff'), orange = new THREE.Color('#ff982f'), smoke = new THREE.Color('#70645a');
    const eye = camera?.getWorldPosition(new THREE.Vector3());
    for (const record of records) {
      const impact = record.impact, { position, rotation, normal } = impact;
      const visualScale = eye ? clamp(eye.distanceTo(position) / 6, 1, 3.5) : 1;
      impact.visualScale = visualScale;
      write('hotspots', position, rotation, new THREE.Vector3().setScalar(impact.hotspotSize * visualScale), white, this.reducedMotion ? .3 : impact.kind === 'surface' ? .9 : .65);
      if (this.reducedMotion) continue;
      let hash = 2166136261;
      for (const char of String(record.actorId)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
      const phase = (hash >>> 0) / 4294967296;
      for (let i = 0; i < 6; i++) {
        const t = (this.effectTime / .18 + phase + i / 6) % 1;
        const angle = (phase + i * .618) * Math.PI * 2;
        const local = new THREE.Vector3(Math.cos(angle) * (.012 + t * .045), Math.sin(angle) * (.012 + t * .045) - t * t * .015, .005 + t * .06).multiplyScalar(visualScale);
        const sparkPosition = position.clone().add(local.applyQuaternion(rotation));
        const direction = local.clone().normalize();
        write('sparks', sparkPosition, new THREE.Quaternion().setFromUnitVectors(Y, direction), new THREE.Vector3(.012, .025 + .025 * (1 - t), .012).multiplyScalar(visualScale), orange, .9 * (1 - t * .6));
      }
      for (let i = 0; i < 2; i++) {
        const t = (this.effectTime / .65 + phase + i / 2) % 1;
        const offset = new THREE.Vector3((i ? 1 : -1) * .012, .015 + t * .08, .01 + t * .035).multiplyScalar(visualScale).applyQuaternion(rotation);
        write('wisps', position.clone().add(offset), rotation, new THREE.Vector3().setScalar((.05 + t * .05) * visualScale), smoke, .18 * (1 - t));
      }
    }
    for (const [name, pool] of Object.entries(this.impactPools)) {
      pool.mesh.count = indices[name]; pool.mesh.instanceMatrix.needsUpdate = true; pool.mesh.instanceColor.needsUpdate = true;
      pool.mesh.geometry.getAttribute('instanceAlpha').needsUpdate = true;
    }
  }

  particlePose(name, p) {
    const position = p.origin.clone(), rotation = p.rotation?.clone() || new THREE.Quaternion();
    if (p.velocity) position.addScaledVector(p.velocity, p.age);
    if (p.kind === 'chip') position.y -= 1.2 * p.age * p.age;
    if (name === 'casings') {
      position.y -= p.gravity * p.age * p.age;
      rotation.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(p.spin.x * p.age, p.spin.y * p.age, p.spin.z * p.age)));
    }
    return { position, rotation };
  }

  render(camera) {
    const pools = [...Object.entries(this.pools || {}), ...(this.continuousPool ? [['beams', this.continuousPool]] : [])];
    for (const [name, pool] of pools) {
      const alpha = pool.mesh.geometry.getAttribute('instanceAlpha');
      let index = 0;
      const write = (position, rotation, scale, color, opacity) => {
        this.dummy.position.copy(position); this.dummy.quaternion.copy(rotation); this.dummy.scale.copy(scale); this.dummy.updateMatrix();
        pool.mesh.setMatrixAt(index, this.dummy.matrix); pool.mesh.setColorAt(index, color); alpha.setX(index, opacity); index++;
      };
      for (const p of pool.particles) {
        if (!p) continue;
        if (name === 'beams') {
          const from = p.path.points[0], to = p.path.endpoint, vector = to.clone().sub(from);
          if (vector.lengthSq() > 1e-16) {
            const position = from.clone().add(to).multiplyScalar(.5), rotation = new THREE.Quaternion().setFromUnitVectors(Y, vector.clone().normalize());
            const fade = this.reducedMotion ? .35 : .8 * (1 - p.age / p.lifetime);
            if (!this.reducedMotion) write(position, rotation, new THREE.Vector3(p.width * .9, vector.length(), p.width * .9), p.color, fade * .5);
            write(position, rotation, new THREE.Vector3(p.width * (this.reducedMotion ? .35 : .32), vector.length(), p.width * (this.reducedMotion ? .35 : .32)), p.color.clone().lerp(new THREE.Color('#ffffff'), .75), fade);
          }
          continue;
        }
        if (name === 'tracers') {
          const { head, tail } = streakRange(p);
          let start = 0;
          p.path.lengths.forEach((length, i) => {
            const a = Math.max(tail, start), b = Math.min(head, start + length);
            if (b > a + 1e-8) {
              const from = pointAt(p.path, a), to = pointAt(p.path, b), vector = to.clone().sub(from);
              write(from.add(to).multiplyScalar(.5), new THREE.Quaternion().setFromUnitVectors(Y, vector.clone().normalize()), new THREE.Vector3(p.width, vector.length() / 2, p.width), p.color, .87);
            }
            start += length;
          });
          continue;
        }
        const { position, rotation } = this.particlePose(name, p), progress = p.age / p.lifetime;
        if (name === 'energyImpacts') write(position, rotation, new THREE.Vector3().setScalar(p.size), p.color, (this.reducedMotion ? .25 : .72) * (1 - progress));
        else if (name === 'casings') write(position, rotation, new THREE.Vector3(p.size[0], p.size[1], p.size[0]), p.color, 1 - clamp((progress - .6) / .4, 0, 1));
        else if (name === 'smoke') write(position, rotation, new THREE.Vector3().setScalar(p.size * (1 + progress * 2.1)), p.color, .16 * (1 - progress));
        else {
          const mark = p.kind === 'mark';
          if (!mark && camera) rotation.copy(camera.quaternion);
          write(position, rotation, new THREE.Vector3().setScalar(p.size * (mark || p.kind === 'chip' ? 1 : 1 + progress)), p.color, (mark ? this.reducedMotion ? .28 : .52 : .32) * (1 - progress));
        }
      }
      pool.mesh.count = index;
      pool.mesh.instanceMatrix.needsUpdate = true;
      pool.mesh.instanceColor.needsUpdate = true;
      alpha.needsUpdate = true;
    }
  }

  inspect() {
    const result = { pending: this.pending.length, capacities: { ...CAPACITIES, continuousBeams: CONTINUOUS_CAPACITY }, counts: {}, tracers: [], casings: [], smoke: [], impacts: [], beams: [], energyImpacts: [], continuousBeams: [...this.continuousBeams.values()].filter(p => p.path).map(p => ({ actorId: p.actorId, weaponId: p.weaponId, source: p.source, start: p.path.points[0].toArray(), origin: p.path.origin.toArray(), endpoint: p.path.endpoint.toArray(), join: p.path.join?.toArray() || null, bridged: p.path.bridged, length: p.path.length, width: p.width, color: '#' + p.color.getHexString(), blockedByMuzzle: Boolean(p.beam.blockedByMuzzle), contact: p.beam.contact ? { ...p.beam.contact } : null })) };
    result.continuousImpactCounts = Object.fromEntries(['hotspots', 'sparks', 'wisps'].map(name => [name, this.impactPools?.[name].mesh.count || 0]));
    result.continuousImpacts = [...this.continuousBeams.values()].filter(p => p.impact).map(p => ({ actorId: p.actorId, weaponId: p.weaponId, source: p.source, kind: p.impact.kind, position: p.impact.position.toArray(), normal: p.impact.normal.toArray(), endpoint: p.path.endpoint.toArray(), contact: { ...p.impact.contact }, sparkCount: this.reducedMotion ? 0 : 6, smokeCount: this.reducedMotion ? 0 : 2, hotspotSize: p.impact.hotspotSize * (p.impact.visualScale || 1), visualScale: p.impact.visualScale || 1, reducedMotion: this.reducedMotion }));
    for (const name of ['tracers', 'casings', 'smoke', 'impacts', 'beams', 'energyImpacts']) {
      result[name] = (this.pools?.[name].particles || []).filter(Boolean).map(p => {
        if (name === 'beams') return { source: p.source, weaponId: p.weaponId, start: p.path.points[0].toArray(), endpoint: p.path.endpoint.toArray(), color: '#' + p.color.getHexString(), width: p.width, lifetime: p.lifetime, age: p.age, bridged: p.path.bridged, length: p.path.length, headDistance: p.path.length, tailDistance: 0 };
        if (name === 'tracers') {
          const { head, tail } = streakRange(p);
          return { source: p.source, weaponId: p.weaponId, actorId: p.actorId, attackId: p.attackId, eventId: p.eventId, contact: p.contact ? { ...p.contact } : null, origin: p.path.origin.toArray(), start: p.path.points[0].toArray(), join: p.path.join?.toArray() || null,
            endpoint: p.path.endpoint.toArray(), head: pointAt(p.path, head).toArray(), tail: pointAt(p.path, tail).toArray(), headDistance: head, tailDistance: tail,
            length: p.path.length, age: p.age, duration: p.duration, bridged: p.path.bridged };
        }
        if (name === 'energyImpacts') return { source: p.source, weaponId: p.weaponId, start: p.path.points[0].toArray(), endpoint: p.path.endpoint.toArray(), color: '#' + p.color.getHexString(), width: p.width, lifetime: p.lifetime, age: p.age, bridged: p.path.bridged, length: p.path.length, headDistance: p.path.length, tailDistance: 0, position: p.origin.toArray(), contact: p.contact ? { ...p.contact } : null };
        const pose = this.particlePose(name, p);
        return { source: p.source, weaponId: p.weaponId, actorId: p.actorId, attackId: p.attackId, eventId: p.eventId, kind: p.kind, color: p.color ? '#' + p.color.getHexString() : undefined, size: Array.isArray(p.size) ? [...p.size] : p.size, position: pose.position.toArray(), origin: p.origin.toArray(), quaternion: pose.rotation.toArray(), normal: p.normal?.toArray(), contact: p.contact ? { ...p.contact } : null, age: p.age, lifetime: p.lifetime };
      });
      result.counts[name] = result[name].length;
    }
    return result;
  }

  clear() {
    this.setBeams([]);
    this.pending.length = 0;
    if (this.pools) for (const pool of Object.values(this.pools)) { pool.particles.length = 0; pool.mesh.count = 0; }
  }

  dispose() {
    if (this.disposed) return;
    this.clear();
    if (this.continuousPool) {
      const { mesh } = this.continuousPool;
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
      this.continuousPool = null;
    }
    if (this.impactPools) for (const pool of Object.values(this.impactPools)) {
      pool.mesh.removeFromParent(); pool.mesh.geometry.dispose(); pool.mesh.material.dispose(); pool.mesh.dispose();
    }
    this.impactPools = null;
    if (this.pools) for (const pool of Object.values(this.pools)) {
      pool.mesh.removeFromParent(); pool.mesh.geometry.dispose(); pool.mesh.material.dispose(); pool.mesh.dispose();
    }
    this.pools = null;
    this.disposed = true;
  }
}
