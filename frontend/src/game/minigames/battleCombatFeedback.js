import * as THREE from 'three';
import {BATTLE_FIRE_FEEL,sampleWeaponKick} from './battleWeaponFeel.js';

// Cosmetic only. Never alters aim, hit tests, ammunition, or simulation time.
export class BattleCombatFeedback {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
    this.pending = [];
    this.reduced = false;
    this.shellGeometry = new THREE.CylinderGeometry(.009, .009, .034, 6);
    this.sparkGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.dustGeometry = new THREE.IcosahedronGeometry(1, 1);
    this.shellMaterial = new THREE.MeshStandardMaterial({ color: '#b88d44', metalness: .75, roughness: .3 });
    this.hullGeometry = new THREE.CylinderGeometry(.012,.012,.045,8);
    this.hullCapGeometry = new THREE.CylinderGeometry(.013,.013,.006,8);
    this.hullMaterial = new THREE.MeshStandardMaterial({color:'#a64132',metalness:.12,roughness:.55});
    this.light = new THREE.PointLight('#ffd6a0', 0, 3, 2);
    scene.add(this.light);
    this.flashUntil = 0;
    this.kickAt = -Infinity;
    this.kickCategory = 'rifle';
    this.hurtAt = -Infinity;
  }

  add(kind, position, velocity, { size = .04, life = .3, color = '#e2c296' } = {}) {
    if (this.active.length >= 80) this.remove(this.active[0]);
    const shell = kind === 'shell' || kind === 'hull';
    const material = kind==='hull'?this.hullMaterial:shell ? this.shellMaterial : new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: kind === 'dust' ? .25 : .9, depthWrite: false
    });
    const mesh = new THREE.Mesh(kind==='hull'?this.hullGeometry:shell ? this.shellGeometry : kind === 'dust' ? this.dustGeometry : this.sparkGeometry, material);
    if(kind==='hull'){const cap=new THREE.Mesh(this.hullCapGeometry,this.shellMaterial);cap.position.y=-.02;mesh.add(cap);}
    mesh.position.copy(position);
    if (!shell) mesh.scale.setScalar(size);
    this.scene.add(mesh);
    this.active.push({ mesh, velocity, kind, age: 0, life, size, opacity: material.opacity });
  }

  shot(position, yaw = 0, { own = false, rifle = false, category=rifle?'rifle':'pistol', ejection } = {}) {
    const now = performance.now();
    const profile=BATTLE_FIRE_FEEL[category]||BATTLE_FIRE_FEEL.rifle;
    if (own) {this.kickAt = now;this.kickCategory=category;}
    if (!this.reduced) {
      this.light.position.copy(position);
      this.light.intensity = profile.light;
      this.flashUntil = now + profile.flashMs;
      {
        const right = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
        const velocity=right.multiplyScalar(category==='pistol'?.9:1.2).add(new THREE.Vector3(0,1.1,0));
        if(profile.shellDelay){if(this.pending.length>=16)this.pending.shift();this.pending.push({delay:profile.shellDelay,position:(ejection||position).clone(),velocity});}
        else this.add('shell',ejection||position,velocity,{life:.65});
        for (let i = 0; i < profile.smoke; i++) this.add('dust', position, new THREE.Vector3(Math.sin(yaw) * .22, .12 + i * .06, -Math.cos(yaw) * .22), { size: (.018 + i * .009)*(category==='shotgun'?1.15:1), life: .22 + i * .035, color: '#b4b9b7' });
      }
    }
  }

  impact(position, { character = false, ground = false, yaw = 0, category='rifle' } = {}) {
    // Six pellet impacts stay distinct without six full rifle-sized bursts.
    const count = this.reduced ? 2 : category==='shotgun'?(character?3:5):category==='pistol'?(character?4:6):character ? 5 : 9;
    for (let i = 0; i < count; i++) {
      const angle = i * 2.39996 + yaw;
      const velocity = new THREE.Vector3(Math.cos(angle) * .7, .3 + (i % 3) * .25, Math.sin(angle) * .7);
      if (!ground) velocity.z += Math.cos(yaw) * .5;
      this.add(character || ground ? 'dust' : 'spark', position, velocity, {
        size: (character ? .025 : ground ? .035 : .012)*(category==='shotgun'?1.2:category==='pistol'?.85:1),
        life: .16 + (i % 4) * .055,
        color: character ? '#6dc6ca' : ground ? '#bda17e' : '#ffd092'
      });
    }
  }

  hurt() { this.hurtAt = performance.now(); }
  kick(now = performance.now()) {
    return sampleWeaponKick(this.kickCategory,(now-this.kickAt)/1000);
  }
  hurtRoll(now = performance.now()) {
    const age = now - this.hurtAt;
    return this.reduced || age < 0 || age > 400 ? 0 : Math.sin(age * .035) * Math.exp(-age / 85) * .012;
  }
  update(dt, now) {
    if (now > this.flashUntil) this.light.intensity = 0;
    for(const item of [...this.pending]){item.delay-=dt;if(item.delay<=0){if(!this.reduced)this.add('hull',item.position,item.velocity,{life:.8});this.pending.splice(this.pending.indexOf(item),1);}}
    for (const item of [...this.active]) {
      item.age += dt;
      if (item.age >= item.life) { this.remove(item); continue; }
      item.mesh.position.addScaledVector(item.velocity, dt);
      item.velocity.y -= (item.kind === 'dust' ? .4 : 4.5) * dt;
      if (item.kind === 'shell' || item.kind === 'hull') {
        item.mesh.rotation.x += dt * 14;
        item.mesh.rotation.z += dt * 9;
      } else {
        const phase = item.age / item.life;
        item.mesh.material.opacity = item.opacity * (1 - phase);
        item.mesh.scale.setScalar(item.size * (item.kind === 'dust' ? 1 + phase * 3 : 1));
      }
    }
  }
  remove(item) {
    item.mesh.removeFromParent();
    if (item.mesh.material !== this.shellMaterial && item.mesh.material !== this.hullMaterial) item.mesh.material.dispose();
    this.active.splice(this.active.indexOf(item), 1);
  }
  clear() {
    for (const item of [...this.active]) this.remove(item);
    this.pending=[];
    this.light.intensity = 0;
    this.kickAt = this.hurtAt = -Infinity;
  }
  dispose() {
    this.clear();
    this.light.removeFromParent();
    for (const resource of [this.shellGeometry, this.sparkGeometry, this.dustGeometry, this.shellMaterial,this.hullGeometry,this.hullCapGeometry,this.hullMaterial]) resource.dispose();
  }
}
