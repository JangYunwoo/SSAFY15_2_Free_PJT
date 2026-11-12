import * as THREE from 'three';
import {animateFpsAvatar} from './avatar-pose.js';
import { loadBattleControls } from '../minigames/battleControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { loadWeaponAssets } from './rifle-view.js';
import {BATTLE_WEAPON_IDS} from './weapons.js';
import { GreenHitEffects } from './blood-effects.js';
import { FlameEffects, BurningEffects } from './flame-effects.js';
import { FirearmEffects } from './firearm-effects.js';
import { PenetrationEffects } from './penetration-effects.js';
import { DestructionView } from './destruction-view.js';
import { getFirearmAppearance } from './firearm-appearance.js';
import { ProjectileViews } from './projectile-view.js';
import { TrajectoryView } from './trajectory-view.js';
import { getWeapon } from './weapons.js';
import { FpsSfxAudio } from './sfx-audio.js';
import { FPS_SFX } from './sfx-registry.js';
import { createGardenView } from './garden-view.js';
import { createAuroraView } from './aurora-view.js';
import { createFarmScarecrow } from '../scarecrow.js';
import { battleAllies } from './battle-play-state.js';
import { BattleFieldView, createCoverKit } from './battle-field-view.js';
import { AvatarCache, lookKey, syncAvatarFromTemplate } from './avatar-cache.js';

const MAP_VIEWS = { garden: createGardenView, aurora: createAuroraView };
const INITIAL_BATTLE_WEAPONS = ['rifle'];
// Shadow map and pixel ratio follow the battle graphics setting (선명함 · 균형 · 가벼움).
export const FPS_QUALITY = Object.freeze({
  high: { ratio: 1.25, shadow: 1024, antialias: true },
  balanced: { ratio: 1, shadow: 1024, antialias: true },
  low: { ratio: 1, shadow: 512, antialias: false },
});
const NO_ENTRIES = Object.freeze([]);
const TEMP_DIRECTION = new THREE.Vector3();
const COMPILE_SLICE_MS = 8;
const COMPILE_UNIT_MESHES = 48;
const yieldToBrowser = () => new Promise(resolve => setTimeout(resolve, 0));
const renderable = node => node.isMesh || node.isPoints || node.isLine || node.isSprite;
function meshCount(node) { let count = 0; node.traverse(child => { if (renderable(child)) count++; }); return count; }
// Splits a scene into subtrees of at most ~COMPILE_UNIT_MESHES renderables for sliced shader compiles.
export function compileUnits(root, limit = COMPILE_UNIT_MESHES) {
  const units = [];
  for (const child of root.children || []) {
    if (!renderable(child) && child.children.length && meshCount(child) > limit) units.push(...compileUnits(child, limit));
    else units.push(child);
  }
  return units;
}
function sceneTextures(scene) {
  const textures = new Set(), materials = new Set();
  scene.traverse?.(node => {
    for (const mat of [].concat(node.material || [])) {
      if (materials.has(mat)) continue;
      materials.add(mat);
      for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value);
    }
  });
  return textures;
}

const PALETTE = { cream: '#f4e7cb', green: '#769783', dark: '#344c44', wood: '#a57651', peach: '#d89778' };
const anchorHeight = (stance, part) => part === 'head' ? (stance === 'crouched' ? .9 : 1.55) : (stance === 'crouched' ? .57 : .95);
const material = color => new THREE.MeshStandardMaterial({ color, roughness: .82 });

export function projectContactToGeometry(mesh, matrix, contact, incoming) {
  const direction = new THREE.Vector3(incoming.x, incoming.y, incoming.z).normalize();
  const origin = new THREE.Vector3(contact.x, contact.y, contact.z).addScaledVector(direction, -2);
  const probe = new THREE.Mesh(mesh.geometry, mesh.material);
  probe.matrixAutoUpdate = false;
  probe.matrixWorld.copy(matrix);
  return new THREE.Raycaster(origin, direction, 0, 4).intersectObject(probe, false)[0]?.point ?? null;
}

export class FpsPresentation {
  static async create(canvas, arena, {yardWorld,battle=false,motionEnabled,graphics}={}) {
    const controls=motionEnabled===undefined||graphics===undefined?loadBattleControls(globalThis.localStorage):null;
    // Battle loads only the default weapon up front; the rest stream in on pickup/first sight.
    const weapons=battle?await loadWeaponAssets(INITIAL_BATTLE_WEAPONS,{lazy:BATTLE_WEAPON_IDS}):await loadWeaponAssets();
    const view=new FpsPresentation(canvas, arena, weapons,motionEnabled??controls.motionEnabled,graphics??controls.graphics);
    if(battle){const chars=await import('../character.js');view.AvatarCtor=chars.Avatar;view.avatarCache=new AvatarCache(chars.Avatar,{height:1.8});view.charTexturesSettled=chars.charTexturesSettled;}
    if(arena.theme==='yard'){
      try {
        const world=yardWorld || await (await import('../../review/world.js')).createWorld(view.renderer,undefined,{populateLoot:false,sceneryOnly:true});
        view.borrowedYardParent=yardWorld?.group.parent;
        view.yardWorld=world;view.scene.add(world.group);
      }catch(error){view.dispose();throw error;}
    }
    return view;
  }
  // Compiles shaders in small slices (yielding between them) and only for objects not compiled before,
  // so a later call (after players join) adds just the new avatars instead of recompiling the scene.
  async compileScene(scene,camera){
    const {renderer}=this,compiled=this.compiledUnits??=new WeakSet(),pending=[],added=[];
    let slice=performance.now();
    try{
      for(const unit of compileUnits(scene)){
        if(compiled.has(unit))continue;
        compiled.add(unit);added.push(unit);
        // compileAsync does its CPU work synchronously here, so the slice timer below measures it.
        let job;try{job=Promise.resolve(renderer.compileAsync(unit,camera,scene));}catch(error){job=Promise.reject(error);}
        job.catch(()=>{});pending.push(job);
        if(performance.now()-slice>COMPILE_SLICE_MS){await yieldToBrowser();slice=performance.now();if(this.disposed)break;}
      }
      await Promise.all(pending);
    }catch(error){for(const unit of added)compiled.delete(unit);throw error;}
  }
  async uploadTextures(...scenes){
    const {renderer}=this;if(!renderer.initTexture)return;
    const uploaded=this.uploadedTextures??=new WeakSet();
    let slice=performance.now();
    for(const scene of scenes)for(const texture of sceneTextures(scene)){
      if(uploaded.has(texture)||!texture.image)continue;
      uploaded.add(texture);renderer.initTexture(texture);
      if(performance.now()-slice>COMPILE_SLICE_MS){await yieldToBrowser();slice=performance.now();if(this.disposed)return;}
    }
  }
  async prepare() {
    await this.charTexturesSettled?.();
    const {renderer}=this;
    // Empty hands hide the rig during play; every loaded weapon still needs its first GPU upload.
    const variants=[this.rig,...(this.rig?.children||[]),this.localAvatar?.joints.head].filter(Boolean);
    const visible=variants.map(node=>node.visible),culled=[];
    for(const node of variants)node.visible=true;
    this.rig?.traverse(node=>{if(node.isMesh){culled.push([node,node.frustumCulled]);node.frustumCulled=false;}});
    try{
    await this.compileScene(this.scene,this.camera);
    await this.compileScene(this.weaponScene,this.weaponCamera);
    await this.uploadTextures(this.scene,this.weaponScene);
    if(this.disposed)return;
    renderer.render(this.scene,this.camera);renderer.autoClear=false;renderer.clearDepth();renderer.render(this.weaponScene,this.weaponCamera);renderer.autoClear=true;
    const gl=renderer.getContext(),sync=gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE,0);gl.flush();
    if(!sync)throw new Error('화면 준비를 확인하지 못했어요.');
    try{
      const deadline=performance.now()+30000;
      while(!this.disposed){const result=gl.clientWaitSync(sync,0,0);if(result===gl.ALREADY_SIGNALED||result===gl.CONDITION_SATISFIED)return;
        if(result===gl.WAIT_FAILED||gl.isContextLost()||performance.now()>deadline)throw new Error('그래픽 준비 시간이 초과됐어요.');
        await new Promise(resolve=>requestAnimationFrame(resolve));}
    }finally{gl.deleteSync(sync);}
    }finally{variants.forEach((node,i)=>{node.visible=visible[i];});for(const [node,value]of culled)node.frustumCulled=value;}
  }
  createAvatar(look,key=lookKey(look)){
    return this.avatarCache?this.avatarCache.create(look,key):new this.AvatarCtor(look,{height:1.8});
  }
  setAvatarLook(look) {
    if(!this.AvatarCtor)return;
    // Called every frame: only re-key when the look object itself changes.
    if(this.localAvatar&&look===this.avatarLookRef)return;
    this.avatarLookRef=look;
    const key=lookKey(look);if(key===this.avatarLookKey)return;
    this.localAvatar?.dispose();this.avatarLookKey=key;
    this.localAvatar=this.createAvatar(look,key);this.localAvatar.setFirstPerson(true);this.scene.add(this.localAvatar.root);
  }
  constructor(canvas, arena, rifleAsset, motionEnabled=true, graphics='high') {
    this.spawn=arena.spawn;
    const outdoor = arena.size > 100;
    const aurora = arena.theme === 'aurora';
    const quality = FPS_QUALITY[graphics] || FPS_QUALITY.high;
    this.rifleAsset = rifleAsset;
    this.audioSolids = arena.solids;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, quality.ratio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = aurora ? 1.03 : outdoor ? .92 : 1.18;
    this.scene = new THREE.Scene();
    const sky = aurora ? '#d9edf6' : '#d7e7df';
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(sky, outdoor ? 170 : 35, outdoor ? 430 : 90);
    this.camera = new THREE.PerspectiveCamera(78, 1, .05, outdoor ? 520 : 140);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(arena.spawn.x,arena.spawn.y+1.5,arena.spawn.z);this.camera.rotation.y=arena.spawn.yaw;
    this.scene.add(aurora ? new THREE.HemisphereLight('#ffffff', '#c2d0c8', 1.9) : outdoor ? new THREE.HemisphereLight('#eff8ff', '#879c72', 1.4) : new THREE.HemisphereLight('#fff5dd', '#8eac9a', 2.5));
    const sun = outdoor ? new THREE.DirectionalLight('#fffaf2', aurora ? 2 : 1.6) : new THREE.DirectionalLight('#ffe6ba', 3.5);
    sun.position.set(-12, 25, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(quality.shadow, quality.shadow);
    Object.assign(sun.shadow.camera, { left: -28, right: 28, top: 28, bottom: -28, near: .5, far: 80 });
    if (outdoor) {
      sun.position.set(-70, 150, 70);
      Object.assign(sun.shadow.camera, { left:-185,right:185,top:185,bottom:-185,near:.5,far:420 });
    }
    sun.shadow.normalBias = .035;
    this.scene.add(sun);
    this.targets = new Map();
    this.duelActors = new Map();
    this.recoil = 0;
    this.ads = 0;
    this.eye = null;
    this.motionEnabled = motionEnabled !== false;
    this.reducedMotion = !this.motionEnabled;
    this.blood = new GreenHitEffects(this.scene, { reducedMotion: this.reducedMotion });
    this.flames = new FlameEffects(this.scene, { reducedMotion: this.reducedMotion });
    this.burning = new BurningEffects(this.scene, { reducedMotion: this.reducedMotion });
    this.shots = new FirearmEffects(this.scene, { reducedMotion: this.reducedMotion });
    this.penetrations = new PenetrationEffects(this.scene, { reducedMotion: this.reducedMotion });
    this.destruction = new DestructionView(arena.solids, { reducedMotion: this.reducedMotion, onLanding: landing => this.sfx?.debrisLanding(landing) });
    this.projectiles = new ProjectileViews(this.scene, { reducedMotion: this.reducedMotion, solids: arena.solids });
    this.trajectory = new TrajectoryView(this.scene);
    this.buildArena(arena);
    this.buildRifle();
    this.resize();
  }
  setMotionEnabled(enabled) {
    const reduced = enabled === false;
    if (reduced === this.reducedMotion) return;
    this.motionEnabled = !reduced;
    this.reducedMotion = reduced;
    for (const effect of [this.blood,this.flames,this.burning,this.shots,this.penetrations,this.projectiles,this.destruction?.debris]) if (effect) {effect.reducedMotion = reduced;if(reduced)effect.clear();}
    this.rifleView?.setReducedMotion(reduced);
    for (const model of this.duelActors.values()) model.rifleView.setReducedMotion(reduced);
  }
  box(parent, size, position, color, radius = .04) {
    const geometry = radius ? new RoundedBoxGeometry(...size, 2, Math.min(radius, ...size.map(v => v / 4))) : new THREE.BoxGeometry(...size);
    const mesh = new THREE.Mesh(geometry, material(color));
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  sphere(parent, radius, position, color, scale = [1, 1, 1]) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), material(color));
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }
  sign(text, width, height, position, background = PALETTE.cream, ink = PALETTE.dark, fontSize = 64) {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = Math.round(768 * height / width);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);
    ctx.fillStyle = ink;
    ctx.font = `${fontSize}px 'Jua', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshStandardMaterial({ map: texture, roughness: .95 }));
    mesh.position.set(...position);
    this.scene.add(mesh);
    return mesh;
  }
  buildArena(arena) {
    if(arena.theme==='yard'){this.buildTargets(arena.targets);return;}
    const createMapView = MAP_VIEWS[arena.theme];
    if (createMapView) {
      this.mapView = createMapView(this.scene, arena);
      for (const solid of arena.solids) this.destruction.register(solid, this.mapView.meshesBySolid.get(solid.id) || []);
      this.buildTargets(arena.targets);
      return;
    }
    for (const solid of arena.solids) {
      const firstMesh = this.scene.children.length;
      const { width: w, height: h, depth: d, x, y, z, kind } = solid;
      this.box(this.scene, [w, h, d], [x, y, z], solid.color || PALETTE.cream, kind === 'ground' ? 0 : .045);
      if (kind === 'cover') {
        if (!solid.id.includes('roof')) {
          for (const offset of [-.36, .36]) this.box(this.scene, [.1, h + .02, d + .03], [x + w * offset, y, z], '#66816a', .01);
          this.box(this.scene, [w + .03, .09, d + .03], [x, y + h / 2, z], '#e8d9b6');
        }
      }
      if (kind === 'wall') {
        this.box(this.scene, [w + .07, .13, d + .07], [x, y + h / 2, z], '#d7c4a3');
      }
      if (kind === 'cafe') {
        this.box(this.scene, [w + .5, .45, d + .5], [x, y + h / 2 + .2, z], '#57746b', .15);
        const facadeZ = z + d / 2 + .03;
        for (const offset of [-2, 0, 2]) {
          this.box(this.scene, [1.4, 1.7, .10], [x + offset, 1.6, facadeZ], '#f3debb');
          this.box(this.scene, [1.15, 1.45, .12], [x + offset, 1.6, facadeZ + .04], '#5f8982');
          this.box(this.scene, [.06, 1.45, .13], [x + offset, 1.6, facadeZ + .12], '#e9ceaa', .01);
        }
        this.sign('동글 다방', 4.5, .8, [x, 3.35, facadeZ + .1]);
        for (let i = 0; i < 10; i++) this.box(this.scene, [.65, .12, 1.4], [x - 2.92 + i * .65, 2.75, facadeZ + .6], i % 2 ? '#f5e5c8' : '#6f9882');
      }
      this.destruction.register(solid, this.scene.children.slice(firstMesh));
    }
    this.box(this.scene, [8, .018, 37], [0, .012, 0], '#e9dec8', 0);
    for (let z = -17; z <= 16; z += 2.5) for (const x of [-2.8, 0, 2.8]) {
      this.box(this.scene, [2.65, .012, 2.35], [x, .026, z], (z + x) % 2 ? '#e6dbc5' : '#eadeca', 0);
    }
    this.sign('느티나무 골목', 7, 1.15, [0, 3.1, -19.7], '#d8c3a1', '#4c6555', 78);
    this.sign('점프 · 엄폐 · 조준', 3.5, .7, [-7.8, 2.7, -19.65], '#647f70', '#fff4d8', 62);
    this.sign('C를 눌러 지나가요', 2.6, .55, [8, 1.75, 7.04], '#e9dec5', '#355748', 58);
    for (let i = 0; i < 12; i++) {
      const x = i < 6 ? -23 : 23, z = -22 + (i % 6) * 8;
      this.box(this.scene, [.5, 4, .5], [x, 2, z], '#8b7551');
      for (const [dx, dy, dz, r] of [[0, 5.1, 0, 2.6], [-1.4, 4.2, .3, 1.8], [1.4, 4.5, -.2, 2]]) this.sphere(this.scene, r, [x + dx, dy, z + dz], i % 3 ? '#8baa78' : '#a8bc87');
    }
    this.buildTargets(arena.targets);
    const line = this.box(this.scene, [7.8, .02, .12], [0, .04, 11], '#ba7753', 0);
    line.name = 'starting-line';
  }
  buildTargets(targets = []) {
    for (const spec of targets) {
      const root = new THREE.Group();
      root.position.set(spec.x, spec.y, spec.z);
      const scarecrow=createFarmScarecrow(),scale=spec.height/2.61;
      for(const part of [...scarecrow.children]){
        part.position.multiplyScalar(scale);part.position.y-=spec.height/2;
        part.scale.setScalar(scale);root.add(part);
      }
      const body=root.getObjectByName('body');
      this.scene.add(root);
      this.targets.set(spec.id, { root, body, color:body.material.color.clone(), hitUntil: 0 });
      this.box(this.scene, [1.4, .15, 1.1], [spec.x, .08, spec.z], '#8e9c83');
    }
  }
  buildRifle() {
    this.weaponScene = new THREE.Scene();
    this.weaponCamera = new THREE.PerspectiveCamera(62, 1, .01, 10);
    this.weaponScene.add(this.weaponCamera, new THREE.HemisphereLight('#fff6dd', '#9aa994', 2.6));
    const light = new THREE.DirectionalLight('#fff1d8', 3);
    light.position.set(-2, 5, 3); this.weaponScene.add(light);
    this.rifleView = this.rifleAsset.create({ reducedMotion: this.reducedMotion });
    this.rig = this.rifleView.root;
    this.weaponCamera.add(this.rig);
    this.flashUntil = 0;
  }
  weaponSnapshot() {
    return { ...this.rifleView.inspect(this.weaponCamera), trajectory: this.trajectory.inspect(), projectiles: this.projectiles.inspect(), blood: this.blood.inspect(), flames: this.flames.inspect(), burns: this.burning.inspect(), shots: this.shots.inspect(), penetrations: this.penetrations.inspect(), destruction: this.destruction.inspect(), camera: { position: this.camera.position.toArray(), rotation: this.camera.rotation.toArray(), fov: this.camera.fov, projection: this.camera.projectionMatrix.toArray() }, remote: [...this.duelActors].map(([id, actor]) => ({ id, ...actor.rifleView.inspect() })) };
  }
  enableAudio() {
    this.audio ??= new AudioContext();
    this.sfx ??= new FpsSfxAudio(this.audio, { solids: this.audioSolids });
    void this.audio.resume().then(() => {
      this.sfx.setActive(true);
      this.audioPreload ??= this.sfx.preload(this.currentWeaponId || 'rifle');
    }).catch(() => {});
  }
  tone(frequency, duration, gain = .04, type = 'sine') {
    if (!this.audio || this.audio.state !== 'running') return;
    const now = this.audio.currentTime;
    const oscillator = this.audio.createOscillator(), volume = this.audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, frequency / 3), now + duration);
    volume.gain.setValueAtTime(gain, now);
    volume.gain.exponentialRampToValueAtTime(.001, now + duration);
    oscillator.connect(volume).connect(this.audio.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }
  shotSound(weaponId = 'rifle', volumeScale = 1) {
    if (!this.audio || this.audio.state !== 'running') return;
    const appearance = getFirearmAppearance(weaponId);
    if (appearance.kind === 'pulse-beam') {
      this.energyVoices ??= new Set();
      if (this.energyVoices.size >= 16) return;
      const { startHz, endHz, duration, gain } = appearance.sound;
      const now = this.audio.currentTime, oscillator = this.audio.createOscillator(), volume = this.audio.createGain();
      oscillator.type = 'sawtooth';
      oscillator.frequency.setValueAtTime(startHz, now);
      oscillator.frequency.exponentialRampToValueAtTime(endHz, now + duration);
      volume.gain.setValueAtTime(gain * volumeScale, now);
      volume.gain.exponentialRampToValueAtTime(.001, now + duration);
      oscillator.connect(volume).connect(this.audio.destination);
      this.energyVoices.add(oscillator);
      oscillator.onended = () => { this.energyVoices.delete(oscillator); oscillator.disconnect(); volume.disconnect(); };
      oscillator.start(now); oscillator.stop(now + duration);
      return;
    }
    const [duration, cutoff, pitch, volume] = appearance.sound;
    const length = Math.floor(this.audio.sampleRate * duration), buffer = this.audio.createBuffer(1, length, this.audio.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * .17));
    const source = this.audio.createBufferSource(), filter = this.audio.createBiquadFilter(), gain = this.audio.createGain();
    source.buffer = buffer;
    filter.type = 'lowpass'; filter.frequency.value = cutoff; gain.gain.value = volume * volumeScale;
    source.connect(filter).connect(gain).connect(this.audio.destination);
    source.start();
    this.tone(pitch, duration + .03, .1 * volumeScale, 'triangle');
  }
  consume(events, { epoch, audio = true } = {}) {
    const now = performance.now();
    if (audio) this.sfx?.consume(events, { epoch });
    this.rifleView.consume(events);
    this.projectiles.consume(events, { epoch });
    this.penetrations.consume(events, { epoch, source: 'local' });
    for (const event of events) {
      if (event.type === 'shot') {
        const kind = getWeapon(event.weaponId)?.attackType || 'ray';
        if (kind === 'flame') this.flames.emit(event, { kind: 'local', view: this.rifleView });
        else if (getFirearmAppearance(event.weaponId)) { this.flashUntil = getFirearmAppearance(event.weaponId).kind === 'pulse-beam' ? 0 : now + 35; if (!FPS_SFX[event.weaponId]) this.shotSound(event.weaponId); this.shots.emit(event, { kind: 'local', view: this.rifleView }); }
      }
      if (event.type === 'hit') {
        if (event.damageKind !== 'burn') this.blood.emit(event);
        const target = this.targets.get(event.targetId);
        if (target) target.hitUntil = now + 140;
        this.tone(760, .07, .025);
      }
      if (event.type === 'reload-start' && !FPS_SFX[event.weaponId]) this.tone(getWeapon(event.weaponId)?.ammoKind === 'energycell' ? 520 : 230, .11, .035, 'triangle');
      if (event.type === 'reload-end' && !FPS_SFX[event.weaponId]) this.tone(getWeapon(event.weaponId)?.ammoKind === 'energycell' ? 780 : 420, .09, .03, 'square');
      if (event.type === 'empty' && !FPS_SFX[event.weaponId]) this.tone(95, .04, .025, 'square');
      if (event.type === 'land') this.tone(70, .1, .025);
    }
  }
  consumeDuel(events, selfId, epoch) {
    this.sfx?.consume(events, { epoch, selfId });
    this.consume(events.filter(event => event.actorId === selfId), { epoch, audio: false });
    this.projectiles.consume(events.filter(event => event.actorId !== selfId), { epoch });
    this.penetrations.consume(events.filter(event => event.actorId !== selfId), { epoch, source: 'remote' });
    for (const event of events) {
      if (event.type === 'hit' && event.damageKind !== 'burn' && event.actorId !== selfId) this.blood.emit(event);
      if (event.type !== 'shot' || event.actorId === selfId) continue;
      const kind = getWeapon(event.weaponId)?.attackType || 'ray';
      const actor = this.duelActors.get(event.actorId);
      if (actor) { actor.flashUntil = (kind === 'ray' || kind === 'pellets') && getFirearmAppearance(event.weaponId)?.kind !== 'pulse-beam' ? performance.now() + 35 : 0; actor.rifleView.consume([event]); }
      if (kind === 'flame') this.flames.emit(event, { kind: 'remote', view: actor?.rifleView ?? null });
      else if (getFirearmAppearance(event.weaponId)) { if (!FPS_SFX[event.weaponId]) this.shotSound(event.weaponId, .25); this.shots.emit(event, { kind: 'remote', view: actor?.rifleView ?? null }); }
    }
  }
  showWallKit(held, preview) {
    if (held && !this.heldKit) {
      this.heldKit = createCoverKit();
      this.heldKit.position.set(.24,-.23,-.48);
      this.heldKit.scale.setScalar(.65);
      this.heldKit.rotation.y = -.3;
      this.weaponCamera.add(this.heldKit);
    }
    if (this.heldKit) this.heldKit.visible = held;
    if (preview && !this.ghostWall) {
      this.ghostWall = new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshBasicMaterial({color:'#93eab5',transparent:true,opacity:.42,depthWrite:false}));
      this.scene.add(this.ghostWall);
    }
    if (this.ghostWall) this.ghostWall.visible = Boolean(preview);
    if (preview) {
      this.ghostWall.position.set(preview.x, preview.y, preview.z);
      this.ghostWall.scale.set(preview.width, preview.height, preview.depth);
    }
  }
  syncBattleField(room){
    this.placedWallIds ??= new Set();
    for (const wall of room.walls || []) {
      if (this.placedWallIds.has(wall.id)) continue;
      const mesh = this.box(this.scene,[wall.width,wall.height,wall.depth],[wall.x,wall.y,wall.z],wall.color);
      this.destruction.state.solids.set(wall.id, wall);
      this.destruction.register(wall,[mesh]);
      this.placedWallIds.add(wall.id);
    }
    if(!this.battleField)this.battleField=new BattleFieldView(this.scene);
    this.battleField.sync(room);
  }
  // Starts downloading weapon models as soon as anyone carries them (no-op once loaded).
  preloadWeapons(player){
    const assets=this.rifleAsset;if(!assets.preload)return;
    if(player.weaponIds)assets.preload(player.weaponIds);
    if(player.weaponSlots)assets.preload(player.weaponSlots);
    const rifle=player.actor?.rifle;
    if(rifle){if(rifle.weaponId&&!assets.loaded(rifle.weaponId))assets.preload([rifle.weaponId]);const next=rifle.transition?.toId;if(next&&!assets.loaded(next))assets.preload([next]);}
  }
  removeBattleWalls(walls){
    for(const wall of walls){
      const model=this.destruction.models.get(wall.id);
      if(!model)continue;
      for(const mesh of model.replacements){mesh.removeFromParent();mesh.geometry.dispose();}
      for(const mesh of model.originals){mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();}
      model.interior?.dispose();
      this.destruction.models.delete(wall.id);
      this.destruction.state.solids.delete(wall.id);
      this.placedWallIds?.delete(wall.id);
    }
  }
  syncDuelPlayers(players, selfId, dt, battle = null) {
    this.audioPlayers = battle ? players.filter(player=>player.actor) : players;
    const viewer = battle && players.find(player => player.id === battle.viewerId);
    const present = this.presentPlayers ??= new Set();
    present.clear();
    const syncTemplates = (this.templateSyncFrame = (this.templateSyncFrame || 0) + 1) % 10 === 0;
    if (syncTemplates) syncAvatarFromTemplate(this.localAvatar);
    for (const player of players) {
      if (battle) this.preloadWeapons(player);
      if (player.id === selfId) continue;
      present.add(player.id);
      let model = this.duelActors.get(player.id);
      if(!player.actor){if(model){model.root.visible=false;model.life=null;}continue;}
      if (!model) {
        const root = new THREE.Group();
        const torso = this.box(root, [.6, .7, .36], [0, .95, 0], '#c89172', .12);
        const head = this.sphere(root, .22, [0, 1.55, 0], '#f0d5ac');
        const legs = [], hands = [];
        for (const side of [-1, 1]) {
          this.sphere(head, .025, [side * .08, .02, -.207], '#334f44');
          legs.push(this.box(root, [.19, .6, .22], [side * .16, .32, 0], '#54796c', .06));
          hands.push(this.sphere(root, .11, [side * .36, .95, -.15], '#f0d5ac'));
        }
        const hat = this.box(root, [.68, .11, .42], [0, 1.72, 0], '#688b74', .05);
        const resources = new Set();
        root.traverse(node => { if (node.geometry) resources.add(node.geometry); for (const mat of [].concat(node.material || [])) resources.add(mat); });
        const rifleView = this.rifleAsset.create({ world: true, reducedMotion: this.reducedMotion, loadoutOnly: Boolean(battle) });
        const weapon = rifleView.root;
        weapon.position.set(.23, 1.05, -.28);
        root.add(weapon); this.scene.add(root);
        model = { root, torso, head, hat, legs, hands, weapon, rifleView, resources, life: null, flashUntil: 0, target: new THREE.Vector3() };
        if(battle&&this.AvatarCtor){for(const part of [torso,head,hat,...legs,...hands])part.visible=false;model.lookRef=player.look;model.lookKey=lookKey(player.look);model.avatar=this.createAvatar(player.look,model.lookKey);root.add(model.avatar.root);}
        this.duelActors.set(player.id, model);
      }
      // The look key is only recomputed when the look object changes, not every frame.
      if(model.avatar&&model.lookRef!==player.look){
        model.lookRef=player.look;const key=lookKey(player.look);
        if(model.lookKey!==key){for(const rim of model.outline||[])rim.removeFromParent();model.outline=null;model.avatar.dispose();model.avatar=this.createAvatar(player.look,key);model.lookKey=key;model.root.add(model.avatar.root);}
      }
      if(syncTemplates)syncAvatarFromTemplate(model.avatar);
      const pose = player.actor.player;
      model.root.visible = player.hp > 0 && player.connected !== false;
      if (battle) {
        const allied=battleAllies(battle,viewer,player);
        if(allied&&!model.outline){
          const material=new THREE.ShaderMaterial({
            uniforms:{tint:{value:new THREE.Color(viewer.team===1?'#72e4ff':'#ff9c98')}},
            depthTest:false,depthWrite:false,transparent:true,
            vertexShader:'varying vec3 n; varying vec3 eye; void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;eye=-p.xyz;gl_Position=projectionMatrix*p;}',
            fragmentShader:'uniform vec3 tint; varying vec3 n; varying vec3 eye; void main(){float edge=1.-smoothstep(.14,.48,abs(dot(normalize(n),normalize(eye))));if(edge<.08)discard;gl_FragColor=vec4(tint,edge);}',
          });
          model.resources.add(material);
          model.outline=(model.avatar?model.avatar.meshes:[model.torso,model.head,...model.legs,...model.hands]).map(part=>{
            const rim=new THREE.Mesh(part.geometry,material);rim.renderOrder=50;part.add(rim);return rim;
          });
        }
        if(model.outline)for(const rim of model.outline){rim.visible=allied;rim.frustumCulled=false;}
        if(allied&&!model.nameTag&&typeof document!=='undefined'){
          const canvas=document.createElement('canvas');canvas.width=512;canvas.height=72;
          const ctx=canvas.getContext('2d');ctx.font='bold 32px sans-serif';ctx.textAlign='center';ctx.lineWidth=7;ctx.strokeStyle='#182925';ctx.strokeText(player.name||'팀원',256,46,490);ctx.fillStyle='#fff';ctx.fillText(player.name||'팀원',256,46,490);
          const map=new THREE.CanvasTexture(canvas),material=new THREE.SpriteMaterial({map,depthTest:false,depthWrite:false,transparent:true});
          model.nameTag=new THREE.Sprite(material);model.nameTag.scale.set(2.8,.4,1);model.nameTag.position.y=2;model.nameTag.renderOrder=60;model.nameTag.frustumCulled=false;model.root.add(model.nameTag);model.resources.add(map);model.resources.add(material);
        }
        if(model.nameTag){model.nameTag.visible=allied;model.nameTag.position.y=pose.stance==='prone'?.9:pose.stance==='crouched'?1.4:2;}
        if (player.kitHeld && !model.coverKit) {
          model.coverKit = createCoverKit();
          model.coverKit.position.set(.13,.89,-.32);
          model.root.add(model.coverKit);
          model.coverKit.traverse(part => {
            if (part.geometry) model.resources.add(part.geometry);
            if (part.material) model.resources.add(part.material);
          });
        }
        if (model.coverKit) model.coverKit.visible = Boolean(player.kitHeld);
        model.weapon.visible=player.armed??Boolean(player.weaponIds?.length);
      }
      model.generation = pose.generation;
      model.burn = player.actor.burn;
      model.stance = pose.stance;
      model.pitch = pose.pitch;
      const target = model.target.set(pose.x, pose.y, pose.z);
      if (model.life !== player.lifeId) { model.root.position.copy(target); model.root.rotation.y = pose.yaw; model.life = player.lifeId; model.rifleView.reset(); }
      else if(battle)model.root.position.copy(target);else model.root.position.lerp(target, 1 - Math.exp(-18 * dt));
      const delta = Math.atan2(Math.sin(pose.yaw - model.root.rotation.y), Math.cos(pose.yaw - model.root.rotation.y));
      model.root.rotation.y += delta * (1 - Math.exp(-20 * dt));
      if(model.avatar){const local=Object.assign(model.avatarPose??={},pose);local.yaw=0;animateFpsAvatar(model.avatar,local,dt,performance.now()/1000,this.motionEnabled);model.avatar.root.rotation.y=Math.PI;}
      const crouched = pose.stance === 'crouched';
      model.torso.position.y = anchorHeight(pose.stance, 'torso');
      model.head.position.y = anchorHeight(pose.stance, 'head');
      model.hat.position.y = crouched ? 1.07 : 1.72;
      for (const leg of model.legs) { leg.position.y = crouched ? .18 : .32; leg.scale.y = crouched ? .6 : 1; }
      model.weapon.position.y = pose.stance==='prone'?.38:crouched ? .7 : 1.05;
      if(model.avatar?.joints.handR){model.root.updateWorldMatrix(true,true);model.avatar.joints.handR.getWorldPosition(model.weapon.position);model.root.worldToLocal(model.weapon.position);model.weapon.position.z-=.12;}
      model.weapon.rotation.x = pose.pitch;
      model.rifleView.update(player.actor, { fireCancelled: player.connected === false }, dt, player.hp > 0 && player.connected !== false);
      const handPose = model.rifleView.handPose?.();
      for (const [index, hand] of model.hands.entries()) {
        if (handPose?.[index]) model.root.worldToLocal(hand.position.copy(handPose[index]));
        else hand.position.set(index ? .36 : -.36, crouched ? .62 : .95, -.15);
      }
      const attackType = getWeapon(player.actor.rifle.weaponId)?.attackType;
      model.rifleView.flash.visible = performance.now() < model.flashUntil && !this.reducedMotion && (attackType === 'ray' || attackType === 'pellets') && getFirearmAppearance(player.actor.rifle.weaponId)?.kind !== 'pulse-beam';
    }
    for (const [id, model] of this.duelActors) if (!present.has(id)) {
      model.rifleView.dispose();model.avatar?.dispose();
      model.root.removeFromParent();
      for (const resource of model.resources) resource.dispose();
      this.duelActors.delete(id);
    }
  }
  queryPlayers() {
    return [...this.duelActors].map(([id, model]) => ({ id, player: { x: model.root.position.x, y: model.root.position.y, z: model.root.position.z, yaw: model.root.rotation.y, pitch: model.pitch, stance: model.stance, alive: model.root.visible } }));
  }
  render(snapshot, dt, input = {}, { active = true, effectsActive = active, localBeam = null, localTrajectory = null, remoteBeams = [], selfId = 'local' } = {}) {
    this.currentWeaponId = snapshot.rifle.weaponId;
    if (this.sfx) {
      this.sfx.setEpoch(snapshot.epoch);
      this.sfx.setActive(active && effectsActive);
      this.sfx.syncActor(snapshot, { id: selfId, local: true, input, active });
      for (const player of this.audioPlayers || []) if (player.id !== selfId) this.sfx.syncActor(player.actor, { id: player.id, local: false, active: effectsActive && player.hp > 0 && player.connected !== false });
      const retained = this.retainedAudio ??= new Set();
      retained.clear(); retained.add(selfId);
      for (const player of this.audioPlayers || []) retained.add(player.id);
      this.sfx.retainActors(retained);
      // The listener is read as "current pose" only, so one object is reused.
      const listener = Object.assign(this.audioListener ??= {}, snapshot.player);
      listener.y = snapshot.player.y + snapshot.player.eyeHeight;
      this.sfx.syncWorld(snapshot, listener);
    }
    this.destruction.sync(snapshot.destruction, snapshot.epoch, { animate: effectsActive });
    this.destruction.update(effectsActive ? dt : 0);
    this.penetrations.removeOpenMarks(this.destruction);
    const now = performance.now(), p = snapshot.player;
    if(this.localAvatar){this.localAvatar.root.visible=p.alive!==false;this.localAvatar.root.position.set(p.x,p.y,p.z);animateFpsAvatar(this.localAvatar,p,dt,now/1000,this.motionEnabled);}
    this.ads = this.rifleView.update(snapshot, input, dt, active);
    const weapon = getWeapon(snapshot.rifle.weaponId);
    this.rig.visible = p.alive !== false && snapshot.armed !== false && !(weapon?.aimMode === 'scope' && this.ads > .95);
    this.camera.position.set(p.x, p.y + p.eyeHeight, p.z);
    this.camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
    this.camera.fov = 78 + this.ads * ((weapon?.aimFov ?? 58) - 78);
    this.camera.updateProjectionMatrix();
    this.yardWorld?.updateEnvironment(this.camera);
    this.camera.updateWorldMatrix(true, false);
    this.weaponCamera.updateWorldMatrix(true, true);
    this.rifleView.flash.visible = now < this.flashUntil && !this.reducedMotion && (weapon?.attackType === 'ray' || weapon?.attackType === 'pellets') && getFirearmAppearance(weapon.id)?.kind !== 'pulse-beam';
    this.blood.update(dt);
    this.flames.update(effectsActive ? dt : 0, { camera: this.camera, weaponCamera: this.weaponCamera });
    this.shots.setBeams(effectsActive && (active && localBeam || remoteBeams.length) ? [
      ...(active && localBeam ? [{ actorId: selfId, beam: localBeam, source: { kind: 'local', view: this.rifleView } }] : []),
      ...remoteBeams.filter(({ actorId }) => this.duelActors.get(actorId)?.root.visible).map(entry => ({ ...entry, source: { kind: 'remote', view: this.duelActors.get(entry.actorId).rifleView } })),
    ] : NO_ENTRIES);
    this.shots.update(effectsActive ? dt : 0, { camera: this.camera, weaponCamera: this.weaponCamera });
    this.penetrations.update(effectsActive ? dt : 0, { epoch: snapshot.epoch });
    for (const target of snapshot.targets) {
      const model = this.targets.get(target.id);
      if (!model) continue;
      model.root.visible = target.alive;
      model.root.rotation.z = now < model.hitUntil && !this.reducedMotion ? Math.sin(now * .05) * .06 : 0;
      model.body.material.color.set(now < model.hitUntil ? '#fff0d0' : model.color);
    }
    // BurningEffects.sync copies its entries, so the array and per-actor entries are reused each frame.
    const burning = this.burningEntries ??= [];
    burning.length = 0;
    if (effectsActive) {
      for (const target of snapshot.targets) burning.push({ ...target, id: `target:${target.id}`, y: target.y - .75, height: 1.7, radius: .36 });
      for (const [id, model] of this.duelActors) {
        const entry = model.burnEntry ??= { id: `player:${id}`, radius: .33 }, position = model.root.position;
        entry.generation = model.generation; entry.burn = model.burn; entry.alive = model.root.visible;
        entry.x = position.x; entry.y = position.y; entry.z = position.z; entry.height = model.stance === 'crouched' ? 1.15 : 1.8;
        burning.push(entry);
      }
      if (snapshot.burn && p.alive !== false) for (const side of [-1, 1]) {
        const position = this.camera.getWorldDirection(TEMP_DIRECTION).multiplyScalar(.65).add(this.camera.position);
        position.x += Math.cos(p.yaw) * side * .37;
        position.z -= Math.sin(p.yaw) * side * .37;
        position.y -= .38;
        burning.push({ id: `local:${side}`, generation: p.generation, burn: snapshot.burn, x: position.x, y: position.y, z: position.z, height: .28, radius: .07 });
      }
    }
    this.burning.sync(burning);
    this.burning.update(effectsActive ? dt : 0);
    // Contact frames are cached per model; only generation/alive change between frames.
    const frames = this.contactFrames ??= [];
    frames.length = 0;
    for (const target of snapshot.targets) {
      const model = this.targets.get(target.id);
      if (!model) continue;
      model.root.updateWorldMatrix(true, true);
      const frame = model.contactFrame ??= { type: 'target', id: target.id,
        hitAnchor: pose => new THREE.Matrix4().makeTranslation(pose.x, pose.y, pose.z),
        renderAnchor: () => model.root.matrixWorld,
        projectContact: (contact, incoming, anchor) => projectContactToGeometry(model.body, anchor.clone().multiply(model.body.matrix), contact, incoming) };
      frame.generation = target.generation; frame.alive = model.root.visible;
      frames.push(frame);
    }
    for (const [id, model] of this.duelActors) {
      model.root.updateWorldMatrix(true, true);
      const frame = model.contactFrame ??= { type: 'player', id,
        hitAnchor: (pose, contact) => {
          const part = contact.y - pose.y > (pose.stance === 'crouched' ? .78 : 1.3) ? 'head' : 'torso';
          const matrix = new THREE.Matrix4().compose(new THREE.Vector3(pose.x, pose.y, pose.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), pose.yaw), new THREE.Vector3(1, 1, 1));
          matrix.multiply(new THREE.Matrix4().makeTranslation(0, anchorHeight(pose.stance, part), 0)); matrix.userDataPart = part; return matrix;
        },
        renderAnchor: part => model[part || 'torso'].matrixWorld,
        projectContact: (contact, incoming, anchor) => projectContactToGeometry(model[anchor.userDataPart], anchor, contact, incoming) };
      frame.generation = model.generation; frame.alive = model.root.visible;
      frames.push(frame);
    }
    this.projectiles.sync(snapshot.projectiles || [], snapshot.epoch, frames);
    this.projectiles.update(effectsActive ? dt : 0);
    this.trajectory.update(active ? localTrajectory : null, this.camera, this.viewportHeight);
    this.renderer.autoClear = true;
    this.renderer.render(this.scene, this.camera);
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.weaponScene, this.weaponCamera);
  }
  resize() {
    const width = innerWidth, height = innerHeight;
    this.viewportHeight = height;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.weaponCamera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.weaponCamera.updateProjectionMatrix();
  }
  reset() {
    this.sfx?.reset();
    for (const oscillator of this.energyVoices || []) {
      oscillator.stop();
      oscillator.onended?.();
      oscillator.onended = null;
    }
    this.eye = null; this.ads = 0; this.flashUntil = 0; this.rifleView?.reset();
    this.blood.clear();
    this.flames.clear();
    this.burning.clear();
    this.shots.clear();
    this.penetrations.clear();
    this.destruction?.reset();
    this.projectiles.clear();
    this.trajectory.update(null);
  }
  dispose() {
    this.disposed=true;this.localAvatar?.dispose();this.localAvatar=null;
    this.reset();
    this.battleField?.dispose();
    this.syncDuelPlayers([], '', 0);
    this.rifleView.dispose();
    this.blood.dispose();
    this.flames.dispose();
    this.burning.dispose();
    this.shots.dispose();
    this.penetrations.dispose();
    this.destruction?.dispose();
    this.projectiles.dispose();
    this.trajectory.dispose();
    if(this.borrowedYardParent)this.borrowedYardParent.add(this.yardWorld.group);
    else this.yardWorld?.group.traverse(o=>{for(const m of [].concat(o.material||[]))for(const t of m.userData.terrainMaps||[])t.dispose();});
    for (const scene of [this.scene, this.weaponScene]) scene.traverse(object => {
      object.geometry?.dispose();
      for (const mat of [].concat(object.material || [])) { mat.map?.dispose(); mat.dispose(); }
    });
    this.renderer.dispose();
    this.sfx?.dispose();
    void this.audio?.close();
  }
}
