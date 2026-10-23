import * as THREE from 'three';
import { basic } from './toon.js';
import { buildCourse, COURSE_DEFS, ROAD_RACE_RULES, predictTime, guidePath } from './roadRaceCourse.js';
import { RoadRaceJudge, roadRaceReward } from './roadRace.js';
import { fallbackModels } from './vehicleModels.js';
import { randomId } from '../lib/secureCrypto.js';

// ============================================================
//  서울섬 도로 레이스 진행 (16단계 · engine 연결부)
//  - 코스 출발점마다 깃발 · 바닥 고리. 차를 탄 채 출발점 가까이 오면 "레이스 시작 (E)"
//  - 시작: 출발 자세로 차를 세우고 3초 카운트다운(입력 잠금) → RoadRaceJudge 로 판정 → 다음 체크포인트 고리 표시
//    회원은 카운트다운을 시작할 때 서버에 출발 티켓을 남김 (POST /road-races/start). 결과는 이 티켓이 있는 판만 저장·보상
//    (서버는 출발 뒤 지난 시간 − 카운트다운 3초 − 여유 ≤ 달린 시간 ≤ 지난 시간 + 여유 인지 봄)
//  - 끝(완주 · 시간 초과 · 순간이동 · 포기): 회원은 POST /api/v1/road-races (raceId·Idempotency-Key 재시도 동일),
//    손님은 이번 접속에서만 같은 공식으로 보상. 결과는 ui.roadRaceResult (보상 · 최고 기록 · 다음 차까지)
// ============================================================

const START_RADIUS = 4;
const GUIDE_DASHES = 40; // 점선 조각 최대 수 (2칸 간격 · 다음 체크포인트 + 그 뒤 미리 보기)
const CP_COLOR = '#5fd3ff', FINISH_COLOR = '#ffd23f';
const now = () => (globalThis.performance?.now?.() ?? Date.now()) / 1000;
const uuid = () => randomId();
const CLASS_NAME = { OPEN: '오픈카', KEI: '경차', SEDAN: '세단', SUV: 'SUV', SPORTS: '스포츠카' };

// 코스마다 차종별 예상 시간(일반 등급) → 출발 안내 "이 코스는 ○○ 이 유리해요"
export function courseAdvice(map, course) {
  const common = fallbackModels().filter((m) => m.grade.code === 'COMMON');
  const times = common.map((m) => ({ cls: m.bodyClass, t: predictTime(map, course, m.physics) })).sort((a, b) => a.t - b.t);
  return { best: times[0].cls, bestName: CLASS_NAME[times[0].cls], times };
}

export function requestBody(rec, result, modelCode) {
  return { raceId: rec.raceId, courseId: result.courseId, vehicleModelCode: modelCode ?? null, finished: result.finished,
    finishTime: result.finished ? result.finishTime : null, splits: result.splits, returns: result.returns, offCourseTime: Math.min(600, result.offCourseTime) };
}

export class RoadRaces {
  // deps: { world, car, ui, toast, sfx, api(start · submit), member(), modelCode(), guestReward(n), onCoins(balance) }
  constructor(deps) {
    this.d = deps; this.state = null; this.courses = new Map();
    const scene = deps.world.scene;
    this.flagMat = basic({ color: '#ffffff' });
    this.starts = COURSE_DEFS.map((def) => {
      let course = null;
      try { course = buildCourse(deps.world.map, def); } catch (e) { console.warn('[roadRace] course', def.id, e.message); return null; }
      this.courses.set(def.id, course);
      const g = new THREE.Group(); g.position.set(course.start.x, 0, course.start.z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6), basic({ color: '#333a44' })); pole.position.y = 1.3; g.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), basic({ map: checker(), side: THREE.DoubleSide })); flag.position.set(0.47, 2.3, 0); g.add(flag);
      const ring = new THREE.Mesh(new THREE.RingGeometry(START_RADIUS - 0.35, START_RADIUS, 40).rotateX(-Math.PI / 2), basic({ color: '#ffd23f', transparent: true, opacity: 0.55, depthWrite: false }));
      ring.position.y = 0.06; g.add(ring);
      scene.add(g);
      return { def, course, group: g };
    }).filter(Boolean);
    // 다음 체크포인트 고리 (경기 중에만 · 하나를 옮겨 씀)
    this.cpRing = new THREE.Mesh(new THREE.TorusGeometry(ROAD_RACE_RULES.checkpointRadius, 0.18, 8, 40), basic({ color: '#5fd3ff' }));
    this.cpRing.rotation.x = -Math.PI / 2; this.cpRing.visible = false; scene.add(this.cpRing);
    this.cpPost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4, 6), basic({ color: '#5fd3ff', transparent: true, opacity: 0.7 }));
    this.cpPost.visible = false; scene.add(this.cpPost);
    // 멀리서도 보이는 빛기둥 + 번호 표지 (다음 체크포인트 자리)
    this.cpBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 16, 16, 1, true), basic({ color: CP_COLOR, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
    this.cpBeam.visible = false; scene.add(this.cpBeam);
    this.cpLabel = label(); this.labelText = '';
    if (this.cpLabel) { this.cpLabel.sprite.visible = false; scene.add(this.cpLabel.sprite); }
    // 길 안내 점선: 코스 중심선(차도)을 따라 다음 체크포인트까지 흐르는 꺾쇠 조각
    this.guide = new THREE.InstancedMesh(new THREE.ShapeGeometry(chevron()).rotateX(Math.PI / 2), basic({ color: '#ffffff', transparent: true, opacity: 0.92, depthWrite: false, side: THREE.DoubleSide }), GUIDE_DASHES);
    this.guide.count = 0; this.guide.frustumCulled = false; this.guide.visible = false; this.guide.renderOrder = 2; scene.add(this.guide);
    // 차 위에 떠서 가야 할 쪽을 가리키는 화살표
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.9, 12).rotateX(Math.PI / 2).translate(0, 0, 0.45), basic({ color: CP_COLOR }));
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.7).translate(0, 0, -0.3), basic({ color: CP_COLOR }));
    this.arrow = new THREE.Group(); this.arrow.add(head, tail); this.arrow.visible = false; scene.add(this.arrow);
    this.arrowMats = [head.material, tail.material];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._one = new THREE.Vector3(1, 1, 1); this._up = new THREE.Vector3(0, 1, 0);
    this._near = new THREE.Color(); this._far = new THREE.Color('#ffffff').multiplyScalar(0.7);
  }

  get active() { return !!this.state; }
  get inputLocked() { return this.state?.phase === 'countdown'; }
  // 터보 금지 코스(도심)는 경기 중 Shift 를 뺀 키만 차에 넘김
  keys(keys) {
    if (!this.state || this.state.course.def.turbo !== false || !(keys.has('ShiftLeft') || keys.has('ShiftRight'))) return keys;
    const out = new Set(keys); out.delete('ShiftLeft'); out.delete('ShiftRight'); return out;
  }

  // 차를 탄 채 출발점 근처면 그 코스
  startNear(pos) {
    if (this.state || !this.d.car.driving) return null;
    return this.starts.find((s) => Math.hypot(pos.x - s.course.start.x, pos.z - s.course.start.z) < START_RADIUS)?.def ?? null;
  }

  start(courseId) {
    const course = this.courses.get(courseId), car = this.d.car;
    if (!course || this.state || !car.driving) return false;
    car.pos.set(course.start.x, 0, course.start.z); car.heading = course.start.heading; car.v = 0; car.sync(0);
    this.state = { course, phase: 'countdown', cd: ROAD_RACE_RULES.countdown, judge: new RoadRaceJudge(course), rec: { raceId: uuid(), key: uuid() }, warn: '', warnT: 0 };
    this.d.ui.set({ roadRaceResult: null });
    this.ticket(this.state.rec, course.def.id);
    this.say(`${CLASS_NAME[course.def.favored] ?? course.def.favored}가 유리한 코스${course.def.turbo === false ? ' · 도심이라 터보 금지' : ''}`); this.state.warnT = 4;
    this.d.sfx?.click?.();
    this.publish();
    return true;
  }

  // 회원: 서버에 출발 기록 (카운트다운 시작과 같은 때). 실패해도 경기는 그대로 · 결과를 보내기 전에 한 번 더 시도
  ticket(rec, courseId) {
    if (!this.d.member?.() || !this.d.api?.start) return null;
    rec.courseId = courseId;
    rec.started = this.d.api.start({ raceId: rec.raceId, courseId }).then(() => true, () => false);
    return rec.started;
  }

  update(dt, pos) {
    const s = this.state;
    if (!s) return;
    const car = this.d.car;
    if (!car.driving) { this.finish(s.judge.abort('leftCar')); return; }
    if (s.phase === 'countdown') {
      car.v = 0;
      const before = Math.ceil(s.cd); s.cd -= dt;
      if (Math.ceil(s.cd) !== before && s.cd > 0) this.d.sfx?.talk?.();
      if (s.cd <= 0) { s.phase = 'racing'; s.judge.start(pos); this.d.sfx?.open?.(); }
      this.publish();
      return;
    }
    const evs = s.judge.update(pos, dt);
    for (const e of evs) {
      if (e.type === 'checkpoint') { this.d.sfx?.catch?.(6); if (!e.last) this.say(`체크포인트 ${e.i + 1}/${s.course.checkpoints.length}`); }
      else if (e.type === 'wrongCheckpoint') { this.d.sfx?.miss?.(); this.say(`${e.expected + 1}번 체크포인트를 먼저 지나야 해요`); }
      else if (e.type === 'offCourse') this.say('코스를 벗어났어요! 돌아오지 않으면 체크포인트로 복귀해요');
      else if (e.type === 'backOnCourse') this.say('');
      else if (e.type === 'returned') {
        car.pos.set(e.pose.x, 0, e.pose.z); car.heading = e.pose.heading; car.v = 0; car.sync(0);
        this.d.sfx?.miss?.(); this.say(`복귀 +${e.penalty}초 벌점`);
      } else if (e.type === 'finish' || e.type === 'dnf') { this.finish(e); return; }
    }
    if (s.warnT > 0) { s.warnT -= dt; if (s.warnT <= 0) s.warn = ''; }
    this.publish();
  }

  say(text) { if (!this.state) return; this.state.warn = text; this.state.warnT = text ? 2.2 : 0; }

  // 섬을 떠나거나(모드 변경) 택시·지도 이동처럼 끝나야 할 때
  abort(reason = 'abandon') { if (this.state) this.finish(this.state.judge.abort(reason)); }

  // 다음 체크포인트 고리 · 빛기둥 · 번호 표지 + 도로를 따라가는 점선 + 차 위 화살표 (혼자 레이스 · 같이 달리기 방이 같이 씀). next 가 null 이면 숨김
  showCheckpoint(course, next) {
    if (!course || next == null || next >= course.checkpoints.length) {
      this.cpRing.visible = this.cpPost.visible = this.cpBeam.visible = this.guide.visible = this.arrow.visible = false;
      if (this.cpLabel) this.cpLabel.sprite.visible = false;
      this.guideInfo = null; return;
    }
    const cps = course.checkpoints, c = cps[next], last = next === cps.length - 1, color = last ? FINISH_COLOR : CP_COLOR, t = now();
    this.cpRing.visible = this.cpPost.visible = this.cpBeam.visible = true;
    this.cpRing.position.set(c.x, 0.25, c.z); this.cpPost.position.set(c.x, 2, c.z); this.cpBeam.position.set(c.x, 8, c.z);
    for (const mat of [this.cpRing.material, this.cpPost.material, this.cpBeam.material, ...this.arrowMats]) mat.color.set(color);
    this.cpBeam.material.opacity = 0.16 + 0.08 * Math.sin(t * 4);
    if (this.cpLabel) {
      const text = last ? '🏁 결승' : `${next + 1} / ${cps.length}`;
      if (text !== this.labelText) { this.labelText = text; this.cpLabel.draw(text, color); }
      this.cpLabel.sprite.visible = true; this.cpLabel.sprite.position.set(c.x, 5.2 + 0.25 * Math.sin(t * 2.5), c.z);
    }
    const pos = this.d.car?.pos, g = pos ? guidePath(course, pos, next, { flow: (t * 1.6) % 1 }) : null;
    this.guideInfo = g ? { remain: g.remain } : null;
    if (!g) { this.guide.visible = this.arrow.visible = false; return; }
    // 점선: 다음 체크포인트까지는 체크포인트 색 · 그 뒤 미리 보기는 흐린 흰색
    const m = this._m, q = this._q, v = this._v;
    this._near.set(color);
    let n = 0;
    for (const d of g.dashes) {
      if (n >= GUIDE_DASHES) break;
      m.compose(v.set(d.x, 0.09, d.z), q.setFromAxisAngle(this._up, d.heading), this._one);
      this.guide.setMatrixAt(n, m); this.guide.setColorAt(n, d.beyond ? this._far : this._near);
      n++;
    }
    this.guide.count = n; this.guide.visible = n > 0;
    this.guide.instanceMatrix.needsUpdate = true; if (this.guide.instanceColor) this.guide.instanceColor.needsUpdate = true;
    // 화살표: 코스를 따라 조금 앞 자리를 가리킴 (코스 밖이면 코스로 돌아가는 쪽)
    this.arrow.visible = true;
    this.arrow.position.set(pos.x, 2.7 + 0.12 * Math.sin(t * 5), pos.z);
    this.arrow.rotation.y = Math.atan2(g.look.x - pos.x, g.look.z - pos.z);
  }

  publish() {
    const s = this.state;
    if (!s) { this.showCheckpoint(null); this.d.ui.set({ roadRace: null }); return; }
    const j = s.judge, cps = s.course.checkpoints;
    this.showCheckpoint(s.course, Math.min(j.next, cps.length - 1));
    this.d.ui.set({ roadRace: { name: s.course.def.name, phase: s.phase, countdown: Math.ceil(Math.max(0, s.cd)), cp: j.next, cps: cps.length,
      time: j.time, left: j.timeLeft, warn: s.warn, off: j.offCourse,
      remain: s.phase === 'racing' && this.guideInfo ? Math.round(this.guideInfo.remain) : null, last: j.next === cps.length - 1 } });
  }

  finish(endEvent) {
    const s = this.state;
    if (!s) return;
    this.state = null; this.publish();
    const result = s.judge.result(), rec = s.rec, def = s.course.def;
    const body = requestBody(rec, result, this.d.modelCode?.());
    const local = roadRaceReward(def, result);
    const view = { name: def.name, courseId: def.id, finished: result.finished, reason: result.reason, time: result.finishTime, checkpoints: result.checkpointCount, total: s.course.checkpoints.length,
      returns: result.returns, reward: null, best: null, newBest: false, state: 'saving' };
    // 기록할 게 없는 포기(출발 직후 내림 등)는 저장하지 않음
    if (!result.finished && result.checkpointCount === 0) { this.d.ui.set({ roadRaceResult: { ...view, state: 'none' } }); return; }
    if (endEvent?.reason === 'finish') this.d.sfx?.gold?.(); else this.d.sfx?.miss?.();
    if (!this.d.member()) {
      const g = this.d.guestReward?.({ courseId: def.id, reward: local, time: result.finishTime }) ?? null;
      this.d.ui.set({ roadRaceResult: { ...view, state: 'guest', reward: local, best: g?.best ?? null, newBest: !!g?.newBest } });
      return;
    }
    this.d.ui.set({ roadRaceResult: view });
    const send = async (tries = 0) => {
      try {
        // 출발 기록이 아직 안 끝났으면 기다림 · 못 남겼으면(네트워크) 지금 한 번 더 (늦게 남기면 서버가 시간이 안 맞는다고 거절할 수 있음)
        if (tries === 0 && rec.started && !(await rec.started) && this.d.api.start) await this.d.api.start({ raceId: rec.raceId, courseId: rec.courseId }).catch(() => null);
        const res = await this.d.api.submit(body, rec.key);
        this.d.onCoins?.(res.reward.totalCoins);
        this.d.ui.set({ roadRaceResult: { ...view, state: 'saved', reward: res.reward.awardedCoins, best: res.records.bestTime, newBest: res.records.newBest, replay: res.replay } });
      } catch (e) {
        const retryable = !e?.status || e.status >= 500 || e.status === 429;
        if (retryable && tries < 2) { setTimeout(() => send(tries + 1), 1200 * (tries + 1)); return; } // 같은 raceId·key·본문으로만 재시도
        this.d.ui.set({ roadRaceResult: { ...view, state: retryable ? 'failed' : 'rejected', message: e?.message || '' } });
      }
    };
    send();
  }

  dispose() { for (const s of this.starts) this.d.world.scene.remove(s.group); this.d.world.scene.remove(this.cpRing, this.cpPost, this.cpBeam, this.guide, this.arrow); if (this.cpLabel) this.d.world.scene.remove(this.cpLabel.sprite); }
}

function checker() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 32; c.height = 20;
  const g = c.getContext('2d');
  for (let y = 0; y < 4; y++) for (let x = 0; x < 6; x++) { g.fillStyle = (x + y) % 2 ? '#222' : '#fff'; g.fillRect(x * 32 / 6, y * 5, 32 / 6 + 0.5, 5); }
  const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; return t;
}

// 점선 한 조각: 진행 방향(+y → 눕히면 +z)을 가리키는 납작한 꺾쇠
function chevron() {
  const sh = new THREE.Shape();
  sh.moveTo(-0.55, -0.35); sh.lineTo(0, 0.3); sh.lineTo(0.55, -0.35); sh.lineTo(0.55, 0.05); sh.lineTo(0, 0.7); sh.lineTo(-0.55, 0.05); sh.closePath();
  return sh;
}

// 체크포인트 번호 표지 (캔버스 스프라이트 · 글이 바뀔 때만 다시 그림). 브라우저가 아니면(테스트) 없음
function label() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d'), tex = new THREE.CanvasTexture(c);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
  sprite.scale.set(3.6, 1.35, 1); sprite.renderOrder = 10;
  const draw = (text, color) => {
    g.clearRect(0, 0, 256, 96);
    g.fillStyle = 'rgba(20, 28, 40, 0.78)'; g.beginPath(); if (g.roundRect) g.roundRect(8, 8, 240, 80, 24); else g.rect(8, 8, 240, 80); g.fill();
    g.strokeStyle = color; g.lineWidth = 6; g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 46px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 50);
    tex.needsUpdate = true;
  };
  return { sprite, draw };
}
