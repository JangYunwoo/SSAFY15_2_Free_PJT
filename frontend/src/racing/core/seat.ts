import * as THREE from 'three';
import { HEAD_OUT } from '../vehicle/cars/DrawnBodyVisual';
import { keepHeadOnly, showWholeAvatar } from '../../game/avatarHeadOnly.js';

/** 앉은 캐릭터를 차 자리(seatPoint)에. 자리가 없는 차면 안 붙인다.
 *  headOnly(그린 몸통): 몸통 안에 묻혀 머리만 윗면 위로 (앉은 키의 HEAD_OUT 만큼).
 *  팔 · 손은 몸통 폭보다 넓어 옆으로 삐져나오니 머리(+모자 · 머리카락) 말고는 숨김 (avatar.userData.head = 머리 관절) */
export function seatDriver(visual: { root: THREE.Object3D; seatPoint?: THREE.Vector3; headOnly?: boolean }, avatar: THREE.Object3D): void {
  if (!visual.seatPoint) return;
  avatar.position.copy(visual.seatPoint);
  if (visual.headOnly) {
    const h = new THREE.Box3().setFromObject(avatar).getSize(new THREE.Vector3()).y;
    avatar.position.y -= h * (1 - HEAD_OUT);
    keepHeadOnly(avatar);
  } else {
    showWholeAvatar(avatar);
  }
  visual.root.add(avatar);
}
