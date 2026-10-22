import * as THREE from 'three';
import { CAMERA, DRIFT, KART_TUNING, toKmh } from './kartConfig.js';

// ============================================================
//  카트 표현 계층: HUD · 카메라 · 효과 pool
//  - core(물리·경기) 상태와 이벤트를 읽기만 함. gameplay 값을 바꾸지 않음
//  - HUD DOM 은 한 번 만들고 값만 바꿈 · 효과는 pool + 상한 · reset/dispose 로 반납
// ============================================================

const el = (tag, cls, parent, text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; parent?.appendChild(e); return e; };

// 미니맵 맞춤: 트랙 경계 상자를 캔버스 안(여백 8px)에 같은 배율로. 초보 코스는 예전 배율(2.2)과 거의 같음
export function fitMap(track, w, h, margin = 8) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of track.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const k = Math.min((w - margin * 2) / Math.max(1, x1 - x0), (h - margin * 2) / Math.max(1, z1 - z0));
  return { k, ox: w / 2 - ((x0 + x1) / 2) * k, oy: h / 2 - ((z0 + z1) / 2) * k };
}

export class KartHud {
  constructor(overlay, track, colors) {
    this.track = track; this.colors = colors; this.last = {};
    const root = el('div', 'kart-hud', overlay);
    const top = el('div', 'kart-hud-top', root);
    this.rankEl = el('div', 'kart-rank', top); this.lapEl = el('div', 'kart-lap', top); this.timeEl = el('div', 'kart-time', top);
    this.mm = el('canvas', 'kart-map', root); this.mm.width = 170; this.mm.height = 120;
    const right = el('div', 'kart-speed-box', root);
    this.speedEl = el('div', 'kart-speed', right);
    const gauge = el('div', 'kart-gauge kart-drift', right); this.driftFill = el('i', '', gauge); this.driftEl = gauge;
    const bst = el('div', 'kart-gauge kart-boost', right); this.boostFill = el('i', '', bst); this.boostEl = bst;
    this.alertEl = el('div', 'kart-alert', root);
    this.alerts = []; // { text, cls, until }
    this.root = root;
    this.mapFit = fitMap(track, this.mm.width, this.mm.height);
    this.mapBase = this.drawTrackBase();
  }
  mapXY(p) { const f = this.mapFit; return [f.ox + p.x * f.k, f.oy + p.z * f.k]; }
  set(key, node, value, prop = 'textContent') { if (this.last[key] === value) return; this.last[key] = value; node[prop] = value; }
  // 상황 알림 (마지막 바퀴 · checkpoint 놓침 · 복구 벌점 · 새 기록 · 역주행)
  flash(text, cls = '', seconds = 1.6, now = 0) { this.alerts = this.alerts.filter((a) => a.text !== text); this.alerts.push({ text, cls, until: now + seconds }); }
  update(v, now) {
    this.set('rank', this.rankEl, v.rankText ?? `${v.rank}위`);
    this.set('lap', this.lapEl, v.lapText ?? `${v.lap}/${v.laps} 바퀴`);
    this.set('time', this.timeEl, v.timeText ?? `⏱ ${Math.ceil(v.timeLeft)}초`);
    this.set('speed', this.speedEl, `${Math.round(toKmh(v.speed))} km/h`);
    const driftOn = v.driftPhase === 'ENTERING' || v.driftPhase === 'SLIDING';
    this.set('driftOn', this.driftEl, driftOn ? 'kart-gauge kart-drift on' : 'kart-gauge kart-drift', 'className');
    const tier = v.charge >= 90 ? 3 : v.charge >= 60 ? 2 : v.charge >= 30 ? 1 : 0;
    this.set('tier', this.driftFill, `t${tier}`, 'className');
    this.set('charge', this.driftFill.style, `${Math.round(v.charge)}%`, 'width');
    this.set('boostOn', this.boostEl, v.boost > 0 ? 'kart-gauge kart-boost on' : 'kart-gauge kart-boost', 'className');
    this.set('boost', this.boostFill.style, `${Math.round(Math.min(1, v.boost / 1.5) * 100)}%`, 'width');
    const alive = this.alerts.filter((a) => a.until > now);
    this.alerts = alive;
    const top = v.reverse ? { text: '⛔ 역주행! 반대로 달리고 있어요', cls: 'bad' } : alive[alive.length - 1];
    this.set('alert', this.alertEl, top ? top.text : '');
    this.set('alertCls', this.alertEl, `kart-alert ${top ? `show ${top.cls}` : ''}`, 'className');
  }
  // 트랙 선은 한 번만 그려 두고 프레임마다 카트 점만 찍음
  drawTrackBase() {
    const c = document.createElement('canvas'); c.width = this.mm.width; c.height = this.mm.height;
    const g = c.getContext('2d'), W2 = c.width, H2 = c.height;
    g.fillStyle = 'rgba(40,60,30,0.6)'; g.fillRect(0, 0, W2, H2);
    g.strokeStyle = '#d8d8d8'; g.lineWidth = 6; g.beginPath();
    this.track.pts.forEach((p, i) => { const [x, y] = this.mapXY(p); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); g.stroke();
    const [fx, fy] = this.mapXY(this.track.finish.p); g.fillStyle = '#fff'; g.fillRect(fx - 2, fy - 5, 4, 10);
    return c;
  }
  drawMap(karts) {
    const g = this.mm.getContext('2d'), W2 = this.mm.width, H2 = this.mm.height;
    g.clearRect(0, 0, W2, H2); g.drawImage(this.mapBase, 0, 0);
    for (let i = karts.length - 1; i >= 0; i--) {
      const c = karts[i], [x, y] = this.mapXY(c.position);
      g.fillStyle = this.colors[c.id]; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath();
      g.arc(x, y, c.isPlayer ? 5 : 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }
  dispose() { this.root.remove(); }
}

// 카메라: dt 기반 spring · 속도 FOV · drift 쪽 옆 이동 · 충돌 흔들림 · 바닥/카트 속 진입 방지
export class CameraRig {
  constructor(camera, baseFov) { this.camera = camera; this.baseFov = baseFov; this.pos = new THREE.Vector3(); this.aim = new THREE.Vector3(); this.shakeAmp = 0; this.shakeT = 0; this.fovNow = baseFov; }
  target(view, out = new THREE.Vector3()) {
    const fx = Math.sin(view.heading), fz = Math.cos(view.heading), side = Math.sign(view.slip) * Math.min(1, Math.abs(view.slip) / 0.6) * CAMERA.driftOffset;
    return out.set(view.x - fx * CAMERA.back + fz * side, CAMERA.height, view.z - fz * CAMERA.back - fx * side);
  }
  snap(view) { this.target(view, this.pos); this.aim.set(view.x, CAMERA.lookHeight, view.z); this.apply(view, 0); }
  kick(strength) { this.shakeAmp = Math.min(CAMERA.shake, this.shakeAmp + strength * 0.04); }
  update(dt, view, { shake = true } = {}) {
    const tp = this.target(view, _t), kp = 1 - Math.exp(-CAMERA.posSpring * dt), ka = 1 - Math.exp(-CAMERA.aimSpring * dt);
    this.pos.lerp(tp, kp);
    const fx = Math.sin(view.heading), fz = Math.cos(view.heading);
    this.aim.lerp(_a.set(view.x + fx * CAMERA.aheadLook, CAMERA.lookHeight, view.z + fz * CAMERA.aheadLook), ka);
    this.shakeAmp *= Math.exp(-CAMERA.shakeDecay * dt); this.shakeT += dt;
    this.apply(view, shake ? this.shakeAmp : 0);
    const want = this.baseFov + CAMERA.fovBoost * Math.min(1, Math.max(0, (view.speed - CAMERA.fovSpeed * 0.6) / (KART_TUNING.speedCap - CAMERA.fovSpeed * 0.6)));
    this.fovNow += (want - this.fovNow) * kp;
    if (Math.abs(this.camera.fov - this.fovNow) > 0.01) { this.camera.fov = this.fovNow; this.camera.updateProjectionMatrix(); }
  }
  apply(view, amp) {
    const c = this.camera;
    c.position.copy(this.pos);
    // 바닥 아래·카트 속으로 들어가지 않게
    if (c.position.y < CAMERA.minHeight) c.position.y = CAMERA.minHeight;
    const dx = c.position.x - view.x, dz = c.position.z - view.z, d = Math.hypot(dx, dz);
    if (d < CAMERA.minDistance) { const s = d > 1e-6 ? CAMERA.minDistance / d : 0; c.position.x = view.x + (s ? dx * s : -Math.sin(view.heading) * CAMERA.minDistance); c.position.z = view.z + (s ? dz * s : -Math.cos(view.heading) * CAMERA.minDistance); }
    if (amp > 1e-4) { c.position.x += Math.sin(this.shakeT * 61) * amp; c.position.y += Math.sin(this.shakeT * 47 + 1) * amp * 0.6; }
    c.lookAt(this.aim);
  }
  get fov() { return this.fovNow; }
}
const _t = new THREE.Vector3(), _a = new THREE.Vector3();

// ---------- 효과 pool (상한 고정 · 미리 만들어 두고 돌려 씀) ----------
export const EFFECT_CAPS = Object.freeze({ smoke: 40, skid: 220, spark: 24, confetti: 60 });
const TIER_COLORS = ['#ffffff', '#5fb4ff', '#ffa53a', '#c77dff'];

export class KartEffects {
  constructor(scene, kartCount = 4, caps = EFFECT_CAPS) {
    this.scene = scene; this.caps = caps; this.owned = [];
    const own = (x) => { this.owned.push(x); return x; };
    const sphere = own(new THREE.SphereGeometry(0.28, 6, 4)), plane = own(new THREE.PlaneGeometry(0.16, 0.5)), cube = own(new THREE.BoxGeometry(0.12, 0.12, 0.12));
    plane.rotateX(-Math.PI / 2);
    const skidMat = own(new THREE.MeshBasicMaterial({ color: '#2a2a2a', transparent: true, opacity: 0.45, depthWrite: false }));
    this.smoke = Array.from({ length: caps.smoke }, () => this.add(new THREE.Mesh(sphere, own(new THREE.MeshBasicMaterial({ color: '#f2f2f2', transparent: true, opacity: 0.6, depthWrite: false }))), { life: 0, vx: 0, vz: 0 }));
    this.skid = Array.from({ length: caps.skid }, () => this.add(new THREE.Mesh(plane, skidMat), { life: 0 }));
    this.spark = Array.from({ length: caps.spark }, () => this.add(new THREE.Mesh(cube, own(new THREE.MeshBasicMaterial({ color: '#ffd23f' }))), { life: 0, vx: 0, vy: 0, vz: 0 }));
    this.confetti = Array.from({ length: caps.confetti }, (_, i) => this.add(new THREE.Mesh(cube, own(new THREE.MeshBasicMaterial({ color: ['#e8413a', '#3f7fe0', '#5fc04a', '#ffd23f'][i % 4] }))), { life: 0, vx: 0, vy: 0, vz: 0 }));
    const cone = own(new THREE.ConeGeometry(0.22, 0.9, 8)); cone.rotateX(-Math.PI / 2);
    this.flames = Array.from({ length: kartCount }, () => { const m = new THREE.Mesh(cone, own(new THREE.MeshBasicMaterial({ color: '#ff8a2a', transparent: true, opacity: 0.9 }))); m.visible = false; return m; });
    this.next = { smoke: 0, skid: 0, spark: 0, confetti: 0 };
    this.flashT = 0; this.seed = 1;
  }
  add(mesh, data) { mesh.visible = false; mesh.userData.fx = data; this.scene.add(mesh); return mesh; }
  rand() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; } // 효과 전용 (gameplay 난수와 무관)
  take(kind) { const list = this[kind], m = list[this.next[kind]]; this.next[kind] = (this.next[kind] + 1) % list.length; return m; }
  get active() { let n = 0; for (const k of ['smoke', 'skid', 'spark', 'confetti']) for (const m of this[k]) if (m.visible) n++; return n; }
  attachFlame(i, kartGroup) { kartGroup.add(this.flames[i]); this.flames[i].position.set(0, 0.35, -1.25); }

  puff(x, z, tier = 0) {
    const m = this.take('smoke'), d = m.userData.fx;
    m.position.set(x, 0.25, z); m.scale.setScalar(0.6); m.material.color.set(TIER_COLORS[tier]); m.material.opacity = 0.6; m.visible = true;
    d.life = 0.7; d.vx = (this.rand() - 0.5) * 0.8; d.vz = (this.rand() - 0.5) * 0.8;
  }
  mark(x, z, heading) { const m = this.take('skid'); m.position.set(x, 0.045, z); m.rotation.y = heading; m.visible = true; m.userData.fx.life = 6; }
  burst(x, z, n = 8, kind = 'spark') {
    for (let i = 0; i < n; i++) {
      const m = this.take(kind), d = m.userData.fx, a = this.rand() * Math.PI * 2, s = 2 + this.rand() * 3;
      m.position.set(x, 0.5, z); m.visible = true; d.life = kind === 'confetti' ? 2.2 : 0.5; d.vx = Math.cos(a) * s; d.vz = Math.sin(a) * s; d.vy = 2 + this.rand() * 3;
    }
  }
  // core 이벤트 → 효과 (gameplay 는 effect 를 모름)
  onEvent(ev, kartsById) {
    if (ev.type === 'kartHit') { this.burst(ev.x, ev.z, Math.min(10, 3 + Math.round(ev.strength)), 'spark'); this.flashT = 0.12; }
    else if (ev.type === 'wall') { const k = kartsById[ev.kart]; if (k) this.burst(k.position.x, k.position.z, ev.headOn ? 8 : 3, 'spark'); }
    else if (ev.type === 'finish' && kartsById[ev.kart]?.isPlayer) { const k = kartsById[ev.kart]; this.burst(k.position.x, k.position.z, 40, 'confetti'); }
  }
  // 매 프레임: 드리프트 연기·자국 · 부스터 불꽃 · 수명
  update(dt, karts, groups) {
    for (let i = 0; i < karts.length; i++) {
      const k = karts[i], g = groups[i], d = k.drift;
      const sliding = d.phase === 'SLIDING' || d.phase === 'ENTERING';
      if (sliding && this.rand() < dt * 30) {
        const tier = d.charge >= 90 ? 3 : d.charge >= 60 ? 2 : d.charge >= 30 ? 1 : 0;
        const bx = g.position.x - Math.sin(g.rotation.y) * 0.8, bz = g.position.z - Math.cos(g.rotation.y) * 0.8;
        this.puff(bx, bz, tier);
        for (const s of [-0.6, 0.6]) this.mark(bx + Math.cos(g.rotation.y) * s, bz - Math.sin(g.rotation.y) * s, g.rotation.y);
      }
      const f = this.flames[i];
      f.visible = k.boost.remaining > 0;
      if (f.visible) f.scale.set(1, 1, 0.8 + Math.sin(performance.now() * 0.05 + i) * 0.25);
    }
    for (const m of this.smoke) if (m.visible) { const d = m.userData.fx; d.life -= dt; m.position.x += d.vx * dt; m.position.z += d.vz * dt; m.position.y += dt * 0.6; m.scale.multiplyScalar(1 + dt * 1.6); m.material.opacity = Math.max(0, d.life); if (d.life <= 0) m.visible = false; }
    for (const m of this.skid) if (m.visible) { const d = m.userData.fx; d.life -= dt; if (d.life <= 0) m.visible = false; }
    for (const kind of ['spark', 'confetti']) for (const m of this[kind]) if (m.visible) {
      const d = m.userData.fx; d.life -= dt; d.vy -= 9.8 * dt; m.position.x += d.vx * dt; m.position.y = Math.max(0.05, m.position.y + d.vy * dt); m.position.z += d.vz * dt; m.rotation.x += dt * 8;
      if (d.life <= 0) m.visible = false;
    }
    this.flashT = Math.max(0, this.flashT - dt);
  }
  reset() {
    for (const k of ['smoke', 'skid', 'spark', 'confetti']) for (const m of this[k]) { m.visible = false; m.userData.fx.life = 0; }
    for (const f of this.flames) f.visible = false;
    this.next = { smoke: 0, skid: 0, spark: 0, confetti: 0 }; this.flashT = 0;
  }
  dispose() {
    for (const k of ['smoke', 'skid', 'spark', 'confetti']) for (const m of this[k]) this.scene.remove(m);
    for (const f of this.flames) f.parent?.remove(f);
    for (const x of this.owned) x.dispose();
    this.owned = [];
  }
}

// 드리프트 표현용 읽기 전용 값 (HUD·차량 기울기)
export const driftTier = (charge) => (charge >= DRIFT.tiers[0][0] ? 3 : charge >= DRIFT.tiers[1][0] ? 2 : charge >= DRIFT.tiers[2][0] ? 1 : 0);
