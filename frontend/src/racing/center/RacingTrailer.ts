import * as THREE from 'three';
import { customCar, findCar } from '../vehicle/cars';
import { loadF1Model } from '../vehicle/cars/GltfF1Visual';
import type { VehicleVisual } from '../vehicle/VehicleVisual';
import { seatDriver, seatedAvatar } from '../core/RacingSession';
import { CLASS_PALETTES, pickNpcs, racingLook, racingNpcRoster } from './islandNpcs';
import { titleOpacity, trailerCamera, trailerEnabled, trailerGrid, TRAILER_SECONDS, TRAILER_SPEED } from './trailerPlan';

/**
 * 레이싱 입장 트레일러 (docs/1101todo리스트.md #13): 우리 섬 주민 F1 레이서들이 해 질 녘 직선을 달리는 약 3초 장면.
 * - 들어갈 때마다 (레이스 설정 '입장 영상' 으로 끔 · trailerPlan), 건너뛰기 버튼 · 아무 키 · 화면 누르기로 바로 끝.
 * - 화면 누르기는 click 에서 끝낸다: pointerdown 에서 끝내면 같은 손가락의 click 이 막 뜬 레이싱 센터
 *   '← 섬으로' 버튼에 떨어져 섬으로 튕겨 나갔다 (터치에서 첫 입장마다).
 * - 차 모델을 늦게 · 못 불러오면 차 없이 길 · 제목만으로, WebGL 이 없으면 제목 화면만으로 같은 길이를 튼다 (무조건 나옴).
 * - 레이싱 센터와 따로 렌더러를 잠깐 만들고 끝나면 WebGL 컨텍스트까지 전부 놓는다 (매번 틀어도 쌓이지 않게).
 */
export interface RacingTrailer {
  /** 끝나거나 건너뛰거나 close() 되면 풀림. */
  readonly done: Promise<void>;
  close(): void;
}

const CAR_IDS = ['f1-ferrari', 'f1-mercedes', 'f1-redbull'];
const CAR_COLORS: [number, number][] = [[0xe5322d, 0xf2f2f2], [0x2766d6, 0xffd166], [0x1f9d55, 0xf2f2f2], [0xf2c014, 0x1c1c1c]];
const LOAD_LIMIT_MS = 4000;

/**
 * 입장 영상: 무조건 띄운다. 끄는 길은 레이싱 센터 안 레이스 설정 '입장 영상 · 끔' 하나뿐 (null).
 * 브라우저 '움직임 줄이기' 설정으로도 건너뛰지 않는다.
 */
export function racingTrailer(container: HTMLElement, opts: { look?: () => unknown }): RacingTrailer | null {
  if (!trailerEnabled()) return null;
  return playRacingTrailer(container, opts);
}

export function playRacingTrailer(container: HTMLElement, opts: { look?: () => unknown }): RacingTrailer {
  let finish!: () => void;
  const done = new Promise<void>((r) => { finish = r; });
  let closed = false, raf = 0, renderer: THREE.WebGLRenderer | null = null;
  const scene = new THREE.Scene();
  const cars: VehicleVisual[] = [];

  const root = document.createElement('div');
  root.className = 'rc-trailer';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', '레이싱 트레일러');
  root.style.cssText = 'position:fixed;inset:0;z-index:9000;background:#0b0d12;overflow:hidden;cursor:pointer;';
  const title = document.createElement('div');
  title.style.cssText = 'position:absolute;left:0;right:0;bottom:16%;text-align:center;color:#fff;pointer-events:none;opacity:0;'
    + 'font-weight:900;letter-spacing:.06em;text-shadow:0 4px 18px rgba(0,0,0,.55);transform:skewX(-8deg);';
  title.innerHTML = '<div style="font-size:clamp(30px,7vw,72px);line-height:1">서울섬 그랑프리</div>'
    + '<div style="font-size:clamp(14px,2.6vw,22px);margin-top:8px;font-weight:700;color:#ffd166">우리 섬 레이서들, 출발!</div>';
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.textContent = '건너뛰기 ▶';
  skip.style.cssText = 'position:absolute;right:16px;top:16px;padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,.6);'
    + 'background:rgba(0,0,0,.45);color:#fff;font-weight:700;font-size:14px;cursor:pointer;';
  const loading = document.createElement('div');
  loading.textContent = '출발 준비 중…';
  loading.style.cssText = 'position:absolute;left:0;right:0;top:50%;text-align:center;color:rgba(255,255,255,.75);font-weight:700;font-size:16px;pointer-events:none;';
  root.append(title, loading, skip);
  container.appendChild(root);

  const end = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey, true);
    removeEventListener('resize', onResize);
    for (const c of cars) (c as { dispose?: () => void }).dispose?.();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.trailerOwned) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    });
    renderer?.dispose();
    renderer?.forceContextLoss(); // GC 를 기다리지 않고 GPU 메모리 · 컨텍스트를 바로 놓음
    renderer = null;
    root.remove();
    finish();
  };
  const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); end(); };
  addEventListener('keydown', onKey, true);
  // click (누르고 뗀 뒤) 에서 끝낸다 — 위 설명 · tests/racingTrailer.test.js
  root.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); end(); });

  const camera = new THREE.PerspectiveCamera(48, innerWidth / Math.max(1, innerHeight), 0.1, 600);
  const onResize = () => {
    camera.aspect = innerWidth / Math.max(1, innerHeight);
    camera.updateProjectionMatrix();
    renderer?.setSize(innerWidth, innerHeight);
  };
  addEventListener('resize', onResize);

  void (async () => {
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.setSize(innerWidth, innerHeight);
      renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
      root.prepend(renderer.domElement);
      buildTrack(scene);
      const load = (async () => {
        await loadF1Model(`${import.meta.env.BASE_URL}racing/`);
        const npcs = pickNpcs(await racingNpcRoster().catch(() => []), 3, Date.now() % 997);
        const looks: unknown[] = [opts.look?.() ?? null, ...npcs.map((n) => n.look)];
        return Promise.all(looks.map(async (look, i) => {
          const [color, accent] = CAR_COLORS[i % CAR_COLORS.length];
          const v = customCar(findCar(CAR_IDS[i % CAR_IDS.length]), null, { color, accent }).createVisual(undefined, 0, true);
          if (look) {
            const seat = await seatedAvatar(racingLook(look as Record<string, unknown>, i * 11 + 3, { palette: CLASS_PALETTES.f1 }), 0.95);
            if (seat) seatDriver(v as { root: THREE.Object3D; seatPoint?: THREE.Vector3 }, seat);
          }
          return v;
        }));
      })();
      const built = await Promise.race([load, new Promise<null>((r) => setTimeout(() => r(null), LOAD_LIMIT_MS))]);
      if (closed) { void load.then((vs) => vs.forEach((v) => (v as { dispose?: () => void }).dispose?.())).catch(() => {}); return; }
      const shown = built ?? []; // 차를 늦게 · 못 불러와도 길 · 제목은 튼다
      if (!built) void load.then((vs) => vs.forEach((v) => (v as { dispose?: () => void }).dispose?.())).catch(() => {});
      // 바퀴 밑을 길(y=0)에 맞춤: 차 원점은 차체 가운데라 그대로 두면 바퀴 아래쪽이 길에 묻혀 차체만 떠 보였다
      const lifts = shown.map((v) => groundLift(v.root));
      for (const v of shown) { cars.push(v); scene.add(v.root); }
      loading.remove();
      const start = performance.now();
      const tick = () => {
        if (closed) return;
        const t = (performance.now() - start) / 1000;
        if (t >= TRAILER_SECONDS) { end(); return; }
        const lead = -TRAILER_SPEED * t;
        const grid = trailerGrid(cars.length, t);
        cars.forEach((c, i) => c.root.position.set(grid[i].x, lifts[i], lead + grid[i].z));
        const cam = trailerCamera(t);
        camera.position.set(cam.pos.x, cam.pos.y, lead + cam.pos.z);
        camera.lookAt(cam.look.x, cam.look.y, lead + cam.look.z);
        title.style.opacity = String(titleOpacity(t));
        renderer!.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch (e) {
      // WebGL 이 없거나 장면을 못 만들면 제목 화면만 같은 길이로 (그래도 영상 자리는 나온다)
      console.warn('racing trailer 3D failed, title only', e);
      if (closed) return;
      loading.remove();
      title.style.opacity = '1';
      setTimeout(end, TRAILER_SECONDS * 1000);
    }
  })();

  return { done, close: end };
}

/** 차를 땅에 세울 높이: 원점에 둔 차(바퀴 포함)의 맨 아래가 y=0 에 닿게 (PaddockScene.place 와 같은 방법). */
export function groundLift(root: THREE.Object3D): number {
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  return Number.isFinite(box.min.y) ? -box.min.y : 0;
}

/** 해 질 녘 직선: 아스팔트 · 연석(빨강/하양) · 잔디 · 양쪽 방호벽 · 가로 조명. 차가 -Z 로 약 200 m 달린다. */
function buildTrack(scene: THREE.Scene): void {
  scene.background = new THREE.Color(0xf4a261);
  scene.fog = new THREE.Fog(0xf4a261, 60, 260);
  scene.add(new THREE.HemisphereLight(0xffe2c0, 0x4a3b2a, 1.7));
  const sun = new THREE.DirectionalLight(0xffd2a0, 2.4);
  sun.position.set(-30, 25, -60);
  scene.add(sun);
  const own = <T extends THREE.Object3D>(o: T) => { o.userData.trailerOwned = true; scene.add(o); return o; };
  const plane = (w: number, l: number, color: number, x: number, y: number) => {
    const m = own(new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshLambertMaterial({ color })));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, -110);
    return m;
  };
  plane(240, 320, 0x4f8a3a, 0, -0.02);
  plane(12, 320, 0x3a3d42, 0, 0);
  // 가운데 점선 · 연석
  const dash = new THREE.MeshBasicMaterial({ color: 0xf2f2f2 });
  const red = new THREE.MeshBasicMaterial({ color: 0xd8312b });
  const dashGeo = new THREE.PlaneGeometry(0.25, 3);
  const kerbGeo = new THREE.PlaneGeometry(0.9, 2);
  for (let z = 40; z > -270; z -= 4) {
    const d = new THREE.Mesh(dashGeo, dash);
    d.rotation.x = -Math.PI / 2; d.position.set(0, 0.01, z); scene.add(d);
    for (const side of [-6.3, 6.3]) {
      const k = new THREE.Mesh(kerbGeo, (z / 4) % 2 === 0 ? red : dash);
      k.rotation.x = -Math.PI / 2; k.position.set(side, 0.012, z); scene.add(k);
    }
  }
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xe8e4dc });
  const wallGeo = new THREE.BoxGeometry(0.4, 1, 320);
  for (const side of [-9, 9]) { const w = new THREE.Mesh(wallGeo, wallMat); w.position.set(side, 0.5, -110); scene.add(w); }
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x2b2f36 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });
  const poleGeo = new THREE.CylinderGeometry(0.1, 0.12, 7, 6);
  const lampGeo = new THREE.BoxGeometry(1.2, 0.25, 0.5);
  for (let z = 30; z > -270; z -= 24) {
    for (const side of [-10, 10]) {
      const p = new THREE.Mesh(poleGeo, poleMat); p.position.set(side, 3.5, z); scene.add(p);
      const l = new THREE.Mesh(lampGeo, lampMat); l.position.set(side * 0.93, 7, z); scene.add(l);
    }
  }
  // 공유 지오메트리 · 재질 정리 표시 (한 번씩만 dispose)
  for (const g of [dashGeo, kerbGeo, wallGeo, poleGeo, lampGeo]) own(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ visible: false })));
  void [dash, red, wallMat, poleMat, lampMat].forEach((m) => { const holder = own(new THREE.Mesh(new THREE.BufferGeometry(), m)); holder.visible = false; });
}
