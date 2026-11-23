import * as THREE from 'three';
import type { QualityTier } from '../performance/Quality';
import { findTier, type TierId } from '../tiers';
import { CAR_SPECS } from '../vehicle/catalog/specs';
import { customCar, findCar } from '../vehicle/cars';
import { loadF1Model } from '../vehicle/cars/GltfF1Visual';
import { loadGtModels } from '../vehicle/cars/GltfGtVisual';
import type { Livery } from '../vehicle/cars/Livery';
import type { VehicleVisual } from '../vehicle/VehicleVisual';
import { CLASS_PALETTES, crewLook, npcAvatar, pickNpcs, racingLook, racingNpcRoster } from './islandNpcs';
import { paddockLayout, type PaddockLayout } from './paddockLayout';
import { classOfTier, type VehicleClass } from './raceSetup';

/**
 * 레이싱 센터 준비 공간 (레이싱 경험 2단계): 달리는 트랙 대신 시작 그리드 · 피트 박스(차고) · 패독.
 * - 지금 클래스 차 3~6대(실제 게임 차 모델: 카트 KartVisual · GT4/GT3 GLB · F1 GLB)를 그리드 칸에 세우고, 고른 차를 가운데 앞에.
 * - 사람은 모두 동글서울 주민(islandNpcs): 차 옆 드라이버 = 레이싱 슈트 · 헬멧(바이저 올림, 눈이 보임), 차고 앞 정비사 = 슈트만.
 *   차 옆 · 차고 앞에만 선다 (paddockLayout: 피트 레인 · 차 몸통 · 카메라 시선 금지).
 * - 클래스마다 조명 · 배경: 카트 = 밝은 아케이드 패독, GT4 = 낮 아스팔트 패독 · 타이어 랙, GT3 = 어두운 프로 피트 차고 · 조명, F1 = 해 질 녘 그리드 · 출발 신호 갠트리.
 * - 메뉴 화면 배경일 뿐이라 레이스(RacingSession)가 시작하면 숨기고 그리지 않는다 → 사람이 레이스 길에 남지 않는다.
 * - 혼자 · 멀티 같은 장면 (playType 과 상관없음). 그래픽 '낮음' 이면 차 · 사람 수 · 그림자를 줄인다.
 * 실제 팀 · 스폰서 이름은 쓰지 않는다: 세워 둔 F1 은 자체 리버리(SEOUL), 현수막은 클래스 이름.
 */
export interface PaddockState {
  tier: TierId;
  carId: string;
  livery: Livery | null;
  quality: QualityTier;
  /** 선택한 그린 차의 실제 3D 모델. 있으면 영웅 차량 차체로 사용. */
  drawnModel?: unknown | null;
  bodyFactory?: (() => THREE.Object3D) | null;
  appearanceKey?: string;
}

interface Theme {
  sky: number; fog: number; ground: number; line: number; wall: number; wallMetal: number; strip: number;
  hemi: [number, number, number]; sun: [number, number]; banner: [string, string]; props: 'tents' | 'racks' | 'pro' | 'grid';
  /** 차고 칸막이 색 (칸마다 돌아가며, 팀 색 느낌 · 이름 없음). */
  bays: number[];
}
const THEMES: Record<VehicleClass, Theme> = {
  kart: { sky: 0xbfe6f7, fog: 0xdff1f8, ground: 0x8e959c, line: 0xffffff, wall: 0xf7f2e6, wallMetal: 0, strip: 0xfff3c4, hemi: [0xfff6e6, 0x8fbf7a, 1.9], sun: [0xffffff, 2.6], banner: ['Z KART PADDOCK', '#e8323c'], props: 'tents', bays: [0xff6b4a, 0x3fa7ff, 0xffc93c, 0x5ad17a, 0xb57dff] },
  gt4: { sky: 0xcdd8e3, fog: 0xd9e0e7, ground: 0x5b6168, line: 0xf2f2f2, wall: 0xd7dbe0, wallMetal: 0.2, strip: 0xf4f8ff, hemi: [0xf2f5ff, 0x5a5048, 1.5], sun: [0xfff4e0, 2.4], banner: ['TOURING CUP', '#2a6fd6'], props: 'racks', bays: [0x2a6fd6, 0xd7dbe0, 0xd13a33, 0xd7dbe0] },
  gt3: { sky: 0xc5dced, fog: 0xdce8ef, ground: 0x626c73, line: 0xffffff, wall: 0xd9dde1, wallMetal: 0.35, strip: 0xeaf2ff, hemi: [0xf3f8ff, 0x78806e, 1.65], sun: [0xfff6e8, 2.6], banner: ['GT3 PRO SERIES', '#f2c14e'], props: 'pro', bays: [0xd9dde1, 0xc89a36, 0xbfc7d1, 0x466c9c] },
  f1: { sky: 0xb9d9ec, fog: 0xd9e8ef, ground: 0x727b82, line: 0xffffff, wall: 0xe4e7e8, wallMetal: 0.22, strip: 0xfff0c7, hemi: [0xf7fbff, 0x7f8b72, 1.75], sun: [0xfff4dc, 2.7], banner: ['SEOUL GRAND PRIX', '#e10600'], props: 'grid', bays: [0xe4e7e8, 0xc9282d, 0xf4f4f1, 0x32669a] },
};

/** 세워 둘 다른 차 리버리 (자체 색 · 이름 없음). */
const PARK_COLORS: [number, number][] = [[0x2766d6, 0xf2f2f2], [0xf2c014, 0x1c1c1c], [0x1f9d55, 0xf2f2f2], [0xeeeeee, 0xd8312b], [0xf28c28, 0x1c1c1c], [0x7b4fd6, 0xf2f2f2]];

/** 차 보기 (setView). */
export type PaddockView = 'default' | 'auto' | 'front' | 'side' | 'rear';

export class PaddockScene {
  readonly el: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 400);
  /** 클래스가 바뀌면 통째로 버리는 것 (차고 · 소품 · 사람 · 차). */
  private set: THREE.Group | null = null;
  private readonly owned: { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; texs: THREE.Texture[] } = { geos: [], mats: [], texs: [] };
  /** 섬 주민 캐릭터 (Avatar: 섬과 같은 재질 캐시라 장면에서 빼기만). */
  private drivers: { av: { root: THREE.Object3D; animate(dt: number, t: number, st?: Record<string, unknown>): void; dispose(): void }; yaw: number; wave: boolean }[] = [];
  private lastT = 0;
  private cars: VehicleVisual[] = [];
  private hero: VehicleVisual | null = null;
  private layout: PaddockLayout | null = null;
  private setKey = '';
  private heroKey = '';
  private state: PaddockState | null = null;
  private token = 0;
  private raf = 0;
  private t0 = 0;
  private disposed = false;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  /** 화면에서 차가 보일 자리 (0..1, 패널이 왼쪽에 붙으면 오른쪽). */
  private frame = { x: 0.5, y: 0.5 };
  /** 테스트 · 스모크: 차가 다 섰는지 (차 모델을 받고 세운 뒤). */
  ready = false;
  /** 화면에서 차가 보일 자리를 알려 주는 쪽 (패널 배치는 RacingCenter · CSS 가 정함). */
  frameOf: () => { x: number; y: number } = () => this.frame;
  /**
   * 차 보기 (차 · 내 디자인 화면의 보기 버튼): default = 패독 전체 시점(천천히 흔들림), 그 밖은 고른 차 둘레를 도는 시점.
   * auto = 천천히 한 바퀴씩 · front · side · rear = 그 쪽에서 · zoom = 차까지 거리 배율 (작을수록 가까이).
   */
  private view: { mode: PaddockView; zoom: number } = { mode: 'default', zoom: 1 };
  private readonly camPos = new THREE.Vector3();
  private readonly camLook = new THREE.Vector3();
  private camReady = false;

  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'rc-bg rc-paddock';
    this.el.setAttribute('aria-hidden', 'true');
    this.canvas = document.createElement('canvas');
    this.el.append(this.canvas);
    this.el.hidden = true;
    this.scene.add(this.hemi, this.sun, this.sun.target);
  }

  /** 차 보기 바꾸기 (default 면 패독 시점으로 돌아가고 확대도 처음대로). */
  setView(mode: PaddockView): void {
    this.view = { mode, zoom: mode === 'default' ? 1 : this.view.zoom };
  }

  /** 확대 · 축소 (차 둘레 시점이 아니면 자동 회전으로 바꿔서). */
  zoomBy(f: number): void {
    if (this.view.mode === 'default') this.view.mode = 'auto';
    this.view.zoom = Math.min(1.8, Math.max(0.45, this.view.zoom * f));
  }

  viewState(): { mode: PaddockView; zoom: number } {
    return { ...this.view };
  }

  /** null = 숨김 (레이스 · 불러오기 · 결과). 같은 클래스면 고른 차만 바꾼다. */
  show(state: PaddockState | null, frame?: { x: number; y: number }): void {
    if (this.disposed) return;
    this.el.hidden = !state;
    this.state = state;
    if (frame) this.frame = frame;
    if (!state) { cancelAnimationFrame(this.raf); this.raf = 0; return; }
    this.ensureRenderer(state.quality);
    const setKey = `${classOfTier(state.tier)}|${state.quality === 'low' ? 'low' : 'full'}`;
    if (setKey !== this.setKey) { this.setKey = setKey; this.heroKey = ''; void this.build(state); }
    else void this.updateHero(state);
    if (!this.raf) { this.t0 = performance.now(); this.raf = requestAnimationFrame(this.tick); }
  }

  private ensureRenderer(q: QualityTier): void {
    if (this.renderer) return;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: q !== 'low', powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.5 : 1));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = q === 'high';
    r.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  /** 클래스 장면 만들기: 차고 · 소품 · 그리드 · 사람, 그 뒤 차 모델을 받아 세움. */
  private async build(state: PaddockState): Promise<void> {
    const token = ++this.token;
    this.ready = false;
    this.clearSet();
    const cls = classOfTier(state.tier);
    const theme = THEMES[cls];
    const low = state.quality === 'low';
    const high = state.quality === 'high';
    const base = findCar(state.carId);
    const dims = base.spec.dims;
    const layout = (this.layout = paddockLayout(dims, low ? 3 : high ? 6 : 5, low ? 1 : high ? 3 : 2));
    const set = (this.set = new THREE.Group());
    this.scene.add(set);
    // 하늘 · 안개 · 빛
    this.scene.background = new THREE.Color(theme.sky);
    this.scene.fog = new THREE.Fog(theme.fog, 26, 90);
    this.hemi.color.set(theme.hemi[0]); this.hemi.groundColor.set(theme.hemi[1]); this.hemi.intensity = theme.hemi[2];
    this.sun.color.set(theme.sun[0]); this.sun.intensity = theme.sun[1];
    this.sun.position.set(8, 14, 10);
    this.sun.castShadow = high;
    if (high) {
      this.sun.shadow.mapSize.set(1024, 1024);
      const c = this.sun.shadow.camera;
      c.left = -14; c.right = 14; c.top = 10; c.bottom = -10; c.near = 1; c.far = 40;
      c.updateProjectionMatrix();
    }
    this.buildStage(set, theme, layout, dims, cls, high, low);
    // 사람 = 헬멧 쓴 성인 비율 미캐닉. 차고 뒤쪽에 여러 명 배치.
    try {
      const npcs = pickNpcs(await racingNpcRoster(), layout.crew.length, cls.length * 17 + layout.cars.length);
      const palette = CLASS_PALETTES[cls];
      const avatars = await Promise.all(layout.crew.map((spot, i) => {
        const base = npcs[i].look;
        const look = crewLook(base, i + 3, palette);
        return npcAvatar(look, 1.82);
      }));
      if (token !== this.token || this.disposed) { avatars.forEach((a) => a.dispose()); return; }
      layout.crew.forEach((spot, i) => {
        const av = avatars[i];
        av.joints.head?.scale.multiplyScalar(0.82);
        av.root.position.set(spot.x, 0, spot.z);
        av.root.rotation.y = spot.rotY;
        av.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = high; });
        set.add(av.root);
        this.drivers.push({ av, yaw: spot.rotY, wave: spot.pose === 'talk' });
      });
    } catch (e) {
      console.warn('paddock residents failed', e); // 사람 없이 차 · 차고만
    }
    if (token !== this.token || this.disposed) return;
    // 차 모델 (모듈 캐시: 같은 GLB 는 한 번만 받음)
    try {
      const assets = `${import.meta.env.BASE_URL}racing/`;
      if (base.spec.body === 'f1') await loadF1Model(assets);
      const glbs = CAR_SPECS.filter((s) => s.body === base.spec.body && s.glb).map((s) => s.glb!);
      if (glbs.length) await loadGtModels(assets, glbs);
    } catch (e) {
      console.warn('paddock car models failed', e);
      return; // 실제 모델이 없으면 대충 만든 차를 세우지 않는다
    }
    if (token !== this.token || this.disposed) return;
    const classCars = CAR_SPECS.filter((s) => s.body === base.spec.body && s.cls === base.spec.cls).map((s) => s.id);
    layout.cars.forEach((slot, i) => {
      if (slot.hero) return;
      // 다른 모양 차 + 자체 색 (F1 은 팀 리버리 대신 이름 없는 자체 리버리)
      const id = classCars[(classCars.indexOf(state.carId) + i * 2 + 1) % classCars.length];
      const [color, accent] = PARK_COLORS[i % PARK_COLORS.length];
      const v = customCar(findCar(id), null, { color, accent }).createVisual(undefined, i % 2, true);
      this.place(v, slot.x, slot.z, slot.rotY, high);
      v.setDetail?.(false); // 세워 둔 차는 작은 부품 생략 (LOD)
      this.cars.push(v);
    });
    this.ready = true;
    void this.updateHero(this.state ?? state); // 받는 동안 고른 차가 바뀌었으면 그 차로
  }

  /** 고른 차 (차 · 외형이 바뀌면 다시). */
  private async updateHero(state: PaddockState): Promise<void> {
    if (!this.layout || !this.set) return;
    const key = `${state.carId}|${state.appearanceKey ?? (state.drawnModel ? 'drawn' : 'default')}|${state.livery ? JSON.stringify({ c: state.livery.color, a: state.livery.accent, p: state.livery.pattern?.kind }) : ''}`;
    if (key === this.heroKey) return;
    if (!this.ready) return; // 차 모델을 받는 중: build() 가 끝나면 다시 부름
    this.heroKey = key;
    if (this.hero) { this.set.remove(this.hero.root); this.hero.dispose(); }
    const slot = this.layout.cars.find((c) => c.hero)!;
    const body = state.bodyFactory ?? (state.drawnModel
      ? await import('../../vehicle/drawing3d/chassis.js').then((m) => () => m.mountBody(state.drawnModel as never) as THREE.Object3D).catch(() => null)
      : null);
    if (key !== this.heroKey || !this.set) return;
    const v = customCar(findCar(state.carId), null, state.livery, body).createVisual(undefined, 0, true);
    this.place(v, slot.x, slot.z, slot.rotY, state.quality === 'high');
    this.hero = v;
  }

  /** 차 바닥을 땅(y=0)에 맞춰 칸에 세움 (+ 바닥 그림자 원). */
  private place(v: VehicleVisual, x: number, z: number, rotY: number, shadows: boolean): void {
    const box = new THREE.Box3().setFromObject(v.root);
    v.root.position.set(x, -box.min.y, z);
    v.root.rotation.y = rotY + Math.PI; // 차 앞(-Z) 이 카메라(+Z) 쪽을 보게
    v.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = shadows; } });
    this.set!.add(v.root);
  }

  /** 땅 · 그리드 칸 · 피트 레인 · 차고 · 클래스 소품. */
  private buildStage(set: THREE.Group, th: Theme, L: PaddockLayout, dims: readonly number[], cls: VehicleClass, high: boolean, low: boolean): void {
    const own = this.owned;
    const geo = <T extends THREE.BufferGeometry>(g: T): T => { own.geos.push(g); return g; };
    const mat = <T extends THREE.Material>(m: T): T => { own.mats.push(m); return m; };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = set): THREE.Mesh => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.receiveShadow = high;
      parent.add(o);
      return o;
    };
    const [carL, carW] = dims;
    const halfSpan = L.pitch * 4;
    // 땅 (아스팔트) + 뒤 잔디 · 앞 피트 레인 선
    const ground = mesh(geo(new THREE.PlaneGeometry(halfSpan * 4, 120)), mat(new THREE.MeshStandardMaterial({ color: th.ground, roughness: 0.92 })), 0, 0, 10);
    ground.rotation.x = -Math.PI / 2;
    const paint = mat(new THREE.MeshStandardMaterial({ color: th.line, roughness: 0.6 }));
    const lineGeo = geo(new THREE.PlaneGeometry(1, 1));
    const stripe = (x: number, z: number, w: number, d: number): void => { const s = mesh(lineGeo, paint, x, 0.012, z); s.scale.set(w, d, 1); s.rotation.x = -Math.PI / 2; };
    stripe(0, L.lane.zMin - 0.15, halfSpan * 2, 0.14); // 피트 레인 경계
    stripe(0, L.lane.zMax + 0.4, halfSpan * 2, 0.1);
    // 그리드 칸: 차마다 ㄷ 자 흰 선 + 번호
    L.cars.forEach((c, i) => {
      const w = carW + 0.9, d = carL + 0.8;
      stripe(c.x, c.z + d / 2, w, 0.12);
      stripe(c.x - w / 2, c.z, 0.12, d);
      stripe(c.x + w / 2, c.z, 0.12, d);
      const num = this.textTexture(String(i + 1), 'rgba(0,0,0,0)', '#ffffff', 128, 128, 96);
      const n = mesh(lineGeo, mat(new THREE.MeshBasicMaterial({ map: num, transparent: true, depthWrite: false })), c.x - w / 2 + 0.45, 0.014, c.z + d / 2 + 0.55);
      n.rotation.x = -Math.PI / 2;
      n.scale.set(0.7, 0.7, 1);
    });
    // 차고 줄 (피트 박스): 칸마다 뒷벽 · 칸막이 · 지붕 · 빛 띠 · 현수막
    const wallMat = mat(new THREE.MeshStandardMaterial({ color: th.wall, roughness: 0.6, metalness: th.wallMetal }));
    const inner = mat(new THREE.MeshStandardMaterial({ color: new THREE.Color(th.wall).multiplyScalar(cls === 'kart' ? 0.92 : 0.55), roughness: 0.8 }));
    const stripMat = mat(new THREE.MeshStandardMaterial({ color: th.strip, emissive: th.strip, emissiveIntensity: cls === 'gt3' || cls === 'f1' ? 2.2 : 0.9 }));
    const box = geo(new THREE.BoxGeometry(1, 1, 1));
    const gz = L.garageZ, depth = 6, height = 3.4;
    const bays = Math.max(7, L.cars.length + 2);
    const bayMats = th.bays.map((c) => mat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, metalness: th.wallMetal })));
    const panel = mat(new THREE.MeshStandardMaterial({ color: 0x15171a, emissive: th.strip, emissiveIntensity: cls === 'kart' ? 0.12 : 0.22, roughness: 0.4 }));
    for (let b = -Math.floor(bays / 2); b <= Math.floor(bays / 2); b++) {
      const x = b * L.pitch;
      mesh(box, inner, x, height / 2, gz - depth, set).scale.set(L.pitch, height, 0.2);
      // 뒷벽 조명 판 (차고 안이 비어 보이지 않게)
      mesh(box, panel, x, height * 0.66, gz - depth + 0.12, set).scale.set(L.pitch * 0.62, 0.32, 0.04);
      mesh(box, bayMats[(b + 64) % bayMats.length], x - L.pitch / 2, height / 2, gz - depth / 2, set).scale.set(0.25, height, depth);
      mesh(box, wallMat, x, height + 0.3, gz - depth / 2, set).scale.set(L.pitch + 0.25, 0.6, depth + 0.4);
      mesh(box, stripMat, x, height - 0.12, gz + 0.12, set).scale.set(L.pitch * 0.82, 0.1, 0.1);
      // 차고 안 장비: 공구 수레 · 타이어 더미 (클래스마다 조금 다름)
      if (!low || Math.abs(b) <= 1) this.bayProps(set, x, gz - depth + 1.2, L.pitch, th, cls, box, mesh, mat);
    }
    // 지붕 위 현수막 (클래스 이름, 자체 문구)
    const banner = this.textTexture(th.banner[0], th.banner[1], '#ffffff', 1024, 128, 76);
    const ban = mesh(box, mat(new THREE.MeshStandardMaterial({ map: banner, roughness: 0.7 })), 0, height + 0.95, gz + 0.1, set);
    ban.scale.set(Math.min(L.pitch * 4, 20), 1.0, 0.12);
    if (cls === 'gt3' || cls === 'f1') {
      // 차고 조명 (점광원 몇 개, 높음만)
      if (high) for (const k of [-1, 0, 1]) { const p = new THREE.PointLight(th.strip, 18, 14, 1.6); p.position.set(k * L.pitch, height - 0.6, gz - 1.5); set.add(p); }
    }
    if (th.props === 'tents') this.tents(set, L, box, mesh, mat, geo);
    if (th.props === 'grid') this.gantry(set, L, box, mesh, mat);
    // 바닥 그림자 원 (그림자 맵 없을 때도 차가 떠 보이지 않게)
    const blob = mat(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: cls === 'kart' ? 0.18 : 0.3, depthWrite: false }));
    const blobGeo = geo(new THREE.CircleGeometry(0.5, 32));
    for (const c of L.cars) { const s = mesh(blobGeo, blob, c.x, 0.008, c.z); s.rotation.x = -Math.PI / 2; s.scale.set(carW * 1.25, carL * 1.15, 1); }
  }

  private bayProps(set: THREE.Group, x: number, z: number, pitch: number, th: Theme, cls: VehicleClass, box: THREE.BufferGeometry,
    mesh: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) => THREE.Mesh,
    mat: <T extends THREE.Material>(m: T) => T): void {
    const k = this.cache('tyre', () => mat(new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 })));
    const tyre = this.cacheGeo('tyreGeo', () => new THREE.TorusGeometry(0.3, 0.12, 8, 18));
    // 타이어 더미 4개 (랙은 GT4 · GT3: 금속 틀)
    for (let i = 0; i < (cls === 'kart' ? 3 : 4); i++) {
      const t = mesh(tyre, k as THREE.Material, x + pitch * 0.32, 0.13 + i * 0.25, z, set);
      t.rotation.x = Math.PI / 2;
      if (cls === 'kart') t.scale.setScalar(0.65);
    }
    if (th.props === 'racks' || th.props === 'pro') {
      const frame = this.cache('rack', () => mat(new THREE.MeshStandardMaterial({ color: 0x9aa2ab, metalness: 0.8, roughness: 0.35 }))) as THREE.Material;
      for (const s of [-1, 1]) mesh(box, frame, x + pitch * 0.32 + s * 0.46, 0.65, z, set).scale.set(0.05, 1.3, 0.05);
      mesh(box, frame, x + pitch * 0.32, 1.28, z, set).scale.set(0.97, 0.05, 0.05);
    }
    // 공구 수레 (빨강 · 프로는 검은 금속)
    const cart = this.cache(`cart${cls}`, () => mat(new THREE.MeshStandardMaterial({ color: cls === 'gt3' || cls === 'f1' ? 0x23262b : 0xd8312b, metalness: 0.5, roughness: 0.4 }))) as THREE.Material;
    mesh(box, cart, x - pitch * 0.3, 0.5, z + 0.2, set).scale.set(0.8, 0.85, 0.5);
    const top = this.cache('cartTop', () => mat(new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.85, roughness: 0.3 }))) as THREE.Material;
    mesh(box, top, x - pitch * 0.3, 0.95, z + 0.2, set).scale.set(0.84, 0.04, 0.54);
  }

  /** 카트 패독: 알록달록 천막 (차고 앞 양 끝). */
  private tents(set: THREE.Group, L: PaddockLayout, box: THREE.BufferGeometry, mesh: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) => THREE.Mesh,
    mat: <T extends THREE.Material>(m: T) => T, geo: <T extends THREE.BufferGeometry>(g: T) => T): void {
    const roof = geo(new THREE.ConeGeometry(2.4, 1.2, 4, 1));
    const pole = mat(new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.6, roughness: 0.4 }));
    const colors = [0xff6b4a, 0x3fa7ff, 0xffc93c, 0x5ad17a];
    const xs = [-L.pitch * 3.3, L.pitch * 3.3];
    xs.forEach((x, i) => {
      const m = mat(new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.7, side: THREE.DoubleSide }));
      const r = mesh(roof, m, x, 3.0, L.garageZ + 2.4);
      r.rotation.y = Math.PI / 4;
      for (const [dx, dz] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) mesh(box, pole, x + dx, 1.2, L.garageZ + 2.4 + dz).scale.set(0.06, 2.4, 0.06);
    });
  }

  /** F1: 그리드 위 출발 신호 갠트리 (오른쪽 뒤, 빨간 불 다섯 쌍). */
  private gantry(set: THREE.Group, L: PaddockLayout, box: THREE.BufferGeometry, mesh: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, p?: THREE.Object3D) => THREE.Mesh,
    mat: <T extends THREE.Material>(m: T) => T): void {
    const steel = mat(new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.7, roughness: 0.4 }));
    const x = L.pitch * 2.6, z = L.lane.zMin + 2.5;
    for (const s of [-1, 1]) mesh(box, steel, x + s * 5, 3, z).scale.set(0.3, 6, 0.3);
    mesh(box, steel, x, 6, z).scale.set(10.4, 0.6, 0.5);
    const lit = mat(new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a1a, emissiveIntensity: 2.4 }));
    for (let i = 0; i < 5; i++) mesh(box, lit, x - 2 + i, 5.55, z + 0.3).scale.set(0.42, 0.42, 0.1);
  }

  private readonly shared = new Map<string, unknown>();
  private cache<T>(key: string, make: () => T): T {
    if (!this.shared.has(key)) this.shared.set(key, make());
    return this.shared.get(key) as T;
  }
  private cacheGeo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
    return this.cache(key, () => { const g = make(); this.owned.geos.push(g); return g; });
  }

  private textTexture(text: string, bg: string, fg: string, w: number, h: number, size: number): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d')!;
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = `900 ${size}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + size * 0.04);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.owned.texs.push(t);
    return t;
  }

  /** 클래스 장면을 버림 (차 · 사람 · 소품 · 재질 · 텍스처). */
  private clearSet(): void {
    for (const v of this.cars) v.dispose();
    this.hero?.dispose();
    for (const d of this.drivers) d.av.dispose();
    this.cars = []; this.hero = null; this.drivers = [];
    if (this.set) this.scene.remove(this.set);
    this.set = null;
    for (const g of this.owned.geos) g.dispose();
    for (const m of this.owned.mats) m.dispose();
    for (const t of this.owned.texs) t.dispose();
    this.owned.geos = []; this.owned.mats = []; this.owned.texs = [];
    this.shared.clear();
  }

  private readonly tick = (now: number): void => {
    if (this.disposed || !this.state) { this.raf = 0; return; }
    this.raf = requestAnimationFrame(this.tick);
    const r = this.renderer;
    if (!r || document.hidden) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    const pr = r.getPixelRatio();
    if (this.canvas.width !== Math.round(w * pr) || this.canvas.height !== Math.round(h * pr)) {
      r.setSize(w, h, false);
      this.camera.aspect = w / h;
    }
    const t = (now - this.t0) / 1000;
    const dt = Math.min(0.05, Math.max(0, t - this.lastT));
    this.lastT = t;
    // 섬 주민 기본 움직임 (숨쉬기 · 고개 · 고른 차 옆 주민은 가끔 손 흔들기)
    for (const [i, d] of this.drivers.entries()) d.av.animate(dt, t + i * 1.7, { yaw: d.yaw, fidget: true, wave: d.wave && Math.sin(t * 0.8 + i) > 0.35 });
    this.aim(t, dt);
    r.render(this.scene, this.camera);
  };

  /** 카메라: 고른 차를 화면 frame 자리에 (패널을 피해서), 천천히 좌우로 흔들림. */
  private aim(t: number, dt = 0): void {
    const L = this.layout;
    if (!L) return;
    const [px, py, pz] = L.camera.pos;
    let [tx, ty, tz] = L.camera.target;
    const sway = Math.sin(t * 0.12) * 0.6;
    const cam = this.camera;
    // 좁은 화면(휴대폰 세로)은 더 멀리
    const back = cam.aspect < 1 ? 1.55 : cam.aspect < 1.4 ? 1.2 : 1;
    const want = new THREE.Vector3(tx + (px - tx) * back + sway, ty + (py - ty) * back, tz + (pz - tz) * back);
    const hero = this.hero?.root;
    if (this.view.mode !== 'default' && hero) {
      // 고른 차 둘레: 차 앞(-Z)을 기준으로 정면 0 · 측면 90° · 후면 180° · 자동은 천천히 돎
      const box = new THREE.Box3().setFromObject(hero), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
      const r = Math.max(size.x, size.z) * 1.35 * this.view.zoom + 2.2 * this.view.zoom;
      const base = hero.rotation.y + Math.PI; // 차 앞쪽 방향의 각
      const a = base + (this.view.mode === 'front' ? 0 : this.view.mode === 'side' ? Math.PI / 2 : this.view.mode === 'rear' ? Math.PI : t * 0.45);
      tx = c.x; ty = c.y * 0.8; tz = c.z;
      want.set(tx + Math.sin(a) * r, ty + r * 0.32, tz + Math.cos(a) * r);
    }
    // 시점이 바뀌면 부드럽게 옮겨 감 (처음 · 크기 바뀜은 바로)
    const look = new THREE.Vector3(tx, ty, tz);
    if (!this.camReady || dt === 0) { this.camPos.copy(want); this.camLook.copy(look); this.camReady = true; }
    else { const k = 1 - Math.exp(-dt * 4); this.camPos.lerp(want, k); this.camLook.lerp(look, k); }
    cam.position.copy(this.camPos);
    [tx, ty, tz] = [this.camLook.x, this.camLook.y, this.camLook.z];
    cam.lookAt(tx, ty, tz);
    cam.updateMatrixWorld();
    const frame = this.frameOf();
    // 차를 화면 frame.x · frame.y 자리로: 시선 옆으로 · 위아래로 옮김
    const dist = cam.position.distanceTo(new THREE.Vector3(tx, ty, tz));
    const halfH = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    const shift = right.multiplyScalar(-(frame.x * 2 - 1) * halfH * cam.aspect).add(up.multiplyScalar((frame.y * 2 - 1) * halfH));
    cam.position.add(shift);
    cam.lookAt(tx + shift.x, ty + shift.y, tz + shift.z);
    cam.updateProjectionMatrix();
  }

  /** 스모크 · 테스트용: 지금 장면 (사람 · 차 · 레인). */
  snapshot(): { cls: string; cars: number; crew: number; ready: boolean; layout: PaddockLayout | null } {
    return { cls: this.setKey.split('|')[0], cars: this.cars.length + (this.hero ? 1 : 0), crew: this.drivers.length, ready: this.ready, layout: this.layout };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.token++;
    cancelAnimationFrame(this.raf);
    this.clearSet();
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.el.remove();
  }
}

/** 클래스 이름 (스모크 표시). */
export function paddockTitle(tier: TierId): string {
  return `${findTier(tier).name} 패독`;
}
