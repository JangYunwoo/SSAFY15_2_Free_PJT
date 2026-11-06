import * as THREE from 'three';
import { solidSurfaceHeight } from './solid-surface.js';
import { PROJECTILE_LIMITS } from './core.js';

const forward = new THREE.Vector3(0, 0, -1);

export class ProjectileViews {
  constructor(scene, { reducedMotion = false, solids = [] } = {}) {
    this.scene = scene;
    this.reducedMotion = reducedMotion;
    this.surfaces = solids;
    this.embedded = [];
    this.seen = new Set();
    this.models = new Map();
    this.trails = new Map();
    this.endedTrails = new Set();
    this.epoch = undefined;
    this.resources = new Set();
    this.counts = { bounce: 0, impact: 0, explosion: 0 };
    const geometry = (name, value) => { this[name] = value; this.resources.add(value); };
    geometry('shaft', new THREE.CylinderGeometry(.005, .005, .57, 8));
    geometry('tip', new THREE.ConeGeometry(.025, .08, 4));
    geometry('fletching', new THREE.BoxGeometry(.046, .003, .065));
    geometry('disc', new THREE.LatheGeometry([[.108,-.0145],[.16,-.0145],[.16,.0145],[.108,.0145],[.108,-.0145]].map(point => new THREE.Vector2(...point)), 48));
    geometry('outerRing', new THREE.TorusGeometry(.155, .004, 6, 48));
    geometry('innerRing', new THREE.TorusGeometry(.11, .003, 6, 40));
    geometry('bomb', new THREE.SphereGeometry(.11, 20, 12));
    geometry('cap', new THREE.CylinderGeometry(.032, .032, .034, 16));
    geometry('fuse', new THREE.CylinderGeometry(.006, .006, .035, 8));
    geometry('spark', new THREE.SphereGeometry(.008, 8, 6));
    this.materials = Object.fromEntries(Object.entries({ wood: '#a67542', brass: '#d5a85f', jade: '#559c83', cord: '#ddd0a9', fuse: '#ffe09c' }).map(([name, color]) => {
      const material = new THREE.MeshStandardMaterial({ color, roughness: .4, metalness: name === 'brass' ? .7 : .15, ...(name === 'fuse' ? { emissive: color, emissiveIntensity: .65 } : {}) });
      this.resources.add(material);
      return [name, material];
    }));
    geometry('contactRing', new THREE.RingGeometry(.55, 1, 32));
    this.trailMaterials = Object.fromEntries(['arrow', 'disc'].map(kind => {
      const material = new THREE.LineBasicMaterial({ color: kind === 'arrow' ? '#e3dfc5' : '#e4be75', transparent: true, opacity: kind === 'arrow' ? .18 : .3, depthTest: true, depthWrite: false });
      this.resources.add(material);
      return [kind, material];
    }));
    const makeTexture = kind => {
      const size = 64, pixels = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const u = (x - 31.5) / 31.5, v = (y - 31.5) / 31.5;
        const angle = Math.atan2(v, u), distance = Math.hypot(u, v);
        const edge = 0.72 + .12 * Math.sin(angle * 5 + 1) + .08 * Math.sin(angle * 9 - .4) + .05 * Math.cos(angle * 13);
        const grain = .5 + .25 * Math.sin(x * .41 + Math.sin(y * .27) * 2) + .25 * Math.sin(y * .53 + Math.cos(x * .23) * 3);
        const density = Math.max(0, 1 - distance / edge);
        const alpha = kind === 'dust' ? Math.max(0, 1 - Math.abs(distance - .77) / .23) * (.3 + .7 * grain) : kind === 'smoke' ? Math.pow(density, .65) * (.3 + .7 * grain) : Math.pow(density, .48) * (.65 + .35 * grain);
        const i = (y * size + x) * 4;
        if (kind === 'fire') {
          pixels[i] = 255; pixels[i + 1] = Math.round(90 + 165 * density); pixels[i + 2] = Math.round(20 + 180 * density);
        } else pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
        pixels[i + 3] = Math.round(255 * alpha);
      }
      const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearFilter;
      texture.needsUpdate = true; this.resources.add(texture); return texture;
    };
    const textures = { fire: makeTexture('fire'), smoke: makeTexture('smoke'), dust: makeTexture('dust') };
    this.effects = Array.from({ length: 16 }, () => {
      const group = new THREE.Group(); group.visible = false; scene.add(group);
      const layers = ['flash', 'fire', 'fire', 'smoke', 'smoke', 'smoke', 'smoke', 'debris', 'debris', 'debris', 'debris', 'debris', 'debris', 'debris', 'debris', 'ring'].map((name, i) => {
        const color = name === 'smoke' ? '#81776d' : name === 'debris' ? (i % 2 ? '#ffd079' : '#80c8a4') : name === 'fire' ? '#ffffff' : '#ffe0a0';
        const material = name === 'ring'
          ? new THREE.MeshBasicMaterial({ map: textures.dust, color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, depthTest: true })
          : new THREE.SpriteMaterial({ map: textures[name === 'smoke' ? 'smoke' : 'fire'], color, transparent: true, opacity: 0, depthWrite: false, depthTest: true });
        this.resources.add(material);
        const sprite = name === 'ring' ? new THREE.Mesh(this.contactRing, material) : new THREE.Sprite(material);
        sprite.name = name; group.add(sprite); return sprite;
      });
      return { mesh: group, layers, age: 0, lifetime: 0, radius: 0, type: '' };
    });
    this.effectCursor = 0;
  }
  create(kind) {
    const root = new THREE.Group();
    root.name = `fps-projectile-${kind}`;
    const add = (geometry, material) => { const mesh = new THREE.Mesh(this[geometry], this.materials[material]); root.add(mesh); return mesh; };
    if (kind === 'arrow') {
      add('shaft', 'wood').rotation.x = Math.PI / 2;
      const tip = add('tip', 'brass'); tip.rotation.x = -Math.PI / 2; tip.position.z = -.325;
      for (const angle of [0, Math.PI / 2]) { const tail = add('fletching', 'jade'); tail.rotation.z = angle; tail.position.z = .23; }
    } else if (kind === 'disc') {
      add('disc', 'jade');
      for (const name of ['outerRing', 'innerRing']) { const ring = add(name, 'brass'); ring.rotation.x = Math.PI / 2; }
    } else {
      add('bomb', 'jade');
      const cap = add('cap', 'brass'); cap.position.y = .108;
      const fuse = add('fuse', 'cord'); fuse.position.set(.004, .14, 0); fuse.rotation.z = -.25;
      const spark = add('spark', 'fuse'); spark.name = 'fuse'; spark.position.set(.008, .158, 0);
    }
    this.scene.add(root);
    return root;
  }
  removeTrail(id) {
    const trail = this.trails.get(id);
    if (!trail) return;
    trail.line.removeFromParent();
    trail.line.geometry.dispose();
    this.trails.delete(id);
  }
  sampleTrail(projectile) {
    if (this.reducedMotion || this.endedTrails.has(projectile.id) || !['arrow', 'disc'].includes(projectile.kind)) return;
    let trail = this.trails.get(projectile.id);
    if (!trail) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((projectile.kind === 'arrow' ? 6 : 8) * 3), 3));
      const line = new THREE.Line(geometry, this.trailMaterials[projectile.kind]);
      line.frustumCulled = false;
      line.name = `fps-projectile-trail-${projectile.kind}`;
      this.scene.add(line);
      trail = { line, points: [], kind: projectile.kind };
      this.trails.set(projectile.id, trail);
    }
    const point = new THREE.Vector3(projectile.position.x, projectile.position.y, projectile.position.z);
    if (!trail.points.length || trail.points.at(-1).position.distanceToSquared(point) > .000001) {
      trail.points.push({ position: point, age: 0 });
      const limit = projectile.kind === 'arrow' ? 6 : 8;
      if (trail.points.length > limit) trail.points.shift();
    }
    this.paintTrail(trail);
  }
  paintTrail(trail) {
    const geometry = trail.line.geometry, positions = geometry.getAttribute('position');
    trail.points.forEach((point, i) => positions.setXYZ(i, point.position.x, point.position.y, point.position.z));
    positions.needsUpdate = true;
    geometry.setDrawRange(0, trail.points.length);
    trail.line.visible = trail.points.length > 1;
  }
  setEpoch(epoch) {
    if (epoch === undefined) return;
    if (this.epoch !== undefined && epoch !== this.epoch) this.clear();
    this.epoch = epoch;
  }
  sync(projectiles = [], epoch, contactFrames = []) {
    this.setEpoch(epoch);
    for (const record of [...this.embedded]) {
      if (!record.targetType) continue;
      const frame = contactFrames.find(item => item.type === record.targetType && item.id === record.targetId);
      if (!frame || !frame.alive || frame.generation !== record.generation) { record.model.removeFromParent(); this.embedded.splice(this.embedded.indexOf(record), 1); continue; }
      if (!record.local) {
        const anchor = frame.hitAnchor(record.pose, record.contact);
        const projected = frame.projectContact?.(record.contact, record.incoming, anchor);
        if (frame.projectContact && !projected) {
          record.model.removeFromParent(); this.embedded.splice(this.embedded.indexOf(record), 1); continue;
        }
        if (projected) {
          record.model.position.copy(projected).addScaledVector(record.incoming, .02 - .365);
          record.model.updateMatrixWorld(true);
        }
        record.local = anchor.clone().invert().multiply(record.model.matrixWorld);
        record.part = anchor.userDataPart;
      }
      const matrix = frame.renderAnchor(record.part).clone().multiply(record.local);
      matrix.decompose(record.model.position, record.model.quaternion, record.model.scale);
      record.model.updateMatrixWorld(true);
    }
    const present = new Set();
    for (const projectile of projectiles.slice(0, PROJECTILE_LIMITS.world)) {
      present.add(projectile.id);
      let model = this.models.get(projectile.id);
      if (!model) { model = this.create(projectile.kind); this.models.set(projectile.id, model); }
      model.position.set(projectile.position.x, projectile.position.y, projectile.position.z);
      model.scale.setScalar(projectile.kind === 'arrow' ? 1 : Math.max(0, Math.min(1, projectile.ageTicks / 12)));
      model.userData.projectile = projectile;
      this.sampleTrail(projectile);
      if (projectile.kind === 'arrow') {
        const velocity = new THREE.Vector3(projectile.velocity.x, projectile.velocity.y, projectile.velocity.z);
        if (velocity.lengthSq() > 0) model.quaternion.setFromUnitVectors(forward, velocity.normalize());
      } else if (projectile.kind === 'disc') model.rotation.set(.12, projectile.ageTicks * .24, .06);
      else {
        const spark = model.getObjectByName('fuse');
        spark.scale.setScalar(1 + .4 * Math.sin(projectile.ageTicks * .9));
        spark.position.y = .128 + .03 * Math.max(0, Math.min(1, projectile.fuseRemaining / 1.35));
      }
    }
    for (const [id, model] of this.models) if (!present.has(id)) { model.removeFromParent(); this.models.delete(id); this.removeTrail(id); this.endedTrails.delete(id); }
  }
  consume(events, { epoch } = {}) {
    this.setEpoch(epoch);
    for (const event of events) {
      this.setEpoch(event.epoch);
      const type = event.type.replace('projectile-', '');
      if (!['bounce', 'impact', 'explosion'].includes(type)) continue;
      const key = event.eventId != null ? `event:${event.eventId}` : event.id != null ? `event:${event.id}` : event.projectileId != null ? `${event.projectileId}:${type}:${event.bounces ?? 0}` : null;
      if (key && this.seen.has(key)) continue;
      if (key) { this.seen.add(key); if (this.seen.size > 256) this.seen.delete(this.seen.values().next().value); }
      this.counts[type]++;
      if (type === 'impact' && this.models.has(event.projectileId)) { this.removeTrail(event.projectileId); this.endedTrails.add(event.projectileId); }
      const point = event.contactPoint || { x: event.x, y: event.y, z: event.z };
      const incoming = new THREE.Vector3(event.incoming?.x ?? 0, event.incoming?.y ?? 0, event.incoming?.z ?? -1).normalize();
      const normal = new THREE.Vector3(event.nx ?? 0, event.ny ?? 1, event.nz ?? 0).normalize();
      if (type === 'impact' && event.kind === 'arrow' && event.contactPoint && event.incoming) {
        const model = this.create('arrow'); model.quaternion.setFromUnitVectors(forward, incoming);
        model.position.set(point.x, point.y, point.z).addScaledVector(incoming, .02 - .365); model.updateMatrixWorld(true);
        this.embedded.push({ model, id: event.projectileId, targetType: event.targetType, targetId: event.targetId, generation: event.generation, pose: event.collisionPose, contact: point, incoming, age: 0, local: null });
        if (this.embedded.length > 24) this.embedded.shift().model.removeFromParent();
      }
      const effect = this.effects[this.effectCursor++ % this.effects.length];
      const ground = type === 'explosion' ? this.surfaces.map(surface => ({ top:solidSurfaceHeight(surface,point.x,point.z) })).filter(surface => surface.top !== null && point.y-surface.top>=-.05 && point.y-surface.top<=.5).sort((a,b)=>b.top-a.top)[0] : null;
      Object.assign(effect, { groundHeight: ground?.top ?? null, kind: event.kind, age: 0, lifetime: type === 'explosion' ? .9 : .28, radius: type === 'explosion' ? Math.min(1.25, (event.radius || 3) * .36) : .4, type, incoming, normal });
      effect.mesh.position.set(point.x, point.y, point.z); effect.mesh.visible = true;
      effect.layers.at(-1).quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), type === 'explosion' ? new THREE.Vector3(0, 1, 0) : normal);
      this.paint(effect);
    }
  }
  paint(effect) {
    const age = effect.age, explosion = effect.type === 'explosion';
    const normal = effect.normal, reflected = effect.incoming.clone().reflect(normal).normalize();
    const tangent = new THREE.Vector3().crossVectors(normal, reflected);
    if (tangent.lengthSq() < .0001) tangent.crossVectors(normal, Math.abs(normal.y) < .9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0));
    tangent.normalize();
    effect.layers.forEach((layer, i) => {
      const name = layer.name, smoke = name === 'smoke', debris = name === 'debris', ring = name === 'ring';
      let opacity = 0;
      if (this.reducedMotion) opacity = (explosion ? smoke && i === 3 : ring) ? .22 * (1 - age / effect.lifetime) : 0;
      else if (explosion) {
        if (name === 'flash') opacity = .95 * Math.max(0, 1 - age / .08);
        if (name === 'fire') opacity = .8 * Math.max(0, 1 - age / .28);
        if (smoke) opacity = .85 * Math.min(1, age / .1) * Math.min(1, Math.max(0, (effect.lifetime - age) / .5));
        if (debris) opacity = (i % 2 ? .85 : .35) * Math.max(0, 1 - age / .42);
        if (ring && effect.groundHeight !== null) opacity = .28 * Math.min(1, age / .06) * Math.max(0, 1 - age / .65);
      } else {
        if (effect.kind === 'arrow') {
          if (smoke && i < 5) opacity = .32 * Math.max(0, 1 - age / .28);
        } else {
          if (name === 'flash' || ring) opacity = .6 * Math.max(0, 1 - age / .18);
          if (debris) opacity = .85 * Math.max(0, 1 - age / .26);
        }
      }
      layer.material.opacity = opacity;
      layer.visible = opacity > 0;
      layer.position.set(0, 0, 0);
      if (ring) {
        layer.position.copy(explosion ? new THREE.Vector3(0, 1, 0) : normal).multiplyScalar(.005);
        if (explosion && effect.groundHeight !== null) layer.position.y = effect.groundHeight - effect.mesh.position.y + .008;
        layer.scale.setScalar(explosion ? .18 + age * 1.7 : .12 + age * .65);
        layer.material.color.set(explosion ? '#99877a' : '#ffe0a0');
      } else if (this.reducedMotion) {
        layer.scale.setScalar(explosion ? .55 : .2);
      } else if (explosion) {
        if (smoke) {
          const j = i - 3;
          layer.scale.set(.38 + age * (.5 + j * .04), .31 + age * .7, 1);
          layer.position.set((j - 1.5) * .26 + Math.sin(age * 5 + j) * age * .08, .12 + age * (.4 + j * .08) + (j % 2) * .12, (j % 2 ? .13 : -.1));
        } else if (name === 'fire') {
          layer.scale.set(i === 1 ? .48 + age : .36 + age * 1.2, i === 1 ? .58 + age : .4 + age * .8, 1);
          layer.position.set(i === 1 ? -.19 - age * .25 : .17 + age * .34, .1 + age * (i === 1 ? .5 : .22), i === 1 ? -.08 : .12);
        } else if (debris) {
          const j = i - 7, angle = j * Math.PI * 2 / 8;
          layer.scale.set(.055, .12, 1);
          layer.position.set(Math.cos(angle) * age * 2, age * (1.3 + (j % 3) * .35) - age * age * 2, Math.sin(angle) * age * 2);
        } else layer.scale.setScalar(.65 + age * 1.5);
      } else if (smoke) {
        layer.scale.setScalar(.12 + age * .55);
        layer.position.copy(normal).multiplyScalar(.015 + age * .18).addScaledVector(tangent, (i === 3 ? -1 : 1) * age * .25);
      } else if (debris) {
        const j = i - 7, spread = (j - 3.5) / 3.5;
        layer.scale.set(.035, .105, 1);
        layer.position.copy(reflected).multiplyScalar(age * (1.5 + (j % 3) * .25)).addScaledVector(tangent, spread * age * 1.2).addScaledVector(normal, .01 + age * .3);
      } else layer.scale.setScalar(.12 + age * .6);
      if (explosion && !this.reducedMotion) {
        const extent = effect.radius * 2;
        layer.scale.multiplyScalar(extent);
        if (!ring) layer.position.multiplyScalar(extent);
      }
    });
  }
  update(dt) {
    const delta = Math.max(0, Math.min(.05, dt));
    for (const record of [...this.embedded]) { record.age += delta; if (record.age >= 8) { record.model.removeFromParent(); this.embedded.splice(this.embedded.indexOf(record), 1); } }
    for (const trail of this.trails.values()) {
      for (const point of trail.points) point.age += delta;
      trail.points = trail.points.filter(point => point.age < .18);
      this.paintTrail(trail);
    }
    for (const effect of this.effects) if (effect.mesh.visible) {
      effect.age += delta; effect.mesh.visible = effect.age < effect.lifetime; if (effect.mesh.visible) this.paint(effect);
    }
  }
  inspect() {
    return { embeddedCount: this.embedded.length, embedded: this.embedded.map(record => ({ id: record.id, targetType: record.targetType, targetId: record.targetId, generation: record.generation, tip: new THREE.Vector3(0, 0, -.365).applyMatrix4(record.model.matrixWorld).toArray(), direction: forward.clone().applyQuaternion(record.model.quaternion).toArray(), contact: record.contact, age: record.age })),
      effects: this.effects.filter(effect => effect.mesh.visible).map(effect => ({ type: effect.type, phase: effect.type === 'explosion' && !effect.layers.some(layer => (layer.name === 'flash' || layer.name === 'fire') && layer.visible) ? 'smoke' : 'flash', age: effect.age, position: effect.mesh.position.toArray(), normal: effect.normal.toArray(), incoming: effect.incoming.toArray(), layers: effect.layers.filter(layer => layer.visible).map(layer => layer.name) })),
      count: this.models.size, activeEffects: this.effects.filter(effect => effect.mesh.visible).length, counts: { ...this.counts },
      objects: [...this.models].map(([id, model]) => ({ id, kind: model.userData.projectile.kind, position: model.position.toArray(), rotation: model.rotation.toArray().slice(0, 3), scale: model.scale.toArray(), meshes: model.children.length })) };
  }
  clear() {
    for (const model of this.models.values()) model.removeFromParent();
    this.models.clear();
    for (const id of this.trails.keys()) this.removeTrail(id);
    this.endedTrails.clear();
    for (const record of this.embedded) record.model.removeFromParent();
    this.embedded = []; this.seen.clear(); this.epoch = undefined;
    for (const effect of this.effects) effect.mesh.visible = false;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.clear();
    for (const effect of this.effects) effect.mesh.removeFromParent();
    for (const resource of this.resources) resource.dispose();
  }
}
