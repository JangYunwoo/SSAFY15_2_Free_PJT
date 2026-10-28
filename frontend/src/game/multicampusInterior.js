import * as THREE from 'three';
import { Interior, SHOP_INFO } from './interior.js';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import {
  MULTICAMPUS_CHAIR, MULTICAMPUS_DESK, MULTICAMPUS_DESK_X, MULTICAMPUS_STUDY_SPOTS, STUDY_KNEE,
} from './multicampusLayout.js';
import { PERSON_CLEAR, pickStandSpot, seatAway, slideStep } from './seatStand.js';

// 앉은 동안 카메라 (의자에서 옆 · 위 · 뒤, 바라보는 높이)
const STUDY_VIEW = { side: 1.75, height: 3.35, back: 2.25, lookY: 0.85 };

SHOP_INFO.multicampus ||= {
  title: '멀티캠퍼스', floor: '#e6dccb', wall: '#fffaf2', accent: '#ec9d68', panel: null,
};

export class MulticampusInterior extends Interior {
  constructor(options = {}) {
    super('multicampus', options);
  }

  // 앉기: 서 있을 때 앉을 높이를 재 두고 (옷 · 종류마다 다름) 1인칭이면 잠깐 끔 → 카메라는 heldView 로 책상 뒤 위에서
  sitStudy(spot) {
    if (!this.studySeat) {
      const p = this.player.position;
      this.studyFrom = this.standSlide ? [this.standSlide.x1, this.standSlide.z1] : [p.x, p.z]; // 앉기 전 서 있던 자리 (일어서면 먼저 그리로)
      this.standSlide = null;
      this.studyDrop = this.avatar.seatDrop();
      this.fpBeforeStudy = !!this.view?.fp;
      if (this.fpBeforeStudy) this.view.setFirstPerson(false);
    }
    this.studySeat = spot.seat;
    this.studyTyping = false;
    this.yaw = this.player.rotation.y = spot.seat.yaw;
    this.camSwitchT = 2;
  }

  // 일어나기: 앉기 전 자리 → 책상 반대쪽 → 왼쪽 → 오른쪽 중 처음으로 빈 곳으로 짧게 미끄러져 섬 (seatStand.js)
  //  people: 같은 방 다른 주민 자리 [[x, z]] · 카메라는 앉기 전 따라가기로 부드럽게 돌아감
  standStudy(people = []) {
    const s = this.studySeat;
    if (!s) return;
    const seat = [s.x, s.z];
    const [x1, z1] = pickStandSpot({ seat, away: seatAway(seat, s.yaw, [s.x, MULTICAMPUS_DESK.z]), saved: this.studyFrom },
      (x, z) => this.canWalk(x, z) && !people.some(([px, pz]) => Math.hypot(px - x, pz - z) < PERSON_CLEAR));
    this.standSlide = { x0: s.x, z0: s.z, x1, z1, t: 0 };
    if (Math.hypot(x1 - s.x, z1 - s.z) > 0.05) this.yaw = this.player.rotation.y = Math.atan2(x1 - s.x, z1 - s.z);
    this.player.position.y = 0;
    this.studySeat = null;
    this.studyFrom = null;
    this.studyTyping = false;
    this.camSwitchT = 2;
    if (this.fpBeforeStudy) this.view?.setFirstPerson(true);
    this.fpBeforeStudy = false;
  }

  setStudyStatus(state) {
    this.studyTyping = !!state?.session && ['STARTED', 'COMPLETED'].includes(state.session.status);
  }

  // 앉은 동안: 캐릭터 뒤쪽 오른쪽 위에서 어깨 너머로 모니터까지 보이게
  heldView() {
    const s = this.studySeat;
    if (!s) return null;
    return { position: [s.x + STUDY_VIEW.side, STUDY_VIEW.height, s.z + STUDY_VIEW.back], target: [s.x, STUDY_VIEW.lookY, MULTICAMPUS_DESK.z] };
  }

  animatePlayer(dt, t, moving) {
    if (!this.studySeat) { this.avatar.seatPose(dt, false); super.animatePlayer(dt, t, moving); return; }
    this.avatar.animate(dt, t, { yaw: this.yaw });
    this.avatar.deskPose(t, this.avatar.seatPose(dt, true, STUDY_KNEE), this.studyTyping);
  }

  update(dt, t, keys, busy, mirror, stick) {
    const s = this.studySeat;
    if (s) {
      // 엉덩이가 좌석 윗면에 닿게 (Avatar.seatDrop)
      this.player.position.set(s.x, (MULTICAMPUS_CHAIR.seatTop - this.studyDrop) * (this.avatar.seatW || 0), s.z);
      this.yaw = s.yaw;
      if (this.view?.fp) this.view.setFirstPerson(false);
    }
    const slide = !s && this.standSlide;
    if (slide) { // 일어서는 중: 짧게 미끄러져 선 곳으로 (그 사이엔 걷지 않음)
      const step = slideStep(slide, dt);
      this.player.position.set(step.x, 0, step.z);
      if (step.done) this.standSlide = null;
    }
    const nearest = super.update(dt, t, keys, busy || !!s || !!slide, mirror, stick);
    if (!s) return nearest;
    return { kind: 'leaveStudy', x: s.x, z: s.z, r: 1, label: '자리에서 일어나기' };
  }

  build_multicampus() {
    const S = this.scene;

    // A single, uncluttered training room with three usable workstations.
    //  책상 정면 가운데에 의자 (등받이는 통로 쪽) · 모니터는 의자 쪽을 봄
    const D = MULTICAMPUS_DESK, C = MULTICAMPUS_CHAIR;
    for (const [i, x] of MULTICAMPUS_DESK_X.entries()) {
      box(D.width, 0.06, D.depth, '#c99b70', x, D.top - 0.03, D.z, S);
      for (const sx of [-1, 1]) box(0.08, D.top - 0.06, 0.08, '#7a5a43', x + sx * (D.width / 2 - 0.17), (D.top - 0.06) / 2, D.z, S);
      box(0.08, 0.14, 0.08, '#56616b', x, D.top + 0.07, -1.6, S);
      box(0.92, 0.58, 0.08, '#334b5d', x, D.top + 0.41, -1.62, S);
      box(0.78, 0.44, 0.02, i === 0 ? '#82d6bd' : '#8ebfe2', x, D.top + 0.41, -1.57, S);
      box(0.5, 0.025, 0.16, '#e9edf0', x, D.top + 0.012, D.z + 0.12, S); // 자판
      box(C.width, C.seatHeight, C.depth, '#7890a3', x, C.seatTop - C.seatHeight / 2, C.z, S);
      box(C.width, C.backHeight, 0.08, '#7890a3', x, C.seatTop + C.backHeight / 2, C.z + C.depth / 2 - 0.04, S);
      box(0.07, C.seatTop - C.seatHeight - 0.04, 0.07, '#56616b', x, (C.seatTop - C.seatHeight) / 2, C.z, S);
      box(0.5, 0.04, 0.06, '#56616b', x, 0.02, C.z, S);
      box(0.06, 0.04, 0.5, '#56616b', x, 0.02, C.z, S);
      this.rect(x - 0.92, x + 0.92, -1.72, D.z + D.depth / 2);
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
