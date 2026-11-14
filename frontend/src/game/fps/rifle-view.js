import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRifleMotion } from './rifle-motion.js';
import { getWeapon, WEAPON_IDS, WEAPON_SWITCH_SECONDS } from './weapons.js';
import { getFirearmAppearance } from './firearm-appearance.js';
import { createProjectilePoseClock } from './projectile-pose.js';
import { createMuzzleFlash, WeaponSwingTrail } from './weapon-vfx.js';

const loading = new Map();
const bindings = ['viewmodel', 'reload_pivot', 'weapon', 'magazine', 'bolt', 'muzzle', 'sight_rear', 'sight_front'];
const BOW_RECOVERY_SECONDS = .24;
const RECENT_PROJECTILES = 64;
const HAND_ATTACHMENTS = {
  bow: [
    { hand: 0, node: 'compact_wrapped_grip', offset: [0, -.025, 0] },
    { hand: 1, node: 'arrow_nock', offset: [.06, -.03, .04] },
  ],
  lob_bomb: [{ hand: 1, node: 'round_jade_grenade', offset: [0, -.14, .13] }],
};

function bindHands(root, weaponId) {
  root.updateMatrixWorld(true);
  return (HAND_ATTACHMENTS[weaponId] || []).flatMap(({ hand, node: name, offset }) => {
    const node = root.getObjectByName(name);
    if (!node) return [];
    const bounds = new THREE.Box3().setFromObject(node);
    const local = bounds.isEmpty() ? new THREE.Vector3() : node.worldToLocal(bounds.getCenter(new THREE.Vector3()));
    local.add(new THREE.Vector3(...offset));
    const action = root.getObjectByName('action_pivot');
    const empty = action.worldToLocal(node.localToWorld(local.clone()));
    return [{ hand, node, local, action, empty, position: new THREE.Vector3() }];
  });
}

export async function loadRifleAsset(id = 'rifle') {
  const weapon = getWeapon(id);
  if (!weapon) throw new Error('알 수 없는 무기예요.');
  if (!loading.has(id)) loading.set(id, new GLTFLoader().loadAsync(weapon.assetUrl)
    .then(gltf => createRifleAsset(gltf, () => loading.delete(id)))
    .catch(error => { loading.delete(id); throw error; }));
  return loading.get(id);
}

// lazy: weapon ids that may load later (first equip or preload) instead of up front.
export async function loadWeaponAssets(ids=WEAPON_IDS, { lazy = null } = {}) {
  const assets = Object.fromEntries(await Promise.all(ids.map(async id => [id, await loadRifleAsset(id)])));
  return createWeaponViews(assets, lazy ? { load: loadRifleAsset, allowed: lazy } : {});
}

const LOAD_RETRY_MS = 5000;

// Stand-in while a weapon model is still downloading: empty hands, same motion clock.
function createPendingModel(motion) {
  const root = new THREE.Group();
  let ads = 0;
  return {
    pending: true, root, flash: { visible: false },
    setReducedMotion() {}, consume() {}, cancelPreparedAnimation() {},
    handPose() { return null; }, emissionPose() { return null; },
    update(snapshot, input = {}, dt = 0, active = true) { ads = motion.update({ player: snapshot.player, rifle: snapshot.rifle, input, active }, dt).ads; return ads; },
    inspect() { return { pending: true, ads, root: root.position.toArray() }; },
    reset() { ads = 0; },
    dispose() { root.removeFromParent(); },
  };
}

export function createWeaponViews(assets, { load = null, allowed = null } = {}) {
  const requests = new Map(), views = new Set();
  function request(id) {
    if (!load || assets[id] || requests.has(id) || !getWeapon(id) || allowed && !allowed.includes(id)) return;
    requests.set(id, Promise.resolve().then(() => load(id)).then(asset => {
      assets[id] = asset; requests.delete(id);
      // Same as eager loading: the local rig keeps a model of every loaded weapon.
      for (const adopt of views) adopt(id);
    }, () => { setTimeout(() => requests.delete(id), LOAD_RETRY_MS); }));
  }
  return {
    preload(ids = []) { for (const id of ids) if (id) request(id); },
    loaded(id) { return Boolean(assets[id]); },
    create(options = {}) {
      const root = new THREE.Group();
      const motion = createRifleMotion(options);
      let selected = 'rifle';
      let displayedTransition = null, released = false;
      const models = {};
      function equipModel(id) {
        if(models[id]?.pending&&assets[id]){models[id].dispose();delete models[id];}
        if(!models[id]){
          if(!assets[id])request(id);
          const model=assets[id]?assets[id].create({ ...options, motion, weaponId:id }):createPendingModel(motion);
          model.root.visible=id===selected;root.add(model.root);models[id]=model;
        }
        return models[id];
      }
      const adopt = id => { if (!released) equipModel(id); };
      if (!options.loadoutOnly) views.add(adopt);
      for(const id of options.loadoutOnly?[selected]:Object.keys(assets))equipModel(id);
      return {
        root,
        setReducedMotion(value) {
          options.reducedMotion=value;
          motion.setReducedMotion(value);
          for(const model of Object.values(models))model.setReducedMotion(value);
        },
        get flash() { return models[selected].flash; },
        handPose() { return models[selected].handPose(); },
        emissionPose(weaponId = selected) { return weaponId === selected ? models[selected].emissionPose(weaponId) : null; },
        consume(events) {
          motion.consume(events);
          for (const [id, model] of Object.entries(models)) model.consume(events.filter(event => event.weaponId === id), false);
        },
        update(snapshot, input = {}, dt = 0, active = true) {
          const next = getWeapon(snapshot.rifle.weaponId)?.id || 'rifle';
          selected = next;
          equipModel(selected);
          let presented=snapshot;
          const transition=snapshot.rifle.phase==='switching' ? snapshot.rifle.transition : null;
          if(transition) {
            const previous=displayedTransition;
            const changed=!previous || previous.fromId!==transition.fromId || previous.toId!==transition.toId || previous.weaponId!==selected || transition.progress<previous.authoritativeProgress;
            const elapsed=active && !options.reducedMotion && Number.isFinite(dt) ? Math.max(0,Math.min(.05,dt)) : 0;
            const limit=selected===transition.fromId ? .5 : 1;
            const lead=options.reducedMotion ? 0 : .05/WEAPON_SWITCH_SECONDS;
            const progress=changed ? transition.progress : Math.max(transition.progress,Math.min(previous.progress+elapsed/WEAPON_SWITCH_SECONDS,transition.progress+lead,limit));
            displayedTransition={...transition,weaponId:selected,authoritativeProgress:transition.progress,progress};
            presented={...snapshot,rifle:{...snapshot.rifle,transition:{...transition,progress,authoritativeProgress:transition.progress}}};
          } else displayedTransition=null;
          for (const [id, model] of Object.entries(models)) {
            model.root.visible = id === selected;
            if (id !== selected) { model.flash.visible = false; model.cancelPreparedAnimation(); }
          }
          return models[selected].update(presented, input, dt, active);
        },
        inspect(camera) { return { ...models[selected].inspect(camera), weaponId: selected, models: WEAPON_IDS }; },
        reset() { displayedTransition=null; motion.reset(); for (const model of Object.values(models)) model.reset(); },
        dispose() { released=true; views.delete(adopt); displayedTransition=null; for (const model of Object.values(models)) model.dispose(); root.removeFromParent(); },
      };
    },
  };
}

export function createRifleAsset(gltf, onReleased = () => {}) {
  for (const name of bindings) if (!gltf.scene.getObjectByName(name)) throw new Error(`라이플 에셋에 ${name}이 없어요.`);
  const animation = gltf.animations.find(clip => clip.name === 'Reload') || gltf.animations.find(clip => clip.name === 'Attack');
  if (!animation || animation.duration <= 0) throw new Error('무기 애니메이션이 없어요.');
  const attacking = animation.name === 'Attack';
  const drawClip = gltf.animations.find(clip => clip.name === 'Draw');
  const bowReleaseClip = gltf.animations.find(clip => clip.name === 'BowRelease');
  const throwClip = gltf.animations.find(clip => clip.name === 'Throw');
  const switchClips = Object.fromEntries(['Holster','Equip'].map(name=>[name,gltf.animations.find(clip=>clip.name===name)]));
  if (!gltf.scene.getObjectByName('equip_pivot') || Object.values(switchClips).some(clip=>!clip || !clip.tracks.length || Math.abs(clip.duration-WEAPON_SWITCH_SECONDS/2)>1e-5 || clip.tracks.some(track=>!track.name.startsWith('equip_pivot.')))) throw new Error('무기 전환 애니메이션 바인딩이 올바르지 않아요.');
  const partialReload = attacking ? null : new THREE.AnimationClip('ReloadPartial', animation.duration, animation.tracks.filter(track => !track.name.startsWith('bolt.')));
  const resources = new Set();
  gltf.scene.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    for (const item of [].concat(node.material || [])) resources.add(item);
  });
  let references = 0, disposed = false;
  return {
    create({ world = false, reducedMotion = false, motion = createRifleMotion({ reducedMotion }), weaponId = 'rifle' } = {}) {
      if (disposed) throw new Error('이미 해제한 라이플 에셋이에요.');
      references++;
      const root = gltf.scene.clone(true);
      const mixer = new THREE.AnimationMixer(root);
      const drawAction = drawClip && mixer.clipAction(drawClip);
      if (drawAction) { drawAction.play(); drawAction.paused = true; }
      const bowReleaseAction = bowReleaseClip && mixer.clipAction(bowReleaseClip);
      const throwAction = throwClip && mixer.clipAction(throwClip);
      for (const action of [bowReleaseAction, throwAction]) if (action) { action.play(); action.paused = true; }
      const action = mixer.clipAction(animation);
      action.play(); action.paused = true;
      const switchActions = Object.fromEntries(Object.entries(switchClips).map(([name,clip])=>{
        const action=mixer.clipAction(clip);action.play();action.paused=true;return [name,action];
      }));
      const partialAction = partialReload && mixer.clipAction(partialReload);
      if (partialAction) { partialAction.play(); partialAction.paused = true; }
      const animatedParts = ['bow_draw', 'bowstring_top', 'bowstring_bottom', 'bow_limb_upper', 'bow_limb_lower', 'bow_tip_upper', 'bow_tip_lower', 'arrow_visual', 'arrow_nock', 'action_pivot', 'equip_pivot', 'pouch_root', 'pouch_mouth', 'pouch_flap', ...Array.from({length:5}, (_,i)=>`switch_segment_${i}`)];
      const nodes = Object.fromEntries([...bindings, ...animatedParts].map(name => [name, root.getObjectByName(name)]).filter(([,node])=>node));
      const handAttachments = world ? bindHands(root, weaponId) : [];
      const handPose = [null, null];
      const boltRecoil = new THREE.Group();
      nodes.bolt.parent.add(boltRecoil); boltRecoil.add(nodes.bolt);
      nodes.bolt_recoil = boltRecoil;
      const muzzleFlash = createMuzzleFlash();
      const flash = muzzleFlash.root;
      nodes.muzzle.add(flash);
      const swingTrail = getWeapon(weaponId)?.attackType === 'melee' ? new WeaponSwingTrail(root, nodes.muzzle, { reducedMotion, weaponId }) : null;
      let ads = 0, lastRifle, released = false, switchStage = null, bowRelease = null, drawProgress = 0;
      const recentProjectiles = new Set();
      const projectilePose = createProjectilePoseClock();
      function cancelPreparedAnimation() { projectilePose.reset(); bowRelease = null; drawProgress = 0; swingTrail?.clear(); if (world && nodes.pouch_root) root.position.set(0, 0, 0); }
      function sample(rifle) {
        const progress = attacking ? rifle.attackProgress : rifle.reloadProgress;
        action.time = !reducedMotion && rifle.phase === (attacking ? 'attacking' : 'reloading') ? Math.max(0, Math.min(1, progress || 0)) * animation.duration : 0;
        const drawing = drawAction && rifle.phase === 'charging';
        const throwing = throwAction && ['preparing', 'throwing'].includes(rifle.phase);
        const recovering = bowReleaseAction && bowRelease;
        drawProgress = reducedMotion ? 0 : drawing ? Math.max(0, Math.min(1, rifle.chargeProgress || 0)) : recovering ? bowRelease.drawProgress * (1 - bowRelease.elapsed / BOW_RECOVERY_SECONDS) : 0;
        if (drawAction) { drawAction.time = drawProgress * drawClip.duration; drawAction.setEffectiveWeight(drawing || recovering ? 1 : 0); }
        if (bowReleaseAction) {
          bowReleaseAction.time = recovering && !reducedMotion ? bowRelease.elapsed / BOW_RECOVERY_SECONDS * bowReleaseClip.duration : 0;
          bowReleaseAction.setEffectiveWeight(recovering ? reducedMotion ? .2 : 1 : 0);
        }
        if (throwAction) {
          throwAction.time = throwing && !reducedMotion ? Math.max(0, Math.min(1, rifle.throwProgress || 0)) * throwClip.duration : 0;
          throwAction.setEffectiveWeight(throwing ? reducedMotion ? .2 : 1 : 0);
        }
        const pocketReload = !reducedMotion && Boolean(nodes.pouch_root && rifle.phase === 'reloading');
        const reloadProgress = Math.max(0, Math.min(1, rifle.reloadProgress || 0));
        if (nodes.pouch_root) nodes.pouch_root.visible = pocketReload && reloadProgress >= .12 && reloadProgress <= .92;
        nodes.weapon.visible = pocketReload ? reloadProgress >= .58 || (rifle.magazine !== 0 && reloadProgress < .30) : !throwing || !rifle.throwReleased || rifle.throwProgress >= .72;
        if (nodes.arrow_visual) nodes.arrow_visual.visible = !recovering;
        const empty = rifle.phase === 'reloading' && rifle.magazine === 0;
        action.setEffectiveWeight(!drawing && !recovering && !throwing && (attacking || empty) ? 1 : 0);
        if (partialAction) { partialAction.time = action.time; partialAction.setEffectiveWeight(drawing || recovering || throwing || empty ? 0 : 1); }
        const transition=rifle.phase==='switching' ? rifle.transition : null;
        switchStage=transition ? rifle.weaponId===transition.fromId ? 'Holster' : 'Equip' : null;
        for(const [name,action] of Object.entries(switchActions)) {
          const sampled=!reducedMotion && name===switchStage;
          const progress=name==='Holster' ? (transition?.progress||0)*2 : ((transition?.progress||0)-.5)*2;
          action.time=sampled ? Math.max(0,Math.min(1,progress))*switchClips[name].duration : name==='Equip' ? switchClips.Equip.duration : 0;
          action.setEffectiveWeight((switchStage && !reducedMotion ? switchStage : 'Equip')===name ? 1 : 0);
        }
        mixer.update(0);
        if (world && nodes.pouch_root) {
          const reach = pocketReload ? Math.min(reloadProgress / .30, 1, (1 - reloadProgress) / .42) : 0;
          const eased = reach * reach * (3 - 2 * reach);
          root.position.set(.12 * eased, 0, .48 * eased);
        }
        lastRifle = { phase: rifle.phase, gestureId: rifle.gestureId, chargeProgress: rifle.chargeProgress || 0, throwProgress: rifle.throwProgress || 0, throwReleased: rifle.throwReleased || false, authoritativeProgress: rifle.authoritativeProgress, progress: attacking ? rifle.attackProgress : rifle.reloadProgress, transition: transition ? {...transition} : null };
      }
      sample({ phase: 'ready', reloadProgress: 0 });
      return {
        root, flash,
        setReducedMotion(value) { reducedMotion=value; motion.setReducedMotion(value); if(swingTrail){swingTrail.reducedMotion=value;swingTrail.clear();} },
        consume(events, includeMotion = true) {
          if (includeMotion) motion.consume(events);
          if (!bowReleaseAction) return;
          for (const event of events) {
            if (event.type !== 'shot' || event.weaponId !== 'bow' || !event.projectileId || recentProjectiles.has(event.projectileId)) continue;
            recentProjectiles.add(event.projectileId);
            if (recentProjectiles.size > RECENT_PROJECTILES) recentProjectiles.delete(recentProjectiles.values().next().value);
            const charge = Math.max(0, Math.min(1, event.charge || 0));
            bowRelease = { projectileId: event.projectileId, charge, drawProgress: lastRifle?.phase === 'charging' ? drawProgress : charge, elapsed: 0 };
          }
        },
        cancelPreparedAnimation,
        update(snapshot, input = {}, dt = 0, active = true) {
          weaponId = getWeapon(snapshot.rifle.weaponId)?.id || weaponId;
          const appearance = getFirearmAppearance(weaponId);
          if (appearance && appearance.kind !== 'pulse-beam') flash.scale.set(appearance.flash[0], appearance.flash[1], appearance.flash[0]);
          dt = Number.isFinite(dt) ? Math.max(0, Math.min(.05, dt)) : 0;
          if (snapshot.player.alive === false || ['switching', 'reloading'].includes(snapshot.rifle.phase) || input.fireCancelled) cancelPreparedAnimation();
          else if (snapshot.rifle.phase === 'charging') bowRelease = null;
          else if (bowRelease && active) {
            bowRelease.elapsed = Math.min(BOW_RECOVERY_SECONDS, bowRelease.elapsed + dt);
            if (bowRelease.elapsed >= BOW_RECOVERY_SECONDS) bowRelease = null;
          }
          const pose = motion.update({ player: snapshot.player, rifle: snapshot.rifle, input, active }, dt);
          const cancelledGesture = input.fireCancelled && ['preparing', 'throwing', 'charging'].includes(snapshot.rifle.phase);
          sample(snapshot.player.alive === false || cancelledGesture ? { phase: 'ready', reloadProgress: 0 } : projectilePose.sample(snapshot.rifle, dt, active));
          boltRecoil.position.z = snapshot.rifle.phase === 'reloading' ? 0 : pose.bolt;
          if (!world) { root.position.fromArray(pose.position); root.rotation.set(...pose.rotation); }
          swingTrail?.update(snapshot.rifle, dt, active);
          ads = pose.ads;
          return ads;
        },
        emissionPose(id = weaponId) {
          const appearance = getFirearmAppearance(id);
          if (released || id !== weaponId || (!appearance && id !== 'flamethrower')) return null;
          for (let node = root; node; node = node.parent) if (!node.visible) return null;
          root.updateWorldMatrix(true, true);
          return { muzzle: nodes.muzzle.getWorldPosition(new THREE.Vector3()), ...(appearance?.eject ? { eject: nodes.weapon.localToWorld(new THREE.Vector3(...appearance.eject)) } : {}), rotation: nodes.weapon.getWorldQuaternion(new THREE.Quaternion()) };
        },
        handPose() {
          if (released || !handAttachments.length) return null;
          for (let node = root; node; node = node.parent) if (!node.visible) return null;
          const emptyHand = weaponId === 'lob_bomb' && lastRifle.phase === 'throwing' && lastRifle.throwReleased && !nodes.weapon.visible;
          if (!nodes.weapon.visible && !emptyHand) return null;
          root.updateWorldMatrix(true, true);
          for (const attachment of handAttachments) {
            const { position, node, local, action, empty, hand } = attachment;
            if (emptyHand) {
              const recovery = Math.max(0, Math.min(1, (lastRifle.throwProgress - .4) / .32));
              position.copy(empty);
              position.z -= .035 * Math.sin(Math.PI * recovery);
              action.localToWorld(position);
            } else node.localToWorld(position.copy(local));
            handPose[hand] = position;
          }
          return handPose;
        },
        reset() { cancelPreparedAnimation(); recentProjectiles.clear(); motion.reset(); ads = 0; boltRecoil.position.set(0,0,0); sample({ phase: 'ready', reloadProgress: 0 }); },
        inspect(camera) {
          root.updateMatrixWorld(true);
          const parts = Object.fromEntries([...animatedParts,'reload_pivot','magazine','bolt','bolt_recoil'].filter(name=>nodes[name]).map(name => [name, {
            position: nodes[name].position.toArray(), quaternion: nodes[name].quaternion.toArray(), scale: nodes[name].scale.toArray(),
            world: nodes[name].getWorldPosition(new THREE.Vector3()).toArray(),
          }]));
          const sights = ['sight_rear','sight_front'].map(name => {
            const point = nodes[name].getWorldPosition(new THREE.Vector3());
            return camera ? point.project(camera).toArray() : point.toArray();
          });
          return { pocket: nodes.pouch_root ? { visible: nodes.pouch_root.visible, mouth: nodes.pouch_mouth?.getWorldPosition(new THREE.Vector3()).toArray() ?? null, flap: nodes.pouch_flap?.getWorldPosition(new THREE.Vector3()).toArray() ?? null, weaponVisible: nodes.weapon.visible, reloadProgress: lastRifle.progress || 0 } : null, ads, root: root.position.toArray(), rotation: root.rotation.toArray().slice(0,3), rifle: lastRifle, animation: { drawProgress, bowRelease: bowRelease ? { ...bowRelease } : null, recentProjectiles: recentProjectiles.size, throwTime: throwAction?.time || 0, weaponVisible: nodes.weapon.visible, arrowVisible: nodes.arrow_visual?.visible ?? null }, motionPhase: switchStage ? switchStage==='Holster' ? 'holstering' : 'equipping' : bowRelease ? 'releasing' : lastRifle.phase, parts, sights };
        },
        dispose() {
          if (released) return;
          released = true;
          cancelPreparedAnimation();
          recentProjectiles.clear();
          mixer.stopAllAction(); mixer.uncacheRoot(root); root.removeFromParent();
          muzzleFlash.dispose(); swingTrail?.dispose();
          if (--references === 0) {
            disposed = true;
            for (const resource of resources) resource.dispose();
            onReleased();
          }
        },
      };
    },
  };
}
