import * as THREE from 'three';
import { ArenaDestruction, destructionGeometry, destructionHoles, destructionLayout, pointInPolygon, subtractDestructionHoles, triangulatePolygon } from './destruction.js';
import { DestructionDebris } from './destruction-debris.js';

const dimensions = { x: 'width', y: 'height', z: 'depth' };

function meshGeometry(data) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.vertices, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geometry.addGroup(0, data.exteriorCount, 0);
  geometry.addGroup(data.exteriorCount, data.indices.length - data.exteriorCount, 1);
  geometry.computeVertexNormals();
  return geometry;
}

function clippedDecoration(box, surfaces, grid) {
  const vertices = [], indices = [];
  const low = box[grid.axis] - box[dimensions[grid.axis]] / 2, high = box[grid.axis] + box[dimensions[grid.axis]] / 2;
  const position = (point, depth) => { const p = { [grid.axis]: depth, [grid.u]: point[0], [grid.v]: point[1] }; return [p.x, p.y, p.z]; };
  const triangle = (a, b, c, reverse = false) => {
    const start = vertices.length / 3; vertices.push(...a, ...b, ...c);
    indices.push(start, start + (reverse ? 2 : 1), start + (reverse ? 1 : 2));
  };
  for (const { polygon } of surfaces) for (const face of triangulatePolygon(polygon)) {
    let clipped = face.map(index => polygon[index]);
    for (const [coordinate, axis] of [[0, grid.u], [1, grid.v]]) for (const sign of [-1, 1]) {
      const limit = box[axis] + sign * box[dimensions[axis]] / 2, next = [];
      for (let i = 0; i < clipped.length; i++) {
        const a = clipped[i], b = clipped[(i + 1) % clipped.length], insideA = sign * (a[coordinate] - limit) <= 0, insideB = sign * (b[coordinate] - limit) <= 0;
        if (insideA) next.push(a);
        if (insideA !== insideB) { const t = (limit - a[coordinate]) / (b[coordinate] - a[coordinate]); next.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]); }
      }
      clipped = next;
    }
    for (let i = 1; i < clipped.length - 1; i++) {
      triangle(position(clipped[0], high), position(clipped[i], high), position(clipped[i + 1], high), grid.axis === 'y');
      triangle(position(clipped[0], low), position(clipped[i], low), position(clipped[i + 1], low), grid.axis !== 'y');
    }
    for (let i = 0; i < clipped.length; i++) {
      const a = clipped[i], b = clipped[(i + 1) % clipped.length];
      triangle(position(a, low), position(b, low), position(b, high), grid.axis === 'y');
      triangle(position(a, low), position(b, high), position(a, high), grid.axis === 'y');
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), exteriorCount: indices.length };
}

export class DestructionView {
  constructor(solids, { reducedMotion = false, onLanding } = {}) {
    this.state = new ArenaDestruction(solids);
    this.models = new Map();
    this.debris = new DestructionDebris({ reducedMotion, solids, onLanding, supports: (solid, point) => {
      const model = this.models.get(solid.id), grid = destructionLayout(solid);
      return grid?.axis !== 'y' || !model?.holes.some(hole => pointInPolygon([point[grid.u], point[grid.v]], hole.polygon));
    } });
    this.epoch = undefined;
    this.initialized = false;
    this.animating = false;
  }

  register(solid, meshes) {
    if (!destructionLayout(solid)) return;
    this.models.set(solid.id, { solid, originals: meshes, replacements: [], holes: [] });
  }

  rebuild(id) {
    const model = this.models.get(id);
    if (!model) return;
    for (const mesh of model.replacements) { mesh.removeFromParent(); mesh.geometry.dispose(); }
    model.replacements = [];
    model.holes = destructionHoles(model.solid, this.state.cells(id));
    for (const original of model.originals) original.visible = !model.holes.length;
    if (!model.holes.length) return;
    const original = model.originals[0], grid = destructionLayout(model.solid), data = destructionGeometry(model.solid, this.state.cells(id));
    if (!model.interior) { model.interior = original.material.clone(); model.interior.color.multiplyScalar(.65); }
    const add = (geometry, parent, material) => {
      const mesh = new THREE.Mesh(meshGeometry(geometry), material);
      mesh.name = `fps-destruction-${id}`;
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh); model.replacements.push(mesh);
    };
    add(data, original.parent, [original.material, model.interior]);
    for (const decoration of model.originals.slice(1)) {
      decoration.geometry.computeBoundingBox();
      const bounds = decoration.geometry.boundingBox, size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3()).add(decoration.position);
      const box = { x: center.x, y: center.y, z: center.z, width: size.x, height: size.y, depth: size.z };
      const intersects = model.holes.some(hole => [grid.u, grid.v].every((axis, component) => {
        const values = hole.polygon.map(p => p[component]);
        return Math.min(...values) < box[axis] + box[dimensions[axis]] / 2 && Math.max(...values) > box[axis] - box[dimensions[axis]] / 2;
      }));
      if (!intersects) decoration.visible = true;
      else {
        const overhangs = subtractDestructionHoles(box, [model.solid], grid.axis).map(piece => {
          const x = piece[grid.u], y = piece[grid.v], w = piece[dimensions[grid.u]] / 2, h = piece[dimensions[grid.v]] / 2;
          return { polygon: [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]] };
        });
        add(clippedDecoration(box, [...data.surfaces, ...overhangs], grid), decoration.parent, decoration.material);
      }
    }
  }

  sync(state, epoch, { animate = true } = {}) {
    if (Number.isSafeInteger(epoch) && Number.isSafeInteger(this.epoch) && epoch < this.epoch) return;
    const sameEpoch = epoch === this.epoch;
    if (sameEpoch && state && state.revision < this.state.revision) return;
    const emit = this.initialized && sameEpoch && this.animating && animate;
    if (!sameEpoch || !animate) this.debris.clear();
    this.epoch = epoch;
    const before = new Map([...this.models].map(([id, model]) => [id, new Set(model.holes.map(hole => hole.cell))]));
    for (const id of this.state.replace(state)) {
      this.rebuild(id);
      const model = this.models.get(id);
      if (emit && model) this.debris.emit(model, model.holes.filter(hole => !before.get(id).has(hole.cell)), epoch);
    }
    this.initialized = !!state;
    this.animating = animate;
  }

  update(dt) { this.debris.update(dt); }

  overlapsHole(solidId, point, radius = 0) {
    const model = this.models.get(solidId);
    if (!model?.holes.length) return false;
    const { u, v } = destructionLayout(model.solid), p = [point[u], point[v]];
    return model.holes.some(({ polygon }) => pointInPolygon(p, polygon) || polygon.some((a, i) => {
      const b = polygon[(i + 1) % polygon.length], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < radius;
    }));
  }

  inspect() {
    return { ...this.state.snapshot(), epoch: this.epoch, holes: [...this.models.values()].flatMap(model => model.holes.map(hole => ({ solidId: model.solid.id, cell: hole.cell, polygon: hole.polygon, x: hole.x, y: hole.y, z: hole.z, width: hole.width, height: hole.height, depth: hole.depth }))),
      pieces: [...this.models.values()].reduce((sum, model) => sum + model.replacements.length, 0), debris: this.debris.inspect() };
  }

  reset() {
    this.debris.clear(); this.initialized = false; this.animating = false; this.epoch = undefined;
    for (const id of this.state.replace()) this.rebuild(id);
  }

  dispose() {
    this.reset(); this.debris.dispose();
    for (const model of this.models.values()) model.interior?.dispose();
    this.models.clear();
  }
}
