// ============================================================
//  🎥 건물 안 따라가기 카메라 (월드처럼: 드래그 회전 · 휠 확대 · F 1인칭)
//  - 계산은 followCamera.js · firstPerson.js, 여기서는 상태와 three 벡터만
//  - Interior 가 cameraRoom() 으로 방 크기를 알려 주면 거리·높이를 방에 맞게 묶음
// ============================================================
import * as THREE from 'three';
import { FOLLOW, roomLimits, followPose, startYaw, dragOrbit } from './followCamera.js';
import { FP_LOOK, fpEye, fpBodyYaw, fpLook, wheelView } from './firstPerson.js';

const _eye = new THREE.Vector3();

export class InteriorView {
  constructor(room) {
    this.room = room;
    this.limits = roomLimits(room.cameraRoom());
    //  fp: 1인칭을 켰는지 · look: 1인칭 위아래 · fpT: 3인칭(0)↔1인칭(1) 넘어가는 정도 · push: 휠을 끝까지 당긴 뒤 더 굴린 양
    Object.assign(this, { yaw: 0, pitch: FOLLOW.pitch, dist: this.limits.startDist, fp: false, look: FP_LOOK.start, fpT: 0, push: 0, started: false });
    this.target = new THREE.Vector3();
  }

  // 들어갈 때 한 번: 캐릭터 뒤에서 시작 (생성 자리마다 보는 쪽이 달라서 room.yaw 기준)
  start({ fp = false } = {}) {
    const p = this.room.player.position;
    Object.assign(this, { yaw: startYaw(this.room.yaw), pitch: FOLLOW.pitch, dist: this.limits.startDist, fp, look: FP_LOOK.start, fpT: fp ? 1 : 0, push: 0, started: true });
    this.target.set(p.x, p.y + FOLLOW.lift, p.z);
  }

  drag(dx, dy) {
    if (this.fp) { this.yaw -= dx * 0.006; this.look = fpLook(this.look, dy); return; }
    Object.assign(this, dragOrbit(this, dx, dy, this.limits));
  }

  // 휠: 월드와 같음 (끝까지 당긴 채 더 굴리면 1인칭, 1인칭에서 밀면 3인칭) → 1인칭이 바뀌었으면 true
  wheel(deltaY) {
    const { minDist: min, maxDist: max } = this.limits;
    const v = wheelView({ fp: this.fp, dist: this.dist, push: this.push }, deltaY, { min, max, step: FOLLOW.wheelStep });
    const changed = v.fp !== this.fp;
    this.dist = v.dist; this.push = v.push;
    if (changed) this.setFirstPerson(v.fp);
    return changed;
  }

  setFirstPerson(on) {
    this.fp = on; this.push = 0;
    if (on) { this.look = FP_LOOK.start; this.dist = this.limits.minDist; }
  }

  // 1인칭일 때 몸이 볼 쪽 (아니면 null)
  bodyYaw() { return this.fp ? fpBodyYaw(this.yaw) : null; }

  // 매 프레임: 따라가기 카메라 자리 → pos, look (active=false 면 3인칭으로 비켜 줌: 꾸미기·거울·전체 보기)
  update(dt, p, pos, look, active = true) {
    if (!this.started) this.start();
    this.target.lerp(_eye.set(p.x, p.y + FOLLOW.lift, p.z), 1 - Math.exp(-dt * 6));
    const want = active && this.fp ? 1 : 0;
    this.fpT += (want - this.fpT) * (1 - Math.exp(-dt * 9));
    if (Math.abs(want - this.fpT) < 0.01) this.fpT = want;
    const c = followPose(this.target, this, this.limits.box);
    pos.set(c.x, c.y, c.z);
    look.set(this.target.x, this.target.y + 0.4, this.target.z);
    if (this.fpT > 0) {
      const k = this.fpT * this.fpT * (3 - 2 * this.fpT), e = fpEye(p, this.yaw, this.look, 1);
      pos.lerp(_eye.set(e.x, e.y, e.z), k);
      look.lerp(_eye.set(e.lx, e.ly, e.lz), k);
    }
  }
}
