// ============================================================
//  🎥 건물 안 따라가기 카메라 (월드처럼: 드래그 회전 · 휠 확대 · F 1인칭)
//  - 계산은 followCamera.js · firstPerson.js, 여기서는 상태와 three 벡터만
//  - Interior 가 cameraRoom() 으로 방 크기를 알려 주면 거리·높이를 방에 맞게 묶음
//  - 카메라가 벽 밖으로 나가면 그 벽(창문·간판·문처럼 벽에 붙은 것 포함)만 반투명
//    가구·카운터처럼 방 안에서 가리는 것은 섬과 같은 셰이더 뚫기 (toon.js stOn)
// ============================================================
import * as THREE from 'three';
import { FOLLOW, roomLimits, followPose, startYaw, dragOrbit, cutWalls } from './followCamera.js';
import { FP_LOOK, FP_WHEEL_PUSH, fpEye, fpBodyYaw, fpLook, wheelView } from './firstPerson.js';
import { U } from './toon.js';

const _eye = new THREE.Vector3(), _box = new THREE.Box3();
const WALL_FADE = 0.18; // 잘라 낸 벽의 불투명도

export class InteriorView {
  constructor(room) {
    this.room = room;
    this.limits = roomLimits(room.cameraRoom());
    //  fp: 1인칭을 켰는지 · look: 1인칭 위아래 · fpT: 3인칭(0)↔1인칭(1) 넘어가는 정도 · push: 휠을 끝까지 당긴 뒤 더 굴린 양
    //  overview: C 로 켠 방 전체 보기 (Interior 의 고정 시점)
    Object.assign(this, { yaw: 0, pitch: FOLLOW.pitch, dist: this.limits.startDist, fp: false, look: FP_LOOK.start, fpT: 0, push: 0, overview: false, started: false });
    this.target = new THREE.Vector3();
  }

  // 들어갈 때 한 번: 캐릭터 뒤에서 시작 (생성 자리마다 보는 쪽이 달라서 room.yaw 기준)
  start({ fp = false } = {}) {
    const p = this.room.player.position;
    Object.assign(this, { yaw: startYaw(this.room.yaw), pitch: FOLLOW.pitch, dist: this.limits.startDist, fp, look: FP_LOOK.start, fpT: fp ? 1 : 0, push: 0, overview: false, started: true });
    this.target.set(p.x, p.y + FOLLOW.lift, p.z);
  }

  drag(dx, dy) {
    if (this.overview) return;
    if (this.fp) { this.yaw -= dx * 0.006; this.look = fpLook(this.look, dy); return; }
    Object.assign(this, dragOrbit(this, dx, dy, this.limits));
  }

  // 휠: 월드와 같음 (끝까지 당긴 채 더 굴리면 1인칭, 1인칭에서 밀면 3인칭) → 1인칭이 바뀌었으면 true
  wheel(deltaY) {
    if (this.overview) return false; // 전체 보기는 고정 시점
    const { minDist: min, maxDist: max } = this.limits;
    const v = wheelView({ fp: this.fp, dist: this.dist, push: this.push }, deltaY, { min, max, step: FOLLOW.wheelStep });
    const changed = v.fp !== this.fp;
    this.dist = v.dist; this.push = v.push;
    if (changed) this.setFirstPerson(v.fp, false);
    return changed;
  }

  // restore: F 로 끄면 1인칭 들어가기 전 거리로 (휠로 밀어 나오면 가장 가까이에서 시작 — 월드와 같음)
  setFirstPerson(on, restore = true) {
    if (on && !this.fp) this.distBeforeFp = this.dist;
    this.fp = on; this.push = 0; this.overview = false;
    if (on) { this.look = FP_LOOK.start; this.dist = this.limits.minDist; }
    else if (restore && this.distBeforeFp) this.dist = this.distBeforeFp;
  }

  // 1인칭일 때 몸이 볼 쪽 (아니면 null)
  bodyYaw() { return this.fp ? fpBodyYaw(this.yaw) : null; }

  // 벽에 붙은 것 모으기 (처음 한 번 · 가게별 꾸밈이 다 붙은 뒤): 벽 두께(slab) 안에 통째로 들어가는 것
  //  toonMat 은 같은 색끼리 재질을 나눠 써서, 벽 것만 재질을 복제해 투명도를 따로 줌
  collectWalls() {
    const room = this.room, skip = new Set([room.player, room.keeper?.root, room.furnRoot].filter(Boolean));
    this.walls = room.cameraWalls().map((w) => ({ ...w, meshes: [], fade: 1 }));
    room.scene.updateMatrixWorld(true);
    for (const o of room.scene.children) {
      if (skip.has(o) || !(o.isMesh || o.isGroup)) continue;
      _box.setFromObject(o);
      if (_box.isEmpty()) continue;
      const w = this.walls.find((w) => _box.min[w.axis] >= w.slab[0] && _box.max[w.axis] <= w.slab[1]);
      if (!w) continue;
      o.traverse((m) => {
        if (!m.isMesh || Array.isArray(m.material)) return;
        const src = m.material, c = src.clone();
        c.onBeforeCompile = src.onBeforeCompile; c.customProgramCacheKey = src.customProgramCacheKey;
        c.transparent = true; m.material = c; w.meshes.push(m);
      });
    }
  }

  // 매 프레임 (카메라를 놓은 뒤): 벽 잘라내기 + 가림 뚫기. on=false 면 둘 다 끔 (꾸미기·거울)
  see(dt, cam, p, on) {
    if (!this.walls) this.collectWalls();
    const cut = on ? cutWalls(cam, this.walls, p) : [], k = 1 - Math.exp(-dt * 10);
    for (const w of this.walls) {
      const want = cut.includes(w.id) ? WALL_FADE : 1;
      if (w.fade === want) continue;
      w.fade += (want - w.fade) * k;
      if (Math.abs(want - w.fade) < 0.01) w.fade = want;
      for (const m of w.meshes) { m.material.opacity = w.fade; m.material.depthWrite = w.fade > 0.99; }
    }
    U.stOn.value = on ? 1 : 0;
    U.stP.value.set(p.x, p.y + 0.9, p.z);
    U.stC.value.copy(cam);
  }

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

// 🎥 따로 잡은 시점(cameraPose)이 있는 실내 (노량진 수산시장 · 농장 빌딩): 3인칭은 그 시점 그대로, F·휠로 1인칭
//  InteriorView 와 같은 모양이라 engine.js 가 똑같이 다룸 (드래그·휠·F) · 방 전체 보기(C)·벽 잘라내기는 없음
export class PoseView {
  constructor(room) {
    this.room = room;
    Object.assign(this, { lookYaw: 0, fp: false, look: FP_LOOK.start, fpT: 0, push: 0, overview: false, started: false, canOverview: false });
    this.pos = new THREE.Vector3(); this.at = new THREE.Vector3();
  }
  // 몸이 걷는 기준 쪽: 1인칭은 보는 쪽, 3인칭은 고정 시점이라 방 안쪽(-z) (Interior 의 moveDir 에 그대로 들어감)
  get yaw() { return this.fp ? this.lookYaw : 0; }

  start({ fp = false } = {}) {
    Object.assign(this, { lookYaw: startYaw(this.room.yaw), fp, look: FP_LOOK.start, fpT: fp ? 1 : 0, push: 0, started: true, snap: true });
  }

  drag(dx, dy) {
    if (!this.fp) return; // 3인칭은 시장 시점 버튼으로 고름
    this.lookYaw -= dx * 0.006; this.look = fpLook(this.look, dy);
  }

  // 휠: 1인칭에서 밀면 3인칭, 3인칭에서 끝까지 당기면 1인칭 → 바뀌었으면 true
  wheel(deltaY) {
    if (this.fp) { if (deltaY > 0) { this.setFirstPerson(false); return true; } return false; }
    this.push = deltaY < 0 ? this.push - deltaY : 0;
    if (this.push < FP_WHEEL_PUSH) return false;
    this.setFirstPerson(true);
    return true;
  }

  setFirstPerson(on) {
    if (on && !this.fp) this.lookYaw = startYaw(this.room.yaw); // 지금 몸이 보는 쪽에서 시작
    this.fp = on; this.push = 0;
    if (on) this.look = FP_LOOK.start;
  }

  bodyYaw() { return this.fp ? fpBodyYaw(this.lookYaw) : null; }

  see() { U.stOn.value = 0; }

  // 매 프레임: 3인칭은 room.cameraPose 를 부드럽게 따라감 · 1인칭은 눈 자리로 넘어감
  update(dt, p, pos, look, active = true) {
    if (!this.started) this.start();
    const pose = this.room.cameraPose(p), k = this.snap ? 1 : 1 - Math.exp(-dt * 5);
    this.snap = false;
    this.pos.lerp(_eye.set(...pose.position), k); this.at.lerp(_eye.set(...pose.target), k);
    const want = active && this.fp ? 1 : 0;
    this.fpT += (want - this.fpT) * (1 - Math.exp(-dt * 9));
    if (Math.abs(want - this.fpT) < 0.01) this.fpT = want;
    pos.copy(this.pos); look.copy(this.at);
    if (this.fpT > 0) {
      const s = this.fpT * this.fpT * (3 - 2 * this.fpT), e = fpEye(p, this.lookYaw, this.look, 1);
      pos.lerp(_eye.set(e.x, e.y, e.z), s);
      look.lerp(_eye.set(e.lx, e.ly, e.lz), s);
    }
  }
}
