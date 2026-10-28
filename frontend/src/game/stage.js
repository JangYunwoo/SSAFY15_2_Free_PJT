// ============================================================
//  주민 만들기 무대: 섬과 따로 있는 작은 장면
//  (광화문광장 바로 앞으로 순환열차가 지나가고 나무·건물이 많아서, 꾸밀 때는 늘 깔끔하게 보이는 무대를 따로 씀)
//  동그란 광장 · 꽃밭 · 나무 · "주민 등록소" 안내판 · 멀리 남산타워
//  캐릭터는 가운데(0, 0, 0)에서 +z(카메라 쪽)를 봄
// ============================================================
import * as THREE from 'three';
import { toonMat, rbox } from './toon.js';
import { signTexture } from './textures.js';
import { treeGeometry, vcMat } from './city.js';

const FLOWERS = ['#ff8fa3', '#ffd166', '#ffffff', '#c3a6ff', '#ff9f43'];

function mesh(geo, color, x, y, z, parent) {
  const m = new THREE.Mesh(geo, toonMat(color));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export class MakeStage {
  constructor() {
    const S = (this.scene = new THREE.Scene());
    S.background = new THREE.Color('#cfeaf6');
    S.fog = new THREE.Fog('#cfeaf6', 22, 46);
    S.add(new THREE.HemisphereLight('#ffffff', '#8fcf8a', 2.1));
    const sun = new THREE.DirectionalLight('#fff1d6', 1.5); sun.position.set(4, 9, 7); S.add(sun);
    S.add(new THREE.AmbientLight('#ffffff', 0.25));

    // 잔디 · 동그란 광장 (광화문광장 분홍 체크무늬 느낌)
    mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), '#8fd48a', 0, 0, 0, S);
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.3, 0.12, 40), toonMat({ map: checker() }));
    plaza.position.y = 0.06; S.add(plaza);
    mesh(new THREE.TorusGeometry(3.25, 0.09, 6, 48).rotateX(Math.PI / 2), '#f6e3c4', 0, 0.12, 0, S);

    // 꽃밭 (광장 둘레, 앞쪽은 비워 둠)
    const fg = new THREE.SphereGeometry(0.11, 8, 6), stem = new THREE.CylinderGeometry(0.02, 0.02, 0.22, 4);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 90; i++) {
      const a = rnd() * Math.PI * 2, r = 3.7 + rnd() * 5;
      if (Math.cos(a) > 0.55 && r < 7) continue; // 카메라 앞은 비움
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      mesh(stem, '#5fae7a', x, 0.11, z, S);
      mesh(fg, FLOWERS[i % FLOWERS.length], x, 0.24, z, S);
    }
    // 뒤쪽 나무들
    for (const [x, z, s, kind] of [[-6.5, -5, 1.1, 'round'], [-3.8, -8, 1.3, 'pine'], [4.2, -7.5, 1.2, 'round'], [7, -4, 1, 'pine'], [-9, -1.5, 0.9, 'pine'], [9.5, -9, 1.4, 'round'], [0.5, -11, 1.5, 'pine']]) {
      this.tree(x, z, s, kind);
    }
    // 주민 등록소 안내판
    const post = (x) => mesh(rbox(0.12, 1.3, 0.12), '#b98a5a', x, 0.65, 0, S);
    const sign = new THREE.Group(); sign.position.set(2.7, 0, -2.4); sign.rotation.y = -0.45; S.add(sign);
    sign.add(post(-0.75), post(0.75));
    const board = new THREE.Mesh(rbox(2, 0.62, 0.1), toonMat({ map: signTexture('동글스울 주민 등록소', { w: 128, h: 40, size: 13 }) }));
    board.position.y = 1.25; sign.add(board);
    // 멀리 남산타워
    const tower = new THREE.Group(); tower.position.set(6, 0, -24); S.add(tower);
    mesh(new THREE.ConeGeometry(5, 3.4, 18), '#7fc08a', 0, 1.7, 0, tower);
    mesh(new THREE.CylinderGeometry(0.25, 0.35, 5, 10), '#f4efe6', 0, 5.6, 0, tower);
    mesh(new THREE.CylinderGeometry(0.9, 0.7, 0.8, 14), '#f4efe6', 0, 8.3, 0, tower);
    for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 6), i % 2 ? '#ffffff' : '#e8413a', 0, 9 + i * 0.5, 0, tower);
    // 구름
    const cg = new THREE.SphereGeometry(1, 14, 10);
    for (const [x, y, z, s] of [[-12, 9, -26, 1.6], [-9.5, 9.4, -26, 2], [-7.4, 9, -26, 1.4], [12, 11, -30, 1.8], [14.5, 11.3, -30, 1.4]]) {
      const c = mesh(cg, '#ffffff', x, y, z, S); c.scale.set(s * 1.3, s, s);
    }

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  }

  tree(x, z, s, kind) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); this.scene.add(g);
    if (kind === 'pine') { // 섬과 같은 침엽수 (city.js treeGeometry · 줄기 포함) — 무대 나무 크기에 맞춰 조금 작게
      const t = new THREE.Mesh(treeGeometry('pine'), vcMat()); t.scale.setScalar(0.72); g.add(t);
      return;
    }
    mesh(new THREE.CylinderGeometry(0.16, 0.22, 1, 8), '#9b6b43', 0, 0.5, 0, g);
    {
      for (const [dx, y, r] of [[0, 1.7, 0.95], [-0.5, 1.35, 0.6], [0.55, 1.4, 0.65]]) mesh(new THREE.SphereGeometry(r, 14, 10), '#7fcb98', dx, y, 0, g);
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.9 ? 56 : 42;
    this.camera.updateProjectionMatrix();
  }
}

function checker() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#ffd6dd' : '#fff4f0'; g.fillRect(x * 8, y * 8, 8, 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3);
  t.magFilter = THREE.NearestFilter;
  return t;
}
