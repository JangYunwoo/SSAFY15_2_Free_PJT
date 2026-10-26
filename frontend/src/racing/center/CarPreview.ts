import * as THREE from 'three';
import type { VehicleVisual } from '../vehicle/VehicleVisual';

/** 보기 방향: 차 앞(-Z)이 카메라 쪽 3/4 · 옆 · 뒤 3/4. */
export type PreviewView = 'front' | 'side' | 'rear';
/** 카메라 방위 (카메라는 +X+Z 쪽 3/4 자리, atan2(1.5, 1.9)). */
const CAM_YAW = Math.atan2(1.5, 1.9);
const VIEW_YAW: Record<PreviewView, number> = { front: Math.PI + CAM_YAW, side: Math.PI + CAM_YAW - Math.PI / 2, rear: CAM_YAW };

/**
 * 차고 · 차 고르기 외형 미리보기: 고른 차(클래스 차 · 내가 그린 차 + 내 캐릭터)를 3D 창에서 보여 준다.
 * 자동 회전 · 끌어서 돌리기(마우스 · 손가락) · 휠 · 두 손가락으로 확대 · 정면 · 측면 · 후면.
 * 화면을 다시 그려도 캔버스 · 렌더러는 그대로 (RacingCenter 가 자리에 다시 꽂음), 화면에 없을 때는 그리지 않는다.
 */
export class CarPreview {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 2, 0.05, 60);
  private readonly turn = new THREE.Group();
  private visual: VehicleVisual | null = null;
  private key = '';
  private token = 0;
  private raf = 0;
  private last = 0;
  private disposed = false;
  /** 자동 회전 (끌면 멈춤, 자동 회전 버튼으로 다시). */
  autoRotate = true;
  private zoom = 1;
  private targetYaw: number | null = null;
  private frameBox = { r: 1, cy: 0, minY: 0 };
  private drag: { id: number; x: number; yaw: number } | null = null;
  private readonly touches = new Map<number, { x: number; y: number }>();
  private pinch0 = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rc-preview';
    this.canvas.style.touchAction = 'none';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(new THREE.HemisphereLight(0xfff6e6, 0x8a6b45, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(4, 6, 3);
    this.scene.add(sun, this.turn);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshBasicMaterial({ color: 0x6b4f2e, transparent: true, opacity: 0.12 }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerup', this.onUp);
    this.canvas.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.raf = requestAnimationFrame(this.frame);
  }

  /** 같은 key 면 그대로, 다르면 build() 로 새 차를 만든다 (늦게 온 결과는 버림). */
  show(key: string, build: () => Promise<VehicleVisual | null>): void {
    if (key === this.key) return;
    this.key = key;
    const token = ++this.token;
    void build().then((v) => {
      if (token !== this.token || this.disposed) { v?.dispose(); return; }
      this.setVisual(v);
      this.shownKey = key;
    }).catch((e) => console.warn('car preview failed', e));
  }

  /** 정면 · 측면 · 후면으로 돌림 (자동 회전 멈춤). */
  setView(view: PreviewView): void {
    this.autoRotate = false;
    this.targetYaw = VIEW_YAW[view];
  }

  setAutoRotate(on: boolean): void {
    this.autoRotate = on;
    this.targetYaw = null;
  }

  /** 확대 · 축소 (1 = 차 전체, 작을수록 가까이). */
  setZoom(z: number): void {
    this.zoom = Math.min(1.7, Math.max(0.55, z));
    this.placeCamera();
  }

  /** 스모크 · 테스트: 지금 차가 보이는지 · 방향 · 확대. */
  state(): { ready: boolean; key: string; yaw: number; zoom: number; autoRotate: boolean } {
    return { ready: !!this.visual, key: this.shownKey, yaw: this.turn.rotation.y, zoom: this.zoom, autoRotate: this.autoRotate };
  }
  /** 지금 보이는 차의 key (show 를 부른 뒤 차를 만드는 동안은 이전 key). */
  private shownKey = '';

  private setVisual(v: VehicleVisual | null): void {
    if (this.visual) {
      this.turn.remove(this.visual.root);
      this.visual.dispose();
    }
    this.visual = v;
    if (!v) return;
    this.turn.add(v.root);
    // 차 크기에 맞춰 카메라 거리
    const box = new THREE.Box3().setFromObject(v.root);
    const size = box.getSize(new THREE.Vector3());
    this.frameBox = { r: Math.max(size.x, size.y, size.z, 1), cy: (box.min.y + box.max.y) / 2, minY: box.min.y };
    this.placeCamera();
  }

  private placeCamera(): void {
    const { r, cy, minY } = this.frameBox;
    const k = this.zoom;
    this.camera.position.set(r * 1.5 * k, (r * 0.75 + minY) * Math.max(0.7, k), r * 1.9 * k);
    this.camera.lookAt(0, cy, 0);
  }

  private readonly onDown = (e: PointerEvent): void => {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinch0 = Math.hypot(a.x - b.x, a.y - b.y) * this.zoom;
      this.drag = null;
      return;
    }
    try {
      this.canvas.setPointerCapture?.(e.pointerId); // 손을 이미 뗀 포인터면 못 잡음 → 잡지 않고 끌기만
    } catch { /* 무시 */ }
    this.drag = { id: e.pointerId, x: e.clientX, yaw: this.turn.rotation.y };
    this.autoRotate = false;
    this.targetYaw = null;
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size === 2 && this.pinch0) {
      const [a, b] = [...this.touches.values()];
      this.setZoom(this.pinch0 / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)));
      return;
    }
    if (!this.drag || e.pointerId !== this.drag.id) return;
    this.turn.rotation.y = this.drag.yaw + ((e.clientX - this.drag.x) / Math.max(120, this.canvas.clientWidth)) * Math.PI * 2;
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch0 = 0;
    if (this.drag?.id === e.pointerId) this.drag = null;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.setZoom(this.zoom * (e.deltaY > 0 ? 1.08 : 1 / 1.08));
  };

  private readonly frame = (t: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.canvas.isConnected) { this.last = t; return; }
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    if (this.targetYaw !== null) {
      // 가까운 방향으로 부드럽게
      let d = this.targetYaw - this.turn.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.turn.rotation.y += d * Math.min(1, dt * 8);
      if (Math.abs(d) < 0.002) this.targetYaw = null;
    } else if (this.autoRotate) this.turn.rotation.y += dt * 0.6;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w && h && (this.canvas.width !== Math.round(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.round(h * this.renderer.getPixelRatio()))) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.setVisual(null);
    this.renderer.dispose();
    this.canvas.remove();
  }
}

/**
 * 차 카드 사진: 렌더러 하나로 모델마다 한 장(3/4 앞)을 그려 data URL 로 (모델 · 외형마다 한 번, 차는 바로 버림).
 */
export class CarThumbs {
  private renderer: THREE.WebGLRenderer | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 60);
  private readonly cache = new Map<string, Promise<string>>();
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor() {
    this.scene.add(new THREE.HemisphereLight(0xfff6e6, 0x8a6b45, 1.7));
    const sun = new THREE.DirectionalLight(0xffffff, 2.3);
    sun.position.set(4, 6, 3);
    this.scene.add(sun);
  }

  /** 이미 찍은 사진 (없으면 null — 아직 찍는 중). */
  ready(key: string): Promise<string> | null {
    return this.cache.get(key) ?? null;
  }

  /** key 마다 한 번: build 로 차를 만들어 찍고 버린다 (차례대로). */
  get(key: string, build: () => Promise<VehicleVisual | null>): Promise<string> {
    let p = this.cache.get(key);
    if (!p) {
      p = (this.queue = this.queue.then(async () => {
        if (this.disposed) return '';
        const v = await build();
        if (!v || this.disposed) { v?.dispose(); return ''; }
        const r = (this.renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }));
        r.setPixelRatio(1);
        r.setSize(384, 216, false);
        r.outputColorSpace = THREE.SRGBColorSpace;
        v.root.rotation.y = VIEW_YAW.front;
        this.scene.add(v.root);
        const box = new THREE.Box3().setFromObject(v.root);
        const size = box.getSize(new THREE.Vector3());
        const rr = Math.max(size.x, size.y, size.z, 1);
        this.camera.position.set(rr * 1.25, rr * 0.55 + box.min.y, rr * 1.6);
        this.camera.lookAt(0, (box.min.y + box.max.y) / 2, 0);
        r.render(this.scene, this.camera);
        const url = r.domElement.toDataURL('image/png');
        this.scene.remove(v.root);
        v.dispose();
        return url;
      }).catch((e) => { console.warn('car thumb failed', e); return ''; })) as Promise<string>;
      this.cache.set(key, p);
    }
    return p;
  }

  dispose(): void {
    this.disposed = true;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
    this.renderer = null;
    this.cache.clear();
  }
}
