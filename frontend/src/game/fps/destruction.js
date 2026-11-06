import { ShapeUtils, Vector2 } from 'three';

export const DESTRUCTION_RULES = Object.freeze({ cellSize: .4, cellHp: 112, maxThickness: 1.25, cellsPerSolid: 4096, patchesPerSolid: 32, patchesPerWorld: 128 });
const LEGACY_HIT_DAMAGE = 28;
const dimensions = { x: 'width', y: 'height', z: 'depth' };

export function destructionLayout(solid) {
  if (!solid || typeof solid.id !== 'string' || solid.destructible === false || solid.boundary || solid.kind === 'ground') return null;
  const verticalPanel = solid.kind === 'wall' || solid.kind === 'cover' && !solid.id.includes('roof');
  const axis = (verticalPanel ? ['x', 'z'] : Object.keys(dimensions)).sort((a, b) => solid[dimensions[a]] - solid[dimensions[b]])[0];
  const thickness = solid[dimensions[axis]];
  if (!(thickness > 0 && thickness <= DESTRUCTION_RULES.maxThickness)) return null;
  const [u, v] = Object.keys(dimensions).filter(key => key !== axis);
  const columns = Math.ceil(solid[dimensions[u]] / DESTRUCTION_RULES.cellSize);
  const rows = Math.ceil(solid[dimensions[v]] / DESTRUCTION_RULES.cellSize);
  if (!(columns > 0 && rows > 0 && columns * rows <= DESTRUCTION_RULES.cellsPerSolid)) return null;
  return { axis, u, v, columns, rows, du: solid[dimensions[u]] / columns, dv: solid[dimensions[v]] / rows,
    minU: solid[u] - solid[dimensions[u]] / 2, minV: solid[v] - solid[dimensions[v]] / 2 };
}

export function destructionCell(solid, point, cells = []) {
  const grid = destructionLayout(solid);
  if (!grid) return null;
  const u = (point[grid.u] - grid.minU) / grid.du, v = (point[grid.v] - grid.minV) / grid.dv;
  if (![u, v].every(Number.isFinite) || u < -1e-5 || v < -1e-5 || u > grid.columns + 1e-5 || v > grid.rows + 1e-5) return null;
  const column = Math.max(0, Math.min(grid.columns - 1, Math.floor(u)));
  const row = Math.max(0, Math.min(grid.rows - 1, Math.floor(v)));
  const opened = openedCells(cells);
  if (!opened.size) return row * grid.columns + column;
  for (let y = Math.max(0, row - 1); y <= Math.min(grid.rows - 1, row + 1); y++) {
    for (let x = Math.max(0, column - 1); x <= Math.min(grid.columns - 1, column + 1); x++) {
      const index = y * grid.columns + x;
      if (pointInPolygon([point[grid.u], point[grid.v]], cellPolygon(solid, grid, opened, index))) return index;
    }
  }
  return null;
}

export function destructionHoles(solid, cells = []) {
  const grid = destructionLayout(solid);
  if (!grid) return [];
  const opened = openedCells(cells);
  return cells.filter(([, damage]) => damage >= DESTRUCTION_RULES.cellHp).map(([index]) => ({
    ...solid, cell: index, polygon: cellPolygon(solid, grid, opened, index), [grid.u]: grid.minU + (index % grid.columns + .5) * grid.du,
    [grid.v]: grid.minV + (Math.floor(index / grid.columns) + .5) * grid.dv,
    [dimensions[grid.u]]: grid.du, [dimensions[grid.v]]: grid.dv,
  }));
}

const openedCells = cells => new Set(cells.filter(([, damage]) => damage >= DESTRUCTION_RULES.cellHp).map(([index]) => index));

function fractureNoise(id, x, y, salt) {
  let hash = 2166136261;
  for (const char of `${id}:${x}:${y}:${salt}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  hash ^= hash >>> 16; hash = Math.imul(hash, 2246822507); hash ^= hash >>> 13;
  return (hash >>> 0) / 4294967295 * 2 - 1;
}

function cellPolygon(solid, grid, opened, index) {
  const column = index % grid.columns, row = Math.floor(index / grid.columns);
  const isOpen = (x, y) => x >= 0 && x < grid.columns && y >= 0 && y < grid.rows && opened.has(y * grid.columns + x);
  const vertex = (x, y) => {
    const broken = isOpen(x - 1, y - 1) || isOpen(x, y - 1) || isOpen(x - 1, y) || isOpen(x, y);
    return [grid.minU + (x + (broken && x > 0 && x < grid.columns ? fractureNoise(solid.id, x, y, 'u') * .23 : 0)) * grid.du,
      grid.minV + (y + (broken && y > 0 && y < grid.rows ? fractureNoise(solid.id, x, y, 'v') * .23 : 0)) * grid.dv];
  };
  const edge = (x, y, vertical) => {
    const a = vertex(x, y), b = vertex(x + (vertical ? 0 : 1), y + (vertical ? 1 : 0));
    const broken = vertical ? isOpen(x - 1, y) || isOpen(x, y) : isOpen(x, y - 1) || isOpen(x, y);
    const boundary = vertical ? x === 0 || x === grid.columns : y === 0 || y === grid.rows;
    return [a, ...[1 / 3, 2 / 3].map((t, i) => {
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (broken && !boundary) p[vertical ? 0 : 1] += fractureNoise(solid.id, x, y, `${vertical}:${i}`) * (vertical ? grid.du : grid.dv) * .16;
      return p;
    }), b];
  };
  return [...edge(column, row, false).slice(0, 3), ...edge(column + 1, row, true).slice(0, 3),
    ...edge(column, row + 1, false).reverse().slice(0, 3), ...edge(column, row, true).reverse().slice(0, 3)];
}

export function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function triangulatePolygon(polygon) {
  return ShapeUtils.triangulateShape(polygon.map(([x, y]) => new Vector2(x, y)), []).filter(([a, b, c]) =>
    (polygon[b][0] - polygon[a][0]) * (polygon[c][1] - polygon[a][1]) - (polygon[b][1] - polygon[a][1]) * (polygon[c][0] - polygon[a][0]) > 1e-12);
}

export function destructionGeometry(solid, cells = []) {
  const grid = destructionLayout(solid), opened = openedCells(cells);
  if (!grid || !opened.size) return null;
  const affected = new Set();
  for (const index of opened) {
    const x = index % grid.columns, y = Math.floor(index / grid.columns);
    for (let row = Math.max(0, y - 1); row <= Math.min(grid.rows - 1, y + 1); row++) {
      for (let column = Math.max(0, x - 1); column <= Math.min(grid.columns - 1, x + 1); column++) affected.add(row * grid.columns + column);
    }
  }
  const surfaces = destructionPieces(solid, [...affected].map(index => [index, DESTRUCTION_RULES.cellHp])).map(piece => {
    const x = piece[grid.u], y = piece[grid.v], w = piece[dimensions[grid.u]] / 2, h = piece[dimensions[grid.v]] / 2;
    return { center: [x, y], polygon: [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]] };
  });
  for (const index of [...affected].sort((a, b) => a - b)) if (!opened.has(index)) surfaces.push({
    center: [grid.minU + (index % grid.columns + .5) * grid.du, grid.minV + (Math.floor(index / grid.columns) + .5) * grid.dv],
    polygon: cellPolygon(solid, grid, opened, index),
  });
  const vertices = [], indices = [], low = solid[grid.axis] - solid[dimensions[grid.axis]] / 2, high = solid[grid.axis] + solid[dimensions[grid.axis]] / 2;
  const position = (p, depth) => { const value = { [grid.axis]: depth, [grid.u]: p[0], [grid.v]: p[1] }; return [value.x, value.y, value.z]; };
  const triangle = (a, b, c, reverse = false) => {
    const offset = vertices.length / 3; vertices.push(...a, ...b, ...c);
    indices.push(offset, offset + (reverse ? 2 : 1), offset + (reverse ? 1 : 2));
  };
  const side = (a, b) => {
    triangle(position(a, low), position(b, low), position(b, high), grid.axis === 'y');
    triangle(position(a, low), position(b, high), position(a, high), grid.axis === 'y');
  };
  for (const { polygon } of surfaces) for (const [a, b, c] of triangulatePolygon(polygon)) {
    triangle(position(polygon[a], high), position(polygon[b], high), position(polygon[c], high), grid.axis === 'y');
    triangle(position(polygon[a], low), position(polygon[b], low), position(polygon[c], low), grid.axis !== 'y');
  }
  for (let row = 0; row < grid.rows; row++) for (let column = 0; column < grid.columns; column++) {
    const index = row * grid.columns + column;
    if (opened.has(index) || column > 0 && column < grid.columns - 1 && row > 0 && row < grid.rows - 1) continue;
    const polygon = cellPolygon(solid, grid, opened, index);
    for (const [edge, outer] of [[0, row === 0], [1, column === grid.columns - 1], [2, row === grid.rows - 1], [3, column === 0]]) {
      if (outer) for (let part = 0; part < 3; part++) { const i = edge * 3 + part; side(polygon[i], polygon[(i + 1) % 12]); }
    }
  }
  const exteriorCount = indices.length;
  for (const index of [...opened].sort((a, b) => a - b)) {
    const column = index % grid.columns, row = Math.floor(index / grid.columns), polygon = cellPolygon(solid, grid, opened, index);
    for (const [edge, x, y] of [[0, column, row - 1], [1, column + 1, row], [2, column, row + 1], [3, column - 1, row]]) {
      if (x < 0 || x >= grid.columns || y < 0 || y >= grid.rows || opened.has(y * grid.columns + x)) continue;
      for (let part = 0; part < 3; part++) { const i = edge * 3 + part; side(polygon[(i + 1) % 12], polygon[i]); }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), exteriorCount, surfaces };
}

export function destructionPieces(solid, cells = []) {
  const grid = destructionLayout(solid);
  const holes = openedCells(cells);
  if (!grid || !holes.size) return [solid];
  const pieces = [], active = new Map();
  for (let row = 0; row < grid.rows; row++) {
    const next = new Map();
    for (let column = 0; column < grid.columns;) {
      if (holes.has(row * grid.columns + column)) { column++; continue; }
      const start = column;
      while (column < grid.columns && !holes.has(row * grid.columns + column)) column++;
      const key = `${start}:${column}`, prior = active.get(key);
      if (prior) { prior.rows++; next.set(key, prior); }
      else { const piece = { start, end: column, row, rows: 1 }; pieces.push(piece); next.set(key, piece); }
    }
    active.clear();
    for (const [key, piece] of next) active.set(key, piece);
  }
  return pieces.map(piece => ({ ...solid,
    [grid.u]: grid.minU + (piece.start + piece.end) * grid.du / 2,
    [grid.v]: grid.minV + (piece.row + piece.rows / 2) * grid.dv,
    [dimensions[grid.u]]: (piece.end - piece.start) * grid.du,
    [dimensions[grid.v]]: piece.rows * grid.dv,
  }));
}

export function subtractDestructionHoles(box, holes, axis) {
  let pieces = [box];
  for (const hole of holes) {
    const next = [];
    for (const piece of pieces) {
      const low = {}, high = {}, cutLow = {}, cutHigh = {};
      for (const [key, extent] of Object.entries(dimensions)) {
        low[key] = piece[key] - piece[extent] / 2; high[key] = piece[key] + piece[extent] / 2;
        cutLow[key] = key === axis ? low[key] : Math.max(low[key], hole[key] - hole[extent] / 2);
        cutHigh[key] = key === axis ? high[key] : Math.min(high[key], hole[key] + hole[extent] / 2);
      }
      if (Object.keys(dimensions).some(key => cutLow[key] >= cutHigh[key])) { next.push(piece); continue; }
      const part = (min, max) => Object.fromEntries(Object.entries(dimensions).flatMap(([key, extent]) => [[key, (min[key] + max[key]) / 2], [extent, max[key] - min[key]]]));
      for (const key of Object.keys(dimensions)) {
        if (low[key] < cutLow[key]) next.push({ ...piece, ...part(low, { ...high, [key]: cutLow[key] }) });
        if (high[key] > cutHigh[key]) next.push({ ...piece, ...part({ ...low, [key]: cutHigh[key] }, high) });
        low[key] = cutLow[key]; high[key] = cutHigh[key];
      }
    }
    pieces = next;
  }
  return pieces;
}

export class ArenaDestruction {
  constructor(solids) {
    this.solids = new Map(solids.filter(destructionLayout).map(solid => [solid.id, solid]));
    this.damage = new Map();
    this.revision = 0;
    this.count = 0;
  }

  hit(solidId, point, amount) {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    const solid = this.solids.get(solidId), cell = solid && destructionCell(solid, point, this.cells(solidId));
    if (cell === null || cell === undefined) return false;
    const cells = this.damage.get(solidId) || new Map(), damage = cells.get(cell) || 0;
    if (damage >= DESTRUCTION_RULES.cellHp || !damage && (cells.size >= DESTRUCTION_RULES.patchesPerSolid || this.count >= DESTRUCTION_RULES.patchesPerWorld)) return false;
    if (!damage) this.count++;
    const total = Math.min(DESTRUCTION_RULES.cellHp, damage + amount);
    cells.set(cell, total); this.damage.set(solidId, cells); this.revision++;
    return total === DESTRUCTION_RULES.cellHp;
  }

  cells(solidId) { return [...(this.damage.get(solidId) || [])].sort((a, b) => a[0] - b[0]); }

  snapshot() {
    return { version: 2, revision: this.revision, solids: [...this.damage.keys()].sort().map(solidId => ({ solidId, cells: this.cells(solidId) })) };
  }

  replace(snapshot = { revision: 0, solids: [] }) {
    if (snapshot?.version !== undefined && snapshot.version !== 2) return [];
    const legacy = snapshot?.version === undefined;
    const damage = new Map();
    let count = 0;
    for (const entry of Array.isArray(snapshot?.solids) ? snapshot.solids : []) {
      const solid = this.solids.get(entry?.solidId), grid = solid && destructionLayout(solid);
      if (!grid || damage.has(entry.solidId)) continue;
      const cells = new Map();
      for (const cell of Array.isArray(entry.cells) ? entry.cells : []) {
        if (cells.size >= DESTRUCTION_RULES.patchesPerSolid || count >= DESTRUCTION_RULES.patchesPerWorld) break;
        if (!Array.isArray(cell) || cell.length !== 2) continue;
        const [index, value] = cell, amount = legacy ? value * LEGACY_HIT_DAMAGE : value;
        if (!Number.isSafeInteger(index) || index < 0 || index >= grid.columns * grid.rows || !Number.isFinite(amount) || amount <= 0 || amount > DESTRUCTION_RULES.cellHp || legacy && !Number.isSafeInteger(value) || cells.has(index)) continue;
        cells.set(index, amount); count++;
      }
      if (cells.size) damage.set(entry.solidId, cells);
    }
    const changed = [...new Set([...this.damage.keys(), ...damage.keys()])].filter(id => {
      const opened = cells => [...openedCells([...(cells || [])])].sort((a, b) => a - b).join(',');
      return opened(this.damage.get(id)) !== opened(damage.get(id));
    });
    this.damage = damage; this.count = count;
    this.revision = Number.isSafeInteger(snapshot?.revision) && snapshot.revision >= 0 ? snapshot.revision : 0;
    return changed;
  }
}
