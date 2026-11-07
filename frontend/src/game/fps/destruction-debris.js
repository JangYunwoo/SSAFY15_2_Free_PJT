import * as THREE from 'three';
import { destructionLayout, triangulatePolygon } from './destruction.js';
import { solidSurfaceHeight } from './solid-surface.js';

const MAX_DEBRIS = 64;
const STEP = 1 / 120;
const vertex = new THREE.Vector3();

function randomFor(key) {
  let state = 2166136261;
  for (const char of String(key)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}

function wedgeGeometry(points, axis, u, v, thickness) {
  const center = [points.reduce((sum, point) => sum + point[0], 0) / 3, points.reduce((sum, point) => sum + point[1], 0) / 3];
  const vertices = [];
  for (const side of [-1, 1]) for (const point of points) {
    const vertex = { x: 0, y: 0, z: 0 };
    vertex[u] = point[0] - center[0]; vertex[v] = point[1] - center[1]; vertex[axis] = side * thickness / 2;
    vertices.push(vertex.x, vertex.y, vertex.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const indices = [0, 2, 1, 3, 4, 5, 0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
  if (axis === 'y') for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, center };
}

export class DestructionDebris {
  constructor({ reducedMotion = false, solids = [], supports = () => true, onLanding = () => {} } = {}) {
    this.reducedMotion = reducedMotion;
    this.fragments = [];
    this.solids = solids;
    this.supports = supports;
    this.onLanding = onLanding;
    this.accumulator = 0;
  }

  emit(model, holes, epoch) {
    const layout = destructionLayout(model.solid), original = model.originals[0];
    if (this.reducedMotion || !layout || !original?.parent) return;
    const { axis, u, v } = layout;
    const extent = { x: 'width', y: 'height', z: 'depth' };
    for (const hole of holes) {
      const polygon = hole.polygon;
      if (!Array.isArray(polygon) || polygon.length < 3) continue;
      const random = randomFor(`${model.solid.id}:${hole.cell}:${epoch}`);
      for (const [index, face] of triangulatePolygon(polygon).entries()) {
        const { geometry, center: centroid } = wedgeGeometry(face.map(index => polygon[index]), axis, u, v, Math.min(.16, model.solid[extent[axis]]));
        geometry.computeBoundingSphere();
        const material = (model.interior || original.material).clone();
        material.flatShading = true;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position[axis] = model.solid[axis]; mesh.position[u] = centroid[0]; mesh.position[v] = centroid[1];
        mesh.castShadow = true; mesh.receiveShadow = true;
        original.parent.add(mesh);
        const velocity = new THREE.Vector3((random() - .5) * 1.2, .8 + random() * 1.4, (random() - .5) * 1.2);
        velocity[axis] += (random() < .5 ? -1 : 1) * (1 + random());
        const spin = new THREE.Vector3((random() - .5) * 9, (random() - .5) * 9, (random() - .5) * 9);
        this.fragments.push({ mesh, velocity, spin, origin: mesh.position.clone(), solidId: model.solid.id, solidKind: model.solid.kind, size: geometry.boundingSphere?.radius > .25 ? 'large' : 'small', landed: false, cell: hole.cell, index, age: 0, phase: 'flying', supportTop: null, restAge: 0, bounced: false });
        if (this.fragments.length > MAX_DEBRIS) this.remove(this.fragments.shift());
      }
    }
  }

  remove(fragment) {
    fragment.mesh.removeFromParent();
    fragment.mesh.geometry.dispose();
    fragment.mesh.material.dispose();
  }

  update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.accumulator += dt;
    while (this.accumulator + 1e-10 >= STEP) {
      this.accumulator -= STEP;
      this.step();
    }
  }

  step() {
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const fragment = this.fragments[i];
      fragment.age += STEP;
      if (fragment.phase === 'resting') {
        fragment.restAge += STEP;
        fragment.mesh.material.opacity = Math.max(0, Math.min(1, 1 - (fragment.restAge - .65) / .55));
        if (fragment.restAge >= 1.2) { this.remove(fragment); this.fragments.splice(i, 1); }
        continue;
      }
      if (fragment.age >= 8) { this.remove(fragment); this.fragments.splice(i, 1); continue; }
      const mesh = fragment.mesh, previousY = mesh.position.y;
      mesh.position.addScaledVector(fragment.velocity, STEP);
      mesh.position.y -= 4.9 * STEP * STEP;
      fragment.velocity.y -= 9.8 * STEP;
      mesh.rotation.x += fragment.spin.x * STEP;
      mesh.rotation.y += fragment.spin.y * STEP;
      mesh.rotation.z += fragment.spin.z * STEP;
      mesh.updateMatrix();
      const positions = mesh.geometry.attributes.position;
      let bottom = Infinity;
      for (let n = 0; n < positions.count; n++) {
        vertex.fromBufferAttribute(positions, n).applyMatrix4(mesh.matrix);
        bottom = Math.min(bottom, vertex.y);
      }
      const previousBottom = bottom + previousY - mesh.position.y;
      let top = -Infinity;
      for (const solid of this.solids) {
        if (solid.id === fragment.solidId) continue;
        const surface = solidSurfaceHeight(solid, mesh.position.x, mesh.position.z);
        if (surface !== null &&
            previousBottom >= surface - .05 && bottom <= surface && fragment.velocity.y < 0 && this.supports(solid, mesh.position)) top = Math.max(top, surface);
      }
      if (top > -Infinity) {
        mesh.position.y += top - bottom;
        fragment.supportTop = top;
        if (!fragment.landed) {
          fragment.landed = true;
          this.onLanding({ position: { x: mesh.position.x, y: top, z: mesh.position.z }, solidKind: fragment.solidKind, size: fragment.size });
        }
        if (!fragment.bounced && fragment.velocity.y < -1) {
          fragment.bounced = true;
          fragment.velocity.y *= -.2;
          fragment.velocity.x *= .45; fragment.velocity.z *= .45;
          fragment.spin.multiplyScalar(.25);
        } else {
          fragment.phase = 'resting';
          mesh.material.transparent = true;
        }
      }
    }
  }

  clear() { for (const fragment of this.fragments) this.remove(fragment); this.fragments.length = 0; this.accumulator = 0; }
  dispose() { this.clear(); }
  inspect() { return { count: this.fragments.length, chunks: this.fragments.map(({ mesh, origin, solidId, cell, index, age, phase, supportTop }) => ({ solidId, cell, index, position: mesh.position.toArray(), origin: origin.toArray(), age, phase, supportTop, opacity: mesh.material.opacity })) }; }
}
