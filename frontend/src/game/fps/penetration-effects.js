import * as THREE from 'three';

export const PENETRATION_CAPACITIES = Object.freeze({ marks: 96, chips: 192, dust: 96, events: 512 });
const Z = new THREE.Vector3(0, 0, 1);
const point = value => value && ['x', 'y', 'z', 'nx', 'ny', 'nz'].every(key => Number.isFinite(value[key]))
  && Number.isFinite(Math.hypot(value.nx, value.ny, value.nz)) && Math.hypot(value.nx, value.ny, value.nz) > 1e-6;

function pool(scene, kind, capacity) {
  const geometry = kind === 'chips' ? new THREE.TetrahedronGeometry(.5) : new THREE.PlaneGeometry(1, 1);
  geometry.setAttribute('instanceAlpha', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  geometry.setAttribute('instanceHeat', new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float instanceAlpha; attribute float instanceHeat;
      varying vec2 vUv; varying vec3 vColor; varying float vAlpha; varying float vHeat;
      void main() {
        vUv = uv; vColor = instanceColor; vAlpha = instanceAlpha; vHeat = instanceHeat;
        ${kind === 'dust' ? `vec4 center = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        center.xy += position.xy * vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
        gl_Position = projectionMatrix * center;` : 'gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);'}
      }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vColor; varying float vAlpha; varying float vHeat;
      void main() {
        ${kind === 'marks' ? `vec2 p = (vUv - vec2(0.5)) * 2.0;
        float angle = atan(p.y, p.x);
        float rough = 0.06 * sin(angle * 9.0) + 0.04 * sin(angle * 17.0 + 0.8);
        float radius = length(p) + rough;
        float edge = 1.0 - smoothstep(0.77, 0.98, radius);
        float cavity = 1.0 - smoothstep(0.34, 0.53, radius);
        float bevel = (1.0 - smoothstep(0.51, 0.78, radius)) * (1.0 - cavity);
        float light = 0.56 + 0.44 * max(0.0, dot(normalize(p + vec2(0.001)), normalize(vec2(-0.5, 1.0))));
        vec3 color = mix(vColor * 0.38, vColor * light, bevel);
        color = mix(color, vec3(0.018, 0.014, 0.012), cavity);
        float hotRim = (1.0 - smoothstep(0.08, 0.21, abs(radius - 0.48))) * vHeat;
        color = mix(color, vec3(1.0, 0.39, 0.045), hotRim);
        gl_FragColor = vec4(color, vAlpha * edge);`
    : kind === 'dust' ? `float radius = length(vUv - vec2(0.5)) * 2.0;
        float edge = pow(max(0.0, 1.0 - radius), 1.8);
        gl_FragColor = vec4(vColor, vAlpha * edge);`
    : 'gl_FragColor = vec4(vColor, vAlpha);'}
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = `fps-penetration-${kind}`;
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  scene.add(mesh);
  return { mesh, records: [] };
}

export class PenetrationEffects {
  constructor(scene, { reducedMotion = false } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.pools = null;
    this.seen = new Set();
    this.epoch = undefined;
    this.disposed = false;
    this.dummy = new THREE.Object3D();
  }

  syncEpoch(epoch) {
    if (!Number.isSafeInteger(epoch)) return true;
    if (this.epoch !== undefined && epoch < this.epoch) return false;
    if (this.epoch !== epoch) { this.clear(); this.epoch = epoch; }
    return true;
  }

  consume(events, { epoch, source = 'local' } = {}) {
    if (this.disposed || !this.syncEpoch(epoch)) return;
    for (const event of events) {
      if (event?.type !== 'shot' || !['lmg', 'laser_lmg'].includes(event.weaponId) || event.blockedByMuzzle || !this.syncEpoch(event.epoch)) continue;
      const crossings = event.penetrations;
      if (!Array.isArray(crossings) || crossings.length !== 1) continue;
      const crossing = crossings[0];
      if (!crossing || typeof crossing.solidId !== 'string' || !Number.isFinite(crossing.thickness) || crossing.thickness <= 0 || !point(crossing.entry) || !point(crossing.exit)) continue;
      const key = Number.isSafeInteger(event.eventId) ? `event:${event.eventId}` : `${event.actorId}:${event.attackId}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      if (this.seen.size > PENETRATION_CAPACITIES.events) this.seen.delete(this.seen.values().next().value);
      this.pools ??= Object.fromEntries(['marks', 'chips', 'dust'].map(kind => [kind, pool(this.scene, kind, PENETRATION_CAPACITIES[kind])]));
      for (const side of ['entry', 'exit']) {
        const contact = crossing[side], length = Math.hypot(contact.nx, contact.ny, contact.nz);
        const normal = new THREE.Vector3(contact.nx / length, contact.ny / length, contact.nz / length);
        const origin = new THREE.Vector3(contact.x, contact.y, contact.z).addScaledVector(normal, .007);
        const rotation = new THREE.Quaternion().setFromUnitVectors(Z, normal);
        const energy = event.weaponId === 'laser_lmg';
        const identity = { actorId: event.actorId, attackId: event.attackId, eventId: event.eventId, weaponId: event.weaponId, source, side, solidId: crossing.solidId };
        this.add('marks', { ...identity, origin, normal, rotation, age: 0, size: side === 'entry' ? .22 : .29,
          color: new THREE.Color(energy ? '#866e55' : '#c7ad88'), energy });
        if (this.reducedMotion) continue;
        const count = side === 'entry' ? 3 : 5;
        for (let i = 0; i < count; i++) {
          const angle = i * 2.399 + (event.attackId || 0) * .37;
          const velocity = new THREE.Vector3(Math.cos(angle) * .6, Math.sin(angle) * .6, .8 + i * .15).applyQuaternion(rotation);
          this.add('chips', { ...identity, origin, normal, rotation, age: 0, velocity, lifetime: .38 + i * .035,
            size: .025 + i * .004, color: new THREE.Color(energy ? '#f5ac59' : '#b99e7b') });
        }
        for (let i = 0; i < 2; i++) this.add('dust', { ...identity, origin, normal, rotation, age: 0,
          velocity: new THREE.Vector3((i ? 1 : -1) * .09, .07 + i * .04, .16 + i * .08).applyQuaternion(rotation),
          lifetime: .58 + i * .13, size: .16 + i * .05, color: new THREE.Color(energy ? '#80715f' : '#d8c6a7') });
      }
    }
    this.render();
  }

  add(kind, record) {
    const records = this.pools[kind].records;
    if (records.length === PENETRATION_CAPACITIES[kind]) records.shift();
    records.push(record);
  }

  removeOpenMarks(destruction) {
    if (!this.pools) return;
    this.pools.marks.records = this.pools.marks.records.filter(mark => !destruction.overlapsHole(mark.solidId, mark.origin, mark.size / 2));
  }

  update(dt, { epoch } = {}) {
    if (this.disposed || !this.syncEpoch(epoch)) return;
    if (Number.isFinite(dt) && dt > 0 && this.pools) {
      for (const [kind, pool] of Object.entries(this.pools)) {
        for (const record of pool.records) record.age = Math.min(10, record.age + dt);
        if (kind !== 'marks') pool.records = pool.records.filter(record => record.age < record.lifetime);
      }
    }
    this.render();
  }

  pose(kind, record) {
    const position = record.origin.clone(), rotation = record.rotation.clone();
    if (record.velocity) position.addScaledVector(record.velocity, record.age);
    if (kind === 'chips') {
      const fall = new THREE.Vector3(0, -1.4 * record.age * record.age, 0);
      if (fall.dot(record.normal) < 0) fall.addScaledVector(record.normal, -fall.dot(record.normal));
      position.add(fall);
      rotation.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(record.age * 8, record.age * 5, record.age * 3)));
    }
    return { position, rotation };
  }

  render() {
    if (!this.pools) return;
    for (const [kind, pool] of Object.entries(this.pools)) {
      const alpha = pool.mesh.geometry.getAttribute('instanceAlpha'), heat = pool.mesh.geometry.getAttribute('instanceHeat');
      const records = this.reducedMotion && kind !== 'marks' ? [] : pool.records;
      records.forEach((record, index) => {
        const { position, rotation } = this.pose(kind, record);
        const progress = kind === 'marks' ? 0 : record.age / record.lifetime;
        this.dummy.position.copy(position); this.dummy.quaternion.copy(rotation);
        this.dummy.scale.setScalar(record.size * (kind === 'dust' ? 1 + progress * 2 : 1));
        this.dummy.updateMatrix();
        pool.mesh.setMatrixAt(index, this.dummy.matrix); pool.mesh.setColorAt(index, record.color);
        alpha.setX(index, kind === 'marks' ? 1 : (kind === 'dust' ? .4 : 1) * (1 - progress));
        heat.setX(index, this.reducedMotion || !record.energy ? 0 : Math.max(0, 1 - record.age / .7) * (.75 + .25 * Math.cos(record.age * 30)));
      });
      pool.mesh.count = records.length;
      pool.mesh.instanceMatrix.needsUpdate = true; pool.mesh.instanceColor.needsUpdate = true;
      alpha.needsUpdate = true; heat.needsUpdate = true;
    }
  }

  inspect() {
    const result = { epoch: this.epoch, capacities: { ...PENETRATION_CAPACITIES }, seenEvents: this.seen.size, counts: {} };
    for (const kind of ['marks', 'chips', 'dust']) {
      result[kind] = (this.pools?.[kind].records || []).map(record => ({
        actorId: record.actorId, attackId: record.attackId, eventId: record.eventId, weaponId: record.weaponId, source: record.source, solidId: record.solidId, side: record.side,
        position: this.pose(kind, record).position.toArray(), origin: record.origin.toArray(), normal: record.normal.toArray(), quaternion: record.rotation.toArray(), size: record.size, age: record.age,
        heat: this.reducedMotion || !record.energy ? 0 : Math.max(0, 1 - record.age / .7) * (.75 + .25 * Math.cos(record.age * 30)),
      }));
      result.counts[kind] = this.pools?.[kind].mesh.count || 0;
    }
    return result;
  }

  clear() {
    this.seen.clear();
    this.epoch = undefined;
    if (this.pools) for (const pool of Object.values(this.pools)) { pool.records.length = 0; pool.mesh.count = 0; }
  }

  dispose() {
    if (this.disposed) return;
    this.clear();
    if (this.pools) for (const { mesh } of Object.values(this.pools)) {
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
    }
    this.pools = null;
    this.disposed = true;
  }
}
