import { Object3D } from 'three';

// Avatars are built once per look and cloned: geometry and materials stay shared,
// only the node tree and per-instance state are copied. Agents often share looks.
const SYNC_MS = 60000;

export function lookKey(look) {
  return JSON.stringify(look || {});
}

function cloneTree(source, map, meshes) {
  // Object3D.copy deep-copies userData through JSON, which would serialize textures kept there.
  const userData = source.userData;
  source.userData = {};
  let copy;
  try { copy = source.clone(false); } finally { source.userData = userData; }
  copy.userData = { ...userData };
  map.set(source, copy);
  if (source.isMesh) meshes.push(source, copy);
  for (const child of source.children) copy.add(cloneTree(child, map, meshes));
  return copy;
}

function remap(value, map, seen) {
  if (!value || typeof value !== 'object') return value;
  if (value instanceof Object3D) return map.get(value) ?? value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = [];
    seen.set(value, out);
    for (const item of value) out.push(remap(item, map, seen));
    return out;
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  const out = {};
  seen.set(value, out);
  for (const key of Object.keys(value)) out[key] = remap(value[key], map, seen);
  return out;
}

export function cloneAvatar(template, now = performance.now()) {
  const map = new Map(), meshes = [];
  const root = cloneTree(template.root, map, meshes);
  const avatar = Object.create(Object.getPrototypeOf(template));
  const seen = new Map();
  for (const key of Object.keys(template)) avatar[key] = key === 'root' ? root : remap(template[key], map, seen);
  // Keep clones from blinking and fidgeting in lockstep.
  if (typeof avatar.blinkT === 'number') avatar.blinkT = 2 + Math.random() * 3;
  if (avatar.fidget && typeof avatar.fidget.t === 'number') avatar.fidget.t = 3 + Math.random() * 4;
  // Printed shirts, drawn hair, etc. finish loading on the template after construction.
  avatar.templateSync = { meshes, until: now + SYNC_MS };
  return avatar;
}

// Copies late material/visibility changes of the template (async textures) to the clone.
export function syncAvatarFromTemplate(avatar, now = performance.now()) {
  const sync = avatar?.templateSync;
  if (!sync) return;
  const { meshes } = sync;
  for (let i = 0; i < meshes.length; i += 2) {
    const source = meshes[i], copy = meshes[i + 1];
    if (copy.material !== source.material) { copy.material = source.material; copy.userData = { ...source.userData }; }
    if (copy.visible !== source.visible) copy.visible = source.visible;
  }
  if (now > sync.until) avatar.templateSync = null;
}

export class AvatarCache {
  constructor(Avatar, options = { height: 1.8 }) {
    this.Avatar = Avatar;
    this.options = options;
    this.templates = new Map();
  }
  create(look, key = lookKey(look)) {
    let template = this.templates.get(key);
    if (!template) { template = new this.Avatar(look, this.options); this.templates.set(key, template); }
    return cloneAvatar(template);
  }
  clear() { this.templates.clear(); }
}
