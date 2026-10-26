import * as THREE from 'three';
import type { VehicleVisual } from '../vehicle/VehicleVisual';

/**
 * 차고 외형 미리보기: 고른 차(클래스 차 · 내가 그린 차 + 내 캐릭터)를 작은 3D 창에서 천천히 돌려 보여 준다.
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

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'rc-preview';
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
    }).catch((e) => console.warn('car preview failed', e));
  }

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
    const r = Math.max(size.x, size.y, size.z, 1);
    this.camera.position.set(r * 1.5, r * 0.75 + box.min.y, r * 1.9);
    this.camera.lookAt(0, (box.min.y + box.max.y) / 2, 0);
  }

  private readonly frame = (t: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.canvas.isConnected) { this.last = t; return; }
    const dt = Math.min(0.05, (t - (this.last || t)) / 1000);
    this.last = t;
    this.turn.rotation.y += dt * 0.6;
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
