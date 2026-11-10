import { FPS_SFX } from './sfx-registry.js';
import { SfxPlayer } from './sfx-player.js';
import { getWeapon } from './weapons.js';
import { DESTRUCTION_RULES, destructionLayout } from './destruction.js';

const endpoint = ray => ({ x: ray.x + ray.dx * ray.distance, y: ray.y + ray.dy * ray.distance, z: ray.z + ray.dz * ray.distance });
export const surfaceMaterial = kind => ({ cover: 'wood', step: 'wood', platform: 'wood', wood: 'wood', metal: 'metal', wall: 'stone', cafe: 'stone', ground: 'stone' })[kind] || null;

export function reloadCues(weaponId, empty = false) {
  if (!FPS_SFX[weaponId]) return [];
  if (weaponId === 'ricochet_disc') return [[.3, 'draw']];
  if (weaponId === 'flamethrower') return [[.24, 'fuel_unlock'], [.42, 'fuel_remove'], [.53, 'fuel_attach'], [.75, 'fuel_lock']];
  if (weaponId === 'shotgun') return [[.24, 'shell_take'], [.53, 'shell_insert'], ...(empty ? [[.79, 'pump_back'], [.86, 'pump_forward']] : [])];
  if (weaponId === 'revolver') return [[.2, 'cylinder_open'], [.35, 'casing_eject'], [.5, 'cylinder_rotate'], [.65, 'round_insert'], [.72, 'cylinder_close']];
  const insert = weaponId === 'pdw' ? .57 : weaponId === 'lmg' ? .58 : .53;
  const seat = weaponId === 'pdw' ? .77 : weaponId === 'lmg' ? .78 : .75;
  const cues = [[.24, 'mag_release'], [.27, 'mag_out'], [insert, 'mag_in'], [seat, 'mag_seat']];
  if (empty) {
    if (weaponId === 'sniper') cues.push([.79, 'bolt_unlock'], [.8, 'bolt_pull'], [.86, 'bolt_push'], [.91, 'bolt_lock']);
    else cues.push([.79, FPS_SFX[weaponId].slide_pull ? 'slide_pull' : 'bolt_pull'], [.86, FPS_SFX[weaponId].slide_release ? 'slide_release' : 'bolt_release']);
  }
  return cues.filter(([, action]) => FPS_SFX[weaponId][action]);
}

export class FpsSfxAudio {
  constructor(context, { solids = [], player, now = () => performance.now(), ...options } = {}) {
    this.player = player || new SfxPlayer(context, { ...options, now });
    this.now = now;
    this.solids = new Map(solids.map(solid => [solid.id, solid]));
    this.actors = new Map();
    this.seen = new Set();
    this.objects = new WeakSet();
    this.projectiles = new Map();
    this.destructed = null;
    this.epoch = undefined;
    this.active = true;
  }

  preload(weaponId) { return this.player.preload(weaponId); }

  actor(id = 'local') {
    if (!this.actors.has(id)) this.actors.set(id, { id, snapshot: null, local: id === 'local', flame: null, reload: null, releasedBow: false });
    return this.actors.get(id);
  }

  play(actor, weaponId, action, options = {}) {
    if (!this.active) return null;
    return this.player.play(weaponId, action, { owner: actor.id, local: actor.local, position: actor.snapshot?.player, ...options });
  }

  setActive(active) {
    if (this.active && !active) {
      this.player.stop();
      this.actors.clear(); this.projectiles.clear(); this.destructed = null;
    }
    this.active = active;
  }

  setEpoch(epoch) {
    if (this.epoch !== epoch) { this.reset(); this.epoch = epoch; }
  }

  fresh(event) {
    if (this.objects.has(event)) return false;
    this.objects.add(event);
    const id = event.eventId !== undefined ? `event:${event.eventId}` : event.attackId !== undefined
      ? `${event.actorId || 'local'}:${event.weaponId}:${event.attackId}:${event.type}:${event.targetId || ''}:${event.projectileId || ''}:${event.bounces || ''}` : null;
    if (!id) return true;
    if (this.seen.has(id)) return false;
    this.seen.add(id);
    if (this.seen.size > 1024) this.seen.delete(this.seen.values().next().value);
    return true;
  }

  consume(events, { epoch, selfId = 'local' } = {}) {
    this.setEpoch(epoch);
    this.selfId = selfId;
    for (const event of events) {
      if (!this.fresh(event) || !this.active) continue;
      const actor = this.actor(event.actorId || 'local');
      actor.local = !event.actorId || event.actorId === selfId;
      const id = event.weaponId, rules = getWeapon(id);
      const position = Number.isFinite(event.x) ? event : actor.snapshot?.player;
      if (event.type === 'shot' && FPS_SFX[id]) {
        if (id === 'flamethrower') {
          if (!actor.flame) this.play(actor, id, 'ignite');
          actor.flame = { until: this.now() + 180, position };
          this.play(actor, id, 'sustain_loop', { loopKey: `flame:${actor.id}`, group: 'flame', position, gain: .65 });
        } else {
          const action = rules.attackType === 'melee' ? 'swing' : id === 'bow' ? 'release' : rules.attackType === 'projectile' ? 'throw' : 'shot';
          this.play(actor, id, action, { position });
          if (id === 'bow') {
            actor.releasedBow = true;
            this.player.stop(options => options.owner === actor.id && options.group === 'draw');
          }
          if (rules.attackType === 'ray' || rules.attackType === 'pellets') this.surfaceContacts(actor, event);
          if (id === 'ricochet_disc') {
            this.projectiles.set(event.projectileId, { ...event, position: { x: event.x, y: event.y, z: event.z } });
            this.play(actor, id, 'flight_loop', { local: false, position, loopKey: `disc:${event.projectileId}`, group: 'flight', gain: .5 });
          }
        }
      }
      if (event.type === 'hit' && event.damageKind !== 'burn' && FPS_SFX[id]) {
        const action = id === 'whip' ? 'impact_cloth_dummy' : id === 'bat' ? 'impact_soft_dummy' : ['ray', 'pellets'].includes(rules.attackType) ? 'bullet_impact_clothed_target' : null;
        if (action) this.play(actor, rules.attackType === 'melee' ? id : 'shared', action, { local: false, position, gain: .7 });
      }
      if (event.type === 'surface-contact') {
        const material = surfaceMaterial(event.contact?.solidKind);
        if (material) this.play(actor, material === 'wood' ? id : 'shared', material === 'wood' ? 'impact_wood' : `bullet_impact_${material}`, { local: false, position, gain: .65 });
      }
      if (event.type === 'empty') this.play(actor, id, 'dry_fire');
      if (event.type === 'weapon-switch-start') {
        this.player.stop(options => options.owner === actor.id);
        actor.flame = actor.reload = null;
        this.play(actor, event.fromId, 'holster', { group: 'handling' });
        void Promise.all(Object.values(FPS_SFX[event.toId] || {}).flat().map(clip => this.player.load(clip)));
      }
      if (event.type === 'weapon-equipped') {
        const action = FPS_SFX[id]?.equip ? 'equip' : id === 'bow' ? 'nock' : 'draw';
        this.play(actor, id, action, { group: 'handling' });
      }
      if (event.type === 'reload-start') {
        this.stopFlame(actor, true);
        actor.reload = { id, progress: 0, cues: reloadCues(id, event.magazine === 0) };
      }
      if (event.type === 'reload-progress') this.advanceReload(actor, event.progress);
      if (event.type === 'reload-end') { this.advanceReload(actor, 1); actor.reload = null; }
      if (event.type === 'projectile-bounce') this.play(actor, id, 'ricochet_wall', { local: false, position, gain: .8 ** (event.bounces || 1) });
      if (event.type === 'projectile-impact') {
        const material = surfaceMaterial(event.solidKind);
        const action = id === 'lob_bomb' ? 'bounce' : id === 'ricochet_disc' ? 'final_stop' : id === 'bow' && material === 'wood' ? 'impact_wood' : null;
        if (action) this.play(actor, id, action, { local: false, position });
        this.player.stop(options => options.loopKey === `disc:${event.projectileId}`);
        this.projectiles.delete(event.projectileId);
      }
      if (event.type === 'projectile-explosion') this.play(actor, id, 'explode', { local: false, position });
    }
  }

  surfaceContacts(actor, event) {
    const surfaces = new Set(), entries = new Set();
    for (const ray of event.rays || [event]) {
      for (const penetration of ray.penetrations || []) {
        if (entries.has(penetration.solidId)) continue;
        entries.add(penetration.solidId);
        const kind = surfaceMaterial(penetration.solidKind), material = kind === 'stone' ? 'plaster' : kind;
        if (material) for (const side of ['entry', 'exit']) this.play(actor, 'shared', `penetration_${material}_${side}`, { local: false, position: penetration[side], gain: .65 });
      }
      if (ray.contact?.kind !== 'surface' || surfaces.has(ray.contact.solidId)) continue;
      surfaces.add(ray.contact.solidId);
      const material = surfaceMaterial(ray.contact.solidKind);
      if (material) this.play(actor, 'shared', `bullet_impact_${material}`, { local: false, position: endpoint(ray), gain: .65 });
    }
  }

  advanceReload(actor, progress) {
    const reload = actor.reload;
    if (!reload || progress <= reload.progress) return;
    for (const [at, action] of reload.cues) if (reload.progress < at && progress >= at) this.play(actor, reload.id, action, { group: 'reload', gain: .85, ttl: 150 });
    reload.progress = progress;
  }

  stopFlame(actor, tail = false) {
    if (!actor.flame) return;
    this.player.stop(options => options.owner === actor.id && options.group === 'flame');
    if (tail) {
      this.play(actor, 'flamethrower', 'stop', { position: actor.flame.position });
      this.play(actor, 'flamethrower', 'ember', { position: actor.flame.position, gain: .5 });
    }
    actor.flame = null;
  }

  syncActor(snapshot, { id = 'local', local = true, input = {}, active = true } = {}) {
    const actor = this.actor(id), previous = actor.snapshot?.rifle, rifle = snapshot.rifle;
    actor.local = local;
    actor.snapshot = snapshot;
    if (!this.active || !active || snapshot.player.alive === false) {
      this.player.stop(options => options.owner === id);
      actor.flame = actor.reload = null;
      return;
    }
    if (actor.flame && (rifle.weaponId !== 'flamethrower' || rifle.phase !== 'ready' || rifle.magazine <= 0 || this.now() > actor.flame.until || local && (!input.fireHeld || input.fireCancelled))) this.stopFlame(actor, true);
    if (actor.flame) this.player.moveLoop(`flame:${id}`, snapshot.player);
    if (actor.reload && rifle.weaponId === actor.reload.id && rifle.phase === 'reloading') this.advanceReload(actor, rifle.reloadProgress);
    else if (actor.reload && rifle.phase !== 'reloading') { this.player.stop(options => options.owner === id && options.group === 'reload'); actor.reload = null; }
    if (rifle.weaponId === 'bow') {
      const drawing = rifle.phase === 'charging' && !input.fireCancelled;
      const wasDrawing = previous?.weaponId === 'bow' && previous.phase === 'charging';
      if (drawing && (!wasDrawing || previous.gestureId !== rifle.gestureId)) {
        actor.releasedBow = false;
        this.play(actor, 'bow', 'nock', { group: 'draw', gain: .65 });
        this.play(actor, 'bow', 'draw', { group: 'draw' });
      } else if (!drawing && wasDrawing) {
        this.player.stop(options => options.owner === id && options.group === 'draw');
        if (!actor.releasedBow) this.play(actor, 'bow', 'draw_cancel');
      }
    }
    if (['lob_bomb', 'ricochet_disc'].includes(rifle.weaponId) && ['preparing', 'throwing'].includes(rifle.phase) && rifle.gestureId !== previous?.gestureId) this.play(actor, rifle.weaponId, 'draw', { group: 'prepare' });
    if (rifle.weaponId === 'lob_bomb' && rifle.phase === 'preparing' && rifle.throwProgress >= .28 && (previous?.gestureId !== rifle.gestureId || previous.throwProgress < .28)) this.play(actor, rifle.weaponId, 'ready', { group: 'prepare' });
    if (input.fireCancelled || previous?.weaponId !== rifle.weaponId) this.player.stop(options => options.owner === id && ['draw', 'prepare'].includes(options.group));
  }

  retainActors(ids) {
    for (const id of this.actors.keys()) if (!ids.has(id)) {
      this.player.stop(options => options.owner === id);
      this.actors.delete(id);
    }
  }

  syncWorld(snapshot, listener) {
    this.player.setListener(listener);
    const present = new Set();
    for (let projectile of snapshot.projectiles || []) {
      present.add(projectile.id);
      if (projectile.kind === 'disc') this.player.moveLoop(`disc:${projectile.id}`, projectile.position);
      const previous = this.projectiles.get(projectile.id);
      if (projectile.kind === 'arrow' && previous && !previous.passed && projectile.actorId !== this.selfId) {
        const start = previous.position, end = projectile.position;
        const dx = end.x - start.x, dy = end.y - start.y, dz = end.z - start.z;
        const length = dx * dx + dy * dy + dz * dz;
        const t = length ? Math.max(0, Math.min(1, ((listener.x - start.x) * dx + (listener.y - start.y) * dy + (listener.z - start.z) * dz) / length)) : 0;
        const point = { x: start.x + dx * t, y: start.y + dy * t, z: start.z + dz * t };
        if (Math.hypot(point.x - listener.x, point.y - listener.y, point.z - listener.z) < 1.8) {
          this.play(this.actor(projectile.actorId), 'bow', 'passby', { local: false, position: point });
          projectile = { ...projectile, passed: true };
        }
      }
      this.projectiles.set(projectile.id, { ...projectile, passed: projectile.passed || previous?.passed });
    }
    for (const id of this.projectiles.keys()) if (!present.has(id)) {
      this.player.stop(options => options.loopKey === `disc:${id}`);
      this.projectiles.delete(id);
    }
    this.syncDestruction(snapshot.destruction);
  }

  syncDestruction(state) {
    if (!state) return;
    const next = new Map();
    for (const entry of state.solids || []) for (const [cell, damage] of entry.cells) {
      const key = `${entry.solidId}:${cell}`;
      next.set(key, damage);
      const previous = this.destructed?.get(key) || 0;
      if (!this.destructed || !this.active || damage <= previous) continue;
      const solid = this.solids.get(entry.solidId), grid = destructionLayout(solid);
      if (!grid) continue;
      const position = { x: solid.x, y: solid.y, z: solid.z,
        [grid.u]: grid.minU + (cell % grid.columns + .5) * grid.du,
        [grid.v]: grid.minV + (Math.floor(cell / grid.columns) + .5) * grid.dv };
      this.play(this.actor(), 'shared', damage >= DESTRUCTION_RULES.cellHp ? 'wall_break' : 'wall_crack', { local: false, position, gain: .65 });
    }
    this.destructed = next;
  }

  debrisLanding({ position, solidKind, size }) {
    const material = surfaceMaterial(solidKind) === 'wood' ? 'wood' : 'stone';
    this.play(this.actor(), 'shared', `debris_${material}_${size}`, { local: false, position, gain: .4 });
  }

  reset() {
    this.player.stop();
    this.actors.clear(); this.projectiles.clear(); this.seen.clear(); this.objects = new WeakSet(); this.destructed = null;
  }

  dispose() { this.reset(); this.player.dispose(); }
  inspect() { return { ...this.player.inspect(), active: this.active, actors: this.actors.size, events: this.seen.size }; }
}
