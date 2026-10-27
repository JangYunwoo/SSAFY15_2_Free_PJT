import * as THREE from 'three';
import { Interior, SHOP_INFO } from './interior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import {
  MULTICAMPUS_CHAIR, MULTICAMPUS_DESK_X, MULTICAMPUS_STUDY_SEAT, MULTICAMPUS_STUDY_SPOTS,
} from './multicampusLayout.js';

SHOP_INFO.multicampus ||= {
  title: '멀티캠퍼스', floor: '#e6dccb', wall: '#fffaf2', accent: '#ec9d68', panel: null,
};

export class MulticampusInterior extends Interior {
  constructor(options = {}) {
    super('multicampus', options);
  }

  sitStudy(spot) {
    this.studySeat = spot.seat;
    this.studyTyping = false;
  }

  standStudy() {
    if (!this.studySeat) return;
    this.player.position.set(this.studySeat.x, 0, MULTICAMPUS_STUDY_SEAT.standZ);
    this.studySeat = null;
    this.studyTyping = false;
  }

  setStudyStatus(state) {
    this.studyTyping = !!state?.session && ['STARTED', 'COMPLETED'].includes(state.session.status);
  }

  update(dt, t, keys, busy, mirror, stick) {
    const nearest = super.update(dt, t, keys, busy || !!this.studySeat, mirror, stick);
    if (!this.studySeat) return nearest;
    this.player.position.set(this.studySeat.x, MULTICAMPUS_STUDY_SEAT.y, this.studySeat.z);
    this.yaw = this.studySeat.yaw;
    this.avatar.animate(dt, t, { yaw: this.yaw, work: this.studyTyping, fidget: !this.studyTyping });
    this.avatar.seatPose(dt, true);
    return { kind: 'leaveStudy', x: this.studySeat.x, z: this.studySeat.z, r: 1, label: '자리에서 일어나기' };
  }

  build_multicampus() {
    const S = this.scene;

    // A single, uncluttered training room with three usable workstations.
    for (const [i, x] of MULTICAMPUS_DESK_X.entries()) {
      box(1.75, 0.08, 0.72, '#c99b70', x, 0.78, -1.35, S);
      box(0.08, 0.76, 0.08, '#7a5a43', x - 0.7, 0.38, -1.35, S);
      box(0.08, 0.76, 0.08, '#7a5a43', x + 0.7, 0.38, -1.35, S);
      box(0.92, 0.58, 0.08, '#334b5d', x, 1.18, -1.62, S);
      box(0.78, 0.44, 0.02, i === 0 ? '#82d6bd' : '#8ebfe2', x, 1.18, -1.57, S);
      box(0.08, 0.4, 0.08, '#56616b', x, 0.82, -1.58, S);
      box(0.75, MULTICAMPUS_CHAIR.seatHeight, 0.68, '#7890a3', x, MULTICAMPUS_CHAIR.seatY, -0.35, S);
      box(0.75, MULTICAMPUS_CHAIR.backHeight, 0.12, '#7890a3', x, MULTICAMPUS_CHAIR.backY, 0, S);
      this.rect(x - 0.92, x + 0.92, -1.72, -0.92);
    }
    this.spots.push(...MULTICAMPUS_STUDY_SPOTS);

    // Side storage keeps the entry and center aisle clear.
    box(0.55, 1.45, 1.8, '#f4d5ad', -4.25, 0.73, 1.75, S);
    box(0.55, 1.45, 1.8, '#f4d5ad', 4.25, 0.73, 1.75, S);
    for (const x of [-4.25, 4.25]) for (const y of [0.45, 0.9, 1.35]) {
      box(0.6, 0.06, 1.82, '#ec9d68', x, y, 1.75, S);
    }
    this.rect(-4.58, -3.92, 0.82, 2.68);
    this.rect(3.92, 4.58, 0.82, 2.68);

    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.75),
      toonMat({ map: signTexture('오늘의 강의  ·  웹 서비스 프로젝트', { w: 384, h: 80, size: 22 }) }));
    board.position.set(0, 2.35, -3.5); S.add(board);

    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.35, 20), toonMat('#fffdf5'));
    clock.position.set(3.75, 2.55, -3.48); S.add(clock);
    box(0.035, 0.25, 0.025, '#39434b', 3.75, 2.58, -3.43, S).rotation.z = -0.25;
    box(0.025, 0.18, 0.025, '#39434b', 3.75, 2.57, -3.42, S).rotation.z = 1.1;
  }
}
