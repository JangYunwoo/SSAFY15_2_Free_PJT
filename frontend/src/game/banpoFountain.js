// ============================================================
//  반포대교 달빛무지개분수: 다리 난간에서 강으로 쏟아지는 물줄기가 실제로 흘러나오는 것처럼
//  - 물줄기 몸통(반투명 관) 위로 흐르는 물결 무늬가 난간 → 강 쪽으로 계속 내려감
//  - 물방울이 물줄기를 따라 떨어지고 끝에서 조금 흩어짐 · 떨어지는 곳엔 물보라가 부글부글
//  - 난간 노즐 앞 작은 물안개 · 노을이 지면(k) 하얀 물이 무지개색으로 (world.js 가 k 를 넘김)
//  자리·색은 glowSpots.fountainJets 그대로 (빛 고임·테스트와 같은 물줄기)
// ============================================================
import * as THREE from 'three';
import { basic } from './toon.js';
import { canvasTexture } from './textures.js';

const DROPS = 8;        // 물줄기마다 물방울 수
const PUFFS = 3;        // 떨어지는 곳 물보라 덩어리 수
const FLOW = 0.55;      // 물방울이 물줄기 끝까지 가는 빠르기 (1/초)
const STREAK_V = 1.4;   // 물결 무늬 흐르는 빠르기

// 물결 무늬: 길이 방향(u)으로 흐린 줄무늬 여러 개 (투명 바탕)
function streakTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 16;
  const g = c.getContext('2d');
  for (let i = 0; i < 9; i++) {
    const x = (i * 37) % 128, w = 10 + ((i * 13) % 18), y = (i * 5) % 16;
    const gr = g.createLinearGradient(x, 0, x + w, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, 5); g.fillRect(x - 128, y, w, 5);
  }
  const t = canvasTexture(c, true);
  t.repeat.set(4, 2);
  return t;
}
const flat = (m) => { m.defines = { NO_GRADE: '' }; return m; }; // 무지개색이 노을 보정에 묻히지 않게 (분수 원래 재질과 같음)

export class BanpoFountain {
  constructor(scene, jets) {
    this.jets = jets.map((j) => ({
      curve: new THREE.QuadraticBezierCurve3(new THREE.Vector3(...j.start), new THREE.Vector3(...j.ctrl), new THREE.Vector3(...j.end)),
      col: new THREE.Color(j.col), ph: j.k * 0.7 + j.side, side: j.side,
    }));
    this.tex = streakTexture();
    const n = this.jets.length;
    for (const j of this.jets) {
      // 몸통 + 흐르는 무늬 (조금 굵은 관에 투명 줄무늬)
      j.body = flat(basic({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }));
      j.flow = flat(basic({ color: '#ffffff', map: this.tex, transparent: true, opacity: 0.9, depthWrite: false }));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(j.curve, 24, 0.065, 6, false), j.body));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(j.curve, 24, 0.085, 6, false), j.flow));
    }
    const dropMat = flat(basic({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }));
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 6, 4), dropMat, n * DROPS);
    this.puffs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 5), flat(basic({ color: '#ffffff', transparent: true, opacity: 0.7, depthWrite: false })), n * (PUFFS + 1));
    for (const im of [this.drops, this.puffs]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(im); }
    this._k = -1; this._m = new THREE.Matrix4(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._c = new THREE.Color();
  }

  // t: 시간(초) · k: 노을·밤 0~1 (무지개색 정도)
  update(t, k) {
    this.tex.offset.x = -((t * STREAK_V) % 1);
    const recolor = Math.abs(k - this._k) > 0.01;
    if (recolor) this._k = k;
    const { _m: m, _p: p, _s: s, _q: q, _c: c } = this;
    this.jets.forEach((j, n) => {
      if (recolor) { c.setRGB(1, 1, 1).lerp(j.col, k); j.body.color.copy(c); j.flow.color.copy(c); }
      j.body.opacity = (0.4 + 0.12 * Math.sin(t * 5 + j.ph)) * (0.85 + 0.15 * k);
      // 물방울: 물줄기를 따라 내려가며 끝에서 옆으로 살짝 흩어짐
      for (let i = 0; i < DROPS; i++) {
        const u = (t * FLOW + i / DROPS + j.ph * 0.13) % 1, spread = u * u * 0.35;
        j.curve.getPoint(u, p);
        p.x += Math.sin(i * 2.3 + j.ph) * spread; p.z += Math.cos(i * 1.7 + j.ph) * spread;
        const r = 0.75 + 0.5 * Math.sin(i * 3.1) - u * 0.35;
        m.compose(p, q, s.setScalar(Math.max(0.2, r)));
        this.drops.setMatrixAt(n * DROPS + i, m);
        if (recolor) this.drops.setColorAt(n * DROPS + i, c.setRGB(1, 1, 1).lerp(j.col, k));
      }
      // 떨어지는 곳 물보라 (부글부글 커졌다 작아짐) + 노즐 앞 물안개
      const end = j.curve.v2, start = j.curve.v0;
      for (let i = 0; i < PUFFS; i++) {
        const w = (t * 2.2 + i / PUFFS + j.ph) % 1, a = i * 2.1 + j.ph;
        p.set(end.x + Math.cos(a) * 0.25 * w, -0.45 + w * 0.12, end.z + Math.sin(a) * 0.25 * w);
        m.compose(p, q, s.set(0.6 + w * 0.9, 0.35 + (1 - w) * 0.5, 0.6 + w * 0.9).multiplyScalar(1 - w * 0.55));
        this.puffs.setMatrixAt(n * (PUFFS + 1) + i, m);
      }
      const mist = 0.45 + 0.15 * Math.sin(t * 7 + j.ph);
      p.set(start.x + j.side * 0.2, start.y - 0.05, start.z);
      m.compose(p, q, s.setScalar(mist));
      this.puffs.setMatrixAt(n * (PUFFS + 1) + PUFFS, m);
      if (recolor) for (let i = 0; i <= PUFFS; i++) this.puffs.setColorAt(n * (PUFFS + 1) + i, c.setRGB(1, 1, 1).lerp(j.col, k * 0.6));
    });
    this.drops.instanceMatrix.needsUpdate = true; this.puffs.instanceMatrix.needsUpdate = true;
    if (recolor) { this.drops.instanceColor.needsUpdate = true; this.puffs.instanceColor.needsUpdate = true; }
  }
}
