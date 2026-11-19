// ============================================================
//  🎥 건물 안 따라가기 카메라 (월드처럼: 드래그 회전 · 휠 확대 · F 1인칭)
//  - 계산은 followCamera.js · firstPerson.js, 여기서는 상태와 three 벡터만
//  - Interior 가 cameraRoom() 으로 방 크기를 알려 주면 거리·높이를 방에 맞게 묶음
//  - 카메라가 벽 밖으로 나가면 그 벽(창문·간판·문처럼 벽에 붙은 것 포함)만 반투명
//    가구·카운터처럼 방 안에서 가리는 것은 섬과 같은 셰이더 뚫기 (toon.js stOn)
// ============================================================
import * as THREE from 'three';
import { FOLLOW, roomLimits, followPose, startYaw, dragOrbit, cutWalls } from './followCamera.js';
import { FP_LOOK, fpEye, fpBodyYaw, fpLook, wheelView } from './firstPerson.js';
import { U } from './toon.js';
import { fpBlocked } from './fpBlock.js';

const _eye = new THREE.Vector3(), _box = new THREE.Box3();
const WALL_FADE = 0.18; // 잘라 낸 벽의 불투명도

export class InteriorView {
  constructor(room) {
    this.room = room;
    this.limits = this.roomLimits();
    //  fp: 1인칭을 켰는지 · look: 1인칭 위아래 · fpT: 3인칭(0)↔1인칭(1) 넘어가는 정도 · push: 휠을 끝까지 당긴 뒤 더 굴린 양
    //  overview: C 로 켠 방 전체 보기 (Interior 의 고정 시점)
    Object.assign(this, { yaw: 0, pitch: FOLLOW.pitch, dist: this.limits.startDist, fp: false, look: FP_LOOK.start, fpT: 0, push: 0, overview: false, started: false });
    this.target = new THREE.Vector3();
  }

  // 방 크기로 묶는 범위 · centerX: 방 가운데가 0 이 아닌 방 (넓힌 집 2층은 옆 방)
  roomLimits() {
    const room = this.room.cameraRoom(), limits = roomLimits(room), cx = room.centerX || 0;
    if (cx) limits.box = { ...limits.box, x0: limits.box.x0 + cx, x1: limits.box.x1 + cx };
    return limits;
  }
  // 층을 옮겼을 때: 새 방 범위 · 벽을 다시 모으고 카메라를 캐릭터에 바로 붙임 (옆 방까지 미끄러지지 않게)
  reroom() {
    const d = this.dist;
    this.limits = this.roomLimits();
    this.dist = Math.min(d, this.limits.maxDist);
    for (const w of this.walls || []) for (const m of w.meshes) { m.material.opacity = 1; m.material.depthWrite = true; } // 잘라 낸 채 남지 않게
    this.resetWalls();
    const p = this.room.player.position;
    this.target.set(p.x, p.y + FOLLOW.lift, p.z);
  }

  // 들어갈 때 한 번: 캐릭터 뒤에서 시작 (생성 자리마다 보는 쪽이 달라서 room.yaw 기준)
  start({ fp = false } = {}) {
    fp = fp && !fpBlocked(); // 1인칭 막기면 3인칭으로 들어감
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
    const v = wheelView({ fp: this.fp, dist: this.dist, push: this.push }, deltaY, { min, max, step: FOLLOW.wheelStep, noFp: fpBlocked() });
    const changed = v.fp !== this.fp;
    this.dist = v.dist; this.push = v.push;
    if (changed) this.setFirstPerson(v.fp, false);
    return changed;
  }

  // restore: F 로 끄면 1인칭 들어가기 전 거리로 (휠로 밀어 나오면 가장 가까이에서 시작 — 월드와 같음)
  setFirstPerson(on, restore = true) {
    if (on && fpBlocked()) on = false; // 1인칭 막기
    if (on && !this.fp) this.distBeforeFp = this.dist;
    this.fp = on; this.push = 0; this.overview = false;
    if (on) { this.look = FP_LOOK.start; this.dist = this.limits.minDist; }
    else if (restore && this.distBeforeFp) this.dist = this.distBeforeFp;
  }

  // 1인칭일 때 몸이 볼 쪽 (아니면 null)
  bodyYaw() { return this.fp ? fpBodyYaw(this.yaw) : null; }

  // 벽에 붙은 것 모으기 (처음 한 번 · 가게별 꾸밈이 다 붙은 뒤): 벽 두께(slab) 안에 통째로 들어가는 것
  //  pick 이 있는 벽은 메시 이름으로 고름 (노량진 GLB 처럼 벽·기둥이 재질별로 한 메시에 합쳐진 모델)
  //  toonMat·GLB 는 재질을 나눠 써서, 벽 것만 재질을 복제해 투명도를 따로 줌
  collectWalls() {
    const room = this.room, skip = new Set([room.player, room.keeper?.root, room.furnRoot].filter(Boolean));
    this.walls = room.cameraWalls().map((w) => ({ ...w, meshes: [], fade: 1 }));
    this.clones ||= [];
    const own = (w, o) => o.traverse((m) => {
      if (!m.isMesh || Array.isArray(m.material)) return;
      if (!m.userData.wallMat) {
        const src = m.material, c = src.clone();
        c.onBeforeCompile = src.onBeforeCompile; c.customProgramCacheKey = src.customProgramCacheKey;
        c.transparent = true; m.material = c; m.userData.wallMat = true; this.clones.push(c);
      }
      w.meshes.push(m);
    });
    room.scene.updateMatrixWorld(true);
    for (const w of this.walls) if (w.pick) room.scene.traverse((m) => { if (m.isMesh && w.pick(m)) own(w, m); });
    for (const o of room.scene.children) {
      if (skip.has(o) || !(o.isMesh || o.isGroup)) continue;
      _box.setFromObject(o);
      if (_box.isEmpty()) continue;
      const w = this.walls.find((w) => w.slab && _box.min[w.axis] >= w.slab[0] && _box.max[w.axis] <= w.slab[1]);
      if (w) own(w, o);
    }
  }
  // 모델을 늦게 불러오는 실내(노량진): 다 붙은 뒤 다시 모으게
  resetWalls() { this.walls = null; }
  dispose() { for (const c of this.clones || []) c.dispose(); this.clones = []; }

  // 매 프레임 (카메라를 놓은 뒤): 벽 잘라내기 + 가림 뚫기. on=false 면 둘 다 끔 (꾸미기)
  //  cut 만 켜기: 거울은 카메라가 캐릭터 앞(입구 벽 쪽)이라 벽은 잘라 내고 가림 뚫기만 끔
  see(dt, cam, p, on, cutOn = on) {
    if (!this.walls) this.collectWalls();
    const cut = cutOn ? cutWalls(cam, this.walls, p) : [], k = 1 - Math.exp(-dt * 10);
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
    const c = followPose(this.target, this, this.limits.box, this.limits.blocks);
    pos.set(c.x, c.y, c.z);
    look.set(this.target.x, this.target.y + 0.4, this.target.z);
    if (this.fpT > 0) {
      const k = this.fpT * this.fpT * (3 - 2 * this.fpT), e = fpEye(p, this.yaw, this.look, 1);
      pos.lerp(_eye.set(e.x, e.y, e.z), k);
      look.lerp(_eye.set(e.lx, e.ly, e.lz), k);
    }
  }
}
