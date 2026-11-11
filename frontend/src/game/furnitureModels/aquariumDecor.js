// 수족관 꾸밈: 해초(가는 풀잎 다발) · 미역(넓고 주름진 잎) · 조약돌 · 돌 · 공기 방울 · 높은 등급 물고기 둘레 빛
//  수초는 수조마다 한 메시(잎 전부 · 정점색)로 그리고, 흔들림은 셰이더에서 (잎 끝으로 갈수록 크게 · uSwayT 하나로 모든 수조)
//  좌표: aquarium.js 와 같음 (바닥 가운데 원점 · 정면 +z · inner = 물 공간)
import * as THREE from 'three';
import { toonMat, softHex } from '../toon.js';

// 모든 수조가 같이 쓰는 시간 (aquarium tick 이 넣음)
export const SWAY = { uSwayT: { value: 0 } };

// 정해진 난수 (같은 크기 수조는 늘 같은 모습)
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// 수초 종류: 해초(가늘고 끝이 뾰족 · 다발) · 미역(넓고 가장자리가 물결 · 올리브빛)
export const PLANTS = {
  grass: { colors: [['#3f9a55', '#8fd77a'], ['#2f8a6a', '#86d4a4'], ['#4f9e3c', '#b4dc6a']], seg: 8 },
  kelp: { colors: [['#56601f', '#a7ab45'], ['#4a6a26', '#9cbc52'], ['#6a5a22', '#b3a34a']], seg: 14 },
};

// 잎 하나를 배열에 더함. 잎은 아래(s=0)에서 위(s=1)로 휘고, s 가 클수록 많이 흔들림 (aSway.x = 흔들림 크기, aSway.y = 위상)
export function addBlade(out, { kind, x, z, h, w, bend, dir, twist = 0, base, tip, phase, amp }) {
  const { seg } = PLANTS[kind];
  const c0 = new THREE.Color(softHex(base)), c1 = new THREE.Color(softHex(tip)), c = new THREE.Color();
  const start = out.pos.length / 3;
  const bx = Math.cos(dir), bz = Math.sin(dir); // 휘는 쪽
  for (let i = 0; i <= seg; i++) {
    const s = i / seg;
    let half;
    if (kind === 'kelp') { // 밑동은 좁고 가운데가 넓다가 끝이 둥글게 · 가장자리 물결
      half = w * (0.18 + 0.82 * Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.04))) * (1 + 0.16 * Math.sin(s * 23 + phase));
      if (i === seg) half *= 0.35;
    } else {
      half = w * Math.pow(1 - s, 0.75); // 끝이 뾰족
    }
    const a = dir + Math.PI / 2 + twist * s; // 잎 넓이 방향 (위로 갈수록 조금 비틀림)
    const wx = Math.cos(a), wz = Math.sin(a);
    const cx = x + bx * bend * s * s, cz = z + bz * bend * s * s, y = s * h;
    c.copy(c0).lerp(c1, Math.pow(s, 0.8));
    for (const side of [-1, 1]) {
      const frill = kind === 'kelp' ? 0.14 * w * Math.sin(s * 31 + phase + side * 1.7) : 0; // 미역 가장자리 주름 (앞뒤로)
      out.pos.push(cx + wx * half * side + bx * frill, y, cz + wz * half * side + bz * frill);
      out.col.push(c.r, c.g, c.b);
      out.sway.push(amp * s * s, phase);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = start + i * 2;
    out.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

let swayMat = null;
// 수초 재질: 툰 재질 + 흔들림 (툰 패치 다음에 이어 붙임)
export function plantMaterial() {
  if (swayMat) return swayMat;
  const m = toonMat({ color: '#ffffff', vertexColors: true, side: THREE.DoubleSide });
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base.call(m, sh, r);
    sh.uniforms.uSwayT = SWAY.uSwayT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayT;\nattribute vec2 aSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.x += sin(uSwayT * 1.15 + aSway.y) * aSway.x;
        transformed.z += sin(uSwayT * 0.83 + aSway.y * 1.7) * aSway.x * 0.45;`);
  };
  m.customProgramCacheKey = () => 'seoulisland-toon-sway';
  return (swayMat = m);
}

// 수조 하나의 수초 (해초 다발 · 미역). 앞 가운데는 비워 물고기가 잘 보이게
export function buildPlants(inner, seed = 7) {
  const r = rng(seed);
  const out = { pos: [], col: [], sway: [], idx: [] };
  const { w, d, h, y0 } = inner;
  const floor = y0 + 0.05, waterH = h * 0.92 - 0.05;
  const xs = (u) => -w / 2 + 0.06 + u * (w - 0.12);
  const back = -d / 2 + 0.06;
  // 미역: 뒤쪽 · 양 끝에 키 크게 (물 높이의 70~90%)
  const kelpN = Math.max(2, Math.round(w * 1.6));
  for (let k = 0; k < kelpN; k++) {
    const u = kelpN === 1 ? 0.5 : (k + 0.15 + r() * 0.7) / kelpN;
    const cx = xs(u), cz = back + r() * d * 0.22;
    const [base, tip] = PLANTS.kelp.colors[k % 3];
    const blades = 3 + (r() < 0.5 ? 1 : 0);
    for (let b = 0; b < blades; b++) {
      addBlade(out, { kind: 'kelp', x: cx + (r() - 0.5) * 0.04, z: cz + (r() - 0.5) * 0.03, h: waterH * (0.6 + r() * 0.32), w: 0.032 + r() * 0.016,
        bend: 0.05 + r() * 0.08, dir: r() * Math.PI * 2, twist: (r() - 0.5) * 1.2, base, tip, phase: r() * 6.28, amp: 0.035 + r() * 0.02 });
    }
  }
  // 해초: 다발 (가는 잎 6~9장) · 뒤쪽과 양옆 · 앞쪽 모서리에 낮게
  const grassN = Math.max(3, Math.round(w * 3));
  for (let k = 0; k < grassN; k++) {
    const u = (k + r()) / grassN;
    const front = (u < 0.18 || u > 0.82) && r() < 0.6; // 앞 모서리에만 앞으로
    const cx = xs(u), cz = front ? d / 2 - 0.08 - r() * 0.06 : back + 0.02 + r() * d * 0.3;
    const [base, tip] = PLANTS.grass.colors[k % 3];
    const tall = front ? 0.22 : 0.3 + r() * 0.25;
    const blades = 6 + Math.floor(r() * 4);
    for (let b = 0; b < blades; b++) {
      const a = (b / blades) * Math.PI * 2 + r() * 0.6;
      addBlade(out, { kind: 'grass', x: cx + Math.cos(a) * 0.012, z: cz + Math.sin(a) * 0.012, h: waterH * tall * (0.65 + r() * 0.5), w: 0.006 + r() * 0.004,
        bend: 0.03 + r() * 0.06, dir: a, twist: (r() - 0.5) * 0.8, base, tip, phase: r() * 6.28, amp: 0.012 + r() * 0.012 });
    }
  }
  // 유리 밖으로 안 나가게 (흔들림 크기만큼 더 안쪽 · x 는 최대 0.055 · z 는 그 0.45배)
  const mx = w / 2 - 0.06, mz = d / 2 - 0.03;
  for (let i = 0; i < out.pos.length; i += 3) {
    out.pos[i] = Math.max(-mx, Math.min(mx, out.pos[i]));
    out.pos[i + 2] = Math.max(-mz, Math.min(mz, out.pos[i + 2]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.setAttribute('aSway', new THREE.Float32BufferAttribute(out.sway, 2));
  g.setIndex(out.idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, plantMaterial());
  mesh.position.y = floor;
  return mesh;
}

// 조약돌 · 돌 (한 번에 그림 · 색은 하나씩)
const PEBBLE_COLORS = ['#c9c1b2', '#9a958c', '#e2d8c4', '#b7a58e', '#8f9aa0', '#d6b9a0'];
let pebbleGeo = null, rockGeo = null;
export function buildStones(inner, seed = 11) {
  const r = rng(seed);
  const { w, d, y0 } = inner;
  const floor = y0 + 0.05;
  pebbleGeo ||= new THREE.IcosahedronGeometry(1, 1);
  rockGeo ||= new THREE.DodecahedronGeometry(1, 0);
  const group = new THREE.Group();
  const nP = Math.max(8, Math.round(w * 9));
  const pebbles = new THREE.InstancedMesh(pebbleGeo, toonMat({ color: '#ffffff' }), nP);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < nP; i++) {
    const rad = 0.012 + r() * 0.014;
    p.set((r() - 0.5) * (w - 0.08), floor + rad * 0.35, (r() - 0.5) * (d - 0.08));
    s.set(rad * (1 + r() * 0.4), rad * 0.55, rad);
    q.setFromEuler(e.set(0, r() * Math.PI, 0));
    pebbles.setMatrixAt(i, m.compose(p, q, s));
    pebbles.setColorAt(i, c.set(softHex(PEBBLE_COLORS[i % PEBBLE_COLORS.length])));
  }
  group.add(pebbles);
  // 큰 돌 2개 (한쪽에 기대 놓음)
  const rocks = [[w * 0.28, d * 0.12, 0.07, '#8a8e96'], [w * 0.28 + 0.07, d * 0.16, 0.045, '#a2a59c']];
  for (const [x, z, rad, col] of rocks) {
    const rock = new THREE.Mesh(rockGeo, toonMat(col));
    rock.position.set(x, floor + rad * 0.45, z); rock.scale.set(rad * 1.3, rad * 0.75, rad); rock.rotation.y = r() * Math.PI;
    group.add(rock);
  }
  group.userData.bubbleAt = { x: w * 0.28 - 0.03, z: d * 0.1 };
  return group;
}

// 공기 방울: 돌 옆에서 줄지어 올라감 (aquarium tick 에서 updateBubbles)
const BUBBLES = 7;
let bubbleGeo = null, bubbleMat = null;
export function buildBubbles(inner, at) {
  bubbleGeo ||= new THREE.SphereGeometry(1, 8, 6);
  bubbleMat ||= toonMat({ color: '#f4fdff', emissive: '#bfefff', emissiveIntensity: 0.25, transparent: true, opacity: 0.55, depthWrite: false });
  const mesh = new THREE.InstancedMesh(bubbleGeo, bubbleMat, BUBBLES);
  mesh.userData.bubble = { inner, at };
  mesh.frustumCulled = false;
  updateBubbles(mesh, 0);
  return mesh;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function updateBubbles(mesh, t) {
  const { inner, at } = mesh.userData.bubble;
  const bottom = inner.y0 + 0.07, top = inner.y0 + inner.h * 0.92 - 0.01;
  for (let i = 0; i < BUBBLES; i++) {
    const k = (t * 0.22 + i / BUBBLES) % 1;
    const rad = 0.006 + 0.006 * k + (i % 3) * 0.002;
    _p.set(at.x + Math.sin(t * 3 + i * 2.1) * 0.008 * (0.3 + k), bottom + k * (top - bottom), at.z + Math.cos(t * 2.3 + i) * 0.005);
    _s.setScalar(k > 0.97 ? rad * (1 - k) / 0.03 : rad); // 물 위에 닿으면 사라짐
    mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
  }
  mesh.instanceMatrix.needsUpdate = true;
}

// 높은 등급 물고기 둘레 빛: 가운데는 진하고 가장자리로 갈수록 투명해지는 부드러운 빛 (예전: 테두리가 뚜렷한 반투명 막)
//  · 물고기 방향을 따라 길쭉 · 천천히 숨 쉬듯 밝아졌다 어두워짐
const auraMats = new Map();
export function auraMaterial(color) {
  if (auraMats.has(color)) return auraMats.get(color);
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uT: SWAY.uSwayT, uOpacity: { value: 0.5 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uT; uniform float uOpacity; varying vec3 vN; varying vec3 vV;
      void main() {
        float f = max(dot(normalize(vN), normalize(vV)), 0.0);
        float a = pow(f, 2.2) * uOpacity * (0.8 + 0.2 * sin(uT * 2.0));
        gl_FragColor = vec4(uColor * a, a);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  auraMats.set(color, m);
  return m;
}

// 반짝이: 몸 둘레를 천천히 도는 작은 빛 3개 (화면을 향한 판 · 깜빡임)
let sparkTex = null;
function sparkTexture() {
  if (sparkTex || typeof document === 'undefined') return sparkTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.9)'; // 십자 빛
  g.fillRect(30, 4, 4, 56); g.fillRect(4, 30, 56, 4);
  sparkTex = new THREE.CanvasTexture(c);
  return sparkTex;
}
export function buildAura(size, color) {
  const group = new THREE.Group();
  const r = Math.max(0.03, size.height * 0.75);
  const aura = new THREE.Mesh(auraGeo(), auraMaterial(color));
  aura.scale.set(Math.max(r, size.length * 0.62), r, Math.max(r * 0.8, size.width * 1.4));
  group.add(aura);
  const tex = sparkTexture();
  const sparks = [];
  if (tex) {
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.userData.k = i;
      group.add(s); sparks.push(s);
    }
  }
  group.userData.sparks = sparks;
  group.userData.orbit = { a: size.length * 0.55 + 0.01, b: size.height * 0.7 + 0.01, base: Math.max(0.012, size.height * 0.22) };
  return group;
}
let _auraGeo = null;
const auraGeo = () => (_auraGeo ||= new THREE.SphereGeometry(1, 20, 14));

export function updateAura(group, t, seed) {
  const { sparks, orbit } = group.userData;
  for (const s of sparks) {
    const k = s.userData.k, ang = t * 0.9 + k * 2.09 + seed;
    s.position.set(Math.cos(ang) * orbit.a, Math.sin(ang * 1.3) * orbit.b, Math.sin(ang) * orbit.b * 0.6);
    const tw = Math.max(0, Math.sin(t * 3.1 + k * 1.9 + seed * 3)); // 깜빡
    s.scale.setScalar(orbit.base * (0.4 + tw));
    s.material.opacity = 0.25 + 0.75 * tw;
  }
}
