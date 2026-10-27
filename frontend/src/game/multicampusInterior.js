import * as THREE from 'three';
import { Interior, SHOP_INFO } from './interior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';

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
    this.player.position.set(this.studySeat.x, 0, this.studySeat.z + 0.95);
    this.studySeat = null;
    this.studyTyping = false;
  }

  setStudyStatus(state) {
    this.studyTyping = !!state?.session && ['STARTED', 'COMPLETED'].includes(state.session.status);
  }

  update(dt, t, keys, busy, mirror, stick) {
    const nearest = super.update(dt, t, keys, busy || !!this.studySeat, mirror, stick);
    if (!this.studySeat) return nearest;
    this.player.position.set(this.studySeat.x, -0.42, this.studySeat.z);
    this.yaw = this.studySeat.yaw;
    this.avatar.animate(dt, t, { yaw: this.yaw, work: this.studyTyping, fidget: !this.studyTyping });
    this.avatar.seatPose(dt, true);
    return { kind: 'leaveStudy', x: this.studySeat.x, z: this.studySeat.z, r: 1, label: '자리에서 일어나기' };
  }

  build_multicampus() {
    const S = this.scene;

    // Lobby information desk and a compact lounge.
    box(2.1, 0.85, 0.65, '#f4d5ad', 2.8, 0.43, 1.6, S);
    box(2.2, 0.09, 0.75, '#ec9d68', 2.8, 0.9, 1.6, S);
    this.rect(1.7, 3.9, 1.2, 2.0);
    box(1.5, 0.42, 0.68, '#90b9a5', -2.9, 0.3, 2.15, S);
    box(1.5, 0.65, 0.18, '#90b9a5', -2.9, 0.68, 2.43, S);
    this.rect(-3.7, -2.1, 1.78, 2.53);

    // Corridor doors suggest additional classrooms and an elevator for later expansion.
    for (const x of [-3.35, 0, 3.35]) {
      box(1.35, 2.15, 0.08, x === 3.35 ? '#a9b7c3' : '#d9b58f', x, 1.08, -3.48, S);
      box(0.1, 0.1, 0.08, '#56616b', x + 0.45, 1.05, -3.41, S);
    }

    // One working classroom: three computers, with the left seat enabled for the MVP.
    for (const [i, x] of [-2.7, 0, 2.7].entries()) {
      box(1.75, 0.08, 0.72, '#c99b70', x, 0.78, -1.35, S);
      box(0.08, 0.76, 0.08, '#7a5a43', x - 0.7, 0.38, -1.35, S);
      box(0.08, 0.76, 0.08, '#7a5a43', x + 0.7, 0.38, -1.35, S);
      box(0.92, 0.58, 0.08, '#334b5d', x, 1.18, -1.62, S);
      box(0.78, 0.44, 0.02, i === 0 ? '#82d6bd' : '#8ebfe2', x, 1.18, -1.57, S);
      box(0.08, 0.4, 0.08, '#56616b', x, 0.82, -1.58, S);
      box(0.75, 0.1, 0.68, '#7890a3', x, 0.45, -0.35, S);
      box(0.75, 0.75, 0.12, '#7890a3', x, 0.82, 0, S);
      this.rect(x - 0.92, x + 0.92, -1.72, -0.92);
    }
    this.spots.push({ kind: 'study', x: -2.7, z: -0.45, r: 1.0,
      label: '자리에 앉아 공부하기', seat: { x: -2.7, z: -0.42, yaw: Math.PI } });

    const board = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.75),
      toonMat({ map: signTexture('오늘의 강의  ·  웹 서비스 프로젝트', { w: 384, h: 80, size: 22 }) }));
    board.position.set(0, 2.35, -3.5); S.add(board);

    const clock = new THREE.Mesh(new THREE.CircleGeometry(0.35, 20), toonMat('#fffdf5'));
    clock.position.set(3.75, 2.55, -3.48); S.add(clock);
    box(0.035, 0.25, 0.025, '#39434b', 3.75, 2.58, -3.43, S).rotation.z = -0.25;
    box(0.025, 0.18, 0.025, '#39434b', 3.75, 2.57, -3.42, S).rotation.z = 1.1;
  }
}
