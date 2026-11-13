// ============================================================
//  운전면허 장내기능시험 화면 연결 (판정은 licenseTest.js · HUD 는 components/LicenseTestHud.jsx)
//  - 출발선 옆 "시험 접수" 안내판에서 E (또는 메인 스토리 [면허 시험]) → 서버가 판을 열고(attemptId) 출발선에 내 차를 세워 태움
//  - 매 프레임 판정 → 신호등 빨강/초록 · 지금 정지선 빨간 띠 · 지정 주차 칸 노란 ★ · HUD
//  - 합격하면 판 번호로 서버에 신고 → 면허 발급 (서버가 최소 시간 · 시험장 위치 · 운전 중인지 확인) · 불합격은 [다시 도전]
//  engine.js 는 이 모듈을 만들고 tick · 상호작용 · api 만 이어 줌
//  1102: 판마다 무작위 사건 (seed) — 횡단보도를 건너는 동물 · 돌발 정지로 길을 건너는 강아지/고양이/아기 오리 · 갈림길 방향 표지 (licenseCritters.js) · 결과 점수표
// ============================================================
import * as THREE from 'three';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { CROSS, ROAD_W, PARKING, LINES, YARD, CROSSWALKS, ISLAND } from './licenseYard.js';
import { buildCritter, animateCritter } from './licenseCritters.js';
import { storyApi } from '../api/storyApi.js';
import { createLicenseTest, stepLicenseTest, licenseTestHud, licenseScorecard, bayRect, coursePoint, STOP_LINES, START_POSE, RULES } from './licenseTest.js';

// 출발선 옆 접수 안내판 (출발 깃발 동쪽 잔디)
export const LICENSE_KIOSK = Object.freeze({ x: LINES.start.x + ROAD_W / 2 + 1.5, z: LINES.start.z - 0.4 });
export const inLicenseYard = (x, z) => x >= YARD.x0 - 1 && x <= CROSS.entryX + 1 && z >= YARD.z0 - 1 && z <= YARD.z1 + 1;

// 서버가 지금 위치를 모른다고 답함 (배포 전환 직후 섬 소켓이 옛 서버 · 다시 붙는 중): 섬에 다시 붙고 같은 판으로 다시 신고
export const POSITION_RETRY = 'island_position';
export const SUBMIT_RETRIES = 8, SUBMIT_RETRY_MS = 2000;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
/**
 * 합격 신고 (send) · 서버가 위치를 모른다(details.retry=island_position)고 하면 섬에 다시 붙고(rejoin) 같은 판으로 다시.
 * 다른 오류 · 횟수를 넘김 · stale()(그 사이 판을 그만둠) 이면 그 오류를 그대로 던진다. stale 이면 false.
 */
export async function submitLicensePass(send, { rejoin = () => {}, retries = SUBMIT_RETRIES, delay = SUBMIT_RETRY_MS, sleep = wait, stale = () => false } = {}) {
  for (let tries = 0; ; tries++) {
    try { await send(); return true; }
    catch (e) {
      if (e?.details?.retry !== POSITION_RETRY || tries >= retries || stale()) throw e;
      if (tries % 3 === 0) rejoin(); // 새 서버에 다시 붙어 지금 위치를 알림 → 같은 판으로 다시 채점
      await sleep(delay);
      if (stale()) return false;
    }
  }
}

export function createLicenseTestRun({ world, car, mainStory, ui, toast, sfx, placeCar, returnCar = () => {}, navigateTo, playerPos, member, rejoinIsland = () => {} }) {
  const scene = world.scene;
  const kiosk = { kind: 'licenseTest', x: LICENSE_KIOSK.x, z: LICENSE_KIOSK.z, r: 1.4, label: '🚦 운전면허 시험 보기' };
  world.interactables.push(kiosk);
  // 지도 · 검색 핀: 시험을 보는 출발선 접수 안내판 (시험장 핀 '도봉운전면허시험장'은 북쪽 레이싱 센터 오두막 앞이라 따로)
  world.landmarkPins?.push({ id: 'license-test', name: '운전면허 시험 접수', mapLabel: '면허 시험 접수', x: LICENSE_KIOSK.x, z: LICENSE_KIOSK.z });
  // 시험관 박문기 "시험 볼래요?" [예] → 안내판과 같은 시작 (licenseExaminer.js)
  const examiner = world.interactables.find((it) => it.examiner);
  if (examiner) examiner.onChoose = (c) => { if (c === 'yes') void begin(); else toast('준비되면 언제든 다시 와요!'); };
  const fx = buildEffects(scene);
  buildKiosk(scene);
  let run = null, busy = false, hudKey = '';

  function show(hud) {
    const key = hud ? JSON.stringify(hud) : '';
    if (key === hudKey) return;
    hudKey = key; ui.set({ licenseTest: hud });
  }
  function clear() { run = null; fx.set(null); show(null); returnCar(); } // 빌린 노란 연습차 반납

  // 시험 보기: 시험장 밖이면 출발선까지 길 안내, 안이면 서버 판을 열고 출발선에 차를 세움
  async function begin() {
    if (busy) return;
    if (!member()) { sfx.miss(); toast('운전면허 시험은 로그인한 주민만 볼 수 있어요'); return; }
    const p = playerPos();
    if (!inLicenseYard(p.x, p.z)) {
      if (navigateTo({ x: LICENSE_KIOSK.x, z: LICENSE_KIOSK.z, name: '운전면허시험장 출발선' })) toast('운전면허시험장 출발선까지 안내할게요. 도착하면 🚦 안내판에서 E');
      return;
    }
    busy = true;
    try {
      const attempt = await storyApi.licenseTest();
      if (!placeCar(START_POSE.x, START_POSE.z, START_POSE.heading)) { sfx.miss(); toast('출발선에 차를 세울 수 없어요. 출발선 근처를 비워 주세요'); return; }
      run = { attemptId: attempt.attemptId, state: createLicenseTest({ bay: Math.floor(Math.random() * PARKING.zs.length), seed: Math.floor(Math.random() * 2 ** 31) }), result: null };
      sfx.go?.(); toast('장내기능시험 시작! 화면 위 안내를 따라 달려요');
      tick(0);
    } catch (e) {
      sfx.miss(); toast(e?.message || '시험을 시작하지 못했어요. 잠시 뒤 다시 해 주세요');
    } finally { busy = false; }
  }

  async function submit() {
    run.result = { status: 'checking', title: '채점 중…', message: '감독관이 결과를 확인하고 있어요' };
    const id = run.attemptId, mine = run;
    try {
      const done = await submitLicensePass(() => mainStory.license(id), { rejoin: rejoinIsland, stale: () => run !== mine });
      if (!done || run !== mine) return;
      sfx.gold();
      const stars = run.state.stars || 1;
      run.result = { status: 'passed', title: '합격! 🎉', message: '운전면허를 발급받았어요. 연습차는 반납했어요. 이제 차고에서 정면·측면으로 첫 자동차를 만들어 봐요!',
        stars, scorecard: licenseScorecard(run.state), card: { kind: '서울섬 1종 보통', issued: new Date().toLocaleDateString('ko-KR'), time: Math.round(run.state.t), retries: run.state.retries } };
    } catch (e) {
      if (run !== mine) return;
      sfx.miss();
      const lost = e?.details?.retry === POSITION_RETRY; // 끝까지 섬 위치를 못 받음 (코스 밖이라서가 아님)
      run.result = { status: 'failed', title: '불합격', message: lost ? '섬 연결을 확인하지 못했어요. 인터넷 연결을 확인하고 다시 도전해 주세요' : e?.message || '결과를 확인하지 못했어요. 다시 도전해 주세요', scorecard: licenseScorecard(run.state, { failed: true }) };
    }
    render();
  }

  function render() {
    if (!run) return;
    const s = run.state, c = { x: car.pos.x, z: car.pos.z, heading: car.heading, speed: car.v };
    const hud = licenseTestHud(s, c);
    if (run.result) { hud.result = run.result; hud.big = null; hud.prompt = ''; }
    else if (s.status === 'failed') hud.result = { status: 'failed', title: '불합격', message: s.reason, scorecard: hud.scorecard };
    fx.set(s.status === 'running' ? s : null);
    show(hud);
  }

  function tick(dt) {
    if (!run) return;
    const s = run.state;
    if (s.status === 'running') {
      const before = s.mission;
      stepLicenseTest(s, { x: car.pos.x, z: car.pos.z, heading: car.heading, speed: car.v, driving: car.driving }, Math.min(dt, 0.1));
      // 구간 다시 하기: 차를 그 구간 처음으로 옮긴다
      if (s.retry) {
        const pose = s.retry.pose;
        sfx.miss();
        if (!placeCar(pose.x, pose.z, pose.heading)) toast('차를 옮기지 못했어요. 직접 그 구간 처음으로 돌아가 주세요');
        else toast(`${s.retry.reason} 그 구간부터 다시 해요 (남은 기회 ${RULES.maxRetries - s.retries}번)`);
        s.retry = null;
      }
      if (s.status === 'failed') sfx.miss();
      else if (s.mission !== before && s.status === 'running') sfx.coin?.();
      if (s.status === 'passed') void submit();
    }
    fx.update(dt);
    render();
  }

  return {
    kiosk,
    begin,
    tick,
    active: () => !!run && run.state.status === 'running',
    retry: () => { clear(); return begin(); },
    quit: () => clear(),
  };
}

// 접수 안내판: 기둥 + "🚦 면허 시험" 판 (양면)
function buildKiosk(scene) {
  if (typeof document === 'undefined') return;
  const { x, z } = LICENSE_KIOSK, g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.3, 8), toonMat('#6b7178')); post.position.y = 0.65; g.add(post);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 0.06), toonMat({ map: signTexture('🚦 면허 시험 접수', { w: 115, h: 50, size: 17, bg: '#2f7fd8', fg: '#ffffff' }) }));
  board.position.y = 1.45; g.add(board);
  g.position.set(x, 0, z); g.rotation.y = -Math.PI / 2 + 0.5; // 코스(서쪽)와 남쪽에서 다가오는 사람을 봄
  scene.add(g);
}

// 돌발 정지 동물: 길가 → 도로 가운데 (초) · 멈춘 뒤 반대쪽 길가까지 (초). 판정 시간(RULES.hazardAhead · hazardSecs)보다 짧게
const HAZARD_WALK_IN = 0.6, HAZARD_WALK_OUT = 1.6;

// ---------- 시험 중에만 보이는 표시: 신호등 불 · 정지선 빨간 띠 · 주차 칸 ★ ----------
export function buildEffects(scene) {
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  // 신호등 (licenseYardScene.js 5) 머리 앞: 빨강 · 노랑 · 초록 (켠 불만 밝게)
  const lx = CROSS.x + ROAD_W / 2 + 0.45 - 0.75, lz = CROSS.z + ROAD_W / 2 + 1.35 + 0.15;
  const lamp = (k, color) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8), new THREE.MeshBasicMaterial({ color }));
    m.position.set(lx + k * 0.18, 1.85, lz); group.add(m); return m;
  };
  const lamps = { red: lamp(-1.5, '#ff3b30'), yellow: lamp(-0.5, '#ffd23f'), green: lamp(0.5, '#4cd964') };
  const dark = new THREE.Color('#2a2d33');
  const colors = { red: new THREE.Color('#ff3b30'), yellow: new THREE.Color('#ffd23f'), green: new THREE.Color('#4cd964') };
  // 정지선 강조 띠
  const line = new THREE.Mesh(new THREE.BoxGeometry(ROAD_W - 0.2, 0.03, 0.22), new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.85 }));
  group.add(line);
  // 지정 주차 칸: 노란 바닥 + 떠 있는 ★ 표지
  const r0 = bayRect(0);
  const bayFloor = new THREE.Mesh(new THREE.BoxGeometry(r0.x1 - r0.x0 - 0.1, 0.02, PARKING.w - 0.16), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.45 }));
  const star = typeof document !== 'undefined'
    ? new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.42), toonMat({ map: signTexture('★ 여기 주차', { w: 90, h: 42, size: 20, bg: '#ffd23f', fg: '#1f2226' }), transparent: true, side: THREE.DoubleSide }))
    : new THREE.Object3D();
  group.add(bayFloor, star);
  // 무작위 사건 소품 (판의 사건 객체마다 하나 · 판이 바뀌면 새로)
  const props = new Map();
  const eventKey = (e) => `${e.id}:${e.spot ?? ''}:${e.who ?? e.thing ?? e.dir ?? ''}:${e.p}`;
  const disposeOwned = (root) => {
    const geometries = new Set(), materials = new Set();
    root.traverse((obj) => { if (obj.geometry) geometries.add(obj.geometry); if (obj.material) for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) materials.add(mat); });
    for (const geo of geometries) geo.dispose();
    // Colour-only toon materials belong to the shared cache. Sign textures/basic materials are ours.
    for (const mat of materials) if (mat.map || mat.isMeshBasicMaterial) { mat.map?.dispose(); mat.dispose(); }
  };
  const turnSign = (dir) => {
    if (typeof document === 'undefined') return new THREE.Object3D();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.46), toonMat({ map: signTexture(dir === 'left' ? '← 왼쪽 길' : '오른쪽 길 →', { w: 110, h: 46, size: 20, bg: '#ffd23f', fg: '#1f2226' }), transparent: true, side: THREE.DoubleSide }));
    m.rotation.y = Math.PI; // 북쪽에서 내려오는 차가 읽음
    return m;
  };
  const propFor = (e) => {
    const key = eventKey(e);
    if (props.has(key)) return props.get(key);
    const kind = e.id === 'crosswalk' ? e.who : e.id === 'hazard' ? e.thing : null;
    const obj = kind ? buildCritter(kind) : turnSign(e.dir);
    if (kind) obj.scale.setScalar(1.5);
    group.add(obj); props.set(key, obj);
    return obj;
  };
  function placeEvents(s) {
    const live = new Set(s.events.map(eventKey));
    for (const [key, obj] of props) if (!live.has(key)) { group.remove(obj); disposeOwned(obj); props.delete(key); }
    for (const e of s.events) {
      const obj = propFor(e);
      if (e.id === 'crosswalk') {
        const c = CROSSWALKS[e.spot], k = e.state === 'todo' ? 0 : e.ped, half = ROAD_W / 2 + 0.6;
        obj.visible = e.state === 'todo' || e.state === 'now';
        obj.position.set(c.x + 0.15 * c.dir, 0.04, c.z + e.side * (-half + 2 * half * k));
        obj.rotation.y = e.side > 0 ? 0 : Math.PI;
        obj.userData.moving = e.state === 'now' && e.ped < 1;
      } else if (e.id === 'hazard') {
        // 1103: 동물이 운전자 왼쪽 길가에서 차 앞 도로로 걸어 들어와 가운데에서 차를 보고 기다림 → 차가 멈추면 오른쪽 길가로 마저 건너감
        const c = coursePoint(e.p), lx = c.dz, lz = -c.dx, edge = ROAD_W / 2 + 0.5;
        const since = e.state === 'now' ? s.t - e.at : e.end ? s.t - e.end : 0;
        let off = null;
        if (e.state === 'now') off = edge * (1 - Math.min(1, since / HAZARD_WALK_IN));
        else if ((e.state === 'done' || e.state === 'miss') && since < HAZARD_WALK_OUT) off = -edge * (since / HAZARD_WALK_OUT);
        obj.visible = off !== null;
        const walking = off !== null && (e.state !== 'now' || since < HAZARD_WALK_IN);
        if (off !== null) {
          obj.position.set(c.x + lx * off, 0.04, c.z + lz * off);
          obj.rotation.y = walking ? Math.atan2(-lx, -lz) : Math.atan2(-c.dx, -c.dz); // 걸을 땐 건너는 쪽 · 서 있을 땐 다가오는 차 쪽
        }
        obj.userData.moving = walking;
      } else if (e.id === 'turn') {
        obj.visible = e.state === 'now';
        obj.position.set(ISLAND.x, 1.25 + Math.sin(t * 3) * 0.06, ISLAND.z0 - 0.2);
      }
    }
  }
  let t = 0;
  return {
    set(s) {
      group.visible = !!s;
      if (!s) return;
      const on = s.mission === 1 && s.light === 'green' ? 'green' : 'red';
      for (const [k, m] of Object.entries(lamps)) m.material.color.copy(k === on ? colors[k] : dark);
      const stop = s.mission === 0 ? STOP_LINES.stop : s.mission === 1 && s.light === 'red' ? STOP_LINES.light : null;
      line.visible = !!stop;
      if (stop) line.position.set(stop.x, 0.06, stop.z);
      const r = bayRect(s.bay), parking = s.mission === 2;
      bayFloor.visible = star.visible = parking;
      placeEvents(s);
      bayFloor.position.set((r.x0 + r.x1) / 2, 0.06, (r.z0 + r.z1) / 2);
      star.position.set((r.x0 + r.x1) / 2, 1.3 + Math.sin(t * 3) * 0.08, (r.z0 + r.z1) / 2);
    },
    update(dt) {
      t += dt;
      line.material.opacity = 0.55 + 0.4 * Math.abs(Math.sin(t * 4));
      star.rotation.y = Math.PI / 2 + Math.sin(t) * 0.3; // 동쪽(길)에서 읽힘
      for (const obj of props.values()) if (obj.visible) animateCritter(obj, t, obj.userData.moving);
    },
    dispose() {
      group.removeFromParent();
      disposeOwned(group); props.clear();
    },
  };
}
