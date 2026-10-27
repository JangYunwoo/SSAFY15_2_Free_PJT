import { storyApi } from '../api/storyApi.js';

export class PlaceDiscovery {
  constructor() { this.owner = null; this.restricted = false; this.fogged = false; this.codes = new Set(); this.pending = new Set(); this.lastProbe = 0; }
  setOwner(owner) {
    if (owner === this.owner) return;
    this.owner = owner; this.restricted = false; this.fogged = false; this.codes.clear(); this.pending.clear();
  }
  async refresh() {
    if (!this.owner) return;
    const result = await storyApi.discoveries();
    this.restricted = !!result?.restricted;
    this.fogged = !!result?.fogEnabled;
    this.codes = new Set((result?.places || []).map((p) => p.placeCode));
  }
  allows(code) { return !this.restricted || this.codes.has(String(code || '').toLowerCase()); }
  allowsPoint(place) { return !this.restricted || !place?.id || this.allows(place.id) || place.owned; }
  showsMapReferenceLayers() { return !this.fogged; }
  revealed(landmarks) { return this.restricted ? landmarks.filter((l) => this.allows(l.id)) : []; }
  observe(position, landmarks) {
    if (!this.owner || !this.restricted || performance.now() - this.lastProbe < 1500) return;
    this.lastProbe = performance.now();
    const near = landmarks.find((l) => !this.allows(l.id) && !this.pending.has(l.id)
      && Math.hypot(position.x - l.x, position.z - l.z) <= Math.max(l.hw || 0, l.hd || 0) + 4);
    if (!near) return;
    this.pending.add(near.id);
    storyApi.discoverVisit(near.id).then(() => this.refresh()).catch(() => {}).finally(() => this.pending.delete(near.id));
  }
}

export const placeDiscovery = new PlaceDiscovery();
