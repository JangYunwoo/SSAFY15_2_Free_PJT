import * as THREE from 'three';
import { rbox, toonMat } from '../toon.js';
import { box, makeTree } from '../world.js';
import { Avatar } from '../character.js';
import { rng, signTexture } from '../textures.js';
import { rng as seededRng } from '../rng.js';
import { sfx } from '../sfx.js';
import { prefs } from '../prefs.js';
import { MiniGame } from './base.js';
import { CamControl } from './camctl.js';
import { npcSkin, HAIRS, TONES } from './npc.js';
import { RACE, SIM_HZ, DEFAULT_DIFFICULTY, DIFFICULTIES, DEFAULT_SENSITIVITY, STEER_SENSITIVITY, MAX_FRAME_DELTA, steerCurve } from './kartConfig.js';
import { project } from './kartTrack.js';
import { CUSTOM_TRACK_ID, DEFAULT_MODE, DEFAULT_TRACK_ID, MODES, TRACK_TIERS, getTrack, isCustomTrack, modeReward, modesFor, raceSetup, selectableTrackIds, setCustomTrack, trackBounds, trackDef } from './kartTracks.js';
import { buildCircuit } from './kartCircuit.js';
import { CircuitEditor, clearSavedCircuit, loadSavedCircuit, saveCircuit } from './kartCircuitEditor.js';
import { countdown, toast, ui } from '../ui.js';
import { createRace, stepRace, standings, kartSummary, raceTimeLeft, FixedStep, InputModeTracker, createTrace, recordInput, checksum, CHECKSUM_EVERY } from './kartRace.js';
import { createRoster, decide, scriptedPlayer } from './kartAI.js';
import { speedOf } from './kartPhysics.js';
import { buildRaceBody, disposeRaceBody, makeKart } from './kartVehicle.js';
import { startRecord, KartRecorder } from './kartRecord.js';
import { KartHud, CameraRig, KartEffects } from './kartPresentation.js';
import { GhostRunner, verifyGhost, ghostBody, quantize } from './kartGhost.js';
import { KartMultiSession, placeKart } from './kartMultiSession.js';
import { applyItemEvent, ITEM_KEY } from './kartItems.js';
import { DevPanel, debugLines, jumpLastLap, nextScale, parseDevQuery, warpAhead, warpRetry } from './kartDebug.js';

// ============================================================
//  운전면허시험장 카트 레이싱: 3바퀴, 4대 — orchestration adapter
//  - 물리·경기·AI 는 순수 코어(kartPhysics·kartRace·kartAI)가 고정 step 으로 돌림. 여기는 입력 → 코어 → 화면 동기화만
//  - 외형은 ctx.kart.appearance() snapshot 으로만 받음 (engine adapter 한 곳). 성능·collider 와 무관
//  - 결과는 kartRecord 로 한 번만 finalize (finish · timeout · quit)
// ============================================================

const KARTS = [
  { name: '나', body: '#e8413a' }, { name: '노원번개', body: '#3f7fe0' },
  { name: '상계드리프트', body: '#5fc04a' }, { name: '마들초보', body: '#ffd23f' },
];
const DIFF_LABEL = { BEGINNER: '초보', NORMAL: '보통', EXPERT: '고수' };
const SENS_LABEL = { low: '낮음', normal: '보통', high: '높음' };
const DIFF_KEY = 'kart.difficulty', SENS_KEY = 'kart.steer', SHAKE_KEY = 'kart.shake', TRACK_KEY = 'kart.track', MODE_KEY = 'kart.mode';
// 손 핸들 (라디안): 이보다 덜 기울이면 직진 / 이만큼 기울이면 끝까지 / 이보다 더 꺾으면 드리프트
const HAND_DEAD = 0.14, HAND_FULL = 0.85, HAND_DRIFT = 0.95;
const DEV = !!import.meta.env?.DEV;

export class KartGame extends MiniGame {
  static meta = {
    id: 'kart', title: '면허시험장 카트', duration: RACE.duration, resultTitle: '레이스 끝!', fov: 55, sky: '#a8dcf5',
    countdown: RACE.countdown, goOverlay: RACE.goOverlay, // 카트만 정확히 3.0초 잠금
    lobby: true, // 출발 전 대기: 트랙·모드·난이도를 고른 뒤 출발 버튼(Enter)으로 카운트다운
    hint: 'W·↑ 가속 · S·↓ 브레이크/후진 · A/D·←/→ 핸들 · Space 드리프트 · R 복구 — 잔디로 나가면 느려지고, 노란 화살표를 밟으면 부스터!',
  };

  build() {
    this.handSteer = 0;
    this.camCtl = new CamControl(this, { hint: '✊✊ 두 손으로 핸들을 잡듯이 → 돌리면 방향, 쥐고 있으면 가속, 두 손을 활짝 펴면 브레이크, 크게 꺾으면 드리프트!', live: true });
    this.clock = this.ctx?.clock || (() => performance.now());
    const s = this.scene;
    s.fog = new THREE.Fog('#a8dcf5', 50, 110);
    this.lights({ pos: [-10, 30, 14], size: 45, intensity: 1.9 });
    this.sun.shadow.mapSize.set(2048, 2048);
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(240, 180), toonMat({ color: '#6cbb48' }));
    grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; s.add(grass);
    // 트랙 배경은 트랙마다 한 번만 만들어 두고 보이기만 바꿈 (다시 만들지 않음 → 반복 진입에도 자원 수 일정)
    this.trackScenes = new Map();
    this.restoreCircuit();
    // 개발 빌드 전용 도구 (kartDebug.js): ?kart=트랙:모드:난이도 로 설정을 고정
    this.dev = DEV ? { query: parseDevQuery(location.search), scale: 1, aiPaused: false, autopilot: false, panelOpen: false } : null;
    if (this.dev?.query) this.applyDevQuery(this.dev.query);
    this.useTrack(this.trackId);
    // 카트 4대 (보이는 것만 · 물리는 코어). 플레이어 몸체는 경기마다 외형 snapshot 으로 바꿔 끼움
    this.groups = KARTS.map((k, i) => {
      const g = new THREE.Group(); s.add(g);
      if (i > 0) {
        g.add(makeKart(k.body));
        const av = new Avatar(npcSkin({ shirt: k.body, pants: '#3a3f4a', hair: HAIRS[(i * 2) % HAIRS.length], skin: TONES[i % TONES.length] }), { height: 1.2 });
        av.root.position.set(0, 0.25, -0.15); g.add(av.root); g.userData.av = av;
      }
      return g;
    });
    this.bodyResult = { body: makeKart(KARTS[0].body), source: 'fallback', reason: 'not-prepared', snapshot: null, applied: [] };
    this.groups[0].add(this.bodyResult.body);
    // 17단계 고스트: 반투명 카트 (재질은 복제해서 다른 카트 색·투명도에 영향 없음)
    this.ghostGroup = new THREE.Group(); this.ghostGroup.visible = false; s.add(this.ghostGroup);
    const gk = makeKart('#9fd3ff');
    gk.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.4; m.material.depthWrite = false; m.castShadow = false; } });
    this.ghostGroup.add(gk);
    this.effects = new KartEffects(s, KARTS.length);
    this.groups.forEach((g, i) => this.effects.attachFlame(i, g));
    this.rig = new CameraRig(this.camera, this.baseFov);
    this.camera.position.set(0, 6, 10);
    this.inputs = new InputModeTracker();
    this.perf = { marks: {}, frames: [] };
    // 탭이 숨으면 simulation · AI · 입력 · race clock 을 같이 멈춤
    this.onVisibility = () => {
      if (!this.stepper) return;
      if (document.hidden) { this.stepper.pause(); this.mark('pause'); }
      else { this.stepper.resume(); this.lastFrame = this.clock(); this.mark('resume'); }
    };
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  // 트랙 배경 (도로 띠 · 출발선 · 게이트 · 라바콘 · 부스터 · 나무 · 건물). 트랙 정의마다 한 번만
  buildTrackScene(track) {
    const g = new THREE.Group(), pts = track.pts, tan = track.tan, N = track.N, sh = track.shape, W = sh.halfRoad * 2;
    const owned = []; // 이 트랙 전용으로 새로 만든 geometry · 재질 (내 서킷을 바꿀 때 반납). 공용 캐시(box·rbox·나무)는 넣지 않음
    const own = (x) => { owned.push(x); return x; };
    const ribbon = (off0, off1, y, color, every = 0) => {
      const pos = [], col = [], c1 = new THREE.Color(color), c2 = new THREE.Color('#ffffff');
      for (let i = 0; i <= N; i++) {
        const p = pts[i % N], t = tan[i % N], nx = -t.z, nz = t.x;
        pos.push(p.x + nx * off0, y, p.z + nz * off0, p.x + nx * off1, y, p.z + nz * off1);
        const c = every && Math.floor(i / every) % 2 ? c2 : c1;
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
      const idx = [];
      for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(own(geo), own(toonMat({ vertexColors: true, side: THREE.DoubleSide })));
      m.receiveShadow = true; g.add(m); return m;
    };
    const tier = track.def?.tier || 'BEGINNER';
    const asphalt = { BEGINNER: '#5d6066', TECHNICAL: '#56545e', SPEED: '#4f5359' }[tier] || '#5d6066';
    ribbon(-W / 2 - sh.curb, W / 2 + sh.curb, 0.015, tier === 'TECHNICAL' ? '#3f7fe0' : '#e8413a', 4); // 연석
    ribbon(-W / 2, W / 2, 0.03, asphalt);
    ribbon(-W / 2 + 0.25, -W / 2 + 0.4, 0.04, '#ffffff');
    ribbon(W / 2 - 0.4, W / 2 - 0.25, 0.04, '#ffffff');
    ribbon(-0.08, 0.08, 0.04, '#ffd23f', 6);
    // 출발선 (체크무늬)
    const p0 = pts[0], t0 = tan[0], ang = Math.atan2(t0.x, t0.z);
    for (let i = 0; i < 12; i++) for (let j = 0; j < 2; j++) {
      const c = box(W / 12, 0.02, 0.4, (i + j) % 2 ? '#222' : '#fff', 0, 0, 0, g);
      const off = -W / 2 + (i + 0.5) * (W / 12);
      c.position.set(p0.x - t0.z * off + t0.x * (j * 0.4), 0.05, p0.z + t0.x * off + t0.z * (j * 0.4)); c.rotation.y = ang; c.castShadow = false;
    }
    // 출발 게이트 + 신호등
    const gate = new THREE.Group(); gate.position.set(p0.x, 0, p0.z); gate.rotation.y = ang;
    for (const x of [-W / 2 - 1, W / 2 + 1]) box(0.3, 4, 0.3, '#3a3f46', x, 2, 0, gate);
    const title = track.id === 'rookie' ? '도봉운전면허시험장 카트대회' : track.def?.name || '카트대회';
    const banner = new THREE.Mesh(rbox(W + 2.3, 0.8, 0.1), own(toonMat({ map: own(signTexture(title, { w: 200, h: 24, size: 13, bg: '#1f4f9a', fg: '#ffffff' })) })));
    banner.position.set(0, 3.6, 0); gate.add(banner);
    const lightsOn = [];
    for (let i = 0; i < 3; i++) { const l = box(0.45, 0.45, 0.12, '#330000', -0.6 + i * 0.6, 2.9, 0.08, gate); l.material = own(new THREE.MeshBasicMaterial({ color: '#330000' })); lightsOn.push(l); }
    g.add(gate);
    // 라바콘 (바깥쪽 굽은 곳)
    const r = rng(9);
    for (let i = 0; i < N; i += 8) {
      const p = pts[i], t = tan[i], t2 = tan[(i + 10) % N];
      const turn = t.x * t2.z - t.z * t2.x;
      if (Math.abs(turn) < 0.05) continue;
      const side = turn > 0 ? -1 : 1, off = (W / 2 + 1.4) * side;
      const cone = new THREE.Group(); cone.position.set(p.x - t.z * off, 0, p.z + t.x * off);
      const cm = new THREE.Mesh(own(new THREE.ConeGeometry(0.22, 0.6, 6)), own(toonMat({ color: '#f28c28' }))); cm.position.y = 0.3; cm.castShadow = true; cone.add(cm);
      box(0.4, 0.04, 0.4, '#f28c28', 0, 0.02, 0, cone); box(0.3, 0.08, 0.3, '#ffffff', 0, 0.3, 0, cone);
      g.add(cone);
    }
    // 부스터 (노란 화살표) — 패드마다 재질 하나: 내 cooldown 동안 어둡게
    const padViews = track.pads.map((pad) => {
      const p = pad.p, t = tan[pad.index], pg = new THREE.Group(), mat = own(new THREE.MeshBasicMaterial({ color: '#ffd23f' }));
      pg.position.set(p.x, 0.05, p.z); pg.rotation.y = Math.atan2(t.x, t.z);
      for (let k = 0; k < 3; k++) { box(1.4, 0.03, 0.3, mat, 0, 0, -0.6 + k * 0.6, pg); box(0.3, 0.031, 0.5, mat, -0.5, 0, -0.75 + k * 0.6, pg).rotation.y = 0.6; box(0.3, 0.031, 0.5, mat, 0.5, 0, -0.75 + k * 0.6, pg).rotation.y = -0.6; }
      g.add(pg); return { g: pg, mat, flash: 0 };
    });
    // 나무: 트랙을 둘러싼 타원 (도로·벽 안에는 두지 않음)
    const b = trackBounds(track), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, rx = (b.x1 - b.x0) / 2 + 13, rz = (b.z1 - b.z0) / 2 + 15;
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, x = cx + Math.cos(a) * (rx + r() * 8), z = cz + Math.sin(a) * (rz + r() * 6);
      if (project(track, { x, z }, null).dist < sh.wall + 2) continue;
      const t = makeTree(r, r() < 0.5 ? 'pine' : 'round'); t.position.set(x, 0, z); t.scale.setScalar(1.4); g.add(t);
    }
    // 시험장 건물: 초보 코스는 기존 자리, 나머지는 안쪽에서 도로와 가장 먼 곳
    let hx = -15, hz = 0;
    if (track.id !== 'rookie') {
      let best = -1;
      for (let x = b.x0; x <= b.x1; x += 2) for (let z = b.z0; z <= b.z1; z += 2) { const d = project(track, { x, z }, null).dist; if (d > best) { best = d; hx = x; hz = z; } }
      if (best < sh.wall + 6) hx = null;
    }
    if (hx != null) {
      box(10, 4, 5, '#e8e4dc', hx, 2, hz, g); box(10.4, 0.3, 5.4, '#2f7fd8', hx, 4.1, hz, g);
      const signText = track.id === 'rookie' ? '운전면허시험장' : isCustomTrack(track.id) ? '내가 그린 서킷' : TRACK_TIERS[tier] + ' 코스';
      const bs = new THREE.Mesh(rbox(6, 1, 0.1), own(toonMat({ map: own(signTexture(signText, { w: 128, h: 22, size: 14, bg: '#ffffff', fg: '#1f4f9a' })) })));
      bs.position.set(hx, 3, hz + 2.55); g.add(bs);
    }
    return { group: g, lightsOn, padViews, owned, track };
  }

  // 트랙 바꾸기: 배경은 캐시에서 꺼내 보이기만 바꿈. 물리·AI 는 reset 에서 새 트랙으로 경기를 만듦
  //  내 서킷은 다시 그리면 트랙 객체가 바뀌므로 예전 배경을 반납하고 새로 만듦
  useTrack(id) {
    const track = getTrack(id);
    if (this.track === track && this.trackScenes.get(id)?.track === track) return;
    this.track = track;
    for (const v of this.trackScenes.values()) v.group.visible = false;
    const old = this.trackScenes.get(id);
    if (old && old.track !== track) { this.scene.remove(old.group); for (const r of old.owned) r.dispose(); this.trackScenes.delete(id); }
    if (!this.trackScenes.has(id)) { const v = this.buildTrackScene(track); this.scene.add(v.group); this.trackScenes.set(id, v); }
    const view = this.trackScenes.get(id);
    view.group.visible = true;
    this.lightsOn = view.lightsOn; this.padViews = view.padViews;
  }

  // 저장해 둔 내 서킷을 다시 만들어 등록 (같은 선 → 같은 서킷 · 검증에 실패하면 버림)
  //  회원은 서버에서 읽어 오므로 늦게 도착할 수 있음 → 내 서킷을 고른 채 출발 전이면 그 서킷으로 다시 준비
  async restoreCircuit() {
    const player = ui.get().player;
    this.circuitOwner = player?.id ?? null;
    setCustomTrack(null); this.hasSavedCircuit = false; // 다른 주민의 서킷이 남지 않게
    let saved = null;
    try { saved = await loadSavedCircuit(player); }
    catch { if (this.circuitOwner === (player?.id ?? null)) this.circuitOwner = undefined; return; } // 못 읽으면 이번엔 기본 트랙 · 다음 출발 때 다시 읽기
    if (player?.id !== ui.get().player?.id) return;
    const res = saved ? buildCircuit(saved.stroke, { name: saved.name }) : null;
    setCustomTrack(res?.ok ? res.def : null);
    this.hasSavedCircuit = !!res?.ok;
    if (saved && !res?.ok) clearSavedCircuit(player).catch(() => {});
    if (res?.ok && isCustomTrack(prefs.get(TRACK_KEY)) && this.state === 'countdown' && !this.editor && !this.multi) this.restart();
  }

  // 서킷 그리기: 출발 전(lobby)에만 열고, 닫으면 다시 출발 전 화면
  openCircuitEditor() {
    if (this.state !== 'lobby' || this.editor) return;
    this.state = 'draw';
    countdown(null);
    this.optsEl?.classList.add('hidden');
    const close = () => { this.editor?.dispose(); this.editor = null; this.restart(); };
    this.editor = new CircuitEditor(document.getElementById('miniOverlay'), {
      hasSaved: !!this.hasSavedCircuit,
      hands: this.camCtl.hands, handOn: this.camCtl.on, // 손 조작으로 하던 중이면 손 그리기로 열기
      onUse: ({ def }, stroke) => {
        saveCircuit(ui.get().player, stroke, def.name).catch((e) => toast(e.message || '서킷을 저장하지 못했어요. 이번 접속에서는 달릴 수 있어요.'));
        this.hasSavedCircuit = true;
        setCustomTrack(def);
        prefs.set(TRACK_KEY, CUSTOM_TRACK_ID);
        close();
      },
      onDelete: () => {
        clearSavedCircuit(ui.get().player).catch((e) => toast(e.message || '서킷을 지우지 못했어요.')); setCustomTrack(null); this.hasSavedCircuit = false;
        if (prefs.get(TRACK_KEY) === CUSTOM_TRACK_ID) prefs.set(TRACK_KEY, DEFAULT_TRACK_ID);
        close();
      },
      onCancel: close,
    });
  }

  onAvatar() {
    const g = this.groups[0];
    for (const c of [...g.children]) if (c.userData.rider) g.remove(c);
    this.player.userData.rider = true;
    this.player.scale.setScalar(1.2 / 1.6);
    this.player.position.set(0, 0.25, -0.15); this.player.rotation.y = 0;
    g.add(this.player);
    g.userData.av = this.avatar;
  }

  get difficulty() { const d = prefs.get(DIFF_KEY); return DIFFICULTIES[d] ? d : DEFAULT_DIFFICULTY; }
  get trackId() { const t = prefs.get(TRACK_KEY); return trackDef(t) ? t : DEFAULT_TRACK_ID; }
  get modeId() { const m = prefs.get(MODE_KEY); return MODES[m] && modesFor(this.trackId).includes(m) ? m : DEFAULT_MODE; }
  get sensitivity() { const v = prefs.get(SENS_KEY); return STEER_SENSITIVITY[v] ? v : DEFAULT_SENSITIVITY; }
  get shakeOn() { return prefs.get(SHAKE_KEY) !== false; }

  // 들어올 때 한 번 외형을 준비 (최대 3초 · 실패하면 기본 카트). 경기 중에는 바꾸지 않음
  prepareBody() {
    if (this.bodyPrep) return this.bodyPrep;
    this.perf.marks.bodyStart = this.clock();
    const raw = this.ctx?.kart?.appearance?.() ?? null;
    this.bodyPrep = buildRaceBody(raw).then((res) => {
      this.perf.marks.bodyReady = this.clock();
      if (this.state === 'play') { disposeRaceBody(res); return res; } // 이미 달리는 중이면 늦은 교체 안 함
      disposeRaceBody(this.bodyResult);
      this.bodyResult = res; this.groups[0].add(res.body);
      return res;
    });
    return this.bodyPrep;
  }

  start() {
    this.meta = this.constructor.meta;
    if (this.circuitOwner !== (ui.get().player?.id ?? null)) this.restoreCircuit(); // 다른 주민으로 바뀌었으면 그 주민의 서킷으로
    this.prepareBody();
    if (this.dev?.query) this.chosen = true; // 개발: 소개 화면 없이 키보드로
    if (this.chosen) this.perf.marks.start = this.clock();
    super.start();
    if (this.dev?.query?.skipCountdown) this.go({ skipCountdown: true });
  }

  applyDevQuery({ track, mode, difficulty }) {
    if (track && trackDef(track)) prefs.set(TRACK_KEY, track);
    if (mode && MODES[mode]) prefs.set(MODE_KEY, mode);
    if (difficulty && DIFFICULTIES[difficulty]) prefs.set(DIFF_KEY, difficulty);
  }

  reset() {
    const seed = (this.ctx?.seed?.() ?? (crypto.getRandomValues(new Uint32Array(1))[0] >>> 0)) || 1;
    this.seed = seed;
    this.useTrack(this.trackId);
    // 트랙·모드 → 경기 설정. 모든 모드·트랙이 같은 물리·collider (AI 는 그랑프리만)
    const setup = this.setup = raceSetup(this.trackId, this.modeId);
    this.race = createRace({ seed, hz: SIM_HZ, track: setup.track, kartCount: setup.kartCount, laps: setup.laps, duration: setup.duration });
    this.me = this.race.karts[0];
    this.ais = setup.mode.ai ? createRoster({ difficulty: this.difficulty, rng: seededRng(seed) }) : [];
    this.groups.forEach((g, i) => { g.visible = i < setup.kartCount; });
    this.stepper = new FixedStep(SIM_HZ);
    this.inputs = new InputModeTracker();
    this.record = null; this.trace = null; // 경기 기록은 출발(launch)할 때 만듦
    this.ghostFinish = null; this.ghostRun = null; this.ghostGroup.visible = false; this.ghostInfo = null;
    if (setup.mode.id === 'TIME_ATTACK') this.loadGhost(setup);
    // 18단계 멀티: 대기실 · 서버 방 연결. 다른 모드로 바꾸면 연결을 닫음
    if (setup.mode.multi) {
      this.multi ||= new KartMultiSession(this, { member: () => this.ctx?.kart?.member?.() ?? false, modelCode: () => this.ctx?.kart?.modelCode?.() ?? null, clientFactory: DEV ? this.ctx?.kart?.multiClientFactory : null }); // 개발 빌드: 브라우저 스모크가 서버 대신 넣는 가짜 방
      this.multi.reset();
      if (this.multi.me) this.multiPlace(this.multi.me);
    } else if (this.multi) { this.multi.leave(); this.multi.dispose(); this.multi = null; }
    this.renderPrev = this.race.karts.map((k) => ({ x: k.position.x, z: k.position.z, h: k.heading }));
    this.endT = 0; this.place = 0; this.lastFrame = null; this.recoverKey = false; this.sfxPair = {};
    this.effects.reset();
    for (const p of this.padViews) { p.mat.color.set('#ffd23f'); p.flash = 0; }
    // 14단계: 순수 로딩(start → ready)과 countdown(ready → controllable)을 따로 잼
    this.perf.frames = []; this.perf.marks.controllable = null; this.perf.marks.ready = this.clock();
    this.overlay();
    this.syncAll(1);
    this.rig.snap(this.view());
  }

  // 출발(go): 이때 처음으로 경기 기록을 만들고 서버에 출발 기록을 남김 (lobby 에서 옵션을 몇 번 바꿔도 서버 호출 없음)
  launch() {
    const setup = this.setup;
    this.record = startRecord({ vehicleId: this.bodyResult.snapshot?.vehicleId ?? null, difficulty: this.difficulty, trackId: setup.track.id, mode: setup.mode.id });
    this.ctx?.kart?.recorder?.()?.start(this.record); // 회원: 서버에 출발 기록 (결과 저장·보상은 출발 기록이 있는 판만)
    // 타임어택은 늘 입력 trace 를 남김 (완주하면 고스트로 올림) · 그 밖은 개발 빌드에서만
    this.trace = DEV || setup.mode.id === 'TIME_ATTACK' ? createTrace(this.race) : null;
    this.perf.marks.go = this.clock();
    this.optsEl?.classList.add('racing');
    if (this.dev?.aiPaused || this.dev?.autopilot) this.record.debug = true; // 개발 도구를 켠 채 출발
  }
  // 멀티는 서버가 출발을 정함 (방이 countdown 이 되면 idle 에서 바로 play)
  go(opts) { return this.setup?.mode.multi && !opts?.server ? false : super.go(opts); }

  overlay() {
    const o = document.getElementById('miniOverlay');
    this.hud?.dispose();
    this.hud = new KartHud(o, this.track, KARTS.map((k) => k.body));
    const opts = document.createElement('div'); opts.className = 'kart-opts';
    const btn = (label, fn) => { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = label; b.onclick = () => { sfx.click(); b.blur(); fn(b); }; opts.appendChild(b); return b; };
    // 트랙·모드·난이도는 출발 전(lobby)에만 바꿈 (바꾸면 같은 화면을 새 설정으로 다시 준비 · 서버 호출 없음)
    const cycle = (key, list, cur) => { if (this.state !== 'lobby') return; prefs.set(key, list[(list.indexOf(cur) + 1) % list.length]); this.restart(); };
    const def = this.setup.def, mode = this.setup.mode, custom = isCustomTrack(def.id);
    this.trackBtn = btn(`트랙 ${def.name} (${custom ? '내 서킷' : TRACK_TIERS[def.tier]})`, () => cycle(TRACK_KEY, selectableTrackIds(), this.trackId));
    this.modeBtn = btn(`모드 ${mode.label}`, () => cycle(MODE_KEY, [...modesFor(this.trackId)], this.modeId));
    if (mode.ai) this.diffBtn = btn(`난이도 ${DIFF_LABEL[this.difficulty]}`, () => cycle(DIFF_KEY, Object.keys(DIFFICULTIES), this.difficulty));
    this.drawBtn = btn('✏️ 서킷 그리기', () => this.openCircuitEditor());
    // 멀티는 방에서 준비 · 출발 (아래 대기실 버튼)
    this.goBtn = null;
    if (!mode.multi) { this.goBtn = btn('▶ 출발 (Enter)', () => this.go()); this.goBtn.id = 'kartGoBtn'; this.goBtn.classList.add('green'); opts.prepend(this.goBtn); }
    for (const b of [this.goBtn, this.trackBtn, this.modeBtn, mode.ai ? this.diffBtn : null, this.drawBtn]) b?.classList.add('pre');
    this.drawBtn.id = 'kartDrawBtn';
    this.trackBtn.id = 'kartTrackBtn'; this.modeBtn.id = 'kartModeBtn';
    // 이 트랙·모드의 내 최고 기록 (연습은 기록 없음)
    if (mode.saved && this.ctx?.kart?.best) {
      const best = document.createElement('span'); best.className = 'kart-best'; opts.appendChild(best);
      const race = this.race;
      this.ctx.kart.best(def.id, mode.id).then((b) => {
        if (this.race !== race || !b) return;
        best.textContent = `내 기록 ${b.bestFinishTime != null ? `${b.bestFinishTime.toFixed(2)}초` : '-'} · 랩 ${b.bestLapTime != null ? `${b.bestLapTime.toFixed(2)}초` : '-'}`;
      });
    }
    btn(`핸들 감도 ${SENS_LABEL[this.sensitivity]}`, (b) => { const order = Object.keys(STEER_SENSITIVITY), next = order[(order.indexOf(this.sensitivity) + 1) % order.length]; prefs.set(SENS_KEY, next); b.textContent = `핸들 감도 ${SENS_LABEL[next]}`; });
    btn(`화면 흔들림 ${this.shakeOn ? '켬' : '끔'}`, (b) => { prefs.set(SHAKE_KEY, !this.shakeOn); b.textContent = `화면 흔들림 ${this.shakeOn ? '켬' : '끔'}`; });
    o.appendChild(opts); this.optsEl = opts;
    this.multi?.mount(opts);
    if (this.dev) { this.devPanel?.dispose(); this.devPanel = new DevPanel(o, this.dev.panelOpen); }
  }

  // CamControl(live) 이 경기 중 켜고 끌 때: 입력 장치만 바뀜. 속도·드리프트·경기 상태는 그대로
  onInputSource(on) { this.handSteer = 0; if (!on) this.handState = null; }

  keyDown(code) { if (this.dev && this.devKey(code)) return; if ((code === 'Enter' || code === 'NumpadEnter') && this.state === 'lobby') { sfx.click(); this.go(); return; } if (code === 'KeyR') this.recoverKey = true; if (code === ITEM_KEY) this.multi?.useItem(); }

  // 개발 빌드 전용 키 (kartDebug.js). 순간이동 · 바퀴 점프 · AI 멈춤 · 자동 주행을 쓴 판은 기록 · 보상 없음
  devKey(code) {
    const d = this.dev, now = this.clock() / 1000, flash = (t) => this.hud?.flash(`🛠 ${t}`, 'good', 1, now);
    if (code === 'F2') { d.panelOpen = this.devPanel?.toggle() ?? false; return true; }
    if (code === 'Comma' || code === 'Period') { d.scale = nextScale(d.scale, code === 'Period' ? 1 : -1); flash(`배속 ${d.scale}×`); return true; }
    if (!['BracketRight', 'BracketLeft', 'KeyL', 'KeyP', 'KeyO'].includes(code)) return false;
    if (this.state !== 'play' || !this.race || this.multi || this.me.race.finished) return true; // 혼자 달리는 경기 중에만
    const race = this.race, me = this.me;
    let text = null;
    if (code === 'BracketRight' && warpAhead(race, me)) text = '다음 gate 앞으로';
    else if (code === 'BracketLeft' && warpRetry(race, me)) text = '이 gate 앞으로 다시';
    else if (code === 'KeyL' && jumpLastLap(race, me)) text = '마지막 바퀴!';
    else if (code === 'KeyP') { d.aiPaused = !d.aiPaused; text = `AI ${d.aiPaused ? '멈춤' : '다시 달림'}`; }
    else if (code === 'KeyO') { d.autopilot = !d.autopilot; this.autopilot = d.autopilot ? scriptedPlayer(seededRng(this.seed)) : null; text = `자동 주행 ${d.autopilot ? '켬' : '끔'}`; }
    if (!text) return true;
    if (this.record && !this.record.debug) { this.record.debug = true; this.hud?.flash('🛠 개발 도구를 쓴 판 — 기록·보상 없음', 'bad', 2, now + 0.01); }
    if (code.startsWith('Bracket')) { this.renderPrev[0] = { x: me.position.x, z: me.position.z, h: me.heading }; this.rig.snap(this.view()); }
    flash(text);
    return true;
  }
  devTick() {
    const d = this.dev;
    if (d && this.race) this.devPanel?.update(this.clock() / 1000, () => debugLines(this.race, this.me, { seed: this.seed, scale: d.scale, aiPaused: d.aiPaused, autopilot: !!this.autopilot }));
  }

  // 19단계 아이템전: 서버 이벤트를 내 카트에 (부스터 · 맞음 · 방패 …)
  multiItem(e, me, names) {
    if (!this.race) return;
    const text = applyItemEvent(this.me, e, me, names);
    if (text) { this.hud?.flash(text, e.type === 'hit' && e.target === me ? 'bad' : 'good', 1.6, this.clock() / 1000); if (e.type === 'hit' && e.target === me) sfx.hurt(); }
  }

  // 키보드 + 손 → 실제로 차에 넣을 입력. 누가 어떤 동작에 기여했는지 inputMode 에 기록
  readInput(dt) {
    const keys = this.keysRef || new Set(), sens = this.sensitivity;
    const kb = {
      throttle: keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0,
      brake: keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0,
      steer: steerCurve((keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), sens),
      drift: keys.has('Space'), recover: this.recoverKey,
    };
    this.recoverKey = false;
    const input = { ...kb };
    let hand = null;
    const cam = this.camCtl.on && this.camCtl.hands;
    if (cam) {
      const a = cam.wheel(), hs = cam.fresh;
      if (a !== null) {
        const u = Math.min(1, Math.max(0, (Math.abs(a) - HAND_DEAD) / (HAND_FULL - HAND_DEAD)));
        this.handSteer += (Math.sign(a) * u - this.handSteer) * Math.min(1, dt * 8);
        const open = hs.every((h) => h.shape === 'open');
        hand = { throttle: open ? 0 : 1, brake: open ? 1 : 0, steer: steerCurve(Math.abs(this.handSteer) < 0.03 ? 0 : this.handSteer, sens), drift: Math.abs(a) > HAND_DRIFT, recover: false };
        cam.label = hand.brake ? '✋✋ 브레이크' : hand.drift ? '🔥 드리프트!' : hand.steer ? (hand.steer > 0 ? '➡️ 오른쪽' : '⬅️ 왼쪽') : '⬆️ 앞으로';
      } else cam.label = hs.length === 1 ? '두 손이 다 보이게 잡아요' : '';
    }
    // 키보드가 누른 동작은 키보드가, 나머지는 손이 (손을 놓쳐도 키보드로 이어서 · 상태 초기화 없음)
    const used = { throttle: 'keyboard', brake: 'keyboard', steer: 'keyboard', drift: 'keyboard' };
    if (hand) {
      if (!kb.throttle && !kb.brake) { input.throttle = hand.throttle; input.brake = hand.brake; used.throttle = used.brake = 'hand'; }
      if (!kb.steer) { input.steer = hand.steer; used.steer = 'hand'; }
      if (!kb.drift) { input.drift = hand.drift; used.drift = 'hand'; }
    }
    const part = (src) => ({ throttle: used.throttle === src ? input.throttle : 0, brake: used.brake === src ? input.brake : 0, steer: used.steer === src ? input.steer : 0, drift: used.drift === src ? input.drift : false, recover: src === 'keyboard' ? input.recover : false });
    this.lastSources = { keyboard: part('keyboard'), hand: hand ? part('hand') : null };
    return input;
  }

  mark(type) { if (this.trace) this.trace.markers.push({ tick: this.race?.tick ?? 0, type }); }

  // 한 fixed step: 플레이어 입력 + AI intent → 코어
  tick(input) {
    const race = this.race;
    if (this.setup.mode.id === 'TIME_ATTACK') input = quantize(input); // 고스트 형식(소수 넷째 자리)과 같은 값으로 달려야 다시 돌릴 때 똑같음
    this.ghostRun?.step();
    race.karts.forEach((k, i) => { const p = this.renderPrev[i]; p.x = k.position.x; p.z = k.position.z; p.h = k.heading; });
    const inputs = [input];
    for (let i = 1; i < race.karts.length; i++) inputs[i] = this.dev?.aiPaused ? {} : decide(this.ais[i - 1], race.karts[i], race, this.me);
    if (!this.me.race.finished) { this.inputs.record('keyboard', this.lastSources.keyboard); this.inputs.record('hand', this.lastSources.hand); }
    if (this.trace) recordInput(this.trace, race.tick + 1, input);
    const evs = stepRace(race, inputs);
    if (this.trace && !this.ghostFinish && this.me.race.finished) this.ghostFinish = { finishTick: race.tick, checksum: checksum(race) };
    if (this.trace && race.tick % CHECKSUM_EVERY === 0) this.trace.checksums.periodic.push(checksum(race));
    for (const e of evs) this.onRaceEvent(e);
  }

  // 고스트 불러오기: 내 최고 기록 → 없으면 1위. 버전·checksum 이 맞을 때만 (경기 시작 전 미리 끝까지 돌려 봄)
  loadGhost(setup) {
    const race = this.race, load = this.ctx?.kart?.ghost;
    if (!load) return;
    load(setup.track.id).then((g) => {
      if (!g || this.race !== race) return;
      const check = verifyGhost(g, setup);
      if (!check.ok) { this.ghostInfo = { skipped: check.reason }; return; }
      this.ghostRun = new GhostRunner(g, setup); this.ghostInfo = { nickname: g.nickname, mine: g.mine, time: g.finishTime };
      for (let i = 0; i < race.tick; i++) this.ghostRun.step(); // 늦게 왔으면 같은 tick 까지 따라잡음
      this.ghostGroup.visible = true;
      this.hud?.flash(`고스트: ${g.mine ? '내 최고 기록' : g.nickname} ${g.finishTime.toFixed(2)}초`, 'good', 2.5, this.clock() / 1000);
    }).catch(() => {});
  }

  onRaceEvent(e) {
    const me = this.me, mine = e.kart === 0, byId = this.race.karts, now = this.clock() / 1000;
    this.effects.onEvent(e, byId);
    if (e.type === 'kartHit') {
      if (e.a === 0 || e.b === 0) { sfx.hurt(); this.rig.kick(e.strength); }
    } else if (e.type === 'wall' && mine) { sfx.hurt(); this.rig.kick(e.speed * (e.headOn ? 1 : 0.4)); }
    else if (e.type === 'pad') { this.padViews[e.pad].flash = 0.4; if (mine) { sfx.catch(10); this.float(this.groups[0].position.clone().add(new THREE.Vector3(0, 2, 0)), '부스터!', 'gold'); } }
    else if (e.type === 'driftBoost' && mine) { sfx.catch(e.seconds > 1.2 ? 12 : e.seconds > 0.8 ? 8 : 4); this.hud.flash(`드리프트 부스터 ${e.seconds}초!`, 'good', 1, now); }
    else if (e.type === 'spin' && mine) { sfx.miss(); this.hud.flash('빙글! 너무 오래 꺾었어요', 'bad', 1.2, now); }
    else if (e.type === 'missedCheckpoint' && mine) { sfx.miss(); this.hud.flash('체크포인트를 놓쳤어요 — 바퀴로 안 쳐요', 'bad', 2, now); }
    else if (e.type === 'recover' && mine) { sfx.miss(); this.hud.flash(`복구 +${e.penalty}초 벌점`, 'bad', 1.6, now); this.rig.snap(this.view()); }
    else if (e.type === 'lap' && mine && me.race.lap < this.race.laps) {
      sfx.gold();
      this.hud.flash(me.race.lap + 1 === this.race.laps ? '마지막 바퀴!' : `${me.race.lap + 1}바퀴째!`, 'gold', 1.8, now);
      if (e.newBest && me.race.lap > 1) this.hud.flash(`새 베스트 랩 ${e.lapTime.toFixed(2)}초!`, 'good', 1.8, now + 0.01);
    } else if (e.type === 'finish' && mine) {
      sfx.end(); this.float(this.groups[0].position.clone().add(new THREE.Vector3(0, 2.6, 0)), `${e.rank}등 골인!`, 'gold'); this.endT = 1.8;
    }
  }

  view() {
    const k = this.me, p = this.renderPrev?.[0], a = this.stepper?.alpha ?? 1;
    const x = p ? p.x + (k.position.x - p.x) * a : k.position.x, z = p ? p.z + (k.position.z - p.z) * a : k.position.z;
    const slip = k.drift.phase === 'SLIDING' || k.drift.phase === 'ENTERING' ? k.drift.slip * k.drift.dir : 0;
    return { x, z, heading: k.heading, speed: speedOf(k), slip: -slip };
  }

  // 코어 상태 → Three.js (렌더 프레임 사이 보간)
  syncAll(alpha, t = 0) {
    const ks = this.race.karts;
    if (this.multi) this.multi.remotePoses().slice(0, this.groups.length - 1).forEach((p, i) => { const g = this.groups[i + 1]; g.visible = true; g.position.set(p.x, 0, p.z); g.rotation.set(0, p.h, 0); });
    if (this.ghostRun) { const gk = this.ghostRun.kart; this.ghostGroup.position.set(gk.position.x, 0, gk.position.z); this.ghostGroup.rotation.set(0, gk.heading, 0); }
    for (let i = 0; i < ks.length; i++) {
      const k = ks[i], g = this.groups[i], p = this.renderPrev[i];
      const x = p.x + (k.position.x - p.x) * alpha, z = p.z + (k.position.z - p.z) * alpha;
      let dh = k.heading - p.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const v = speedOf(k);
      g.position.set(x, Math.abs(Math.sin(t * 30 + i)) * 0.02 * Math.min(1, v / 5), z);
      g.rotation.set(0, p.h + dh * alpha, -k.steer * 0.05 * Math.min(1, v / 8));
      if (!g.visible) g.visible = true;
      g.userData.av?.animate(0.016, t, { armsUp: k.race.finished && k.race.rank === 1 });
    }
  }

  hudView() {
    const k = this.me;
    const mh = this.multi?.hud();
    if (mh) return { rank: mh.rank, lap: mh.lap, laps: this.race.laps, timeLeft: mh.timeLeft, rankText: mh.rankText, lapText: null, timeText: mh.phase === 'countdown' ? `출발 ${Math.ceil(mh.countdown)}…` : mh.phase === 'waiting' ? '대기 중' : null,
      speed: speedOf(k), driftPhase: k.drift.phase, charge: k.drift.charge, boost: k.boost.remaining, reverse: k.race.reverseWarning };
    const mode = this.setup.mode, lap = Math.min(this.race.laps, k.race.lap + 1), best = k.race.bestLap;
    // 혼자 달리는 모드: 순위 대신 모드 이름 · 연습은 남은 시간 대신 지난 시간과 베스트 랩
    const solo = mode.kartCount === 1, practice = mode.id === 'PRACTICE';
    return { rank: k.race.finished ? k.race.rank : standings(this.race).indexOf(k) + 1, lap, laps: this.race.laps, timeLeft: raceTimeLeft(this.race),
      rankText: solo ? mode.label : null,
      lapText: practice ? `${lap}바퀴째` : null,
      timeText: practice ? `⏱ ${(this.race.activeTicks * this.race.dt).toFixed(0)}초${best != null ? ` · 베스트 ${best.toFixed(2)}` : ''}` : null,
      speed: speedOf(k), driftPhase: k.drift.phase, charge: k.drift.charge, boost: k.boost.remaining, reverse: k.race.reverseWarning };
  }

  idle(dt, t) {
    // 카운트다운 동안 신호등: 빨강 → 노랑 → 초록
    const lit = this.state === 'countdown' ? Math.max(0, 3 - Math.ceil(this.cdT)) : this.state === 'lobby' ? 0 : 3;
    if (this.state === 'lobby' && this.multi && (this.multi.phase === 'countdown' || this.multi.phase === 'racing')) this.go({ skipCountdown: true, server: true });
    this.lightsOn.forEach((l, i) => l.material.color.set(i < lit ? (lit === 3 ? '#5fc04a' : '#e8413a') : '#330000'));
    if (!this.race) return;
    this.syncAll(1, t);
    this.hud?.update(this.hudView(), this.clock() / 1000);
    this.hud?.drawMap(this.race.karts);
    this.rig.update(dt, this.view(), { shake: this.shakeOn });
    this.followSun();
    this.devTick();
  }

  followSun() { const g = this.groups[0].position; this.sun.position.set(g.x - 10, 30, g.z + 14); this.sun.target.position.copy(g); this.sun.target.updateMatrixWorld(); }

  // 멀티: 들어간 방의 트랙이 지금 트랙과 다르면 그 트랙으로 다시 준비 (방 연결은 그대로)
  switchTrack(id) {
    if (!trackDef(id) || this.race?.track.id === id) return;
    prefs.set(TRACK_KEY, id); this.restart();
  }

  // 멀티: 서버가 정한 내 출발 칸 · snap 자리로 옮김
  multiPlace(me) {
    if (!me || me.spectator || !this.race || !this.multi) return;
    placeKart(this.race, this.me, this.multi.startPose(this.race.track));
    this.renderPrev?.forEach((p, i) => { const k = this.race.karts[i]; if (k) { p.x = k.position.x; p.z = k.position.z; p.h = k.heading; } });
  }
  multiSnap(m) {
    if (!this.race) return;
    placeKart(this.race, this.me, { x: m.x, z: m.z, heading: m.h });
    this.hud?.flash('위치가 서버와 어긋나 되돌렸어요', 'bad', 1.2, this.clock() / 1000);
  }

  step(dt, t) {
    this.lightsOn.forEach((l) => l.material.color.set('#5fc04a'));
    // 멀티: 서버가 경주를 시작하기 전(대기 · 카운트다운) · 관전 중에는 내 카트를 움직이지 않음
    if (this.multi && !this.multi.racing) {
      this.lastFrame = this.clock();
      this.syncAll(1, t); this.hud?.update(this.hudView(), this.clock() / 1000); this.hud?.drawMap(this.race.karts); this.rig.update(dt, this.view(), { shake: false }); this.followSun();
      if (this.multi.done && this.multi.me) this.finish();
      return;
    }
    if (this.perf.marks.controllable == null) { this.perf.marks.controllable = this.clock(); this.optsEl?.classList.add('racing'); }
    let input = this.readInput(dt);
    // 개발 빌드 전용: 브라우저 E2E·성능 측정 스크립트가 넣는 자동 운전 (scripts/kart-browser.mjs). 배포 빌드에는 없음
    if (DEV && this.autopilot) { input = this.autopilot(this.me, this.race); this.lastSources = { keyboard: input, hand: null }; }
    // 실제 프레임 간격이 너무 길면(탭 전환·멈춤) 그 시간은 버림 — 기록이 짧아지지 않음
    const now = this.clock(), gap = this.lastFrame == null ? 0 : (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (gap > MAX_FRAME_DELTA) { this.stepper.acc = 0; this.mark('pause'); this.mark('resume'); }
    else this.stepper.advance(dt * (this.dev?.scale ?? 1), () => this.tick(input), (m) => this.mark(m)); // 개발: 배속
    if (this.race.tick > 0) this.perf.frames.push(dt * 1000);
    this.multi?.report(dt, this.me);
    this.syncAll(this.stepper.alpha, t);
    this.effects.update(dt, this.race.karts, this.groups);
    for (const [i, p] of this.padViews.entries()) {
      p.flash = Math.max(0, p.flash - dt);
      p.mat.color.set(p.flash > 0 ? '#ffffff' : this.me.boost.padCooldowns[i] > 0 ? '#8a7a30' : '#ffd23f');
    }
    this.hud.update(this.hudView(), now / 1000);
    this.hud.drawMap(this.race.karts);
    this.rig.update(dt, this.view(), { shake: this.shakeOn });
    this.followSun();
    this.devTick();
    this.time = raceTimeLeft(this.race); // 제한 시간 = 완료된 tick 의 active time 기준
    if (this.multi) { if (this.multi.done) this.finish(); } // 멀티는 서버가 끝을 정함
    else if (this.endT > 0) { this.endT -= dt; if (this.endT <= 0) this.finish(); }
    else if (this.race.phase === 'done' && !this.me.race.finished) this.finish();
  }
  update(dt, t, keys) { this.keysRef = keys; super.update(dt, t, keys); }

  extraText() { return this.state === 'play' || this.state === 'done' ? `${this.hudView().rank}위 · ${this.hudView().lap}/${this.race.laps}바퀴` : ''; }

  // finish · timeout · quit 공통: 이번 경기 결과를 한 번만 확정
  finalizeRecord() {
    if (!this.record || this.record.finalized) return this.record;
    if (this.trace) this.trace.checksums.final = checksum(this.race);
    const summary = kartSummary(this.race, this.me);
    const recorder = this.ctx?.kart?.recorder?.() ?? new KartRecorder({ api: null, member: false });
    // 타임어택 완주: 서버 기록이 저장된 뒤 engine 이 이 고스트를 올림 (새 최고 기록일 때)
    if (this.setup.mode.id === 'TIME_ATTACK' && this.trace && this.ghostFinish && !summary.dnf) this.record.ghost = ghostBody(this.trace, this.ghostFinish);
    recorder.finalize(this.record, summary, this.inputs.mode);
    this.recorder = recorder;
    return this.record;
  }

  finish() {
    if (this.state === 'done') return;
    const rec = this.finalizeRecord(), s = rec.summary;
    if (this.multi) { // 서버 결과
      const me = this.multi.me;
      this.place = me?.rank ?? 0; this.score = 0;
      this.meta = { ...this.meta, resultTitle: me?.finished ? `${me.rank}등! ${me.finishTime.toFixed(2)}초` : me?.spectator ? '관전 끝' : '미완주' };
      super.finish();
      return;
    }
    this.place = s.dnf ? s.place : s.finishRank;
    this.score = modeReward(rec.body.mode, rec.body);
    const mode = this.setup.mode;
    const title = s.dnf ? '시간 초과!' : mode.kartCount === 1 ? `${mode.label} 완주! ${s.finishTime.toFixed(2)}초` : this.place === 1 ? '1등! 합격입니다!' : `${this.place}등으로 골인!`;
    this.meta = { ...this.meta, resultTitle: title };
    super.finish();
  }
  coins() { return this.score; }
  resultRows() {
    if (this.multi) return [['방', this.multi.room?.name ?? '-'], ...this.multi.results()];
    const s = this.record.summary, mode = this.setup.mode, rows = [['트랙 · 모드', `${this.setup.def.name} · ${mode.label}`]];
    if (mode.kartCount > 1) rows.push(['순위', `${this.place}위 / ${mode.kartCount}대${s.dnf ? ' (미완주)' : ''}`]);
    else if (s.dnf) rows.push(['결과', '미완주']);
    if (!s.dnf) rows.push(['기록', `${s.finishTime.toFixed(2)}초${s.penalty ? ` (벌점 +${s.penalty}초 포함)` : ''}`]);
    rows.push(['완주 바퀴', `${s.completedLaps}/${this.race.laps}`]);
    if (s.bestLapTime != null) rows.push(['베스트 랩', `${s.bestLapTime.toFixed(2)}초`]);
    rows.push(['드리프트 · 부스터', `${s.driftCount}번 · ${s.boostCount}번`]);
    rows.push(['난이도 · 조작', `${DIFF_LABEL[this.record.difficulty]} · ${{ KEYBOARD: '키보드', HAND: '손', MIXED: '키보드+손' }[this.record.inputMode]}`]);
    return rows;
  }
  // onEnd 에 이번 경기 기록을 같이 넘김 (engine 이 일반 submit 대신 상세 저장 경로를 씀)
  get kartRecord() { return this.record; }

  // 도중에 나가기: 공통 동작(결과 화면 없음·보상 없음 안내)은 그대로, 카트는 DNF 기록만 남김
  quit() {
    if (this.state === 'play' && this.race?.activeTicks > 0 && !this.record?.finalized) {
      const rec = this.finalizeRecord();
      this.ctx?.kart?.onQuit?.(rec, this.recorder);
    }
    super.quit();
  }
  leave() {
    super.leave();
    this.editor?.dispose(); this.editor = null;
    if (this.multi) { this.multi.leave(); this.multi.dispose(); this.multi = null; } // 카트를 나가면 방에서도 나감
    disposeRaceBody(this.bodyResult);
    this.bodyResult = { body: makeKart(KARTS[0].body), source: 'fallback', reason: 'left', snapshot: null, applied: [] };
    this.groups[0].add(this.bodyResult.body);
    this.bodyPrep = null; // 다음에 들어오면 그때 장착한 차로 다시 준비
    this.effects.reset();
    this.hud?.dispose(); this.hud = null;
  }
}

