import RAPIER from '@dimforge/rapier3d-compat';
import { FPS_ARENA } from './arena.js';
import { WEAPONS, WEAPON_IDS, WEAPON_SWITCH_SECONDS, getWeapon } from './weapons.js';
import { ArenaDestruction, destructionGeometry } from './destruction.js';
import { BATTLE_COVER_COUNT, BATTLE_COVER_COOLDOWN } from './battle-cover.js';

export const FIXED_DT = 1 / 120;
export const BEAM_HOLD_TICKS = 18;
export const BURN_RULES = Object.freeze({ damage: 4, intervalSeconds: .5, durationSeconds: 3 });
export const PROJECTILE_LIMITS = Object.freeze({ world: 48, owner: 8, contactsPerTick: 4 });
export const PLAYER_RULES = Object.freeze({ radius: 0.32, skin: 0.02, standingHeight: 1.8, crouchedHeight: 1.15, proneHeight:.64, proneEye:.43, proneSpeed:1.5, standingEye: 1.62, crouchedEye: 1.0, speed: 5, sprintSpeed: 7, crouchSpeed: 2.8, gravity: 22, jumpSpeed: 7 });
export const RIFLE_RULES = Object.freeze({ ...WEAPONS.rifle, respawnSeconds: 3 });

const heightOf = actor => actor.stance === 'prone'?PLAYER_RULES.proneHeight:actor.stance === 'crouched' ? PLAYER_RULES.crouchedHeight : PLAYER_RULES.standingHeight;
const eyeOf = actor => actor.stance === 'prone'?PLAYER_RULES.proneEye:actor.stance === 'crouched' ? PLAYER_RULES.crouchedEye : PLAYER_RULES.standingEye;
const armed = a => !a.battleSlots || !!a.battleSlots[a.selectedSlot];
const copySlots = slots => slots?.map(entry=>entry?{...entry}:null);
const postureRotation = a => a.stance==='prone'?{x:Math.SQRT1_2*Math.cos(a.yaw/2),y:Math.SQRT1_2*Math.sin(a.yaw/2),z:-Math.SQRT1_2*Math.sin(a.yaw/2),w:Math.SQRT1_2*Math.cos(a.yaw/2)}:{x:0,y:0,z:0,w:1};
const freshEntry = id => ({ magazine: WEAPONS[id].magazineSize, reserve: WEAPONS[id].reserve, reload: 0, emptyCooldown: 0 });
const copyInventory = inventory => Object.fromEntries(WEAPON_IDS.map(id => [id, { ...freshEntry(id), ...inventory?.[id] }]));
const freshArsenal = (activeId = 'rifle') => ({ activeId, cooldown: 0, triggerDown: false, charge: null, pendingThrow: null, beamHold: null, pendingAttack: null, pendingSwitch: null, inventory: copyInventory() });
const freshStats = () => ({ shots: 0, hits: 0, kills: 0 });
const ammoKey = rules => rules.ammoMode === 'reserve' ? 'reserve' : 'magazine';
const burnSnapshot = burn => burn ? { remainingSeconds: burn.remainingTicks * FIXED_DT } : null;
const axis = value => Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
let initialization;

export async function createFpsWorld(arena = FPS_ARENA, { canDamagePlayer = () => true } = {}) {
  initialization ??= RAPIER.init();
  await initialization;
  const physics = new RAPIER.World({ x: 0, y: -PLAYER_RULES.gravity, z: 0 });
  physics.timestep = FIXED_DT;
  const actors = new Map();
  const actorsByHandle = new Map();
  const queryPlayers = new Map();
  const solidsByHandle = new Map();
  const solidColliders = new Map();
  const destruction = new ArenaDestruction(arena.solids);
  const projectiles = new Map();
  let projectileSerial = 0, generationSerial = 0;
  const capsule = height => new RAPIER.Capsule(height / 2 - PLAYER_RULES.radius, PLAYER_RULES.radius);
  let tick = 0;
  let events = [];
  function rebuildSolid(solid) {
    for (const collider of solidColliders.get(solid) || []) {
      solidsByHandle.delete(collider.handle);
      physics.removeCollider(collider, true);
    }
    const geometry = destructionGeometry(solid, destruction.cells(solid.id)) || solid.geometry;
    if (geometry && !geometry.indices.length) { solidColliders.set(solid, []); return; }
    const shape = solid.planes ? RAPIER.ColliderDesc.convexHull(solid.hullPoints()) : geometry ? RAPIER.ColliderDesc.trimesh(new Float32Array(geometry.vertices), new Uint32Array(geometry.indices))
      : RAPIER.ColliderDesc.cuboid(solid.width / 2, solid.height / 2, solid.depth / 2).setTranslation(solid.x, solid.y, solid.z);
    const collider = physics.createCollider(shape);
    solidsByHandle.set(collider.handle, solid);
    solidColliders.set(solid, [collider]);
  }
  for (const solid of arena.solids) rebuildSolid(solid);

  function addCoverWall(wall) {
    if (destruction.solids.has(wall.id)) return;
    destruction.solids.set(wall.id, wall);
    rebuildSolid(wall);
  }

  function removeCoverWall(wall) {
    for (const collider of solidColliders.get(wall) || []) {
      solidsByHandle.delete(collider.handle);
      physics.removeCollider(collider, true);
    }
    solidColliders.delete(wall);
    destruction.solids.delete(wall.id);
  }

  function coverPlacement(id, yaw, pitch, requestedCenter) {
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || pitch >= 0 || pitch < -1.5) return null;
    const actor = actors.get(id);
    const origin = feet(id);
    origin.y += eyeOf(actor);
    const dir = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
    // A moving client can be a few ticks ahead. Recast from authoritative eyes
    // to the previewed footprint so accepting a click never shifts the wall.
    const acrossX = Math.abs(dir.z) >= Math.abs(dir.x);
    const height = 1.85;
    if (requestedCenter) {
      if (![requestedCenter.x,requestedCenter.y,requestedCenter.z].every(Number.isFinite)) return null;
      const dx = requestedCenter.x - origin.x, dy = requestedCenter.y - height / 2 - origin.y, dz = requestedCenter.z - origin.z;
      const length = Math.hypot(dx,dy,dz);
      if (!length || length > 12 || dx*dir.x + dy*dir.y + dz*dir.z < length * .97) return null;
      Object.assign(dir,{x:dx/length,y:dy/length,z:dz/length});
    }
    const ray = new RAPIER.Ray(origin, dir);
    const hit = physics.castRayAndGetNormal(ray, 12, true, undefined, undefined, actor.collider);
    const support = hit && solidsByHandle.get(hit.collider.handle);
    if (!support || hit.normal.y < .9 || !['ground','floor','path','bridge','hill'].includes(support.kind)) return null;
    const point = ray.pointAt(hit.timeOfImpact);
    const width = acrossX ? 2.8 : .32, depth = acrossX ? .32 : 2.8;
    const center = { ...point, y: point.y + height / 2 };
    const box = new RAPIER.Cuboid(width / 2, height / 2 - .025, depth / 2);
    if (physics.intersectionWithShape(center, { x:0, y:0, z:0, w:1 }, box)) return null;
    for (const dx of [-1,1]) for (const dz of [-1,1]) {
      const corner = { x: point.x + dx * width * .48, y: point.y + .16, z: point.z + dz * depth * .48 };
      if (!physics.castRay(new RAPIER.Ray(corner,{x:0,y:-1,z:0}), .32, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)) return null;
    }
    return { ...center, width, height, depth, kind:'wall', destructible:true, color:'#92a788' };
  }

  function syncDestruction(state) {
    const changed = destruction.replace(state);
    for (const id of changed) rebuildSolid(destruction.solids.get(id));
    if (changed.length) physics.step();
  }
  const targets = (arena.targets || []).map(spec => ({ ...spec, hp: spec.maxHp, respawn: 0, generation: ++generationSerial, collider: physics.createCollider(RAPIER.ColliderDesc.cuboid(spec.width / 2, spec.height / 2, spec.depth / 2).setTranslation(spec.x, spec.y, spec.z).setSensor(true)) }));
  const targetsByHandle = new Map(targets.map(target => [target.collider.handle, target]));

  function feet(id) {
    const actor = actors.get(id);
    const position = actor.body.translation();
    return { x: position.x, y: position.y - heightOf(actor) / 2, z: position.z };
  }

  function visibleFrom(id, point) {
    const eye = feet(id);
    eye.y += eyeOf(actors.get(id));
    const dx = point.x - eye.x, dy = point.y - eye.y, dz = point.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < .05) return true;
    return !physics.castRay(new RAPIER.Ray(eye, { x: dx / distance, y: dy / distance, z: dz / distance }),
      distance - .05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
  }

  function lootGround(x, z) {
    const hit = physics.castRay(new RAPIER.Ray({x, y: 100, z}, {x: 0, y: -1, z: 0}), 110, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const solid = hit && solidsByHandle.get(hit.collider.handle);
    if (!solid || !['ground', 'hill', 'bridge', 'floor', 'path'].includes(solid.kind)) return null;
    return { x, y: 100 - hit.timeOfImpact, z };
  }

  const lootCapsule = new RAPIER.Capsule(.55, .34);
  const staticSolid = collider => solidsByHandle.has(collider.handle);
  function lootWalkable(from,to) {
    if(Math.abs(from.y-to.y)>.6)return false;
    return !physics.castShape({x:from.x,y:from.y+.96,z:from.z},{x:0,y:0,z:0,w:1},
      {x:to.x-from.x,y:to.y-from.y,z:to.z-from.z},lootCapsule,.01,1,true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,undefined,undefined,undefined,staticSolid);
  }
  function lootPosition(x,z){
    const point=lootGround(x,z);if(!point)return null;
    for(const dx of [-.5,.5])for(const dz of [-.5,.5]){
      const corner=lootGround(x+dx,z+dz);if(!corner||Math.abs(corner.y-point.y)>.35)return null;
    }
    if(physics.intersectionWithShape({x,y:point.y+.96,z},{x:0,y:0,z:0,w:1},lootCapsule,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,undefined,undefined,undefined,staticSolid))return null;
    return point;
  }

  function equipLoot(id, weaponId, ammo) {
    const actor = actors.get(id);
    const old = actor.arsenal;
    actor.arsenal = { ...freshArsenal(weaponId), cooldown: WEAPON_SWITCH_SECONDS, inventory: old.inventory };
    actor.arsenal.inventory[weaponId] = { ...freshEntry(weaponId), ...ammo, reload: 0 };
  }

  function selectBattleSlot(id, slot) {
    const a=actors.get(id).arsenal;
    if(!a.battleSlots||!Number.isInteger(slot)||slot<0||slot>3||a.selectedSlot===slot)return;
    a.inventory[a.activeId].reload=0;
    a.selectedSlot=slot;a.pendingSwitch=a.pendingAttack=a.pendingThrow=a.charge=a.beamHold=null;a.triggerDown=false;
    const entry=a.battleSlots[slot];
    if(entry){a.activeId=entry.id;a.inventory[entry.id]=entry;a.cooldown=WEAPON_SWITCH_SECONDS;}
  }
  function setBattleSlot(id, slot, weaponId, ammo) {
    const a=actors.get(id).arsenal;
    a.battleSlots??=[null,null,null];a.selectedSlot??=0;
    if(slot<0||slot>2)return;
    a.battleSlots[slot]=weaponId?{id:weaponId,...freshEntry(weaponId),...ammo,reload:0}:null;
    // Rebind when a fresh instance replaces a gun of the same type.
    const selected=a.selectedSlot;a.selectedSlot=-1;selectBattleSlot(id,weaponId?slot:selected);
  }

  function resupply(id, weaponId) {
    const entry = actors.get(id).arsenal.inventory[weaponId], rules = WEAPONS[weaponId];
    if (rules.reserve == null || entry.reserve >= rules.reserve) return false;
    entry.reserve = Math.min(rules.reserve, entry.reserve + (rules.magazineSize || Math.ceil(rules.reserve / 3)));
    return true;
  }

  function player(id) {
    const actor = actors.get(id);
    if (!actor) return null;
    const position = actor.body.translation();
    const weaponId = actor.arsenal.activeId;
    const { magazine, reserve, reload } = actor.arsenal.inventory[weaponId];
    const rules = WEAPONS[weaponId];
    const pending = actor.arsenal.pendingAttack;
    const switching = actor.arsenal.pendingSwitch;
    const throwing = actor.arsenal.pendingThrow;
    const throwTiming = rules.projectile?.throw;
    const windupTicks = throwTiming ? Math.ceil((throwTiming.holdToAim ? throwTiming.releaseSeconds : throwTiming.windupSeconds) / FIXED_DT) : 0;
    const followThroughTicks = throwTiming ? Math.ceil(throwTiming.followThroughSeconds / FIXED_DT) : 0;
    const throwProgress = !throwing ? 0 : throwing.stage === 'holding'
      ? Math.min(throwTiming.holdProgress, .4 * throwing.ticks * FIXED_DT / throwTiming.windupSeconds)
      : throwing.released ? .4 + .6 * Math.min(1, (throwing.ticks - windupTicks) / followThroughTicks)
        : (throwing.fromProgress || 0) + (.4 - (throwing.fromProgress || 0)) * throwing.ticks / windupTicks;
    return {
      player: { generation: actor.generation, x: position.x, y: position.y - heightOf(actor) / 2, z: position.z, yaw: actor.yaw, pitch: actor.pitch, vx: actor.vx, vy: actor.vy, vz: actor.vz, grounded: actor.grounded, stance: actor.stance, eyeHeight: eyeOf(actor), alive: actor.alive },
      weaponId, inventory: copyInventory(actor.arsenal.inventory), burn: burnSnapshot(actor.burn),
      ...(actor.arsenal.battleSlots?{weaponSlots:actor.arsenal.battleSlots.map(e=>e?.id||null),slotAmmo:copySlots(actor.arsenal.battleSlots),selectedSlot:actor.arsenal.selectedSlot,armed:armed(actor.arsenal)}:{}),
      beam: actor.arsenal.beamHold && beamEligible(actor) ? beamFor(actor, actor.arsenal.beamHold.remainingTicks) : null,
      rifle: { weaponId, magazine, reserve, gestureId: throwing?.gestureId ?? actor.arsenal.charge?.gestureId ?? null, chargeProgress: actor.arsenal.charge ? Math.min(1, actor.arsenal.charge.ticks * FIXED_DT / rules.projectile.chargeSeconds) : 0, phase: switching ? 'switching' : pending ? 'attacking' : reload > 0 ? 'reloading' : throwing ? throwing.stage === 'holding' ? 'preparing' : 'throwing' : actor.arsenal.charge ? 'charging' : 'ready', throwProgress, throwReleased: throwing?.released || false, transition: switching ? { fromId: switching.fromId, toId: switching.toId, progress: Math.max(0, Math.min(1, 1 - switching.remaining / WEAPON_SWITCH_SECONDS)) } : null, reloadProgress: reload > 0 ? 1 - reload / rules.reloadSeconds : 0, attackProgress: pending ? Math.max(0, Math.min(1, 1 - pending.remaining / rules.attackSeconds)) : 0 },
      stats: { ...actor.stats },
    };
  }

  function snapshot() {
    return { tick, time: tick * FIXED_DT, destruction: destruction.snapshot(), projectiles: [...projectiles.values()].map(({ hitKeys, ...projectile }) => ({ ...projectile, position: { ...projectile.position }, velocity: { ...projectile.velocity } })), players: [...actors.keys()].map(id => ({ id, ...player(id) })), targets: targets.map(({ id, x, y, z, hp, maxHp, generation, burn }) => ({ id, x, y, z, hp, maxHp, generation, alive: hp > 0, burn: burnSnapshot(burn) })), events: events.map(event => ({ ...event })) };
  }

  function resetPlayer(id, spawn = actors.get(id)?.spawn, weaponId = actors.get(id)?.arsenal?.activeId) {
    const actor = actors.get(id);
    if (!actor || !spawn) return false;
    clearProjectiles(id);
    clearBurns(id);
    actor.generation = ++generationSerial;
    actor.spawn = { ...spawn };
    Object.assign(actor, { yaw: spawn.yaw || 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: false, stance: 'standing', crouchHeld:false, alive: true, burn: null, arsenal: freshArsenal(weaponId), stats: freshStats() });
    actor.collider.setShape(capsule(PLAYER_RULES.standingHeight));
    actor.collider.setRotationWrtParent({x:0,y:0,z:0,w:1});
    actor.collider.setEnabled(true);
    actor.body.setTranslation({ x: spawn.x, y: spawn.y + PLAYER_RULES.standingHeight / 2 + PLAYER_RULES.skin, z: spawn.z }, true);
    actor.body.setNextKinematicTranslation(actor.body.translation());
    physics.propagateModifiedBodyPositionsToColliders();
    return true;
  }

  function addPlayer(id, spawn = arena.spawn) {
    if (actors.has(id)) return false;
    const controller = physics.createCharacterController(PLAYER_RULES.skin);
    controller.enableSnapToGround(0.15);
    const body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = physics.createCollider(RAPIER.ColliderDesc.capsule(PLAYER_RULES.standingHeight / 2 - PLAYER_RULES.radius, PLAYER_RULES.radius).setSensor(true), body);
    actors.set(id, { id, body, collider, controller });
    actorsByHandle.set(collider.handle, actors.get(id));
    resetPlayer(id, spawn);
    physics.step();
    return player(id);
  }

  function removePlayer(id) {
    const actor = actors.get(id);
    if (!actor) return false;
    clearProjectiles(id);
    clearBurns(id);
    actorsByHandle.delete(actor.collider.handle);
    physics.removeCharacterController(actor.controller);
    physics.removeRigidBody(actor.body);
    actors.delete(id);
    return true;
  }

  function setAlive(id, alive) {
    const actor = actors.get(id);
    if (!actor) return false;
    actor.alive = Boolean(alive);
    actor.collider.setEnabled(actor.alive);
    if (!actor.alive) {
      clearProjectiles(id);
      clearBurns(id);
      actor.burn = null;
      actor.arsenal.charge = null;
      actor.arsenal.pendingThrow = null;
      actor.vx = actor.vy = actor.vz = 0;
      actor.arsenal.pendingAttack = null;
      actor.arsenal.pendingSwitch = null;
      actor.arsenal.triggerDown = false;
      actor.arsenal.beamHold = null;
    }
    actor.body.setNextKinematicTranslation(actor.body.translation());
    return true;
  }

  function checkpoint(id) {
    const actor = actors.get(id);
    if (!actor) return null;
    const { activeId, cooldown, triggerDown, charge, pendingThrow, beamHold, inventory, pendingAttack, pendingSwitch } = actor.arsenal;
    return {
      player: player(id).player, position: { ...actor.body.translation() }, burn: actor.burn ? { ...actor.burn } : null,
      arsenal: { activeId, cooldown, triggerDown, charge: charge ? { ...charge } : null, pendingThrow: pendingThrow ? { ...pendingThrow } : null, beamHold: beamHold ? { ...beamHold } : null, inventory: copyInventory(inventory), ...(actor.arsenal.battleSlots?{battleSlots:copySlots(actor.arsenal.battleSlots),selectedSlot:actor.arsenal.selectedSlot}:{}), crouchHeld:!!actor.crouchHeld, pendingAttack: pendingAttack ? { ...pendingAttack } : null, pendingSwitch: pendingSwitch ? { ...pendingSwitch } : null },
      rifle: { ...inventory[activeId], cooldown, weaponId: activeId }, stats: { ...actor.stats },
    };
  }

  function restore(id, state) {
    const actor = actors.get(id);
    if (!actor) return false;
    const { yaw, pitch, vx, vy, vz, grounded, stance, alive } = state.player;
    const arsenal = state.arsenal
      ? { ...freshArsenal(), ...state.arsenal, inventory: copyInventory(state.arsenal.inventory), pendingAttack: state.arsenal.pendingAttack ? { ...state.arsenal.pendingAttack } : null, pendingSwitch: state.arsenal.pendingSwitch ? { ...state.arsenal.pendingSwitch } : null }
      : freshArsenal();
    if (!state.arsenal) {
      const { magazine, reserve, reload, emptyCooldown, cooldown } = state.rifle;
      arsenal.inventory.rifle = { magazine, reserve, reload, emptyCooldown };
      arsenal.cooldown = cooldown;
    }
    if(arsenal.battleSlots){arsenal.battleSlots=copySlots(arsenal.battleSlots);const entry=arsenal.battleSlots[arsenal.selectedSlot];if(entry)arsenal.inventory[entry.id]=entry;}
    actor.crouchHeld=!!state.arsenal?.crouchHeld;
    arsenal.charge = state.arsenal?.charge ? { ...state.arsenal.charge } : null;
    arsenal.pendingThrow = state.arsenal?.pendingThrow ? { ...state.arsenal.pendingThrow } : null;
    arsenal.beamHold = state.arsenal?.beamHold ? { remainingTicks: Math.max(0, Math.min(BEAM_HOLD_TICKS, state.arsenal.beamHold.remainingTicks)) } : null;
    Object.assign(actor, { yaw, pitch, vx, vy, vz, grounded, stance, alive, arsenal, burn: alive && state.burn ? { ...state.burn } : null, stats: { ...state.stats } });
    actor.collider.setShape(actor.stance==='prone'?new RAPIER.Capsule(.55,PLAYER_RULES.radius):capsule(heightOf(actor)));
    actor.collider.setRotationWrtParent(postureRotation(actor));
    actor.collider.setEnabled(alive);
    actor.body.setTranslation(state.position, true);
    actor.body.setNextKinematicTranslation(state.position);
    physics.propagateModifiedBodyPositionsToColliders();
    if (!beamEligible(actor) || !arsenal.beamHold?.remainingTicks) arsenal.beamHold = null;
    return true;
  }

  function beamEligible(actor) {
    const { arsenal } = actor;
    const entry = arsenal.inventory[arsenal.activeId];
    return actor.alive && armed(arsenal) && WEAPONS[arsenal.activeId].beamMode === 'continuous' && entry.magazine > 0 && entry.reload === 0 && !arsenal.pendingAttack && !arsenal.pendingSwitch;
  }

  function beamFor(actor, remainingTicks, input = {}) {
    const pose = { ...actor, yaw: Number.isFinite(input.yaw) ? input.yaw : actor.yaw, pitch: Number.isFinite(input.pitch) ? Math.max(-1.5, Math.min(1.5, input.pitch)) : actor.pitch };
    return { weaponId: actor.arsenal.activeId, remainingTicks, ...resolveAttack(pose, WEAPONS[actor.arsenal.activeId], 0, Boolean(input.aimHeld), false).visual };
  }

  function previewBeam(id, input = {}) {
    const actor = actors.get(id);
    if (!actor || !input.fireHeld || input.reloadPressed || input.weaponId !== undefined && input.weaponId !== actor.arsenal.activeId || !beamEligible(actor)) return null;
    return beamFor(actor, BEAM_HOLD_TICKS, input);
  }

  function stopBeams(id) {
    for (const actor of actors.values()) if (id === undefined || actor.id === id) actor.arsenal.beamHold = null;
  }

  function setQueryPlayers(players = []) {
    const present = new Set();
    for (const { id, player: pose } of players) {
      if (actors.has(id) || !pose || pose.alive === false || ![pose.x, pose.y, pose.z].every(Number.isFinite)) continue;
      present.add(id);
      const height = heightOf(pose);
      let proxy = queryPlayers.get(id);
      if (!proxy) {
        const collider = physics.createCollider(RAPIER.ColliderDesc.capsule(height / 2 - PLAYER_RULES.radius, PLAYER_RULES.radius).setSensor(true));
        proxy = { id, collider, alive: true, stance: pose.stance, queryOnly: true };
        queryPlayers.set(id, proxy);
        actorsByHandle.set(collider.handle, proxy);
      }
      proxy.stance = pose.stance;
      proxy.yaw=pose.yaw;proxy.collider.setShape(pose.stance==='prone'?new RAPIER.Capsule(.55,PLAYER_RULES.radius):capsule(height));
      proxy.collider.setRotation(postureRotation(proxy));
      proxy.collider.setTranslation({ x: pose.x, y: pose.y + height / 2, z: pose.z });
    }
    for (const [id, proxy] of queryPlayers) if (!present.has(id)) {
      actorsByHandle.delete(proxy.collider.handle);
      physics.removeCollider(proxy.collider, false);
      queryPlayers.delete(id);
    }
  }

  function setStance(actor, next) {
    if (next === actor.stance) return;
    const position = actor.body.translation();
    const oldHeight = heightOf(actor);
    const nextPose={...actor,stance:next},newHeight=heightOf(nextPose),shape=next==='prone'?new RAPIER.Capsule(.55,PLAYER_RULES.radius):capsule(newHeight);
    if (newHeight>oldHeight || next==='prone') {
      let blocked = false;
      physics.intersectionsWithShape({ x: position.x, y: position.y + (newHeight - oldHeight) / 2, z: position.z }, postureRotation(nextPose), shape, other => {const solid=solidsByHandle.get(other.handle);if(solid&&solid.y+solid.height/2<=position.y-oldHeight/2+PLAYER_RULES.skin)return true;blocked = true; return false;}, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, actor.collider, actor.body);
      if (blocked) {events.push({type:'posture-blocked',actorId:actor.id,message:'자세를 바꿀 공간이 부족해요.'});return;}
    }
    actor.collider.setShape(shape);actor.collider.setRotationWrtParent(postureRotation(nextPose));
    actor.body.setTranslation({ x: position.x, y: position.y + (newHeight - oldHeight) / 2, z: position.z }, true);
    actor.body.setNextKinematicTranslation(actor.body.translation());
    actor.stance = next;
    physics.propagateModifiedBodyPositionsToColliders();
  }

  function move(actor, input) {
    const previousYaw=actor.yaw;actor.yaw = Number.isFinite(input.yaw) ? input.yaw : actor.yaw;
    if(actor.stance==='prone'){const shape=new RAPIER.Capsule(.55,PLAYER_RULES.radius);let blocked=false;physics.intersectionsWithShape(actor.body.translation(),postureRotation(actor),shape,other=>{const solid=solidsByHandle.get(other.handle);if(solid&&solid.y+solid.height/2<=actor.body.translation().y-PLAYER_RULES.proneHeight/2+PLAYER_RULES.skin)return true;blocked=true;return false;},RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,undefined,actor.collider,actor.body);if(blocked)actor.yaw=previousYaw;actor.collider.setRotationWrtParent(postureRotation(actor));}
    actor.pitch = Math.max(-1.5, Math.min(1.5, Number.isFinite(input.pitch) ? input.pitch : actor.pitch));
    let stance=actor.stance;
    if(input.pronePressed)stance=stance==='prone'?(input.crouchHeld?'crouched':'standing'):'prone';
    else if(input.crouchHeld&&!actor.crouchHeld)stance='crouched';
    else if(!input.crouchHeld&&actor.crouchHeld&&stance==='crouched')stance='standing';
    actor.crouchHeld=!!input.crouchHeld;setStance(actor,stance);
    let mx = axis(input.moveX), mz = axis(input.moveZ);
    const length = Math.hypot(mx, mz);
    if (length > 1) { mx /= length; mz /= length; }
    const speed = actor.stance === 'prone'?PLAYER_RULES.proneSpeed:actor.stance === 'crouched' ? PLAYER_RULES.crouchSpeed : input.sprintHeld && !input.aimHeld ? PLAYER_RULES.sprintSpeed : PLAYER_RULES.speed;
    actor.vx = (Math.cos(actor.yaw) * mx - Math.sin(actor.yaw) * mz) * speed;
    actor.vz = (-Math.sin(actor.yaw) * mx - Math.cos(actor.yaw) * mz) * speed;
    if (input.jumpPressed && actor.grounded && actor.stance!=='prone') { actor.vy = PLAYER_RULES.jumpSpeed; actor.grounded = false; events.push({ type: 'jump', actorId: actor.id }); }
    actor.vy -= PLAYER_RULES.gravity * FIXED_DT;
    const before = actor.body.translation();
    actor.controller.computeColliderMovement(actor.collider, { x: actor.vx * FIXED_DT, y: actor.vy * FIXED_DT, z: actor.vz * FIXED_DT }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const movement = actor.controller.computedMovement();
    const wasGrounded = actor.grounded;
    actor.grounded = actor.vy <= 0 && actor.controller.computedGrounded();
    if (actor.vy < 0 && actor.grounded) actor.vy = 0;
    if (actor.vy > 0 && movement.y < actor.vy * FIXED_DT - 0.001) actor.vy = 0;
    if (!wasGrounded && actor.grounded) events.push({ type: 'land', actorId: actor.id });
    actor.body.setNextKinematicTranslation({ x: before.x + movement.x, y: before.y + movement.y, z: before.z + movement.z });
  }

  function requestSwitch(actor, requestedId) {
    const { arsenal } = actor;
    if (!getWeapon(requestedId) || requestedId === arsenal.activeId || arsenal.pendingSwitch || arsenal.pendingAttack || arsenal.inventory[arsenal.activeId].reload > 0) return;
    arsenal.charge = null;
    arsenal.pendingThrow = null;
    arsenal.pendingSwitch = { fromId: arsenal.activeId, toId: requestedId, remaining: WEAPON_SWITCH_SECONDS };
    events.push({ type: 'weapon-switch-start', actorId: actor.id, fromId: arsenal.activeId, toId: requestedId });
  }

  function advanceArsenal(actor) {
    const { arsenal } = actor;
    const switching = arsenal.pendingSwitch;
    if (switching) {
      const previous = switching.remaining;
      switching.remaining = Math.max(0, previous - FIXED_DT);
      if (previous > WEAPON_SWITCH_SECONDS / 2 + 1e-9 && switching.remaining <= WEAPON_SWITCH_SECONDS / 2 + 1e-9) {
        arsenal.activeId = switching.toId;
        events.push({ type: 'weapon-equipped', actorId: actor.id, weaponId: arsenal.activeId });
      }
      if (switching.remaining <= 1e-9) {
        arsenal.pendingSwitch = null;
        events.push({ type: 'weapon-switch-end', actorId: actor.id, weaponId: arsenal.activeId });
      }
    }
    const weaponId = arsenal.activeId;
    const rifle = arsenal.inventory[weaponId];
    const rules = WEAPONS[weaponId];
    arsenal.cooldown = Math.max(0, arsenal.cooldown - FIXED_DT);
    if (arsenal.cooldown <= 1e-9) arsenal.cooldown = 0;
    if (arsenal.pendingAttack) {
      arsenal.pendingAttack.remaining = Math.max(0, arsenal.pendingAttack.remaining - FIXED_DT);
      if (arsenal.pendingAttack.remaining <= 1e-9) arsenal.pendingAttack = null;
    }
    rifle.emptyCooldown = Math.max(0, rifle.emptyCooldown - FIXED_DT);
    if (rifle.reload <= 0) return;
    const previousPercent = Math.floor((1 - rifle.reload / rules.reloadSeconds) * 100);
    rifle.reload = Math.max(0, rifle.reload - FIXED_DT);
    if (rifle.reload <= 1e-9) {
      rifle.reload = 0;
      const amount = Math.min(rules.magazineSize - rifle.magazine, rifle.reserve);
      rifle.magazine += amount;
      rifle.reserve -= amount;
      events.push({ type: 'reload-end', actorId: actor.id, weaponId });
    } else if (Math.floor((1 - rifle.reload / rules.reloadSeconds) * 100) !== previousPercent) {
      events.push({ type: 'reload-progress', actorId: actor.id, weaponId, progress: 1 - rifle.reload / rules.reloadSeconds });
    }
  }

  function resolveAttack(actor, rules, attackId, aimHeld, contact = true) {
    const position = actor.body.translation();
    const origin = { x: position.x, y: position.y - heightOf(actor) / 2 + eyeOf(actor), z: position.z };
    const directionAt = (yaw, pitch) => ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
    const spread = (aimHeld ? rules.aimSpread : rules.hipSpread) || 0;
    const direction = rules.attackType === 'ray'
      ? directionAt(actor.yaw + Math.sin(attackId * 2.399) * spread, actor.pitch + Math.cos(attackId * 1.717) * spread)
      : directionAt(actor.yaw, actor.pitch);
    const muzzleOffset = { x: Math.cos(actor.yaw) * 0.2 + direction.x * 0.45, y: -0.18 + direction.y * 0.45, z: -Math.sin(actor.yaw) * 0.2 + direction.z * 0.45 };
    const muzzleDistance = Math.hypot(muzzleOffset.x, muzzleOffset.y, muzzleOffset.z);
    const muzzleDirection = { x: muzzleOffset.x / muzzleDistance, y: muzzleOffset.y / muzzleDistance, z: muzzleOffset.z / muzzleDistance };
    const cast = (dir, distance = rules.range, solidsOnly = false, ignoredSolid = null) => {
      const ray = new RAPIER.Ray(origin, dir);
      let nearest = physics.castRayAndGetNormal(ray, distance, true, solidsOnly ? RAPIER.QueryFilterFlags.EXCLUDE_SENSORS : undefined, undefined, actor.collider, actor.body, collider => (!ignoredSolid || solidsByHandle.get(collider.handle) !== ignoredSolid) && !actorsByHandle.get(collider.handle)?.queryOnly);
      if (!solidsOnly) for (const proxy of queryPlayers.values()) {
        const hit = proxy.collider.castRayAndGetNormal(ray, distance, true);
        if (hit && (!nearest || hit.timeOfImpact < nearest.timeOfImpact)) nearest = { ...hit, collider: proxy.collider };
      }
      return nearest;
    };
    const penetrationThrough = (dir, hit) => {
      const solid = hit && solidsByHandle.get(hit.collider.handle);
      if (!rules.penetration || !solid || solid.destructible === false || solid.geometry || solid.boundary || solid.kind === 'ground' || hit.timeOfImpact <= 0) return null;
      let exitDistance = Infinity, exitNormal;
      for (const [axis, extent] of [['x', 'width'], ['y', 'height'], ['z', 'depth']]) {
        if (Math.abs(dir[axis]) < 1e-12) continue;
        const sign = Math.sign(dir[axis]);
        const distance = (solid[axis] + sign * solid[extent] / 2 - origin[axis]) / dir[axis];
        if (distance < exitDistance) {
          exitDistance = distance;
          exitNormal = { nx: 0, ny: 0, nz: 0, [`n${axis}`]: sign };
        }
      }
      const thickness = exitDistance - hit.timeOfImpact;
      if (!Number.isFinite(exitDistance) || thickness <= 1e-5 || thickness > rules.penetration.maxThickness || exitDistance > rules.range) return null;
      const next = cast(dir, rules.range, false, solid);
      if (next && next.timeOfImpact <= exitDistance) return null;
      const pointAt = distance => ({ x: origin.x + dir.x * distance, y: origin.y + dir.y * distance, z: origin.z + dir.z * distance });
      return { hit: next, record: { solidId: solid.id, solidKind: solid.kind ?? null, thickness,
        entry: { ...pointAt(hit.timeOfImpact), nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z },
        exit: { ...pointAt(exitDistance), ...exitNormal } } };
    };
    const obstruction = cast(muzzleDirection, muzzleDistance, true);
    const visualRay = (dir, hit, victim = null) => {
      const solid = hit && solidsByHandle.get(hit.collider.handle);
      const normal = hit && { nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z };
      const contact = !hit ? { kind: 'miss' } : victim ? { kind: 'victim', ...victim, ...normal }
        : { kind: 'surface', solidId: solid?.id ?? null, solidKind: solid?.kind ?? null, ...normal };
      return { ...origin, dx: dir.x, dy: dir.y, dz: dir.z, distance: hit ? hit.timeOfImpact : rules.range, contact, blockedByMuzzle: false };
    };
    const surfaceImpact = (dir, hit) => ({
      x: origin.x + dir.x * hit.timeOfImpact, y: origin.y + dir.y * hit.timeOfImpact, z: origin.z + dir.z * hit.timeOfImpact,
      dx: dir.x, dy: dir.y, dz: dir.z, distance: hit.timeOfImpact, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z,
    });
    const wallImpact = (dir, hit) => {
      const solid = hit && solidsByHandle.get(hit.collider.handle);
      return rules.wallDamage && solid ? [{ solidId: solid.id, ...surfaceImpact(dir, hit) }] : [];
    };
    const victimFor = collider => {
      const other = actorsByHandle.get(collider.handle);
      if (other?.alive && other !== actor) return { targetType: 'player', targetId: other.id };
      const target = targetsByHandle.get(collider.handle);
      return target?.hp > 0 ? { targetType: 'target', targetId: target.id } : null;
    };
    if (obstruction && rules.attackType !== 'melee') return { visual: { ...visualRay(muzzleDirection, obstruction), blockedByMuzzle: true }, impacts: [], wallImpacts: wallImpact(muzzleDirection, obstruction) };
    if (rules.attackType === 'ray' || rules.attackType === 'pellets') {
      const rays = [];
      const impacts = new Map();
      const wallImpacts = [];
      const count = rules.attackType === 'pellets' ? rules.pelletCount : 1;
      for (let pellet = 0; pellet < count; pellet++) {
        const rotation = attackId * 2.399 + (pellet - 1) * Math.PI * 2 / (count - 1);
        const dir = pellet === 0 ? direction : directionAt(actor.yaw + Math.cos(rotation) * spread, actor.pitch + Math.sin(rotation) * spread);
        let hit = cast(dir);
        wallImpacts.push(...wallImpact(dir, hit));
        const penetration = penetrationThrough(dir, hit);
        if (penetration) hit = penetration.hit;
        const victim = hit && victimFor(hit.collider);
        rays.push({ ...visualRay(dir, hit, victim), ...(penetration ? { penetrations: [penetration.record] } : {}) });
        if (!victim) continue;
        const falloff = rules.attackType === 'pellets' ? 1 - Math.max(0, (hit.timeOfImpact - rules.falloffStart) / (rules.range - rules.falloffStart)) * (1 - rules.minimumDamageScale) : 1;
        const damage = rules.damage * falloff * (penetration ? rules.penetration.damageScale : 1);
        const key = `${victim.targetType}:${victim.targetId}`;
        const previous = impacts.get(key);
        if (previous) { previous.damage += damage; previous.pelletCount++; }
        else impacts.set(key, { ...victim, ...surfaceImpact(dir, hit), damage, ...(penetration ? { penetrated: true, damageScale: rules.penetration.damageScale } : {}), ...(rules.attackType === 'pellets' ? { pelletCount: 1 } : {}) });
      }
      return { visual: { ...rays[0], ...(rules.attackType === 'pellets' ? { rays } : {}) }, impacts: [...impacts.values()], wallImpacts };
    }
    const visual = visualRay(direction, cast(direction, rules.range, true));
    if (!contact) return { visual, impacts: [] };
    const candidates = [
      ...[...actors.values()].filter(other => other !== actor && other.alive).map(other => ({ collider: other.collider, halfX: PLAYER_RULES.radius, halfY: heightOf(other) / 2, halfZ: PLAYER_RULES.radius })),
      ...targets.filter(target => target.hp > 0).map(target => ({ collider: target.collider, halfX: target.width / 2, halfY: target.height / 2, halfZ: target.depth / 2 })),
    ];
    const impacts = [];
    for (const { collider, halfX, halfY, halfZ } of candidates) {
      const center = collider.translation();
      if (Math.hypot(center.x - origin.x, center.y - origin.y, center.z - origin.z) > rules.range + Math.hypot(halfX, halfY, halfZ)) continue;
      const points = [collider.projectPoint(origin, false).point];
      for (const x of [-1, 0, 1]) for (const y of [-0.8, 0, 0.8]) for (const z of [-1, 0, 1]) {
        points.push(collider.projectPoint({ x: center.x + x * halfX, y: center.y + y * halfY, z: center.z + z * halfZ }, false).point);
      }
      let nearest = null;
      for (const point of points) {
        const offset = { x: point.x - origin.x, y: point.y - origin.y, z: point.z - origin.z };
        const distance = Math.hypot(offset.x, offset.y, offset.z);
        if (distance < 1e-9) continue;
        const dir = { x: offset.x / distance, y: offset.y / distance, z: offset.z / distance };
        if (rules.attackType === 'melee' && rules.verticalHalfAngle !== rules.halfAngle) {
          const angle = Math.atan2(Math.sin(Math.atan2(-dir.x, -dir.z) - actor.yaw), Math.cos(Math.atan2(-dir.x, -dir.z) - actor.yaw));
          if (Math.abs(angle) > rules.halfAngle || Math.abs(Math.asin(dir.y) - actor.pitch) > rules.verticalHalfAngle) continue;
        } else if (dir.x * direction.x + dir.y * direction.y + dir.z * direction.z < Math.cos(rules.halfAngle)) continue;
        const hit = collider.castRayAndGetNormal(new RAPIER.Ray(origin, dir), Math.min(rules.range, distance + 0.001), true);
        if (!hit || hit.timeOfImpact > rules.range || nearest && hit.timeOfImpact >= nearest.distance) continue;
        const wall = cast(dir, hit.timeOfImpact, true);
        if (wall && wall.timeOfImpact < hit.timeOfImpact - 1e-5) continue;
        nearest = { ...victimFor(collider), ...surfaceImpact(dir, hit), damage: rules.damage };
      }
      if (nearest) impacts.push(nearest);
    }
    impacts.sort((a, b) => a.distance - b.distance || a.targetId.localeCompare(b.targetId));
    return { visual, impacts: impacts.slice(0, rules.maxVictims) };
  }

  function applyImpacts(source, rules, attackId, impacts, damageKind = 'direct') {
    const actor = actors.get(source.id);
    if (!actor?.alive || actor.generation !== source.generation) return;
    let hit = false;
    for (const impact of impacts) {
      if (impact.targetType === 'player' && !canDamagePlayer(actor.id, impact.targetId)) continue;
      const victim = impact.targetType === 'target' ? targets.find(target => target.id === impact.targetId) : actors.get(impact.targetId);
      if (impact.targetType === 'target' ? !victim || victim.hp <= 0 : victim && !victim.alive) continue;
      hit = true;
      const event = { type: 'hit', actorId: actor.id, weaponId: rules.id, attackId, attackType: rules.attackType, ...impact, ...(damageKind === 'burn' ? { damageKind } : {}) };
      if (impact.targetType === 'target') {
        const target = victim;
        target.hp = Math.max(0, target.hp - impact.damage);
        event.killed = target.hp === 0;
        if (event.killed) { actor.stats.kills++; target.burn = null; target.respawn = RIFLE_RULES.respawnSeconds; target.collider.setEnabled(false); }
      }
      if (victim && rules.attackType === 'flame' && damageKind === 'direct' && !event.killed) victim.burn = {
        actorId: actor.id, ownerGeneration: actor.generation, attackId,
        remainingTicks: Math.round(BURN_RULES.durationSeconds / FIXED_DT),
        nextTick: victim.burn?.nextTick ?? Math.round(BURN_RULES.intervalSeconds / FIXED_DT),
      };
      events.push(event);
    }
    if (hit && damageKind === 'direct') actor.stats.hits++;
  }

  function clearBurns(ownerId) {
    for (const victim of [...actors.values(), ...targets]) if (ownerId === undefined || victim.burn?.actorId === ownerId) victim.burn = null;
  }

  function advanceBurns() {
    for (const [targetType, victims] of [['player', actors.values()], ['target', targets]]) for (const victim of victims) {
      const burn = victim.burn;
      if (!burn) continue;
      const owner = actors.get(burn.actorId);
      if (!owner?.alive || owner.generation !== burn.ownerGeneration || (targetType === 'target' ? victim.hp <= 0 : !victim.alive)) { victim.burn = null; continue; }
      burn.remainingTicks--;
      if (--burn.nextTick <= 0) {
        burn.nextTick = Math.round(BURN_RULES.intervalSeconds / FIXED_DT);
        applyImpacts(owner, WEAPONS.flamethrower, burn.attackId, [{ targetType, targetId: victim.id, damage: BURN_RULES.damage,
          ...victim.collider.translation(), nx: 0, ny: 1, nz: 0, dx: 0, dy: 1, dz: 0, distance: 0 }], 'burn');
      }
      if (burn.remainingTicks <= 0) victim.burn = null;
    }
  }

  function cancelPreparedAttacks(id) {
    for (const actor of actors.values()) {
      if (id !== undefined && actor.id !== id) continue;
      actor.arsenal.charge = null;
      actor.arsenal.pendingThrow = null;
      if (WEAPONS[actor.arsenal.activeId].projectile) actor.arsenal.triggerDown = false;
    }
  }

  function clearProjectiles(ownerId) {
    for (const [id, projectile] of projectiles) if (ownerId === undefined || projectile.actorId === ownerId) projectiles.delete(id);
  }

  function projectileCapacity(actor) {
    return projectiles.size < PROJECTILE_LIMITS.world && [...projectiles.values()].filter(projectile => projectile.actorId === actor.id).length < PROJECTILE_LIMITS.owner;
  }

  function advanceThrow(actor) {
    const { arsenal } = actor, pending = arsenal.pendingThrow;
    if (!pending) return;
    const rules = WEAPONS[pending.weaponId], rifle = arsenal.inventory[pending.weaponId];
    const timing = rules.projectile.throw;
    if (pending.stage === 'holding') {
      pending.ticks = Math.min(pending.ticks + 1, Math.ceil(timing.windupSeconds * timing.holdProgress / .4 / FIXED_DT));
      return;
    }
    const windupTicks = Math.ceil((timing.holdToAim ? timing.releaseSeconds : timing.windupSeconds) / FIXED_DT);
    const followThroughTicks = Math.ceil(rules.projectile.throw.followThroughSeconds / FIXED_DT);
    pending.ticks++;
    if (!pending.released && pending.ticks >= windupTicks) {
      if (!rifle[ammoKey(rules)] || !projectileCapacity(actor)) { arsenal.pendingThrow = null; return; }
      rifle[ammoKey(rules)]--;
      pending.released = true;
      if (timing.holdToAim) arsenal.cooldown = rules.shotInterval;
      launchProjectile(actor, rules, ++actor.stats.shots, 0, pending);
    }
    if (pending.ticks >= windupTicks + followThroughTicks) arsenal.pendingThrow = null;
  }

  function projectileLaunch(actor, rules, charge = 0, input = {}) {
    const spec = rules.projectile, body = actor.body.translation();
    const yaw = Number.isFinite(input.yaw) ? input.yaw : actor.yaw;
    const pitch = Number.isFinite(input.pitch) ? Math.max(-1.5, Math.min(1.5, input.pitch)) : actor.pitch;
    const direction = { x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) };
    const speed = spec.minSpeed === undefined ? spec.speed : spec.minSpeed + (spec.speed - spec.minSpeed) * charge;
    return { direction, position: { x: body.x, y: body.y - heightOf(actor) / 2 + eyeOf(actor) - .08, z: body.z },
      velocity: { x: direction.x * speed, y: direction.y * speed + (spec.lift || 0), z: direction.z * speed } };
  }

  function launchProjectile(actor, rules, attackId, charge, input) {
    const spec = rules.projectile;
    const { direction, position, velocity } = projectileLaunch(actor, rules, charge, input);
    const projectile = {
      id: `projectile-${++projectileSerial}`, actorId: actor.id, ownerGeneration: actor.generation, weaponId: rules.id, attackId, kind: spec.kind,
      position, velocity,
      ageTicks: 0, damage: spec.minDamage === undefined ? rules.damage : spec.minDamage + (rules.damage - spec.minDamage) * charge,
      radius: spec.radius, bounces: 0, settled: false, fuseRemaining: spec.fuse ?? null,
    };
    projectiles.set(projectile.id, projectile);
    events.push({ type: 'shot', actorId: actor.id, weaponId: rules.id, attackId, attackType: 'projectile', projectileId: projectile.id, kind: spec.kind, ...projectile.position, dx: direction.x, dy: direction.y, dz: direction.z, charge });
  }

  function projectileCandidates(projectile, solidsOnly = false) {
    const candidates = [...solidsByHandle].map(([handle, solid]) => ({ collider: physics.getCollider(handle), key: `0:${solid.id}`, solid }));
    if (!solidsOnly) {
      for (const actor of actors.values()) if (actor.alive && actor.id !== projectile.actorId) candidates.push({ collider: actor.collider, key: `1:${actor.id}`, targetType: 'player', targetId: actor.id });
      for (const target of targets) if (target.hp > 0) candidates.push({ collider: target.collider, key: `2:${target.id}`, targetType: 'target', targetId: target.id });
    }
    return candidates;
  }

  function sweepProjectile(projectile, travel, solidsOnly = false) {
    let nearest = null;
    const ball = new RAPIER.Ball(projectile.radius);
    for (const candidate of projectileCandidates(projectile, solidsOnly)) {
      const hit = candidate.collider.castShape({ x: 0, y: 0, z: 0 }, ball, projectile.position, { x: 0, y: 0, z: 0, w: 1 }, travel, 0, 1, true);
      if (!hit) continue;
      const time = Math.max(0, Math.min(1, hit.time_of_impact));
      if (nearest && (time > nearest.time + 1e-7 || Math.abs(time - nearest.time) <= 1e-7 && candidate.key >= nearest.key)) continue;
      nearest = { ...candidate, time, normal: { ...hit.normal1 } };
    }
    return nearest;
  }

  function projectileTravel(projectile, duration, solidsOnly) {
    const travel = { x: projectile.velocity.x * duration, y: projectile.velocity.y * duration, z: projectile.velocity.z * duration };
    const hit = sweepProjectile(projectile, travel, solidsOnly);
    const portion = hit?.time ?? 1;
    for (const axis of ['x', 'y', 'z']) projectile.position[axis] += travel[axis] * portion;
    return hit;
  }

  function previewTrajectory(id, input = {}) {
    const actor = actors.get(id), rules = actor && WEAPONS[actor.arsenal.activeId];
    if (!actor?.alive || !rules.projectile?.throw?.holdToAim || rules.projectile.previewTrajectory === false || !input.fireHeld || input.fireCancelled || input.reloadPressed
      || input.weaponId !== undefined && input.weaponId !== rules.id || actor.arsenal.pendingSwitch || actor.arsenal.pendingAttack
      || actor.arsenal.inventory[rules.id].reload > 0 || !actor.arsenal.inventory[rules.id].magazine || !projectileCapacity(actor)
      || actor.arsenal.pendingThrow?.stage === 'throwing' || !actor.arsenal.pendingThrow && (actor.arsenal.cooldown > 0 || actor.arsenal.triggerDown)) return null;
    const spec = rules.projectile;
    const projectile = { actorId: id, radius: spec.radius, ...projectileLaunch(actor, rules, 0, input) };
    const points = [{ ...projectile.position, time: 0 }];
    const maxTicks = Math.ceil(Math.min(spec.lifetime, spec.fuse ?? spec.lifetime) / FIXED_DT);
    for (let step = 1; step < maxTicks; step++) {
      projectile.velocity.y -= spec.gravity * FIXED_DT;
      const hit = projectileTravel(projectile, FIXED_DT, true);
      const time = (step - 1 + (hit?.time ?? 1)) * FIXED_DT;
      points.push({ ...projectile.position, time });
      if (hit) return { weaponId: rules.id, points, firstContact: { position: { ...projectile.position }, surfacePosition: { ...hit.collider.projectPoint(projectile.position, false).point }, normal: { ...hit.normal }, solidId: hit.solid.id, time } };
    }
    return { weaponId: rules.id, points, firstContact: null };
  }

  function projectileImpact(projectile, hit) {
    const speed = Math.hypot(...Object.values(projectile.velocity)) || 1;
    return Object.freeze({ targetType: hit.targetType, targetId: hit.targetId, damage: projectile.damage,
      ...projectile.position, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z,
      dx: projectile.velocity.x / speed, dy: projectile.velocity.y / speed, dz: projectile.velocity.z / speed,
      distance: 0, projectileId: projectile.id });
  }

  function explode(projectile, rules) {
    const impacts = [];
    for (const candidate of projectileCandidates(projectile).filter(candidate => candidate.targetId)) {
      const point = candidate.collider.projectPoint(projectile.position, false).point;
      const offset = { x: point.x - projectile.position.x, y: point.y - projectile.position.y, z: point.z - projectile.position.z };
      const distance = Math.hypot(offset.x, offset.y, offset.z);
      if (distance > rules.projectile.splashRadius) continue;
      const direction = distance > 1e-6 ? { x: offset.x / distance, y: offset.y / distance, z: offset.z / distance } : { x: 0, y: 1, z: 0 };
      const wall = physics.castRay(new RAPIER.Ray(projectile.position, direction), distance, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      if (wall && wall.timeOfImpact < distance - 1e-4) continue;
      impacts.push(Object.freeze({ targetType: candidate.targetType, targetId: candidate.targetId,
        damage: projectile.damage * (1 - .65 * distance / rules.projectile.splashRadius), x: point.x, y: point.y, z: point.z,
        nx: -direction.x, ny: -direction.y, nz: -direction.z, dx: direction.x, dy: direction.y, dz: direction.z, distance, projectileId: projectile.id }));
    }
    events.push({ type: 'projectile-explosion', actorId: projectile.actorId, weaponId: rules.id, attackId: projectile.attackId, projectileId: projectile.id, kind: projectile.kind, ...projectile.position, radius: rules.projectile.splashRadius });
    applyImpacts({ id: projectile.actorId, generation: projectile.ownerGeneration }, rules, projectile.attackId, impacts);
    projectiles.delete(projectile.id);
  }

  function advanceProjectiles() {
    for (const projectile of projectiles.values()) {
      const rules = WEAPONS[projectile.weaponId], spec = rules.projectile;
      const actor = actors.get(projectile.actorId);
      if (!actor?.alive || actor.generation !== projectile.ownerGeneration) { projectiles.delete(projectile.id); continue; }
      projectile.ageTicks++;
      if (spec.fuse) {
        projectile.fuseRemaining = Math.max(0, spec.fuse - projectile.ageTicks * FIXED_DT);
        if (projectile.fuseRemaining <= 1e-9) { explode(projectile, rules); continue; }
      }
      if (projectile.ageTicks * FIXED_DT >= spec.lifetime) { projectiles.delete(projectile.id); continue; }
      if (projectile.settled) continue;
      projectile.velocity.y -= spec.gravity * FIXED_DT;
      let remaining = FIXED_DT;
      for (let contacts = 0; remaining > 1e-8 && contacts < PROJECTILE_LIMITS.contactsPerTick; contacts++) {
        const hit = projectileTravel(projectile, remaining, spec.kind === 'bomb');
        const portion = hit?.time ?? 1;
        if (!hit) break;
        const speed = Math.hypot(projectile.velocity.x, projectile.velocity.y, projectile.velocity.z) || 1;
        const victim = hit.targetType === 'player' ? actors.get(hit.targetId) : targets.find(target => target.id === hit.targetId);
        const pose = hit.targetType === 'player' ? player(hit.targetId)?.player : victim && { x: victim.x, y: victim.y, z: victim.z, yaw: 0, stance: 'standing' };
        const feedback = { solidKind: solidsByHandle.get(hit.collider.handle)?.kind ?? null, actorId: projectile.actorId, weaponId: projectile.weaponId, attackId: projectile.attackId, projectileId: projectile.id, kind: projectile.kind,
          ...projectile.position, nx: hit.normal.x, ny: hit.normal.y, nz: hit.normal.z, contactPoint: { ...hit.collider.projectPoint(projectile.position, false).point },
          incoming: { x: projectile.velocity.x / speed, y: projectile.velocity.y / speed, z: projectile.velocity.z / speed },
          targetType: hit.targetType, targetId: hit.targetId, generation: victim?.generation, collisionPose: pose && { ...pose } };
        if (spec.kind === 'bomb') {
          projectile.settled = true;
          projectile.velocity = { x: 0, y: 0, z: 0 };
          for (const axis of ['x', 'y', 'z']) projectile.position[axis] += hit.normal[axis] * .002;
          events.push({ type: 'projectile-impact', ...feedback });
          break;
        }
        if (hit.targetId) {
          applyImpacts({ id: projectile.actorId, generation: projectile.ownerGeneration }, rules, projectile.attackId, [projectileImpact(projectile, hit)]);
          events.push({ type: 'projectile-impact', ...feedback });
          projectiles.delete(projectile.id);
          break;
        }
        if (spec.kind !== 'disc' || projectile.bounces >= spec.maxBounces) {
          events.push({ type: 'projectile-impact', ...feedback });
          projectiles.delete(projectile.id);
          break;
        }
        projectile.bounces++;
        const dot = projectile.velocity.x * hit.normal.x + projectile.velocity.y * hit.normal.y + projectile.velocity.z * hit.normal.z;
        for (const axis of ['x', 'y', 'z']) {
          projectile.velocity[axis] -= 2 * dot * hit.normal[axis];
          projectile.position[axis] += hit.normal[axis] * .002;
        }
        events.push({ type: 'projectile-bounce', ...feedback, bounces: projectile.bounces });
        remaining *= 1 - portion;
        if (contacts === PROJECTILE_LIMITS.contactsPerTick - 1) projectiles.delete(projectile.id);
      }
    }
  }

  function fire(actor, aimHeld, charge = 0) {
    const { arsenal } = actor;
    const weaponId = arsenal.activeId;
    const rifle = arsenal.inventory[weaponId];
    const rules = WEAPONS[weaponId];
    if (arsenal.cooldown > 0 || rifle.reload > 0 || arsenal.pendingAttack || arsenal.pendingSwitch || arsenal.pendingThrow) return;
    if (rules.ammoMode !== 'none' && !rifle[ammoKey(rules)]) {
      if (rifle.emptyCooldown <= 0) { events.push({ type: 'empty', actorId: actor.id, weaponId }); rifle.emptyCooldown = 0.3; }
      return;
    }
    if (rules.projectile && !projectileCapacity(actor)) return;
    aimHeld = Boolean(aimHeld && rules.aimMode !== 'none');
    if (!rules.projectile?.throw?.holdToAim) arsenal.cooldown = aimHeld ? rules.aimedShotInterval : rules.shotInterval;
    if (rules.projectile?.throw) { arsenal.pendingThrow = { weaponId, stage: rules.projectile.throw.holdToAim ? 'holding' : 'throwing', gestureId: `${actor.generation}:${tick}`, ticks: 0, released: false }; return; }
    if (rules.ammoMode !== 'none') rifle[ammoKey(rules)]--;
    const attackId = ++actor.stats.shots;
    if (rules.projectile) { launchProjectile(actor, rules, attackId, charge); return; }
    const melee = rules.attackType === 'melee';
    if (melee) arsenal.pendingAttack = { weaponId, attackId, remaining: rules.attackSeconds, contactResolved: false };
    const result = resolveAttack(actor, rules, attackId, aimHeld, !melee);
    events.push({ type: 'shot', actorId: actor.id, weaponId, attackId, attackType: rules.attackType, ...result.visual });
    for (const impact of result.wallImpacts || []) {
      const materialPoint = { x: impact.x - impact.nx * 1e-5, y: impact.y - impact.ny * 1e-5, z: impact.z - impact.nz * 1e-5 };
      if (destruction.hit(impact.solidId, materialPoint, rules.wallDamage)) {
        rebuildSolid(destruction.solids.get(impact.solidId));
        physics.step();
      }
    }
    applyImpacts(actor, rules, attackId, result.impacts);
  }

  function step(inputsById = {}, { weapons = true, snapshot: capture = true } = {}) {
    events = [];
    tick++;
    const inputFor = id => inputsById instanceof Map ? inputsById.get(id) : inputsById[id];
    for (const actor of actors.values()) {
      if (!actor.alive) continue;
      if(actor.arsenal.battleSlots)selectBattleSlot(actor.id,inputFor(actor.id)?.weaponSlot);
      if (weapons && armed(actor.arsenal)) advanceArsenal(actor);
      move(actor, inputFor(actor.id) || {});
    }
    if (weapons) for (const target of targets) {
      if (target.respawn <= 0) continue;
      target.respawn -= FIXED_DT;
      if (target.respawn <= 0) { target.hp = target.maxHp; target.burn = null; target.generation = ++generationSerial; target.collider.setEnabled(true); events.push({ type: 'respawn', targetId: target.id }); }
    }
    physics.step();
    if (weapons) advanceBurns();
    if (weapons) advanceProjectiles();
    if (weapons) for (const actor of actors.values()) {
      if (!actor.alive || !armed(actor.arsenal)) continue;
      const pending = actor.arsenal.pendingAttack;
      if (pending && !pending.contactResolved) {
        const rules = WEAPONS[pending.weaponId];
        if (rules.attackSeconds - pending.remaining + 1e-9 >= rules.windupSeconds) {
          pending.contactResolved = true;
          const contact = resolveAttack(actor, rules, pending.attackId, false);
          applyImpacts(actor, rules, pending.attackId, contact.impacts);
          if (!contact.impacts.length && contact.visual.contact?.kind === 'surface') {
            const ray = contact.visual;
            events.push({ type: 'surface-contact', actorId: actor.id, weaponId: rules.id, attackId: pending.attackId, contact: ray.contact,
              x: ray.x + ray.dx * ray.distance, y: ray.y + ray.dy * ray.distance, z: ray.z + ray.dz * ray.distance });
          }
        }
      }
      const input = inputFor(actor.id);
      const { arsenal } = actor;
      if (!input) {
        if (arsenal.beamHold && (--arsenal.beamHold.remainingTicks <= 0 || !beamEligible(actor))) arsenal.beamHold = null;
        advanceThrow(actor);
        continue;
      }
      arsenal.beamHold = null;
      if (input.fireCancelled) { arsenal.charge = null; arsenal.pendingThrow = null; }
      const released = !input.fireHeld && arsenal.triggerDown;
      const pressed = input.fireHeld && !arsenal.triggerDown;
      arsenal.triggerDown = Boolean(input.fireHeld);
      if (input.weaponId !== undefined && !arsenal.battleSlots) requestSwitch(actor, input.weaponId);
      if (arsenal.pendingSwitch) continue;
      const weaponId = arsenal.activeId;
      const rifle = arsenal.inventory[weaponId];
      const rules = WEAPONS[weaponId];
      const reloadPressed = input.reloadPressed && rules.ammoMode !== 'reserve';
      if (reloadPressed && weaponId !== 'bow') { arsenal.charge = null; arsenal.pendingThrow = null; }
      if (rules.ammoMode !== 'none' && reloadPressed && rifle.reload === 0 && rifle.magazine < rules.magazineSize && rifle.reserve > 0) {
        rifle.reload = rules.reloadSeconds;
        events.push({ type: 'reload-start', actorId: actor.id, weaponId, magazine: rifle.magazine });
      }
      if (released && arsenal.pendingThrow?.stage === 'holding') {
        const fromProgress = player(actor.id).rifle.throwProgress;
        arsenal.pendingThrow = { ...arsenal.pendingThrow, stage: 'throwing', ticks: 0, fromProgress, yaw: actor.yaw, pitch: actor.pitch };
      }
      advanceThrow(actor);
      if (rules.projectile?.chargeSeconds) {
        if (!input.fireCancelled && (!input.reloadPressed || weaponId === 'bow') && rifle.reload === 0) {
          if (pressed && arsenal.cooldown === 0 && (rules.ammoMode === 'none' || rifle.magazine > 0)) arsenal.charge = { weaponId, gestureId: `${actor.generation}:${tick}`, ticks: 0 };
          if (input.fireHeld && arsenal.charge) arsenal.charge.ticks = Math.min(Math.ceil(rules.projectile.chargeSeconds / FIXED_DT), arsenal.charge.ticks + 1);
          if (released && arsenal.charge) {
            const charge = Math.min(1, arsenal.charge.ticks * FIXED_DT / rules.projectile.chargeSeconds);
            arsenal.charge = null;
            fire(actor, input.aimHeld, charge);
          }
        }
      } else if (!input.fireCancelled && (!reloadPressed || !rules.projectile?.throw) && input.fireHeld && (rules.automatic || pressed)) fire(actor, input.aimHeld);
      if (input.fireHeld && !input.reloadPressed && (input.weaponId === undefined || input.weaponId === arsenal.activeId) && beamEligible(actor)) arsenal.beamHold = { remainingTicks: BEAM_HOLD_TICKS };
    }
    return capture ? snapshot() : { events };
  }

  function reset() {
    tick = 0;
    events = [];
    clearProjectiles();
    clearBurns();
    setQueryPlayers([]);
    syncDestruction();
    for (const id of actors.keys()) resetPlayer(id, undefined, 'rifle');
    for (const target of targets) { target.hp = target.maxHp; target.respawn = 0; target.generation = ++generationSerial; target.collider.setEnabled(true); }
    physics.step();
  }

  physics.step();
  return { addCoverWall, removeCoverWall, coverPlacement, addPlayer, removePlayer, step, player, feet, visibleFrom, lootGround, lootPosition, lootWalkable, equipLoot, setBattleSlot, selectBattleSlot, resupply, checkpoint, restore, syncDestruction, resetPlayer, setAlive, reset, snapshot, previewBeam, previewTrajectory, setQueryPlayers, stopBeams, cancelPreparedAttacks, clearProjectiles, clearBurns, dispose() { queryPlayers.clear(); projectiles.clear(); physics.free(); } };
}

export async function createFpsSimulation(arena = FPS_ARENA, { battlePractice = false } = {}) {
  const world = await createFpsWorld(arena);
  const id = 'local';
  let wallKits=BATTLE_COVER_COUNT, wallReadyAt=0, walls=[];
  world.addPlayer(id, arena.spawn);
  function snapshot() {
    const state = world.snapshot();
    const actor = state.players[0];
    const { alive, ...player } = actor.player;
    return { tick: state.tick, time: state.time, destruction: state.destruction, player, weaponId: actor.weaponId, beam: actor.beam, burn: actor.burn, inventory: actor.inventory, rifle: actor.rifle, targets: state.targets, projectiles: state.projectiles, stats: actor.stats, events: state.events.map(({ actorId, ...event }) => event), ...(battlePractice?{wallKits,wallCooldown:Math.max(0,wallReadyAt-state.tick)*FIXED_DT,walls:[...walls]}:{}) };
  }
  return { step(input = {}) { world.step({ [id]: input }, { snapshot: false }); return snapshot(); }, snapshot, previewBeam: input => world.previewBeam(id, input), previewTrajectory: input => world.previewTrajectory(id, input), stopBeams: world.stopBeams, cancelPreparedAttacks: world.cancelPreparedAttacks,
    previewWall: (yaw,pitch) => battlePractice && wallKits ? world.coverPlacement(id,yaw,pitch) : null,
    placeWall(yaw,pitch) {
      const tick=world.snapshot().tick;
      if (!battlePractice || !wallKits || tick<wallReadyAt) return false;
      const wall=world.coverPlacement(id,yaw,pitch);if(!wall)return false;
      wall.id=`practice-wall-${walls.length+1}`;world.addCoverWall(wall);walls.push(wall);wallKits--;wallReadyAt=tick+Math.ceil(BATTLE_COVER_COOLDOWN/FIXED_DT);return true;
    },
    reset() { world.reset();for(const wall of walls)world.removeCoverWall(wall);walls=[];wallKits=BATTLE_COVER_COUNT;wallReadyAt=0; },
    checkpoint: () => world.checkpoint(id), restore: state => world.restore(id, state), dispose: world.dispose };
}
