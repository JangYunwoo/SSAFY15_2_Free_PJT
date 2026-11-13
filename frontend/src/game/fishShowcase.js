import * as THREE from 'three';
import { buildCaughtFish, animateCaughtFish, disposeCaughtFish, CM } from './caughtFishMesh.js';

export const FISH_SHOW_SECONDS = 8;
// 큰 어종도 길이에 따른 차이를 유지하되 화면을 덮지 않도록 4m에서 제한한다.
export const showcaseFishLength = cm => Math.max(12, Math.min(400, Number(cm) || 20)) * CM;
// 자랑할 수 있는 자리: 섬 밖(섬 · 배는 한 무리) 또는 집 안(회원 집 space:<id> · 혼자 쓰는 집 shop:home). 그 밖은 null.
//  자랑하는 동안 이 값이 바뀌면(집에서 나가기 · 섬에서 집에 들어가기) 물고기를 내린다.
export const fishShowPlace = place => ['world', 'boat'].includes(place) ? 'outdoor'
  : place === 'shop:home' || (typeof place === 'string' && place.startsWith('space:')) ? place : null;
// 물고기는 손목의 월드 좌표에 놓으므로 캐릭터가 있는 씬(섬 · 집 안)에 같이 둔다.
const sceneOf = object => { while (object && !object.isScene) object = object.parent; return object || null; };

// 낚은 물고기를 보여 줄 때 내 캐릭터와 다른 주민에게 같은 관절 포즈를 적용한다.
// 손목의 실제 월드 좌표를 기준으로 물고기를 놓아 체형과 크기가 달라도 손에서 뜨지 않는다.
export function poseShowcaseFish(avatar, fish, time, target = new THREE.Vector3()) {
  const { root, joints: J } = avatar;
  J.armL.rotation.x = J.armR.rotation.x = -1.25;
  J.armL.rotation.z = 0.28;
  J.armR.rotation.z = -0.28;
  root.updateMatrixWorld(true);
  if (J.handL && J.handR) {
    J.handL.getWorldPosition(target);
    target.add(J.handR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    target.y += 0.08 * root.scale.y;
  } else {
    // 오래된 캐릭터 프리뷰와 부분 객체 테스트용 폴백.
    J.head.getWorldPosition(target);
    target.y -= 0.12 * root.scale.y;
  }
  target.x += Math.sin(root.rotation.y) * 0.08 * root.scale.x;
  target.z += Math.cos(root.rotation.y) * 0.08 * root.scale.z;
  fish.position.copy(target);
  animateCaughtFish(fish, time);
  fish.rotation.y = root.rotation.y + Math.PI;
  return target;
}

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
    const scene = sceneOf(avatar.root) || this.scene;
    if (this.fish.parent !== scene) scene.add(this.fish);
    this.fish.visible = visible;
    if (!visible) return;
    poseShowcaseFish(avatar, this.fish, time, this.position);
  }
  clear() { if (this.fish) this.dispose(this.fish); this.fish = null; this.remaining = 0; }
}
