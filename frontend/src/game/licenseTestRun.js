// ============================================================
//  운전면허 장내기능시험 화면 연결 (판정은 licenseTest.js · HUD 는 components/LicenseTestHud.jsx)
//  - 출발선 옆 "시험 접수" 안내판에서 E (또는 메인 스토리 [면허 시험]) → 서버가 판을 열고(attemptId) 출발선에 내 차를 세워 태움
//  - 매 프레임 판정 → 신호등 빨강/초록 · 지금 정지선 빨간 띠 · 지정 주차 칸 노란 ★ · HUD
//  - 합격하면 판 번호로 서버에 신고 → 면허 발급 (서버가 최소 시간 · 시험장 위치 · 운전 중인지 확인) · 불합격은 [다시 도전]
//  engine.js 는 이 모듈을 만들고 tick · 상호작용 · api 만 이어 줌
// ============================================================
import * as THREE from 'three';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { CROSS, ROAD_W, PARKING, LINES, YARD, slopeHeight } from './licenseYard.js';
import { storyApi } from '../api/storyApi.js';
import { createLicenseTest, stepLicenseTest, licenseTestHud, bayRect, STOP_LINES, START_POSE, RULES } from './licenseTest.js';

// 출발선 옆 접수 안내판 (출발 깃발 동쪽 잔디)
export const LICENSE_KIOSK = Object.freeze({ x: LINES.start.x + ROAD_W / 2 + 1.5, z: LINES.start.z - 0.4 });
export const inLicenseYard = (x, z) => x >= YARD.x0 - 1 && x <= CROSS.entryX + 1 && z >= YARD.z0 - 1 && z <= YARD.z1 + 1;

export function createLicenseTestRun({ world, car, mainStory, ui, toast, sfx, placeCar, returnCar = () => {}, navigateTo, playerPos, member }) {
  const scene = world.scene;
  const kiosk = { kind: 'licenseTest', x: LICENSE_KIOSK.x, z: LICENSE_KIOSK.z, r: 1.4, label: '🚦 운전면허 시험 보기' };
  world.interactables.push(kiosk);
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
  function clear() { run = null; car.hillAssist = false; fx.set(null); show(null); returnCar(); } // 빌린 노란 연습차 반납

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
      run = { attemptId: attempt.attemptId, state: createLicenseTest({ bay: Math.floor(Math.random() * PARKING.zs.length) }), result: null };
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
      await mainStory.license(id);
      if (run !== mine) return;
      sfx.gold();
      const stars = run.state.stars || 1;
      run.result = { status: 'passed', title: '합격! 🎉', message: '운전면허를 발급받았어요. 연습차는 반납했어요. 이제 냥을 내고 첫 차를 사 봐요!',
        stars, card: { kind: '서울섬 1종 보통', issued: new Date().toLocaleDateString('ko-KR'), time: Math.round(run.state.t), retries: run.state.retries } };
    } catch (e) {
      if (run !== mine) return;
      sfx.miss();
      run.result = { status: 'failed', title: '불합격', message: e?.message || '결과를 확인하지 못했어요. 다시 도전해 주세요' };
    }
    render();
  }

  function render() {
    if (!run) return;
    const s = run.state, c = { x: car.pos.x, z: car.pos.z, heading: car.heading, speed: car.v };
    const hud = licenseTestHud(s, c);
    if (run.result) { hud.result = run.result; hud.big = null; hud.prompt = ''; }
    else if (s.status === 'failed') hud.result = { status: 'failed', title: '불합격', message: s.reason };
    fx.set(s.status === 'running' ? s : null);
    show(hud);
  }

  function tick(dt) {
    if (!run) return;
    const s = run.state;
    if (s.status === 'running') {
      const before = s.mission;
      // 언덕 출발 보조 (1101 #12): 경사로 · 신호 구간에서는 오르막에서도 속도가 덜 줄어 밀리는 느낌 없이 출발
      car.hillAssist = s.mission <= 1;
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

// ---------- 시험 중에만 보이는 표시: 신호등 불 · 정지선 빨간 띠 · 주차 칸 ★ ----------
function buildEffects(scene) {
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
  let t = 0;
  return {
    set(s) {
      group.visible = !!s;
      if (!s) return;
      const on = s.mission === 1 && s.light === 'green' ? 'green' : 'red';
      for (const [k, m] of Object.entries(lamps)) m.material.color.copy(k === on ? colors[k] : dark);
      const stop = s.mission === 0 ? STOP_LINES.slope : s.mission === 1 && s.light === 'red' ? STOP_LINES.light : null;
      line.visible = !!stop;
      if (stop) line.position.set(stop.x, (slopeHeight(stop.x, stop.z) ?? 0) + 0.06, stop.z);
      const r = bayRect(s.bay), parking = s.mission === 2;
      bayFloor.visible = star.visible = parking;
      bayFloor.position.set((r.x0 + r.x1) / 2, 0.06, (r.z0 + r.z1) / 2);
      star.position.set((r.x0 + r.x1) / 2, 1.3 + Math.sin(t * 3) * 0.08, (r.z0 + r.z1) / 2);
    },
    update(dt) {
      t += dt;
      line.material.opacity = 0.55 + 0.4 * Math.abs(Math.sin(t * 4));
      star.rotation.y = Math.PI / 2 + Math.sin(t) * 0.3; // 동쪽(길)에서 읽힘
    },
  };
}
