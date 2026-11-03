import { storyApi } from '../api/storyApi.js';

export const EXPLORATION_CELL_SIZE = 12;

export class PlaceDiscovery {
  constructor(api = storyApi) {
    this.api = api; this.owner = null; this.restricted = false; this.fogged = false; this.codes = new Set();
    this.exploredCells = new Set(); this.pending = new Set(); this.pendingCell = null; this.lastProbe = -Infinity;
    this.generation = 0;
  }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.generation += 1;
    this.owner = owner; this.restricted = false; this.fogged = false; this.codes.clear(); this.exploredCells.clear();
    this.pending.clear(); this.pendingCell = null; this.lastProbe = -Infinity;
  }
  async refresh() {
    if (!this.owner) return;
    const generation = this.generation;
    const result = await this.api.discoveries();
    if (generation !== this.generation) return;
    this.restricted = !!result?.restricted;
    this.fogged = !!result?.fogEnabled;
    this.codes = new Set([...this.codes, ...(result?.places || []).map((p) => p.placeCode)]);
    this.exploredCells = new Set([
      ...this.exploredCells,
      ...(result?.exploredCells || []).map(({ cellX, cellZ }) => `${cellX}:${cellZ}`),
    ]);
  }
  allows(code) { return !this.restricted || this.codes.has(String(code || '').toLowerCase()); }
  allowsPoint(place) { return !this.restricted || !place?.id || this.allows(place.id) || place.owned; }
  showsMapReferenceLayers() { return !this.fogged; }
  revealed(landmarks) { return this.restricted ? landmarks.filter((l) => this.allows(l.id)) : []; }
  explored() {
    return [...this.exploredCells].map((key) => {
      const [cellX, cellZ] = key.split(':').map(Number);
      return { cellX, cellZ, x: (cellX + 0.5) * EXPLORATION_CELL_SIZE, z: (cellZ + 0.5) * EXPLORATION_CELL_SIZE };
    });
  }
  observe(position, landmarks, confirmKnown = false) {
    if (!this.owner || !this.restricted || performance.now() - this.lastProbe < 1500) return;
    this.lastProbe = performance.now();
    const cellKey = `${Math.floor(position.x / EXPLORATION_CELL_SIZE)}:${Math.floor(position.z / EXPLORATION_CELL_SIZE)}`;
    if (!this.exploredCells.has(cellKey) && this.pendingCell !== cellKey) {
      const generation = this.generation;
      this.pendingCell = cellKey;
      this.api.exploreCurrentArea().then(({ cellX, cellZ }) => {
        if (generation === this.generation) this.exploredCells.add(`${cellX}:${cellZ}`);
      }).catch(() => {}).finally(() => {
        if (generation === this.generation && this.pendingCell === cellKey) this.pendingCell = null;
      });
    }
    const near = landmarks.find((l) => (!this.allows(l.id) || (confirmKnown && l.id !== 'gwanghwamun')) && !this.pending.has(l.id)
      && Math.hypot(position.x - l.x, position.z - l.z) <= Math.max(l.hw || 0, l.hd || 0) + 4);
    if (!near) return;
    const generation = this.generation;
    this.pending.add(near.id);
    return this.api.discoverVisit(near.id).then(async () => {
      if (generation !== this.generation) return false;
      await this.refresh();
      return generation === this.generation && confirmKnown;
    }).catch(() => false).finally(() => { if (generation === this.generation) this.pending.delete(near.id); });
  }
}

export const placeDiscovery = new PlaceDiscovery();
