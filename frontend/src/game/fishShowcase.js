import * as THREE from 'three';
import { buildCaughtFish, animateCaughtFish, disposeCaughtFish, CM } from './caughtFishMesh.js';

export const FISH_SHOW_SECONDS = 8;
// 큰 어종도 길이에 따른 차이를 유지하되 화면을 덮지 않도록 4m에서 제한한다.
export const showcaseFishLength = cm => Math.max(12, Math.min(400, Number(cm) || 20)) * CM;

export class FishShowcase {
  constructor(scene, { build = buildCaughtFish, dispose = disposeCaughtFish } = {}) {
    this.scene = scene; this.build = build; this.dispose = dispose;
    this.position = new THREE.Vector3();
  }
  show(fish) {
    this.clear();
    if (!fish?.speciesCode || !Number.isFinite(fish.lengthCm) || fish.lengthCm <= 0) return false;
    this.fish = this.build(fish, { lite: true });
    const scale = showcaseFishLength(fish.lengthCm) / this.fish.userData.length;
    this.fish.scale.multiplyScalar(scale);
    this.fish.userData.inner.rotation.z = 0;
    this.fish.userData.inner.position.y = 0;
    this.scene.add(this.fish); this.remaining = FISH_SHOW_SECONDS;
    return true;
  }
  update(avatar, dt, time, visible = true, cancel = false) {
    if (!this.fish) return;
    this.remaining -= dt;
    if (this.remaining <= 0 || cancel || !avatar) { this.clear(); return; }
    this.fish.visible = visible;
    if (!visible) return;
    const root = avatar.root;
    root.updateMatrixWorld(true);
    avatar.joints.head.getWorldPosition(this.position);
    // 양손으로 정면에 들어 올려 주변에서도 물고기 옆모습이 보이게 한다.
    this.position.x += Math.sin(root.rotation.y) * .65;
    this.position.z += Math.cos(root.rotation.y) * .65;
    this.position.y -= .12;
    this.fish.position.copy(this.position);
    avatar.joints.armR.rotation.x = -1.25;
    avatar.joints.armL.rotation.x = -1.25;
    animateCaughtFish(this.fish, time);
    this.fish.rotation.y = root.rotation.y;
  }
  clear() { if (this.fish) this.dispose(this.fish); this.fish = null; this.remaining = 0; }
}
